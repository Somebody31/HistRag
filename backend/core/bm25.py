"""Pure-Python Okapi BM25 keyword retriever (kept as an optional fusion hook).

Uses the non-negative Lucene IDF formula:
    idf(t) = ln((N - df + 0.5) / (df + 0.5) + 1)
Default retrieval uses dense cosine only; BM25 activates only when
`fusion != "dense"` and `bm25_weight > 0` in `backend/config.py`.
"""

from __future__ import annotations

import math
import re
from collections import Counter

STOPWORDS = frozenset(
    {
        "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in",
        "into", "is", "it", "no", "not", "of", "on", "or", "such", "that", "the",
        "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
        "from", "have", "has", "had", "were", "which", "who", "whom", "what", "when",
        "where", "how", "why", "can", "could", "should", "would", "shall", "may", "might",
        "do", "does", "did", "we", "our", "you", "your", "all", "any", "each", "also",
    }
)


def tokenize(text: str) -> list[str]:
    """Lowercase alphanumeric tokenizer matching the Phase 1 benchmark."""
    return [tok for tok in re.split(r"[^a-z0-9]+", text.lower()) if len(tok) > 1 and tok not in STOPWORDS]


class BM25Index:
    """Simple, readable Okapi BM25 index over `(id, text)` documents."""

    def __init__(self, docs: list[tuple[str, str]], k1: float = 1.5, b: float = 0.75) -> None:
        self.k1 = k1
        self.b = b
        self._ids: list[str] = []
        self._lens: list[int] = []
        self._tfs: list[Counter[str]] = []
        doc_freq: Counter[str] = Counter()

        for doc_id, text in docs:
            tokens = tokenize(text)
            tf = Counter(tokens)
            for term in tf:
                doc_freq[term] += 1
            self._ids.append(doc_id)
            self._lens.append(len(tokens))
            self._tfs.append(tf)

        self._n = len(self._ids)
        self._avg_len = (sum(self._lens) / self._n) if self._n else 0.0
        self._idf: dict[str, float] = {
            term: math.log((self._n - df + 0.5) / (df + 0.5) + 1.0)
            for term, df in doc_freq.items()
        }

    def score_all(self, query: str) -> dict[str, float]:
        """Return raw BM25 scores keyed by document/section ID."""
        query_terms = set(tokenize(query))
        if not query_terms or self._avg_len == 0.0:
            return {doc_id: 0.0 for doc_id in self._ids}

        scores: dict[str, float] = {}
        for doc_id, tf, dl in zip(self._ids, self._tfs, self._lens, strict=True):
            norm = self.k1 * (1.0 - self.b + self.b * (dl / self._avg_len))
            total = 0.0
            for term in query_terms:
                freq = tf.get(term)
                if freq:
                    total += self._idf.get(term, 0.0) * ((freq * (self.k1 + 1.0)) / (freq + norm))
            scores[doc_id] = total
        return scores

    def search(self, query: str, top_k: int | None = None) -> list[tuple[str, float]]:
        """Return `(id, score)` pairs sorted highest score first."""
        ranked = sorted(self.score_all(query).items(), key=lambda item: item[1], reverse=True)
        return ranked[:top_k] if top_k is not None else ranked
