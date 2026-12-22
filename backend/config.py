"""Single configuration file for HistRag.

Loads optional overrides and `DEEPSEEK_API_KEY` from `.env` at the repo root.
Changing models, fusion mode, reranker toggle, or confidence weights happens here.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent

FusionMode = Literal["dense", "minmax", "dbsf", "rrf"]


class Settings(BaseModel):
    """Runtime settings shared by the CLI, evals, and FastAPI server."""

    # Paths (source-of-truth files stay separate from disposable index.db)
    root_dir: Path = ROOT_DIR
    storage_dir: Path = Field(default_factory=lambda: ROOT_DIR / "storage")
    docs_dir: Path = Field(default_factory=lambda: ROOT_DIR / "storage" / "docs")
    approved_dir: Path = Field(default_factory=lambda: ROOT_DIR / "storage" / "approved")
    projects_dir: Path = Field(default_factory=lambda: ROOT_DIR / "storage" / "projects")
    index_db_path: Path = Field(default_factory=lambda: ROOT_DIR / "storage" / "index.db")
    corpus_path: Path = Field(default_factory=lambda: ROOT_DIR / "data" / "corpus.json")

    # Embedding model (local PyTorch CUDA; float32 is 7.1x faster than fp16 on TU116/cu132)
    embedding_model: str = "Qwen/Qwen3-Embedding-0.6B"
    embedding_device: str = "cuda"  # Automatically falls back to "cpu" if CUDA is unavailable
    embedding_dtype: str = "float32"
    embedding_max_length: int = 1024
    embedding_batch_size: int = 4  # Keeps fp32 VRAM comfortably inside 6 GiB GTX 1660 SUPER
    query_instruction: str = (
        "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:"
    )

    # Retrieval (dense cosine won all benchmarks; BM25/fusion kept as off-by-default hooks)
    fusion: FusionMode = "dense"
    bm25_weight: float = 0.0
    reranker_enabled: bool = False  # Disabled by default after 4-reranker benchmark
    top_k: int = 5

    # LLM drafting & claim verification (DeepSeek via OpenAI-compatible SDK)
    llm_model: str = "deepseek-flash"
    llm_base_url: str = "https://api.deepseek.com"
    deepseek_api_key: str = ""

    # Honest confidence formula weights and fixed raw-cosine bounds
    conf_weight_retrieval: float = 0.30
    conf_weight_grounding: float = 0.30
    conf_weight_verification: float = 0.40
    # Calibrated from real Slice 2 Suite A raw cosines (50 held-out + 5 unanswerable):
    # unanswerable top-1 max=0.370, valid top-1 min=0.510..max=0.749, expected p10=0.491..p90=0.684.
    retrieval_cos_low: float = 0.40   # Raw cosine <= this maps to R = 0.0
    retrieval_cos_high: float = 0.70  # Raw cosine >= this maps to R = 1.0

    # Badge thresholds and hard safety caps
    badge_high_threshold: float = 0.80
    badge_medium_threshold: float = 0.55
    weak_retrieval_cos_threshold: float = 0.45  # Dead center between unans max (0.370) & valid min (0.510)
    cap_no_citations: float = 0.35
    cap_client_leak: float = 0.35
    cap_unsupported_number: float = 0.45
    cap_invalid_citation: float = 0.50
    cap_unsupported_claim: float = 0.50
    cap_weak_retrieval: float = 0.50
    cap_uncited_sentence: float = 0.65
    cap_unverified_sentence: float = 0.65
    cap_has_tbd: float = 0.70
    cap_partial_claim: float = 0.75

    def ensure_storage_dirs(self) -> None:
        """Create local storage directories if they do not exist yet."""
        for folder in (self.storage_dir, self.docs_dir, self.approved_dir, self.projects_dir):
            folder.mkdir(parents=True, exist_ok=True)


def load_settings() -> Settings:
    """Load `.env` from the repository root and return populated Settings."""
    load_dotenv(ROOT_DIR / ".env", override=False)

    fusion_env = os.getenv("HISTRAG_FUSION", "dense")
    if fusion_env not in ("dense", "minmax", "dbsf", "rrf"):
        fusion_env = "dense"

    fireworks_key = os.getenv("FIREWORKS_API_KEY", "").strip()
    deepseek_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    explicit_base = os.getenv("HISTRAG_LLM_BASE_URL", "").strip()
    explicit_model = os.getenv("HISTRAG_LLM_MODEL", "").strip()

    # Use Fireworks AI by default when FIREWORKS_API_KEY is present (one key for drafter + judge).
    use_fireworks = bool(fireworks_key) and (not explicit_base or "fireworks.ai" in explicit_base)
    if use_fireworks:
        llm_base_url = explicit_base or os.getenv("FIREWORKS_BASE_URL", "https://api.fireworks.ai/inference/v1")
        llm_model = explicit_model or "accounts/fireworks/models/deepseek-v4p1-flash-1214"
        llm_api_key = fireworks_key
    else:
        llm_base_url = explicit_base or "https://api.deepseek.com"
        llm_model = explicit_model or "deepseek-flash"
        llm_api_key = deepseek_key

    return Settings(
        embedding_model=os.getenv("HISTRAG_EMBEDDING_MODEL", "Qwen/Qwen3-Embedding-0.6B"),
        embedding_device=os.getenv("HISTRAG_EMBEDDING_DEVICE", "cuda"),
        embedding_dtype=os.getenv("HISTRAG_EMBEDDING_DTYPE", "float32"),
        fusion=fusion_env,  # type: ignore[arg-type]
        bm25_weight=float(os.getenv("HISTRAG_BM25_WEIGHT", "0.0")),
        reranker_enabled=os.getenv("HISTRAG_RERANKER_ENABLED", "false").lower() == "true",
        top_k=int(os.getenv("HISTRAG_TOP_K", "5")),
        llm_model=llm_model,
        llm_base_url=llm_base_url,
        deepseek_api_key=llm_api_key,
    )
