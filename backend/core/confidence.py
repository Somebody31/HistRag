"""Honest, explainable confidence scoring: `0.30*R + 0.30*G + 0.40*V` + safety caps.

Design rules:
- `R` uses **raw (unnormalized)** cosine similarity against fixed bounds — never min-max
  normalized against the current batch, so unrelated queries stay honestly low.
- `G` runs deterministic Python checks: citation coverage, hallucinated `[S#]` IDs, and
  verbatim checks on numbers, percentages, timeframes, and compliance standards.
- `V` grades claims verified by a *separate* LLM judge pass (`supported=1.0, partial=0.5, unsupported=0.0`).
- Hard safety caps prevent a high average from hiding a critical flaw.
"""

from __future__ import annotations

import re

from backend.config import Settings
from backend.core.types import ClaimVerification, ConfidenceBadge, ConfidenceBreakdown, RetrievalHit

CITATION_RE = re.compile(r"\[(S\d+)\]")
TBD_RE = re.compile(r"\[TBD\b[^\]]*\]", re.IGNORECASE)
# Catch concrete numbers, percentages, durations, and common security/compliance standards.
NUMBER_OR_STD_RE = re.compile(
    r"\b(?:\d+(?:[.,]\d+)?%|\d+(?:[.,]\d+)?\s*(?:days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|months?|years?|ms|gb|tb|mb)|"
    r"AES-\d+|TLS\s*\d+(?:\.\d+)?|SHA-\d+|RSA-\d+|SOC\s*2(?:\s*Type\s*(?:I{1,2}|[12]))?|"
    r"ISO\s*27001|ISO\s*\d{4,5}|NIST(?:\s*800-\d+)?|GDPR|HIPAA|CCPA|PCI[\s-]*DSS|FedRAMP|"
    r"20\d{2}|19\d{2})\b",
    re.IGNORECASE,
)


def _norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def _split_factual_sentences(draft: str) -> list[str]:
    """Split draft into non-empty factual sentences, skipping headings and pure TBD lines."""
    sentences: list[str] = []
    for line in draft.splitlines():
        cleaned = line.strip()
        if not cleaned or cleaned.startswith("#"):
            continue
        cleaned = re.sub(r"^[-*•]\s+", "", cleaned)
        for part in re.split(r"(?<=[.!?])\s+", cleaned):
            s = part.strip()
            if not s or len(s) < 8:
                continue
            # Ignore pure placeholder sentences containing only [TBD: ...].
            without_tbd = TBD_RE.sub("", s).strip(" .,:;-")
            if len(without_tbd) < 5:
                continue
            sentences.append(s)
    return sentences


def _find_unsupported_tokens(sentences: list[str], source_map: dict[str, str], all_source_text: str) -> list[str]:
    """Check whether concrete numbers, percentages, dates, and standards exist in cited sources."""
    unsupported: list[str] = []
    seen: set[str] = set()

    for sent in sentences:
        # Never flag tokens inside an explicit [TBD: ...] prompt note.
        scrubbed = TBD_RE.sub("", sent)
        labels = [lbl for lbl in CITATION_RE.findall(scrubbed) if lbl in source_map]
        haystack = _norm_ws(" ".join(source_map[lbl] for lbl in labels)) if labels else all_source_text

        for match in NUMBER_OR_STD_RE.finditer(scrubbed):
            token = match.group(0).strip()
            key = _norm_ws(token)
            if key in seen:
                continue
            # Allow simple compact spacing differences like "SOC2" vs "SOC 2" or "TLS1.3" vs "TLS 1.3".
            compact_key = key.replace(" ", "")
            compact_hay = haystack.replace(" ", "")
            if key not in haystack and compact_key not in compact_hay:
                seen.add(key)
                unsupported.append(token)
    return unsupported


def score_draft(
    draft: str,
    sources: list[RetrievalHit],
    claims: list[ClaimVerification],
    settings: Settings | None = None,
) -> ConfidenceBreakdown:
    """Compute the honest, explainable confidence breakdown for a generated draft."""
    cfg = settings or Settings()
    source_map = {s.label: s.content for s in sources}
    hit_map = {s.label: s for s in sources}
    all_source_text = _norm_ws(" ".join(s.content for s in sources))

    all_cited = CITATION_RE.findall(draft)
    cited_labels = sorted(set(lbl for lbl in all_cited if lbl in hit_map), key=lambda s: int(s[1:]))
    invalid_citations = sorted(set(lbl for lbl in all_cited if lbl not in hit_map))
    valid_citations_count = len(cited_labels)
    has_tbd = bool(TBD_RE.search(draft))

    # 1. Retrieval strength (R): raw unnormalized cosine similarity mapped across fixed bounds.
    if cited_labels:
        raw_cos_values = [hit_map[lbl].raw_cosine for lbl in cited_labels]
    else:
        raw_cos_values = [s.raw_cosine for s in sources[:3]]
    raw_cosine_avg = sum(raw_cos_values) / len(raw_cos_values) if raw_cos_values else 0.0
    span = cfg.retrieval_cos_high - cfg.retrieval_cos_low
    retrieval_score = max(0.0, min(1.0, (raw_cosine_avg - cfg.retrieval_cos_low) / span)) if span > 0 else 0.0

    # 2. Grounding & citation coverage (G): deterministic Python checks.
    sentences = _split_factual_sentences(draft)
    unsupported_numbers = _find_unsupported_tokens(sentences, source_map, all_source_text)

    if valid_citations_count == 0:
        grounding_score = 0.0
    else:
        cited_sents = sum(1 for s in sentences if any(lbl in hit_map for lbl in CITATION_RE.findall(s)))
        citation_cov = (cited_sents / len(sentences)) if sentences else 1.0
        total_tokens = sum(len(NUMBER_OR_STD_RE.findall(TBD_RE.sub("", s))) for s in sentences)
        if total_tokens > 0:
            token_cov = max(0.0, 1.0 - (len(unsupported_numbers) / total_tokens))
        else:
            token_cov = 1.0
        grounding_score = 0.60 * citation_cov + 0.40 * token_cov

    # Penalize hallucinated citation labels gently inside G too.
    if invalid_citations:
        grounding_score = max(0.0, grounding_score - 0.15 * len(invalid_citations))

    # 3. Claim verification (V): separate judge call.
    status_scores = {"supported": 1.0, "partial": 0.5, "unsupported": 0.0}
    if claims:
        verification_score = sum(status_scores[c.status] for c in claims) / len(claims)
    elif has_tbd and not sentences:
        verification_score = 0.5
    else:
        verification_score = 0.0

    # Combine weights
    score = (
        cfg.conf_weight_retrieval * retrieval_score
        + cfg.conf_weight_grounding * grounding_score
        + cfg.conf_weight_verification * verification_score
    )

    # Hard safety caps so a single serious defect cannot be masked by a good average.
    applied_caps: list[str] = []
    top_raw_cosine = max((s.raw_cosine for s in sources), default=0.0)
    if valid_citations_count == 0 and score > cfg.cap_no_citations:
        score = cfg.cap_no_citations
        applied_caps.append(f"No valid citations (capped at {cfg.cap_no_citations:.0%})")
    if top_raw_cosine < cfg.weak_retrieval_cos_threshold and score > cfg.cap_weak_retrieval:
        score = cfg.cap_weak_retrieval
        applied_caps.append(
            f"Weak historical match (top raw cos {top_raw_cosine:.3f} < {cfg.weak_retrieval_cos_threshold:.2f}, "
            f"capped at {cfg.cap_weak_retrieval:.0%})"
        )
    if unsupported_numbers and score > cfg.cap_unsupported_number:
        score = cfg.cap_unsupported_number
        applied_caps.append(
            f"Unsupported number/standard: {', '.join(unsupported_numbers[:4])} "
            f"(capped at {cfg.cap_unsupported_number:.0%})"
        )
    if has_tbd and score > cfg.cap_has_tbd:
        score = cfg.cap_has_tbd
        applied_caps.append(f"Contains [TBD] gaps (capped at {cfg.cap_has_tbd:.0%})")

    score = max(0.0, min(1.0, round(score, 4)))
    if score >= cfg.badge_high_threshold:
        badge: ConfidenceBadge = "High"
    elif score >= cfg.badge_medium_threshold:
        badge = "Medium"
    else:
        badge = "Low"

    parts = [
        f"R={retrieval_score:.0%} (raw cos {raw_cosine_avg:.3f})",
        f"G={grounding_score:.0%} ({valid_citations_count} cited source(s))",
        f"V={verification_score:.0%} ({len(claims)} claim(s) checked)",
    ]
    explanation = " · ".join(parts)
    if applied_caps:
        explanation += " — Caps: " + "; ".join(applied_caps)

    return ConfidenceBreakdown(
        score=score,
        badge=badge,
        retrieval_score=round(retrieval_score, 4),
        grounding_score=round(grounding_score, 4),
        verification_score=round(verification_score, 4),
        raw_cosine_avg=round(raw_cosine_avg, 4),
        valid_citations_count=valid_citations_count,
        cited_labels=cited_labels,
        invalid_citations=invalid_citations,
        unsupported_numbers=unsupported_numbers,
        has_tbd=has_tbd,
        applied_caps=applied_caps,
        claims=claims,
        explanation=explanation,
    )
