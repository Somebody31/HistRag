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
    eval_pairs_path: Path = Field(default_factory=lambda: ROOT_DIR / "data" / "eval_pairs.json")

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
    cap_unsupported_number: float = 0.45
    cap_weak_retrieval: float = 0.50
    cap_has_tbd: float = 0.70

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

    return Settings(
        embedding_model=os.getenv("HISTRAG_EMBEDDING_MODEL", "Qwen/Qwen3-Embedding-0.6B"),
        embedding_device=os.getenv("HISTRAG_EMBEDDING_DEVICE", "cuda"),
        embedding_dtype=os.getenv("HISTRAG_EMBEDDING_DTYPE", "float32"),
        fusion=fusion_env,  # type: ignore[arg-type]
        bm25_weight=float(os.getenv("HISTRAG_BM25_WEIGHT", "0.0")),
        reranker_enabled=os.getenv("HISTRAG_RERANKER_ENABLED", "false").lower() == "true",
        top_k=int(os.getenv("HISTRAG_TOP_K", "5")),
        llm_model=os.getenv("HISTRAG_LLM_MODEL", "deepseek-flash"),
        llm_base_url=os.getenv("HISTRAG_LLM_BASE_URL", "https://api.deepseek.com"),
        deepseek_api_key=os.getenv("DEEPSEEK_API_KEY", ""),
    )
