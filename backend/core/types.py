"""Shared data models and swappable Protocol interfaces for HistRag's core engine.

No FastAPI, HTTP, or UI code belongs here. All entrypoints (CLI, evals, API server)
talk to the same core models and Protocol contracts.
"""

from __future__ import annotations

from typing import Any, Literal, Protocol, runtime_checkable

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

DocSource = Literal["imported", "approved_draft"]
ClaimStatus = Literal["supported", "partial", "unsupported"]
ConfidenceBadge = Literal["High", "Medium", "Low"]


class HistoricalDoc(BaseModel):
    """Metadata describing one historical source document."""

    id: str
    title: str
    doc_type: str = "other"
    source: DocSource = "imported"
    filename: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: str


class HistoricalDocSummary(BaseModel):
    """Lightweight document summary with its indexed section count."""

    id: str
    title: str
    doc_type: str
    source: DocSource
    filename: str | None = None
    section_count: int
    created_at: str


class SectionRecord(BaseModel):
    """One citable section belonging to a historical document."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    id: str
    doc_id: str
    doc_title: str
    doc_type: str = "other"
    section_title: str
    content: str
    position: int = 0
    embedding: np.ndarray | list[float] | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class SectionVectorRow(BaseModel):
    """A stored section together with its document info and float32 embedding vector."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    id: str
    doc_id: str
    doc_title: str
    doc_type: str
    section_title: str
    content: str
    source: DocSource
    position: int
    metadata: dict[str, Any] = Field(default_factory=dict)
    vector: np.ndarray


class RetrievalHit(BaseModel):
    """One retrieved historical section with both fused score and raw cosine similarity."""

    section_id: str
    doc_id: str
    doc_title: str
    doc_type: str
    section_title: str
    content: str
    source: DocSource = "imported"
    score: float
    raw_cosine: float
    bm25_score: float = 0.0
    rank: int = 1
    label: str = "S1"
    metadata: dict[str, Any] = Field(default_factory=dict)


class DraftInput(BaseModel):
    """Input passed to the LLM generator when drafting or regenerating a section."""

    question: str
    section_title: str = ""
    sources: list[RetrievalHit]
    guidance: str = ""


class DraftOutput(BaseModel):
    """Structured response returned by the drafting LLM."""

    draft: str
    used_section_ids: list[str] = Field(default_factory=list)
    missing_details: list[str] = Field(default_factory=list)


class ClaimVerification(BaseModel):
    """Verification verdict for a single factual claim in a generated draft."""

    claim: str
    cited_label: str = ""
    status: ClaimStatus
    evidence: str = ""


class ConfidenceBreakdown(BaseModel):
    """Honest, explainable 0-1 confidence score with component details and safety caps."""

    score: float
    badge: ConfidenceBadge
    retrieval_score: float
    grounding_score: float
    verification_score: float
    raw_cosine_avg: float
    valid_citations_count: int
    cited_labels: list[str] = Field(default_factory=list)
    invalid_citations: list[str] = Field(default_factory=list)
    unsupported_numbers: list[str] = Field(default_factory=list)
    has_tbd: bool = False
    applied_caps: list[str] = Field(default_factory=list)
    claims: list[ClaimVerification] = Field(default_factory=list)
    explanation: str = ""


class ExportSection(BaseModel):
    """One section ready to be rendered into Markdown or DOCX."""

    title: str
    prompt: str = ""
    draft: str
    status: str = "approved"
    confidence: ConfidenceBreakdown | None = None
    sources: list[RetrievalHit] = Field(default_factory=list)
    extra_redacted_clients: list[str] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Swappable Protocol interfaces (implementations are wired by config.py)
# ---------------------------------------------------------------------------


@runtime_checkable
class Embedder(Protocol):
    """Turns documents and queries into L2-normalized float32 vectors."""

    def embed_documents(self, texts: list[str]) -> np.ndarray: ...
    def embed_query(self, text: str) -> np.ndarray: ...


@runtime_checkable
class Store(Protocol):
    """Stores historical documents, sections, and embedding vectors."""

    def upsert_document(self, doc: HistoricalDoc, sections: list[SectionRecord]) -> None: ...
    def delete_document(self, doc_id: str) -> None: ...
    def list_documents(self) -> list[HistoricalDocSummary]: ...
    def get_all_sections_with_vectors(self) -> list[SectionVectorRow]: ...
    def clear(self) -> None: ...


@runtime_checkable
class Retriever(Protocol):
    """Searches indexed historical sections for the best matching references."""

    def search(self, query: str, section_title: str = "", top_k: int = 5) -> list[RetrievalHit]: ...


@runtime_checkable
class Generator(Protocol):
    """Drafts grounded text with citations and verifies factual claims against sources."""

    def draft(self, req: DraftInput) -> DraftOutput: ...
    def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]: ...
