"""Dense cosine retrieval with optional BM25 fusion hooks (`minmax`, `dbsf`, `rrf`).

Benchmarks locked in `fusion="dense"` (pure raw cosine similarity) as the default.
Every returned `RetrievalHit` always carries its **raw, unnormalized cosine similarity**
so `confidence.py` stays honest even if a user switches fusion modes.
"""

from __future__ import annotations

import threading

import numpy as np

from backend.config import FusionMode
from backend.core.bm25 import BM25Index
from backend.core.chunk import format_section_text
from backend.core.types import Embedder, RetrievalHit, SectionVectorRow, Store


def _minmax_norm(values: np.ndarray) -> np.ndarray:
    lo = float(values.min())
    hi = float(values.max())
    span = hi - lo
    return (values - lo) / span if span > 1e-12 else np.zeros_like(values)


def _dbsf_norm(values: np.ndarray) -> np.ndarray:
    """Distribution-Based Score Fusion: clip at mean ± 3*std and scale to [0, 1]."""
    mean = float(values.mean())
    std = float(values.std())
    if std < 1e-12:
        return np.zeros_like(values)
    lo = mean - 3.0 * std
    hi = mean + 3.0 * std
    return np.clip((values - lo) / (hi - lo), 0.0, 1.0)


def _rrf_fuse(dense_scores: np.ndarray, bm25_scores: np.ndarray, w_bm25: float, k: int = 60) -> np.ndarray:
    w_dense = 1.0 - w_bm25
    dense_order = np.argsort(-dense_scores)
    bm25_order = np.argsort(-bm25_scores)
    dense_ranks = np.empty_like(dense_order, dtype=np.float32)
    bm25_ranks = np.empty_like(bm25_order, dtype=np.float32)
    dense_ranks[dense_order] = np.arange(1, len(dense_scores) + 1, dtype=np.float32)
    bm25_ranks[bm25_order] = np.arange(1, len(bm25_scores) + 1, dtype=np.float32)
    return w_dense / (k + dense_ranks) + w_bm25 / (k + bm25_ranks)


class HybridRetriever:
    """Dense-first retriever implementing the `Retriever` Protocol."""

    def __init__(
        self,
        store: Store,
        embedder: Embedder,
        fusion: FusionMode = "dense",
        bm25_weight: float = 0.0,
    ) -> None:
        self.store = store
        self.embedder = embedder
        self.fusion = fusion
        self.bm25_weight = max(0.0, min(1.0, bm25_weight))
        self._lock = threading.RLock()
        self._rows: list[SectionVectorRow] = []
        self._matrix: np.ndarray = np.empty((0, 0), dtype=np.float32)
        self._bm25: BM25Index | None = None
        self._last_db_sig: tuple[int, int, int, int] | None = None
        self.refresh()

    def ensure_fresh(self) -> None:
        """Auto-reload embeddings if the underlying SQLite DB was modified externally (e.g. CLI rebuild)."""
        with self._lock:
            sig_fn = getattr(self.store, "db_signature", None)
            if callable(sig_fn):
                sig = sig_fn()
                if self._last_db_sig is not None and sig != self._last_db_sig:
                    self.refresh()

    def refresh(self) -> None:
        """Reload sections and embedding matrix atomically under lock along with the DB signature."""
        with self._lock:
            sig_fn = getattr(self.store, "db_signature", None)
            rows = [r for r in self.store.get_all_sections_with_vectors() if r.vector.size > 0]
            sig = sig_fn() if callable(sig_fn) else None
            self._rows = rows
            if rows:
                mat = np.vstack([r.vector for r in rows]).astype(np.float32)
                # Ensure unit length in case vectors came from an external store.
                norms = np.linalg.norm(mat, axis=1, keepdims=True)
                norms = np.where(norms > 1e-12, norms, 1.0)
                self._matrix = mat / norms
            else:
                self._matrix = np.empty((0, 0), dtype=np.float32)
            self._bm25 = None
            self._last_db_sig = sig

    def _get_bm25(self) -> BM25Index:
        if self._bm25 is None:
            docs = [(r.id, format_section_text(r.doc_title, r.section_title, r.content)) for r in self._rows]
            self._bm25 = BM25Index(docs)
        return self._bm25

    def search_with_vector(
        self,
        query_vec: np.ndarray,
        query_text: str = "",
        top_k: int = 5,
        include_section_ids: set[str] | None = None,
    ) -> list[RetrievalHit]:
        """Rank sections using a pre-computed query vector (fast path for evals)."""
        with self._lock:
            self.ensure_fresh()
            rows = self._rows
            matrix = self._matrix
            if not rows:
                return []

            q = np.asarray(query_vec, dtype=np.float32)
            q_norm = float(np.linalg.norm(q))
            if q_norm > 1e-12:
                q = q / q_norm

            raw_cos = matrix @ q  # shape (N,), values in [-1, 1]
            use_bm25 = self.fusion != "dense" and self.bm25_weight > 0.0 and bool(query_text.strip())

            if use_bm25:
                bm25_map = self._get_bm25().score_all(query_text)
                bm25_arr = np.array([bm25_map.get(r.id, 0.0) for r in rows], dtype=np.float32)
                w_dense = 1.0 - self.bm25_weight
                if self.fusion == "minmax":
                    combined = w_dense * _minmax_norm(raw_cos) + self.bm25_weight * _minmax_norm(bm25_arr)
                elif self.fusion == "dbsf":
                    combined = w_dense * _dbsf_norm(raw_cos) + self.bm25_weight * _dbsf_norm(bm25_arr)
                else:  # "rrf"
                    combined = _rrf_fuse(raw_cos, bm25_arr, self.bm25_weight)
            else:
                bm25_arr = np.zeros(len(rows), dtype=np.float32)
                combined = raw_cos

            candidate_indices = [
                i for i, r in enumerate(rows) if include_section_ids is None or r.id in include_section_ids
            ]
            candidate_indices.sort(key=lambda i: float(combined[i]), reverse=True)
            chosen = candidate_indices[:top_k]

            hits: list[RetrievalHit] = []
            for rank, idx in enumerate(chosen, start=1):
                row = rows[idx]
                hits.append(
                    RetrievalHit(
                        section_id=row.id,
                        doc_id=row.doc_id,
                        doc_title=row.doc_title,
                        doc_type=row.doc_type,
                        section_title=row.section_title,
                        content=row.content,
                        source=row.source,
                        score=float(combined[idx]),
                        raw_cosine=float(raw_cos[idx]),
                        bm25_score=float(bm25_arr[idx]),
                        rank=rank,
                        label=f"S{rank}",
                        metadata=row.metadata,
                    )
                )
            return hits

    def search(
        self,
        query: str,
        section_title: str = "",
        top_k: int = 5,
        include_section_ids: set[str] | None = None,
    ) -> list[RetrievalHit]:
        """Embed the query and return the top-K matching historical sections."""
        combined_query = f"{section_title}: {query}" if section_title and section_title not in query else query
        query_vec = self.embedder.embed_query(combined_query)
        return self.search_with_vector(
            query_vec=query_vec,
            query_text=combined_query,
            top_k=top_k,
            include_section_ids=include_section_ids,
        )
