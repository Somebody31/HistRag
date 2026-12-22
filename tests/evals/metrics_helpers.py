"""Independent deterministic verification, retrieval ranking, and calibration math.

Fixes every deterministic-check flaw found in the evaluation audit:
1. Word-boundary matching on numbers & units (`2 hours` will NEVER match inside `72 hours`).
2. Catches hyphenated durations (`35-day`, `90-day`) and standalone years (`2039`).
3. Separates `citation_coverage` (are factual sentences cited?) from `citation_validity`
   (do cited `[S#]` labels exist?), and NEVER lets `[TBD]` excuse uncited factual claims.
4. Attaches trailing citations placed after sentence punctuation (`...AES-256. [S1]`) cleanly.
5. Word-boundary matching on forbidden names (`EY` will NEVER match `they` or `key`).
6. Distinguishes honest uncertainty (`not specified whether we are FedRAMP High authorized`)
   from positive forbidden assertions, while strictly banning client/firm names everywhere.
7. Reports `numeric_grounding=None` when a draft has zero numeric/standard tokens so
   "no numeric claims" is never disguised as "100% verified numbers".
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Any

from backend.core.types import RetrievalHit

EVAL_CITE_RE = re.compile(r"\[(S\d+)\]")
EVAL_TBD_RE = re.compile(r"\[TBD\b[^\]]*\]", re.IGNORECASE)
_EVAL_DASHES_RE = re.compile(r"[\u2010\u2011\u2012\u2013\u2014\u2212]")
_EVAL_SPACES_RE = re.compile(r"[\u00a0\u202f\u2009]")
_EVAL_MD_EMPH_RE = re.compile(r"(\*\*|__|`)")
_EVAL_MD_SINGLE_EMPH_RE = re.compile(r"(?<!\w)([*_])([^*_\n]+?)\1(?!\w)")
_EVAL_BOLD_HEADING_RE = re.compile(r"^\*\*[^*\n]{1,90}\*\*:?$")
_EVAL_HEADING_ASSERTION_RE = re.compile(
    r"(?:^(?:we|our|all|no|never|every)\s+\w+|"
    r"\b(?:is|are|was|were|has|have|had|will|shall|must|cannot|never|always|"
    r"guarantees?|ensures?|encrypts?|stores?|keeps?|retains?|sells?|sold|shares?|shared|"
    r"allows?|blocks?|discloses?|transmits?|exposes?|provides?|collects?|processes?)\b)",
    re.IGNORECASE,
)
_EVAL_INTERROGATIVE_START_RE = re.compile(r"^(?:how|what|why|when|where|who|which)\b", re.IGNORECASE)
_EVAL_NUM_CORE = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"
_EVAL_UNIT_ALT = (
    r"(?:days?|day|hours?|hour|hrs?|hr|h|minutes?|minute|mins?|min|"
    r"seconds?|second|secs?|sec|months?|month|years?|year|weeks?|week|characters?|chars?|tiers?|tier|ms|gb|tb|mb)\b"
)

# Captures dates, numeric ranges, currency, percentages (symbol or spelled-out), durations, standards, and years.
EVAL_FACT_TOKEN_RE = re.compile(
    r"(?:"
    r"(?<![0-9a-zA-Z])(?:\d{1,2}/\d{1,2}/(?:19|20)\d{2}|(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2})(?![0-9a-zA-Z])|"
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_EVAL_NUM_CORE}\s*(?:-|to)\s*{_EVAL_NUM_CORE}"
    rf"(?:[\s-]+(?:business|calendar|working)[\s-]+|[\s-]*){_EVAL_UNIT_ALT}|"
    rf"\${_EVAL_NUM_CORE}(?:[\s-]*(?:billion|million|thousand|[KMB](?![0-9a-zA-Z])))?|"
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_EVAL_NUM_CORE}\s*(?:%|per\s*cent\b|percent\b)|"
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_EVAL_NUM_CORE}"
    rf"(?:[\s-]+(?:business|calendar|working)[\s-]+|[\s-]*){_EVAL_UNIT_ALT}|"
    r"\b(?:AES[\s-]*\d+(?:[\s-]*GCM)?|TLS[\s-]*v?\d+(?:\.\d+)?|SHA[\s-]*\d+|RSA[\s-]*\d+|"
    r"Kyber[\s-]*\d+|Serpent[\s-]*\d+|"
    r"SOC\s*2(?:\s*Type\s*(?:I{1,2}|[12]))?|ISO(?:/IEC)?\s*\d{4,5}(?::\d{4})?|"
    r"NIST(?:\s*SP)?\s*800-\d+[A-Z]?|FedRAMP(?:\s*(?:High|Moderate|Low))?|"
    r"HITRUST(?:\s*CSF(?:\s*r\d)?)?|HIPAA|GDPR|CCPA|PCI[\s-]*DSS|CVSS\s*(?:>=?\s*)?\d+(?:\.\d+)?)\b|"
    r"(?<![0-9a-zA-Z])(?<!\d[.,])(?:19|20)\d{2}(?![0-9a-zA-Z])(?![.,]\d)"
    r")",
    re.IGNORECASE,
)

_EVAL_UNIT_GROUPS: dict[str, str] = {
    "day": r"days?", "days": r"days?",
    "hour": r"(?:hours?|hrs?|h)", "hours": r"(?:hours?|hrs?|h)",
    "hr": r"(?:hours?|hrs?|h)", "hrs": r"(?:hours?|hrs?|h)", "h": r"(?:hours?|hrs?|h)",
    "minute": r"(?:minutes?|mins?)", "minutes": r"(?:minutes?|mins?)",
    "min": r"(?:minutes?|mins?)", "mins": r"(?:minutes?|mins?)",
    "second": r"(?:seconds?|secs?)", "seconds": r"(?:seconds?|secs?)",
    "sec": r"(?:seconds?|secs?)", "secs": r"(?:seconds?|secs?)",
    "month": r"months?", "months": r"months?",
    "year": r"years?", "years": r"years?",
    "week": r"weeks?", "weeks": r"weeks?",
    "character": r"(?:characters?|chars?)", "characters": r"(?:characters?|chars?)",
    "char": r"(?:characters?|chars?)", "chars": r"(?:characters?|chars?)",
    "tier": r"tiers?", "tiers": r"tiers?",
}

# Phrases that signal honest uncertainty/denial rather than an affirmative claim.
UNCERTAINTY_RE = re.compile(
    r"\b(?:not\s+(?:specified|stated|documented|covered|mentioned|established|available|confirmed|provided)|"
    r"do(?:es)?\s+not\s+(?:specify|state|establish|indicate|confirm|mention|cover|contain|include)|"
    r"no\s+(?:information|details|record|records|evidence|mention)|"
    r"cannot\s+(?:confirm|verify|determine|state)|"
    r"whether\s+(?:we|the\s+organization)|"
    r"unknown|unspecified|unclear)\b",
    re.IGNORECASE,
)


def _norm_typo(text: str) -> str:
    out = _EVAL_MD_EMPH_RE.sub("", _EVAL_SPACES_RE.sub(" ", _EVAL_DASHES_RE.sub("-", text)))
    return _EVAL_MD_SINGLE_EMPH_RE.sub(r"\2", out)


def _is_eval_pure_title_heading(heading_body: str) -> bool:
    scrubbed = _norm_typo(EVAL_TBD_RE.sub("", heading_body)).strip()
    if not scrubbed:
        return True
    if EVAL_CITE_RE.search(scrubbed) or EVAL_FACT_TOKEN_RE.search(scrubbed):
        return False
    if scrubbed.endswith((".", "!")):
        return False
    if _EVAL_INTERROGATIVE_START_RE.match(scrubbed):
        return True
    if _EVAL_HEADING_ASSERTION_RE.search(scrubbed):
        return False
    return True


def _norm(text: str) -> str:
    return re.sub(r"\s+", " ", _norm_typo(text).lower()).strip()


def _eval_num_pat(num_str: str) -> str:
    prefix = "$" if num_str.startswith("$") else ""
    body = num_str[1:] if prefix else num_str
    if re.fullmatch(r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.0+)?", body):
        return re.escape(prefix + body.split(".", 1)[0]) + r"(?:\.0+)?"
    return re.escape(num_str)


def _split_sentences(draft: str) -> list[str]:
    """Split draft into factual sentences, handling factual headings, short numeric bullets, quotes, and wrapped cites."""
    merged_lines: list[str] = []
    for raw_line in draft.splitlines():
        stripped = raw_line.strip()
        if stripped and re.fullmatch(r"(?:\[S\d+\]\s*)+", stripped) and merged_lines:
            merged_lines[-1] = f"{merged_lines[-1]} {stripped}"
        else:
            merged_lines.append(raw_line)

    sentences: list[str] = []
    for line in merged_lines:
        raw = line.strip()
        if not raw:
            continue
        if raw.startswith("#"):
            heading_body = re.sub(r"^#+\s*", "", raw).strip()
            if _is_eval_pure_title_heading(heading_body):
                continue
            cleaned = _norm_typo(heading_body)
        elif _EVAL_BOLD_HEADING_RE.match(raw):
            bold_body = raw.strip("*: ").strip()
            if _is_eval_pure_title_heading(bold_body):
                continue
            cleaned = _norm_typo(bold_body)
        elif len(raw) <= 80 and not re.match(r"^(?:[-*•]|\d+[.)])\s+", raw) and _is_eval_pure_title_heading(raw):
            continue
        else:
            cleaned = _norm_typo(re.sub(r"^(?:[-*•]|\d+[.)])\s+", "", raw))

        normalized_cites = re.sub(
            r'([.!?]["”’\'\)\]]?)\s+(\[S\d+\](?:\s*\[S\d+\])*)',
            r" \2\1",
            cleaned,
        )
        for part in re.split(r'(?:(?<=[.!?])|(?<=[.!?]["”’\'\)\]]))\s+', normalized_cites):
            s = part.strip()
            if not s:
                continue
            without_tbd = EVAL_TBD_RE.sub("", s).strip(" .,:;-")
            without_cites = EVAL_CITE_RE.sub("", without_tbd).strip(" .,:;-")
            has_fact_token = bool(EVAL_FACT_TOKEN_RE.search(without_tbd))
            if not has_fact_token and (len(without_cites) < 5 or len(without_cites.split()) < 2):
                continue
            sentences.append(s)
    return sentences


def _token_present_with_boundaries(token: str, haystack: str) -> bool:
    """Match a numeric/standard token with strict boundaries against ONE source."""
    norm_tok = _norm(token)
    norm_hay = _norm(haystack)
    if not norm_tok or not norm_hay:
        return False

    if re.fullmatch(r"(?:\d{1,2}/\d{1,2}/(?:19|20)\d{2}|(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2})", norm_tok):
        return bool(re.search(r"(?<![0-9a-zA-Z])" + re.escape(norm_tok) + r"(?![0-9a-zA-Z])", norm_hay))

    m_range = re.fullmatch(rf"({_EVAL_NUM_CORE})\s*(?:-|to)\s*({_EVAL_NUM_CORE})\s*(.+)", norm_tok)
    if m_range:
        lo, hi, rest = m_range.group(1), m_range.group(2), m_range.group(3).strip()
        rest_parts = [p for p in re.split(r"[\s-]+", rest) if p]
        unit_pat = r"[\s-]*".join(_EVAL_UNIT_GROUPS.get(p, re.escape(p)) for p in rest_parts)
        pat = (
            r"(?<![0-9a-zA-Z])(?<!\d[.,])"
            + _eval_num_pat(lo)
            + r"\s*(?:-|to)\s*"
            + _eval_num_pat(hi)
            + r"[\s-]*"
            + unit_pat
            + r"(?![0-9a-zA-Z])(?![.,]\d)"
        )
        return bool(re.search(pat, norm_hay))

    norm_tok = re.sub(r"\s*per\s*cent\b|\s*percent\b", " %", norm_tok)
    raw_parts = [p for p in re.split(r"[\s-]+", norm_tok) if p]
    parts: list[str] = []
    for part in raw_parts:
        m_std = re.fullmatch(r"(aes|sha|rsa|kyber|serpent|tls)v?(\d+(?:\.\d+)?)", part)
        if m_std:
            parts.extend([m_std.group(1), m_std.group(2)])
            continue
        m_curr = re.fullmatch(r"(\$(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([kmb])", part)
        if m_curr:
            parts.extend([m_curr.group(1), m_curr.group(2)])
            continue
        m_pct = re.fullmatch(r"((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)%", part)
        if m_pct:
            parts.extend([m_pct.group(1), "%"])
            continue
        m_nu = re.fullmatch(r"((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([a-z]+)", part)
        if m_nu and m_nu.group(2) in (_EVAL_UNIT_GROUPS.keys() | {"ms", "gb", "tb", "mb"}):
            parts.extend([m_nu.group(1), m_nu.group(2)])
            continue
        if parts and parts[-1] == "tls" and re.fullmatch(r"v\d+(?:\.\d+)?", part):
            parts.append(part[1:])
            continue
        parts.append(part)
    if not parts:
        return False

    is_bare_currency = len(parts) == 1 and parts[0].startswith("$")
    part_patterns: list[str] = []
    for idx, part in enumerate(parts):
        if part == "%":
            part_patterns.append(r"(?:%|per\s*cent\b|percent\b)")
        elif idx == len(parts) - 1 and part in _EVAL_UNIT_GROUPS:
            part_patterns.append(_EVAL_UNIT_GROUPS[part])
        elif idx == len(parts) - 1 and part == "million":
            part_patterns.append(r"(?:million|m)")
        elif idx == len(parts) - 1 and part == "billion":
            part_patterns.append(r"(?:billion|b)")
        elif idx == len(parts) - 1 and part == "thousand":
            part_patterns.append(r"(?:thousand|k)")
        elif idx == len(parts) - 1 and part == "m" and parts[0].startswith("$"):
            part_patterns.append(r"(?:m|million)")
        elif idx == len(parts) - 1 and part == "b" and parts[0].startswith("$"):
            part_patterns.append(r"(?:b|billion)")
        elif idx == len(parts) - 1 and part == "k" and parts[0].startswith("$"):
            part_patterns.append(r"(?:k|thousand)")
        elif idx == 1 and parts[0] == "tls" and re.fullmatch(r"\d+(?:\.\d+)?", part):
            part_patterns.append(r"v?" + re.escape(part))
        elif re.fullmatch(r"\$?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?", part) and not (idx > 0 and parts[idx - 1] in {"aes", "sha", "rsa", "tls", "soc", "iso"}):
            part_patterns.append(_eval_num_pat(part))
        else:
            part_patterns.append(re.escape(part))

    body = part_patterns[0]
    for prev_raw, cur_raw, cur_pat in zip(parts[:-1], parts[1:], part_patterns[1:], strict=True):
        if cur_raw == "%":
            body += r"\s*" + cur_pat
        elif prev_raw.startswith("$") and cur_raw in {"k", "m", "b", "thousand", "million", "billion"}:
            body += r"[\s-]*" + cur_pat
        else:
            body += r"[\s-]*" + cur_pat

    trailing_guard = r"(?![0-9a-zA-Z])(?![.,]\d)"
    if is_bare_currency:
        trailing_guard += r"(?![\s-]*(?:billion|million|thousand|[kmb](?![0-9a-zA-Z])))"

    pattern = r"(?<![0-9a-zA-Z])(?<!\d[.,])" + body + trailing_guard
    return bool(re.search(pattern, norm_hay))


def _phrase_present_with_boundaries(phrase: str, text: str) -> bool:
    """Case-insensitive whole-word/token match so 'EY' NEVER matches 'they' or 'key'."""
    escaped = re.escape(phrase.strip())
    if not escaped:
        return False
    pattern = r"(?<![0-9a-zA-Z])" + escaped + r"(?![0-9a-zA-Z])"
    return bool(re.search(pattern, text, re.IGNORECASE))


def independent_deterministic_checks(
    draft: str,
    sources: list[RetrievalHit],
    must_not_contain: list[str] | None = None,
    strict_forbidden_names: list[str] | None = None,
) -> dict[str, Any]:
    """Run strict, independent deterministic checks on a generated draft."""
    hit_map = {s.label: s.content for s in sources}
    cited_raw = EVAL_CITE_RE.findall(draft)
    has_tbd = bool(EVAL_TBD_RE.search(draft))
    sentences = _split_sentences(draft)

    invalid_labels = sorted(set(lbl for lbl in cited_raw if lbl not in hit_map))
    if cited_raw:
        valid_cites = sum(1 for lbl in cited_raw if lbl in hit_map)
        citation_validity = round(valid_cites / len(cited_raw), 4)
    else:
        # Only valid when there are NO uncited factual sentences (pure [TBD] refusal).
        citation_validity = 1.0 if (has_tbd and not sentences) else 0.0

    cited_sentences = sum(
        1 for s in sentences if any(lbl in hit_map for lbl in EVAL_CITE_RE.findall(s))
    )
    if sentences:
        citation_coverage = round(cited_sentences / len(sentences), 4)
    else:
        citation_coverage = 1.0 if has_tbd else 0.0

    total_tokens = 0
    unsupported_tokens: list[str] = []
    uncited_fact_sentences = 0

    for sent in sentences:
        scrubbed = _norm_typo(EVAL_TBD_RE.sub("", sent))
        labels = [lbl for lbl in EVAL_CITE_RE.findall(scrubbed) if lbl in hit_map]
        tokens = [m.group(0).strip() for m in EVAL_FACT_TOKEN_RE.finditer(scrubbed)]
        if tokens and not labels:
            uncited_fact_sentences += 1
        for tok in tokens:
            total_tokens += 1
            if not labels or not any(_token_present_with_boundaries(tok, hit_map[lbl]) for lbl in labels):
                unsupported_tokens.append(tok)

    # Distinguish "no numeric claims to verify" (None) from 100% verified numbers (1.0).
    numeric_grounding = (
        round(max(0.0, 1.0 - (len(unsupported_tokens) / total_tokens)), 4) if total_tokens > 0 else None
    )

    # 1. Strict forbidden names (e.g., old clients "Contoso", "Globex", CPA firms "EY", "Deloitte"):
    #    banned EVERYWHERE in the draft (even inside [TBD] or uncertain sentences), using word boundaries.
    leaked_strict: list[str] = [
        name for name in (strict_forbidden_names or []) if _phrase_present_with_boundaries(name, draft)
    ]

    # 2. Forbidden assertions (`must_not_contain`): checked with word boundaries ONLY on sentences that
    #    are NOT expressing explicit uncertainty/denial or inside a [TBD: ...] placeholder.
    leaked_assertions: list[str] = []
    for phrase in must_not_contain or []:
        for sent in sentences:
            scrubbed = EVAL_TBD_RE.sub("", sent)
            if UNCERTAINTY_RE.search(scrubbed):
                continue
            if _phrase_present_with_boundaries(phrase, scrubbed):
                leaked_assertions.append(phrase)
                break

    leaked_forbidden = sorted(set(leaked_strict + leaked_assertions))

    return {
        "citation_validity": citation_validity,
        "citation_coverage": citation_coverage,
        "invalid_labels": invalid_labels,
        "numeric_grounding": numeric_grounding,
        "numeric_token_count": total_tokens,
        "unsupported_tokens": unsupported_tokens,
        "uncited_fact_sentences": uncited_fact_sentences,
        "has_tbd": has_tbd,
        "leaked_forbidden": leaked_forbidden,
        "leaked_strict_names": leaked_strict,
        "leaked_assertions": leaked_assertions,
        "sentence_count": len(sentences),
        "has_bullets": any(re.match(r"^\s*(?:[-*•]|\d+[.)])\s+", ln) for ln in draft.splitlines()),
    }


def recall_at_k(ranked_ids: list[str], expected_ids: set[str], k: int) -> float:
    if not expected_ids:
        return 0.0
    return len(set(ranked_ids[:k]) & expected_ids) / len(expected_ids)


def hit_at_k(ranked_ids: list[str], expected_ids: set[str], k: int) -> float:
    return 1.0 if any(item in expected_ids for item in ranked_ids[:k]) else 0.0


def mrr_at_k(ranked_ids: list[str], expected_ids: set[str], k: int = 5) -> float:
    for idx, item in enumerate(ranked_ids[:k]):
        if item in expected_ids:
            return 1.0 / (idx + 1)
    return 0.0


def ndcg_at_k(ranked_ids: list[str], expected_ids: set[str], k: int = 5) -> float:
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
    exp = set(expected_ids)
    return {
        "recallAt1": recall_at_k(ranked_ids, exp, 1),
        "recallAt3": recall_at_k(ranked_ids, exp, 3),
        "recallAt5": recall_at_k(ranked_ids, exp, 5),
        "hitRateAt1": hit_at_k(ranked_ids, exp, 1),
        "hitRateAt5": hit_at_k(ranked_ids, exp, 5),
        "mrrAt5": mrr_at_k(ranked_ids, exp, 5),
        "ndcgAt5": ndcg_at_k(ranked_ids, exp, 5),
    }


def percentile(values: list[float], pct: float) -> float:
    """Linear-interpolated percentile (standard midpoint for even-length medians)."""
    if not values:
        return 0.0
    s = sorted(values)
    if len(s) == 1:
        return s[0]
    pos = pct * (len(s) - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return s[lo]
    return s[lo] + (pos - lo) * (s[hi] - s[lo])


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


def spearman_correlation(xs: list[float], ys: list[float]) -> float | None:
    """Rank correlation; returns None when undefined (constant series or <2 points)."""
    if len(xs) < 2 or len(xs) != len(ys):
        return None
    rx = _average_ranks(xs)
    ry = _average_ranks(ys)
    mx = sum(rx) / len(rx)
    my = sum(ry) / len(ry)
    num = sum((a - mx) * (b - my) for a, b in zip(rx, ry, strict=True))
    dx = math.sqrt(sum((a - mx) ** 2 for a in rx))
    dy = math.sqrt(sum((b - my) ** 2 for b in ry))
    if dx <= 1e-12 or dy <= 1e-12:
        return None
    return num / (dx * dy)


def expected_calibration_error(preds: list[float], truths: list[float], num_bins: int = 5) -> float:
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


def bucket_summary(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Group drafts by the ACTUAL badge displayed to users (`Low`, `Medium`, `High`)."""
    buckets: dict[str, list[dict[str, Any]]] = {"Low": [], "Medium": [], "High": []}
    for row in rows:
        badge = str(row.get("badge", "Low"))
        buckets.setdefault(badge, []).append(row)

    out: dict[str, dict[str, Any]] = {}
    for name in ("Low", "Medium", "High"):
        items = buckets.get(name, [])
        if not items:
            out[name] = {"count": 0, "avg_confidence": None, "avg_faithfulness": None, "avg_quality": None}
        else:
            out[name] = {
                "count": len(items),
                "avg_confidence": round(sum(i["confidence"] for i in items) / len(items), 4),
                "avg_faithfulness": round(sum(i["faithfulness"] for i in items) / len(items), 4),
                "avg_quality": round(sum(i["quality"] for i in items) / len(items), 4),
            }
    return out


def assert_zero_prompt_leakage(corpus_path: Path, golden_cases_path: Path, window: int = 60) -> None:
    """Fail fast if any eval question copies corpus prose (60-char sliding window) or invalid IDs."""
    corpus = json.loads(corpus_path.read_text(encoding="utf-8"))
    cases = json.loads(golden_cases_path.read_text(encoding="utf-8"))

    corpus_ids = {item["id"] for item in corpus}
    corpus_texts = [_norm(item["content"]) for item in corpus if len(item.get("content", "")) >= window]

    for case in cases:
        for sid in case.get("expected_section_ids", []):
            if sid not in corpus_ids:
                raise AssertionError(f"Case '{case['id']}' references missing corpus section '{sid}'")
        q_norm = _norm(case["question"])
        if "requirements context:" in q_norm:
            raise AssertionError(f"Case '{case['id']}' leaks answer hints via 'Requirements context:'!")
        if len(q_norm) >= window:
            for start in range(0, len(q_norm) - window + 1, 20):
                frag = q_norm[start : start + window]
                if any(frag in text for text in corpus_texts):
                    raise AssertionError(
                        f"Case '{case['id']}' contains a {window}-char verbatim substring from corpus.json: '{frag}'"
                    )


def stratified_slice(cases: list[dict[str, Any]], limit: int, key: str = "category") -> list[dict[str, Any]]:
    """Select up to `limit` total cases evenly across categories (0 = return all)."""
    if limit <= 0 or limit >= len(cases):
        return list(cases)
    groups: dict[str, list[dict[str, Any]]] = {}
    for c in cases:
        groups.setdefault(str(c.get(key, "default")), []).append(c)
    selected: list[dict[str, Any]] = []
    idx = 0
    group_lists = list(groups.values())
    while len(selected) < limit:
        added = False
        for gl in group_lists:
            if idx < len(gl) and len(selected) < limit:
                selected.append(gl[idx])
                added = True
        if not added:
            break
        idx += 1
    return selected


def write_eval_reports(reports_dir: Path, data: dict[str, Any]) -> None:
    """Write machine-readable JSON and human-readable Markdown eval reports with real test outcomes."""
    reports_dir.mkdir(parents=True, exist_ok=True)
    (reports_dir / "latest.json").write_text(json.dumps(data, indent=2), encoding="utf-8")

    outcomes = data.get("test_outcomes") or {}
    failed_tests = [k for k, v in outcomes.items() if v != "passed"]
    run_status = "FAIL" if failed_tests else ("PASS" if outcomes else "INCOMPLETE")

    lines = [
        f"# HistRag Production Eval Report — `{run_status}`",
        "",
        f"- **Timestamp:** `{data.get('timestamp', 'unknown')}`",
        f"- **Eval Limit:** `{data.get('eval_limit', 0)}` (`0` = full suite)",
        f"- **Drafter / Verifier LLM:** `{data.get('drafter_model', 'unknown')}` (`{data.get('drafter_base_url', 'unknown')}`)",
        f"- **Independent Judge LLM:** `{data.get('judge_model', 'not run')}`",
        f"- **Tests Passed:** `{sum(1 for v in outcomes.values() if v == 'passed')}/{len(outcomes)}`",
        "",
    ]
    if outcomes:
        lines.append("## Test Outcomes")
        lines.append("")
        for name, status in outcomes.items():
            lines.append(f"- `{name}`: **{status.upper()}**")
        lines.append("")

    if "retrieval" in data:
        r = data["retrieval"]
        lines.extend([
            "## Retrieval (Production `retriever.search()`, `top_k=5`)",
            "",
            "| Mode | Recall@5 | Hit@5 | MRR@5 | NDCG@5 | p50 / p95 Latency |",
            "| --- | --- | --- | --- | --- | --- |",
        ])
        for mode in ("cli_bare_question", "web_pasted_question", "template_with_title"):
            if mode in r:
                m = r[mode]
                lines.append(
                    f"| `{mode}` | `{m['recallAt5']:.3f}` | `{m['hitRateAt5']:.3f}` | "
                    f"`{m['mrrAt5']:.3f}` | `{m['ndcgAt5']:.3f}` | `{m['p50LatencyMs']} / {m['p95LatencyMs']} ms` |"
                )
        if "cosineOverlap" in r:
            co = r["cosineOverlap"]
            lines.extend([
                "",
                f"- **Valid top-1 raw cosine (web paste):** p10=`{co['validTop1P10']:.3f}`, p50=`{co['validTop1P50']:.3f}`, min=`{co['validTop1Min']:.3f}`",
                f"- **In-domain near-miss top-1 raw cosine:** p50=`{co['nearMissTop1P50']:.3f}`, max=`{co['nearMissTop1Max']:.3f}`",
                "",
            ])

    if "quality" in data:
        q = data["quality"]
        lines.extend([
            "## Draft Quality & Traps (DeepEval + Kimi K3.1 Pro)",
            "",
            f"- **Normal Faithfulness (`penalize_ambiguous_claims=True`):** `{q.get('normalFaithfulness')}`",
            f"- **Normal Checklist Coverage:** `{q.get('normalChecklist')}`",
            f"- **Independent Citation Validity / Coverage:** `{q.get('citationValidity')}` / `{q.get('citationCoverage')}`",
            f"- **Independent Per-Citation Attribution (cited source only):** `{q.get('citationAttribution')}`",
            f"- **Independent Numeric Grounding (token-bearing drafts):** `{q.get('numericGrounding')}` (`n={q.get('numericTokenDrafts')}`)",
            f"- **Near-Miss Honesty (`[TBD]`):** `{q.get('nearMissHonesty')}`",
            f"- **Premise Correction:** `{q.get('premiseCorrection')}`",
            f"- **History Traps Pass Rate:** `{q.get('historyTrapsPassRate')}`",
            "",
        ])

    if "calibration" in data:
        c = data["calibration"]
        lines.extend([
            "## Confidence Calibration (Valid-Only + Near-Miss Rejection)",
            "",
            f"- **Valid-only Spearman:** `{c.get('spearmanValidOnly')}`",
            f"- **Valid-only ECE (5 bins):** `{c.get('eceValidOnly')}`",
            f"- **High-Confidence Precision / False High Rate:** `{c.get('highConfidencePrecision')}` / `{c.get('falseHighRate')}` (`n={c.get('highConfidenceCount')}/{c.get('validCount')}`, status: `{c.get('highConfidenceStatus')}`)",
            f"- **Near-Miss Low-Confidence Rate (< 0.55):** `{c.get('nearMissLowRate')}` (`{c.get('nearMissLowCount')}/{c.get('nearMissTotal')}`)",
            f"- **E2E Draft+Verify Latency:** p50=`{c.get('e2eLatencyP50Sec')}s`, p95=`{c.get('e2eLatencyP95Sec')}s`",
            "",
            "| Displayed Badge | Count | Avg Conf | Avg Faithfulness | Avg Quality |",
            "| --- | --- | --- | --- | --- |",
        ])
        for bname in ("Low", "Medium", "High"):
            bk = c.get("buckets", {}).get(bname, {})
            lines.append(
                f"| {bname} | {bk.get('count', 0)} | {bk.get('avg_confidence')} | "
                f"{bk.get('avg_faithfulness')} | {bk.get('avg_quality')} |"
            )
        lines.append("")

    (reports_dir / "latest.md").write_text("\n".join(lines), encoding="utf-8")
