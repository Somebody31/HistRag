"""Pure-Python evaluation metrics and zero-leakage assertions for HistRag."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any


def recall_at_k(ranked_ids: list[str], expected_ids: set[str], k: int) -> float:
    """Fraction of expected relevant section IDs found in the top K results."""
    if not expected_ids:
        return 0.0
    return len(set(ranked_ids[:k]) & expected_ids) / len(expected_ids)


def hit_at_k(ranked_ids: list[str], expected_ids: set[str], k: int) -> float:
    """1.0 if at least one expected relevant section ID appears in top K, else 0.0."""
    return 1.0 if any(item in expected_ids for item in ranked_ids[:k]) else 0.0


def mrr_at_k(ranked_ids: list[str], expected_ids: set[str], k: int = 5) -> float:
    """Reciprocal rank of the first relevant result within top K."""
    for idx, item in enumerate(ranked_ids[:k]):
        if item in expected_ids:
            return 1.0 / (idx + 1)
    return 0.0


def ndcg_at_k(ranked_ids: list[str], expected_ids: set[str], k: int = 5) -> float:
    """Normalized Discounted Cumulative Gain with binary relevance over top K."""
    if not expected_ids:
        return 0.0
    seen: set[str] = set()
    dcg = 0.0
    for idx, item in enumerate(ranked_ids[:k]):
        if item in seen:
            continue
        seen.add(item)
        if item in expected_ids:
            dcg += 1.0 / math.log2(idx + 2)
    idcg = sum(1.0 / math.log2(idx + 2) for idx in range(min(k, len(expected_ids))))
    return dcg / idcg if idcg > 0 else 0.0


def ranking_metrics(ranked_ids: list[str], expected_ids: list[str]) -> dict[str, float]:
    """Compute all retrieval metrics for one query."""
    exp = set(expected_ids)
    return {
        "recallAt1": recall_at_k(ranked_ids, exp, 1),
        "recallAt3": recall_at_k(ranked_ids, exp, 3),
        "recallAt5": recall_at_k(ranked_ids, exp, 5),
        "recallAt20": recall_at_k(ranked_ids, exp, 20),
        "hitRateAt1": hit_at_k(ranked_ids, exp, 1),
        "hitRateAt3": hit_at_k(ranked_ids, exp, 3),
        "hitRateAt5": hit_at_k(ranked_ids, exp, 5),
        "hitRateAt20": hit_at_k(ranked_ids, exp, 20),
        "mrrAt5": mrr_at_k(ranked_ids, exp, 5),
        "ndcgAt5": ndcg_at_k(ranked_ids, exp, 5),
    }


def _average_ranks(values: list[float]) -> list[float]:
    order = sorted(range(len(values)), key=lambda i: values[i])
    ranks = [0.0] * len(values)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and values[order[j + 1]] == values[order[i]]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        for pos in range(i, j + 1):
            ranks[order[pos]] = avg_rank
        i = j + 1
    return ranks


def spearman_correlation(xs: list[float], ys: list[float]) -> float:
    """Compute Spearman rank correlation between two equal-length series."""
    if len(xs) < 2 or len(xs) != len(ys):
        return 0.0
    rx = _average_ranks(xs)
    ry = _average_ranks(ys)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry, strict=True))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    return (num / (dx * dy)) if (dx > 1e-12 and dy > 1e-12) else 0.0


def expected_calibration_error(preds: list[float], truths: list[float], num_bins: int = 5) -> float:
    """Weighted average gap between predicted confidence and measured quality."""
    if not preds or len(preds) != len(truths):
        return 0.0
    n = len(preds)
    ece = 0.0
    for b in range(num_bins):
        lo = b / num_bins
        hi = (b + 1) / num_bins
        members = [
            (p, t)
            for p, t in zip(preds, truths, strict=True)
            if (lo <= p < hi) or (b == num_bins - 1 and lo <= p <= hi)
        ]
        if not members:
            continue
        avg_p = sum(p for p, _ in members) / len(members)
        avg_t = sum(t for _, t in members) / len(members)
        ece += (len(members) / n) * abs(avg_p - avg_t)
    return ece


def bucket_stats(
    rows: list[dict[str, Any]],
    high_thr: float = 0.80,
    med_thr: float = 0.55,
) -> dict[str, dict[str, Any]]:
    """Aggregate faithfulness and true quality inside Low / Medium / High confidence buckets."""
    buckets: dict[str, list[dict[str, Any]]] = {"Low": [], "Medium": [], "High": []}
    for row in rows:
        conf = float(row["confidence"])
        if conf >= high_thr:
            buckets["High"].append(row)
        elif conf >= med_thr:
            buckets["Medium"].append(row)
        else:
            buckets["Low"].append(row)

    summary: dict[str, dict[str, Any]] = {}
    for label, items in buckets.items():
        if not items:
            summary[label] = {"count": 0, "avg_confidence": None, "avg_faithfulness": None, "avg_quality": None}
        else:
            summary[label] = {
                "count": len(items),
                "avg_confidence": round(sum(i["confidence"] for i in items) / len(items), 4),
                "avg_faithfulness": round(sum(i["faithfulness"] for i in items) / len(items), 4),
                "avg_quality": round(sum(i["quality"] for i in items) / len(items), 4),
            }
    return summary


def assert_zero_leakage(corpus_path: Path, eval_pairs_path: Path) -> dict[str, int]:
    """Fail fast if any held-out eval query document leaks into the historical corpus."""
    corpus = json.loads(corpus_path.read_text(encoding="utf-8"))
    eval_pairs = json.loads(eval_pairs_path.read_text(encoding="utf-8"))

    corpus_doc_ids = {item["docId"] for item in corpus}
    eval_doc_ids = {item["queryDocId"] for item in eval_pairs if item.get("queryDocId")}
    doc_overlap = corpus_doc_ids & eval_doc_ids
    if doc_overlap:
        raise AssertionError(f"Data leakage detected! Overlapping docIds: {sorted(doc_overlap)}")

    corpus_prefixes = {
        " ".join(item["content"].lower().split())[:120]
        for item in corpus
        if len(item.get("content", "")) >= 120
    }
    text_leaks: list[str] = []
    for pair in eval_pairs:
        ref = " ".join(str(pair.get("referenceAnswer", "")).lower().split())
        if len(ref) >= 120 and ref[:120] in corpus_prefixes:
            text_leaks.append(pair["id"])
    if text_leaks:
        raise AssertionError(f"Verbatim 120-char prefix leakage in eval pairs: {text_leaks}")

    return {"corpus_sections": len(corpus), "corpus_docs": len(corpus_doc_ids), "eval_pairs": len(eval_pairs)}
