"""Honest, explainable confidence scoring: `0.30*R + 0.30*G + 0.40*V` + safety caps.

Design rules:
- `R` uses **raw (unnormalized)** cosine similarity against fixed bounds — never min-max
  normalized against the current batch, so unrelated queries stay honestly low.
- `G` runs deterministic Python checks: citation coverage, hallucinated `[S#]` IDs, and
  per-source boundary checks on numbers, ranges, dates, currency, percentages, timeframes, and standards.
- `V` grades claims verified by a *separate* LLM judge pass (`supported=1.0, partial=0.5, unsupported=0.0`),
  requiring 1-to-1 sentence coverage, negation agreement, evidence grounding, and strict citation validity.
- Hard safety caps prevent a high average from hiding a critical flaw (uncited sentences,
  unverified sentences, prior-client leakage, wrong numbers, or unsupported/partial claims).
"""

from __future__ import annotations

import re

from backend.config import Settings
from backend.core.privacy import find_leaked_client_identifiers
from backend.core.types import ClaimVerification, ConfidenceBadge, ConfidenceBreakdown, RetrievalHit

CITATION_RE = re.compile(r"\[(S\d+)\]")
TBD_RE = re.compile(r"\[TBD\b[^\]]*\]", re.IGNORECASE)

_UNICODE_DASHES_RE = re.compile(r"[\u2010\u2011\u2012\u2013\u2014\u2212]")
_UNICODE_SPACES_RE = re.compile(r"[\u00a0\u202f\u2009]")
_MD_EMPHASIS_RE = re.compile(r"(\*\*|__|`)")
_MD_SINGLE_EMPHASIS_RE = re.compile(r"(?<!\w)([*_])([^*_\n]+?)\1(?!\w)")

# Full numbers including multi-group thousands separators (`1,000,000`, `99.95`, `72`, `2.0`).
_NUM_CORE = r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?"
_UNIT_ALT = (
    r"(?:days?|hours?|hrs?|h|minutes?|mins?|seconds?|secs?|months?|years?|weeks?|"
    r"characters?|chars?|tiers?|ms|gb|tb|mb)\b"
)

# Catch concrete dates, numeric ranges, currency, percentages (symbol or spelled-out), durations, standards, and years.
NUMBER_OR_STD_RE = re.compile(
    r"(?:"
    # Full calendar dates: MM/DD/YYYY, YYYY-MM-DD, YYYY/MM/DD
    r"(?<![0-9a-zA-Z])(?:\d{1,2}/\d{1,2}/(?:19|20)\d{2}|(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2})(?![0-9a-zA-Z])|"
    # Numeric ranges with units: `2-72 hours`, `2 to 72 hours`
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_NUM_CORE}\s*(?:-|to)\s*{_NUM_CORE}"
    rf"(?:[\s-]+(?:business|calendar|working)[\s-]+|[\s-]*){_UNIT_ALT}|"
    # Currency with optional spaced or hyphenated magnitude (`$1,000,000`, `$2 million`, `$2-million`, `$2M`)
    rf"\${_NUM_CORE}(?:[\s-]*(?:billion|million|thousand|[KMB](?![0-9a-zA-Z])))?|"
    # Percentages (`95%`, `95 %`, `95 percent`, `95 per cent`)
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_NUM_CORE}\s*(?:%|per\s*cent\b|percent\b)|"
    # Single durations & counts (`72 hours`, `2h`, `2-hour`, `2 business hours`, `72hours`)
    rf"(?<![0-9a-zA-Z])(?<!\d[.,]){_NUM_CORE}"
    rf"(?:[\s-]+(?:business|calendar|working)[\s-]+|[\s-]*){_UNIT_ALT}|"
    # Security & compliance standards (`AES-256`, `AES256`, `AES 128`, `TLS 1.3`, `TLSv1.2`)
    r"\b(?:AES[\s-]*\d+(?:[\s-]*GCM)?|TLS[\s-]*v?\d+(?:\.\d+)?|SHA[\s-]*\d+|RSA[\s-]*\d+|"
    r"Kyber[\s-]*\d+|Serpent[\s-]*\d+|"
    r"SOC\s*2(?:\s*Type\s*(?:I{1,2}|[12]))?|ISO(?:/IEC)?\s*\d{4,5}(?::\d{4})?|"
    r"NIST(?:\s*SP)?(?:\s*800-\d+[A-Z]?)?|FedRAMP(?:\s*(?:High|Moderate|Low))?|"
    r"HITRUST(?:\s*CSF(?:\s*r\d)?)?|HIPAA|GDPR|CCPA|PCI[\s-]*DSS|CVSS\s*(?:>=?\s*)?\d+(?:\.\d+)?)\b|"
    # Standalone calendar years
    r"(?<![0-9a-zA-Z])(?<!\d[.,])(?:19|20)\d{2}(?![0-9a-zA-Z])(?![.,]\d)"
    r")",
    re.IGNORECASE,
)

# Unit equivalence groups so e.g. "72-hour", "72 hours", "72hours", and "72h" align without ever matching "2h".
_UNIT_GROUPS: dict[str, str] = {
    "day": r"days?",
    "days": r"days?",
    "hour": r"(?:hours?|hrs?|h)",
    "hours": r"(?:hours?|hrs?|h)",
    "hr": r"(?:hours?|hrs?|h)",
    "hrs": r"(?:hours?|hrs?|h)",
    "h": r"(?:hours?|hrs?|h)",
    "minute": r"(?:minutes?|mins?)",
    "minutes": r"(?:minutes?|mins?)",
    "min": r"(?:minutes?|mins?)",
    "mins": r"(?:minutes?|mins?)",
    "second": r"(?:seconds?|secs?)",
    "seconds": r"(?:seconds?|secs?)",
    "sec": r"(?:seconds?|secs?)",
    "secs": r"(?:seconds?|secs?)",
    "month": r"months?",
    "months": r"months?",
    "year": r"years?",
    "years": r"years?",
    "week": r"weeks?",
    "weeks": r"weeks?",
    "character": r"(?:characters?|chars?)",
    "characters": r"(?:characters?|chars?)",
    "char": r"(?:characters?|chars?)",
    "chars": r"(?:characters?|chars?)",
    "tier": r"tiers?",
    "tiers": r"tiers?",
}

# Negation tokens are NEVER stopwords so `"We do not keep backups"` never matches `"We keep backups"`.
_NEGATION_WORDS = frozenset(
    {"not", "no", "never", "none", "neither", "nor", "cannot", "cant", "dont", "doesnt", "didnt", "wont", "without"}
)
# Inclusive policy/legal phrases that contain "not" without negating the sentence's assertion.
_NON_NEGATING_IDIOMS_RE = re.compile(
    r"\b(?:(?:including\s*,?\s*)?(?:but\s+)?not\s+limited\s+to|not\s+only|whether\s+or\s+not)\b",
    re.IGNORECASE,
)

_STOPWORDS = frozenset(
    {
        "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have",
        "has", "had", "but", "all", "our", "your", "their", "its", "into", "onto",
        "upon", "over", "under", "about", "above", "below", "between", "through", "during",
        "within", "using", "used", "uses", "use", "only", "also", "must", "will",
        "can", "may", "shall", "should", "would", "could", "been", "being", "does", "did",
        "each", "every", "any", "some", "such", "than", "then", "when", "where", "which",
        "while", "who", "whom", "whose", "more", "most", "other", "both", "very", "just",
    }
)

# Standalone bold title lines (`**Data Encryption**`, `**Access Controls:**`) without sentence punctuation.
_BOLD_HEADING_RE = re.compile(r"^\*\*[^*\n]{1,90}\*\*:?$")
# Declarative assertions in headings (`## Data is sold...`, `## We disclose customer data...`) vs noun titles (`## Data Encryption`).
_HEADING_ASSERTION_RE = re.compile(
    r"(?:^(?:we|our|all|no|never|every)\s+\w+|"
    r"\b(?:is|are|was|were|has|have|had|will|shall|must|cannot|never|always|"
    r"guarantees?|ensures?|encrypts?|stores?|keeps?|retains?|sells?|sold|shares?|shared|"
    r"allows?|blocks?|discloses?|transmits?|exposes?|provides?|collects?|processes?)\b)",
    re.IGNORECASE,
)
_INTERROGATIVE_START_RE = re.compile(r"^(?:how|what|why|when|where|who|which)\b", re.IGNORECASE)


def _normalize_typography(text: str) -> str:
    """Normalize Unicode hyphens/dashes, non-breaking spaces, and Markdown bold/italic/code emphasis."""
    out = _UNICODE_DASHES_RE.sub("-", text)
    out = _UNICODE_SPACES_RE.sub(" ", out)
    out = _MD_EMPHASIS_RE.sub("", out)
    return _MD_SINGLE_EMPHASIS_RE.sub(r"\2", out)


def _norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", _normalize_typography(text).lower()).strip()


def _num_pattern(num_str: str) -> str:
    """Build a regex matching `num_str` and equivalent `.0` decimal forms (`2` <-> `2.0`, `$2` <-> `$2.00`)."""
    prefix = "$" if num_str.startswith("$") else ""
    body = num_str[1:] if prefix else num_str
    if re.fullmatch(r"(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.0+)?", body):
        int_part = body.split(".", 1)[0]
        return re.escape(prefix + int_part) + r"(?:\.0+)?"
    return re.escape(num_str)


def _split_token_parts(norm_tok: str) -> list[str]:
    """Split a normalized token into semantic parts, handling ranges, glued standards (`AES256`, `TLSv1.2`), and units (`72hours`, `2h`, `95 percent`)."""
    # Normalize `per cent` / `percent` to `%` so `95 percent` matches `95%` symmetrically.
    norm_tok = re.sub(r"\s*per\s*cent\b|\s*percent\b", " %", norm_tok)
    # Keep ranges explicit (`2-72 hours` -> `2`, `to`, `72`, `hours`).
    norm_tok = re.sub(r"(\d)\s*-\s*(\d)", r"\1 - \2", norm_tok)
    raw_parts = [p for p in re.split(r"[\s-]+", norm_tok) if p]
    parts: list[str] = []
    for part in raw_parts:
        # Preserve calendar dates intact (`01/15/2025`, `2025/01/15`).
        if "/" in part and re.search(r"\d/\d", part):
            parts.append(part)
            continue
        # Separate glued standards (`aes256` -> `aes`, `256`; `tlsv1.2` -> `tls`, `1.2`; `sha256` -> `sha`, `256`).
        m_std = re.fullmatch(r"(aes|sha|rsa|kyber|serpent|tls)v?(\d+(?:\.\d+)?)", part)
        if m_std:
            parts.extend([m_std.group(1), m_std.group(2)])
            continue
        # Keep currency prefix attached to its number (e.g. "$1,000,000" or "$2m" -> "$2", "m").
        m_curr = re.fullmatch(r"(\$(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([kmb])", part)
        if m_curr:
            parts.extend([m_curr.group(1), m_curr.group(2)])
            continue
        # Separate percentage sign glued to number (`95%` -> `95`, `%`).
        m_pct = re.fullmatch(r"((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)%", part)
        if m_pct:
            parts.extend([m_pct.group(1), "%"])
            continue
        # Separate glued numeric value + unit (`72hours` -> `72`, `hours`; `2h` -> `2`, `h`).
        m_num_unit = re.fullmatch(r"((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)([a-z]+)", part)
        if m_num_unit and m_num_unit.group(2) in (_UNIT_GROUPS.keys() | {"ms", "gb", "tb", "mb"}):
            parts.extend([m_num_unit.group(1), m_num_unit.group(2)])
            continue
        # Separate TLS/version prefix (`v1.2` -> `1.2` when preceded by `tls`).
        if parts and parts[-1] == "tls" and re.fullmatch(r"v\d+(?:\.\d+)?", part):
            parts.append(part[1:])
            continue
        parts.append(part)
    return parts


def _token_present_with_boundaries(token: str, haystack: str) -> bool:
    """Match a numeric/standard token with strict boundaries against ONE source (never concatenated sources)."""
    norm_tok = _norm_ws(token)
    norm_hay = _norm_ws(haystack)
    if not norm_tok or not norm_hay:
        return False

    # Full ISO dates (`2025-01-15`) or slash dates (`01/15/2025`) must match verbatim with strict boundaries.
    if re.fullmatch(r"(?:\d{1,2}/\d{1,2}/(?:19|20)\d{2}|(?:19|20)\d{2}[-/]\d{1,2}[-/]\d{1,2})", norm_tok):
        pat = r"(?<![0-9a-zA-Z])" + re.escape(norm_tok) + r"(?![0-9a-zA-Z])"
        return bool(re.search(pat, norm_hay))

    # Range tokens (`2-72 hours` / `2 to 72 hours`) must match BOTH bounds in the source.
    m_range = re.fullmatch(
        rf"({_NUM_CORE})\s*(?:-|to)\s*({_NUM_CORE})\s*(.+)",
        norm_tok,
    )
    if m_range:
        lo, hi, rest = m_range.group(1), m_range.group(2), m_range.group(3).strip()
        rest_parts = _split_token_parts(rest)
        unit_pat = r"[\s-]*".join(_UNIT_GROUPS.get(p, re.escape(p)) for p in rest_parts)
        pat = (
            r"(?<![0-9a-zA-Z])(?<!\d[.,])"
            + _num_pattern(lo)
            + r"\s*(?:-|to)\s*"
            + _num_pattern(hi)
            + r"[\s-]*"
            + unit_pat
            + r"(?![0-9a-zA-Z])(?![.,]\d)"
        )
        return bool(re.search(pat, norm_hay))

    parts = _split_token_parts(norm_tok)
    if not parts:
        return False

    is_bare_currency = len(parts) == 1 and parts[0].startswith("$")

    part_patterns: list[str] = []
    for idx, part in enumerate(parts):
        if part == "%":
            part_patterns.append(r"(?:%|per\s*cent\b|percent\b)")
        elif idx == len(parts) - 1 and part in _UNIT_GROUPS:
            part_patterns.append(_UNIT_GROUPS[part])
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
            part_patterns.append(_num_pattern(part))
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
        # `$2` must NEVER match `$2 million`, `$2-million`, `$2M`, `$2k`, or `$2B`.
        trailing_guard += r"(?![\s-]*(?:billion|million|thousand|[kmb](?![0-9a-zA-Z])))"

    pattern = r"(?<![0-9a-zA-Z])(?<!\d[.,])" + body + trailing_guard
    return bool(re.search(pattern, norm_hay))


def _is_pure_title_heading(heading_body: str) -> bool:
    """Return True for non-factual structural titles like 'Data Encryption' or 'How Keys Are Managed'."""
    scrubbed = _normalize_typography(TBD_RE.sub("", heading_body)).strip()
    if not scrubbed:
        return True
    if CITATION_RE.search(scrubbed) or NUMBER_OR_STD_RE.search(scrubbed):
        return False
    if scrubbed.endswith((".", "!")):
        return False
    if _INTERROGATIVE_START_RE.match(scrubbed):
        return True
    if _HEADING_ASSERTION_RE.search(scrubbed):
        return False
    return True


def _split_factual_sentences(draft: str) -> list[str]:
    """Split draft into non-empty factual statements, preserving factual headings, numeric bullets, quotes, and wrapped cites."""
    # Reattach standalone citation lines wrapped onto the next line (`...\n[S1]`) BEFORE stripping emphasis.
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
            if _is_pure_title_heading(heading_body):
                continue
            cleaned = _normalize_typography(heading_body)
        elif _BOLD_HEADING_RE.match(raw):
            bold_body = raw.strip("*: ").strip()
            if _is_pure_title_heading(bold_body):
                continue
            cleaned = _normalize_typography(bold_body)
        elif len(raw) <= 80 and not re.match(r"^(?:[-*•]|\d+[.)])\s+", raw) and _is_pure_title_heading(raw):
            # Skip plain-text standalone section titles like "Password Usage and Rotation Policy".
            continue
        else:
            cleaned = _normalize_typography(re.sub(r"^(?:[-*•]|\d+[.)])\s+", "", raw))

        # Attach trailing citations placed after sentence punctuation or closing quotes (`...AES-256. [S1]`, `..." [S1]`).
        normalized_cites = re.sub(
            r'([.!?]["”’\'\)\]]?)\s+(\[S\d+\](?:\s*\[S\d+\])*)',
            r" \2\1",
            cleaned,
        )
        # Split on sentence boundaries including closing quotes (`." ` or `."`).
        for part in re.split(r'(?:(?<=[.!?])|(?<=[.!?]["”’\'\)\]]))\s+', normalized_cites):
            s = part.strip()
            if not s:
                continue
            without_tbd = TBD_RE.sub("", s).strip(" .,:;-")
            without_cites = CITATION_RE.sub("", without_tbd).strip(" .,:;-")
            has_fact_token = bool(NUMBER_OR_STD_RE.search(without_tbd))
            # Keep short items if they carry a concrete factual token (e.g. `- 95% [S1]`),
            # but skip 1-word lead-in labels like "Scope." or "Rotation.".
            if not has_fact_token and (len(without_cites) < 5 or len(without_cites.split()) < 2):
                continue
            sentences.append(s)
    return sentences


def _find_unsupported_tokens(sentences: list[str], source_map: dict[str, str]) -> list[str]:
    """Check whether concrete numbers, ranges, dates, currency, percentages, and standards exist in at least one cited source."""
    unsupported: list[str] = []
    seen: set[str] = set()

    for sent in sentences:
        # Never flag tokens inside an explicit [TBD: ...] prompt note.
        scrubbed = _normalize_typography(TBD_RE.sub("", sent))
        labels = [lbl for lbl in CITATION_RE.findall(scrubbed) if lbl in source_map]

        for match in NUMBER_OR_STD_RE.finditer(scrubbed):
            token = match.group(0).strip()
            key = _norm_ws(token)
            if key in seen:
                continue
            # Check each cited source SEPARATELY so adjacent sources never concatenate across boundaries.
            if not labels or not any(_token_present_with_boundaries(token, source_map[lbl]) for lbl in labels):
                seen.add(key)
                unsupported.append(token)
    return unsupported


def _parse_claim_labels(raw_label: str) -> tuple[list[str], bool]:
    """Parse strict citation labels like 'S1', '[S1]', '[S1][S2]', 'S1, S2', 'S1 and S2'. Reject 'XS1blah'."""
    text = (raw_label or "").strip()
    if not text:
        return [], False
    normalized = re.sub(r"\]\s*\[", " ", text)
    normalized = re.sub(r"\band\b", " ", normalized, flags=re.IGNORECASE)
    parts = [p.strip().strip("[]") for p in re.split(r"[\s,;/&]+", normalized) if p.strip()]
    if not parts:
        return [], False
    valid = all(bool(re.fullmatch(r"S\d+", p)) for p in parts)
    return (parts if valid else []), valid


def _content_tokens(text: str) -> set[str]:
    """Extract normalized meaningful words (preserving true negation words and numbers, stripping non-negating idioms)."""
    cleaned = _NON_NEGATING_IDIOMS_RE.sub(" ", _normalize_typography(text))
    cleaned = CITATION_RE.sub(" ", TBD_RE.sub(" ", cleaned)).lower()
    cleaned = cleaned.replace("'", "").replace("’", "")
    raw = re.findall(r"[a-z0-9]+", cleaned)
    return {
        t
        for t in raw
        if (t in _NEGATION_WORDS or len(t) >= 3 or t.isdigit()) and t not in _STOPWORDS
    }


def _has_negation(tokens: set[str]) -> bool:
    return bool(tokens & _NEGATION_WORDS)


def _tokens_match(a: str, b: str) -> bool:
    if a == b:
        return True
    if a.isdigit() or b.isdigit() or a in _NEGATION_WORDS or b in _NEGATION_WORDS:
        return False
    # Allow simple inflection/paraphrase stems (`encrypt*`, `rotat*`, `notifi*`) for words >= 4 chars.
    return len(a) >= 4 and len(b) >= 4 and a[:4] == b[:4]


def _claim_belongs_to_sentence(claim_tokens: set[str], sent_text: str, sent_tokens: set[str]) -> float:
    """Return match score (>0) if an atomic claim comes from `sent_text` with compatible negation polarity."""
    if not claim_tokens or not sent_tokens:
        return 0.0
    claim_neg = _has_negation(claim_tokens)
    sent_neg = _has_negation(sent_tokens)
    if claim_neg != sent_neg:
        # For compound multi-clause sentences (e.g. "users must not X, and access must only be Y"),
        # check whether the claim matches a specific clause with matching polarity.
        clauses = [c.strip() for c in re.split(r"(?:;|\s*,\s*(?:and|but|while|whereas)\s+)", sent_text) if c.strip()]
        if len(clauses) <= 1:
            return 0.0
        best_clause_score = 0.0
        for clause in clauses:
            c_toks = _content_tokens(clause)
            if not c_toks or _has_negation(c_toks) != claim_neg:
                continue
            matched = sum(1 for ct in claim_tokens if any(_tokens_match(ct, st) for st in c_toks))
            if matched and (matched / len(claim_tokens)) >= 0.50:
                best_clause_score = max(best_clause_score, matched / len(claim_tokens))
        return best_clause_score

    matched_claim = sum(1 for ct in claim_tokens if any(_tokens_match(ct, st) for st in sent_tokens))
    if matched_claim == 0:
        return 0.0
    claim_cov = matched_claim / len(claim_tokens)
    if claim_cov < 0.50:
        return 0.0
    matched_sent = sum(1 for st in sent_tokens if any(_tokens_match(st, ct) for ct in claim_tokens))
    return 0.5 * claim_cov + 0.5 * (matched_sent / len(sent_tokens))


_LIST_ITEM_RE = re.compile(r"^\s*(?:[-*•]|\d+[.)]|[a-zA-Z][.)]|\([a-zA-Z0-9]+\))\s+")
_POSITIVE_EXCEPTION_RE = re.compile(r"\b(?:except|may|should|allowed|permitted|instead\s+of|however|but)\b", re.IGNORECASE)


def _norm_alnum_words(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", _norm_ws(text)))


def _split_source_logical_units(raw_source: str) -> list[tuple[str, str]]:
    """Split raw Markdown source into `(normalized_unit, governing_list_header)` pairs.

    Preserves bullet, numbered-list, heading, and paragraph boundaries while unwrapping hard-wrapped
    lines inside the same paragraph/bullet, so a negation in one bullet never poisons unrelated bullets.
    """
    blocks: list[tuple[str, str]] = []
    cur_lines: list[str] = []
    cur_is_list = False
    cur_indent = 0
    cur_header = ""
    active_header = ""
    active_header_indent = -1
    active_header_was_list = False

    def _flush() -> None:
        nonlocal cur_lines, cur_is_list, cur_indent, cur_header
        nonlocal active_header, active_header_indent, active_header_was_list
        if not cur_lines:
            return
        text = _norm_ws(" ".join(cur_lines))
        if text:
            blocks.append((text, cur_header if cur_is_list else ""))
            if text.endswith(":"):
                active_header = text
                active_header_indent = cur_indent
                active_header_was_list = cur_is_list
            elif (not cur_is_list and cur_indent <= max(0, active_header_indent)) or (
                cur_is_list and active_header_was_list and cur_indent <= active_header_indent
            ):
                active_header = ""
                active_header_indent = -1
                active_header_was_list = False
        cur_lines = []
        cur_is_list = False
        cur_indent = 0
        cur_header = ""

    for raw_line in raw_source.replace("\r\n", "\n").replace("\r", "\n").splitlines():
        stripped = raw_line.strip()
        if not stripped:
            _flush()
            continue
        indent = len(raw_line) - len(raw_line.lstrip(" \t"))
        is_heading = stripped.startswith("#")
        is_list = bool(_LIST_ITEM_RE.match(raw_line))
        is_table = stripped.count("|") >= 2
        if is_heading or is_list or is_table:
            _flush()
            if is_heading:
                active_header = ""
                active_header_indent = -1
                active_header_was_list = False
            elif is_list and active_header_was_list and indent <= active_header_indent:
                active_header = ""
                active_header_indent = -1
                active_header_was_list = False
            cur_is_list = is_list
            cur_indent = indent
            cur_header = active_header if is_list else ""
            cur_lines = [stripped]
            if is_heading or is_table:
                _flush()
        else:
            if not cur_lines:
                cur_indent = indent
            cur_lines.append(stripped)
    _flush()

    units: list[tuple[str, str]] = []
    for block_text, header in blocks:
        parts = [p.strip() for p in re.split(r"(?<=[.!?])\s+", block_text) if p.strip()]
        for p in parts:
            units.append((p, header))
    return units


def _unit_effective_negation(unit_text: str, seg_core: str) -> bool:
    """Return True if the non-parenthetical clause containing `seg_core` carries negation."""
    # Strip parenthetical asides like `(including alert for not receiving ...)` ONLY when the quote
    # itself is outside parentheses, so trailing parentheticals never poison an affirmative bullet.
    in_parens = False
    for m in re.finditer(r"\([^)]*\)", unit_text):
        if seg_core and (seg_core in m.group(0) or _norm_alnum_words(seg_core) in _norm_alnum_words(m.group(0))):
            in_parens = True
            break
    polarity_text = unit_text if in_parens else re.sub(r"\([^)]*\)", " ", unit_text)
    return _has_negation(_content_tokens(polarity_text))


def _source_supports_negative_clause(claim_text: str, units: list[tuple[str, str]]) -> bool:
    """For compound negative claims whose quote only cited the positive half, confirm the cited source has a matching negated unit."""
    clauses = [c.strip() for c in re.split(r"(?:;|\s*,\s*(?:and|but|while|whereas)\s+|\s+\band\b\s+)", claim_text) if c.strip()]
    neg_clauses = [c for c in clauses if _has_negation(_content_tokens(c))]
    if not neg_clauses:
        neg_clauses = [claim_text]
    for neg_clause in neg_clauses:
        non_neg_tokens = _content_tokens(neg_clause) - _NEGATION_WORDS
        if len(non_neg_tokens) < 2:
            continue
        for unit_text, header_text in units:
            if not (_has_negation(_content_tokens(unit_text)) or _has_negation(_content_tokens(header_text))):
                continue
            src_tokens = (_content_tokens(unit_text) | _content_tokens(header_text)) - _NEGATION_WORDS
            matched = sum(1 for t in non_neg_tokens if any(_tokens_match(t, st) for st in src_tokens))
            if matched >= 2 and (matched / len(non_neg_tokens)) >= 0.50:
                return True
    return False


def _segment_in_source_with_polarity(
    segment: str,
    claim_neg: bool,
    raw_src: str,
    claim_text: str = "",
) -> bool:
    """Check if an evidence segment exists in `raw_src` (per logical sentence/bullet) without negation contradiction."""
    seg_core = segment.strip(" \"'“”‘’").rstrip(".!?;: ").strip()
    seg_words = _norm_alnum_words(seg_core)
    seg_tokens = _content_tokens(seg_core)
    if not seg_core or not seg_words:
        return False

    units = _split_source_logical_units(raw_src)
    if not units:
        return False

    # Check single logical units first; ONLY fall back to 2-unit windows when NO single unit
    # matches the quote text (so a polarity rejection on the actual matching unit can never be
    # bypassed by concatenating an adjacent bullet or sentence).
    def _eval_candidates(cand_list: list[tuple[str, str]]) -> tuple[bool, bool]:
        any_text_match = False
        for unit_text, header_text in cand_list:
            matched_text = False
            if seg_core in unit_text or f" {seg_words} " in f" {_norm_alnum_words(unit_text)} ":
                matched_text = True
            elif len(seg_tokens) >= 3:
                src_tokens = _content_tokens(unit_text)
                matched = sum(1 for t in seg_tokens if any(_tokens_match(t, st) for st in src_tokens))
                if (matched / len(seg_tokens)) >= 0.80:
                    matched_text = True
            if not matched_text:
                continue
            any_text_match = True

            unit_neg = _unit_effective_negation(unit_text, seg_core)
            header_neg = _has_negation(_content_tokens(header_text))

            if not claim_neg:
                if unit_neg:
                    continue
                if header_neg and not _POSITIVE_EXCEPTION_RE.search(unit_text):
                    continue
                return True, True

            # Negative claim: accepted if the matched unit or its governing list header is negated, OR
            # (for compound claims where only the positive clause was quoted) another negated unit in the
            # same cited source explicitly supports the claim's negative clause.
            if unit_neg or header_neg:
                return True, True
            if claim_text and _source_supports_negative_clause(claim_text, units):
                return True, True
        return False, any_text_match

    ok, matched_single = _eval_candidates(units)
    if ok or matched_single:
        return ok

    two_unit_windows = [
        (f"{units[i][0]} {units[i + 1][0]}", units[i][1] or units[i + 1][1])
        for i in range(len(units) - 1)
    ]
    ok_two, _ = _eval_candidates(two_unit_windows)
    return ok_two


def _evidence_grounded_in_sources(
    evidence: str,
    claim_text: str,
    labels: list[str],
    source_map: dict[str, str],
) -> bool:
    """Confirm a supported claim's quoted evidence exists verbatim in cited source(s) with consistent negation polarity."""
    norm_ev = _norm_ws(evidence).strip("\"'“”‘’ ")
    if not norm_ev or norm_ev in {"none", "null", "n/a", "na"}:
        return False
    ev_tokens = _content_tokens(norm_ev)
    claim_tokens = _content_tokens(claim_text)
    ev_neg = _has_negation(ev_tokens)
    claim_neg = _has_negation(claim_tokens)

    # A negative quote ("We do not keep backups") can NEVER support an affirmative claim ("We keep backups").
    if ev_neg and not claim_neg:
        return False

    raw_sources = [source_map.get(lbl, "") for lbl in labels if source_map.get(lbl, "").strip()]
    if not raw_sources:
        return False

    # Fast path: entire quote appears directly in one cited source.
    if any(_segment_in_source_with_polarity(norm_ev, claim_neg, src, claim_text=claim_text) for src in raw_sources):
        return True

    # Support quotes shortened with ellipses (`...` / `…`) or joined across cited sources with `;` / `|`.
    segments = [
        seg.strip(" \"'“”‘’.,;:-")
        for seg in re.split(r"(?:\.\.\.|…|\s*;\s*|\s*\|\s*)", norm_ev)
        if len(seg.strip(" \"'“”‘’.,;:-")) >= 4
    ]
    if len(segments) >= 2:
        return all(
            any(_segment_in_source_with_polarity(seg, claim_neg, src, claim_text=claim_text) for src in raw_sources)
            for seg in segments
        )
    return False


def score_draft(
    draft: str,
    sources: list[RetrievalHit],
    claims: list[ClaimVerification],
    settings: Settings | None = None,
    allowed_context: str = "",
    extra_client_identifiers: list[str] | None = None,
) -> ConfidenceBreakdown:
    """Compute the honest, explainable confidence breakdown for a generated draft."""
    cfg = settings or Settings()
    source_map = {s.label: s.content for s in sources}
    hit_map = {s.label: s for s in sources}

    all_cited = CITATION_RE.findall(draft)
    cited_labels = sorted(set(lbl for lbl in all_cited if lbl in hit_map), key=lambda s: int(s[1:]))
    cited_labels_set = set(cited_labels)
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
    unsupported_numbers = _find_unsupported_tokens(sentences, source_map)
    sent_cited_labels = [{lbl for lbl in CITATION_RE.findall(s) if lbl in hit_map} for s in sentences]
    cited_sents = sum(1 for lbls in sent_cited_labels if lbls)
    uncited_sentences_count = len(sentences) - cited_sents

    if valid_citations_count == 0:
        grounding_score = 0.0
    else:
        citation_cov = (cited_sents / len(sentences)) if sentences else 1.0
        total_tokens = sum(
            len(NUMBER_OR_STD_RE.findall(_normalize_typography(TBD_RE.sub("", s)))) for s in sentences
        )
        if total_tokens > 0:
            token_cov = max(0.0, 1.0 - (len(unsupported_numbers) / total_tokens))
        else:
            token_cov = 1.0
        grounding_score = 0.60 * citation_cov + 0.40 * token_cov

    # Penalize hallucinated citation labels gently inside G too.
    if invalid_citations:
        grounding_score = max(0.0, grounding_score - 0.15 * len(invalid_citations))

    # 3. Claim verification (V): separate judge call with strict label, evidence, negation & 1-to-1 sentence coverage.
    effective_statuses: list[str] = []
    valid_verified_claims: list[tuple[set[str], set[str]]] = []
    seen_claim_keys: set[tuple[str, tuple[str, ...]]] = set()

    for c in claims:
        claim_text = (c.claim or "").strip() if isinstance(c.claim, str) else ""
        evidence_text = (c.evidence or "").strip() if isinstance(c.evidence, str) else ""
        claim_labels, labels_well_formed = _parse_claim_labels(c.cited_label or "")
        labels_actually_cited = (
            labels_well_formed
            and bool(claim_labels)
            and all(lbl in hit_map and lbl in cited_labels_set for lbl in claim_labels)
        )
        text_valid = bool(claim_text) and claim_text.lower() not in {"none", "null", "n/a", "na"}
        evidence_valid = (
            _evidence_grounded_in_sources(evidence_text, claim_text, claim_labels, source_map)
            if labels_actually_cited
            else False
        )

        if c.status in ("supported", "partial"):
            if not text_valid or not labels_actually_cited or (c.status == "supported" and not evidence_valid):
                eff_status = "unsupported"
            else:
                eff_status = c.status
                dedup_key = (_norm_ws(claim_text), tuple(sorted(claim_labels)))
                if dedup_key not in seen_claim_keys:
                    seen_claim_keys.add(dedup_key)
                    valid_verified_claims.append((set(claim_labels), _content_tokens(claim_text)))
        else:
            eff_status = "unsupported"
        effective_statuses.append(eff_status)

    # Assign each verified claim to its single best-matching cited sentence (a claim can NEVER validate
    # two different sentences), then verify that the union of claims assigned to each sentence covers it.
    unverified_sentences_count = 0
    if sentences and valid_verified_claims:
        cited_indices = [i for i, lbls in enumerate(sent_cited_labels) if lbls]
        sent_tokens_by_idx = {i: _content_tokens(sentences[i]) for i in cited_indices}
        assigned_claims_by_sent: dict[int, list[set[str]]] = {i: [] for i in cited_indices}

        for c_labels, c_tokens in valid_verified_claims:
            best_s_idx: int | None = None
            best_score = 0.0
            for s_idx in cited_indices:
                if not (c_labels & sent_cited_labels[s_idx]):
                    continue
                sim = _claim_belongs_to_sentence(c_tokens, sentences[s_idx], sent_tokens_by_idx[s_idx])
                if sim > best_score:
                    best_score = sim
                    best_s_idx = s_idx
            if best_s_idx is not None:
                assigned_claims_by_sent[best_s_idx].append(c_tokens)

        for s_idx in cited_indices:
            s_tokens = sent_tokens_by_idx[s_idx]
            assigned = assigned_claims_by_sent[s_idx]
            if not assigned or not s_tokens:
                unverified_sentences_count += 1
                continue
            union_claim_tokens: set[str] = set().union(*assigned)
            matched_sent = sum(1 for st in s_tokens if any(_tokens_match(st, ct) for ct in union_claim_tokens))
            sent_cov = matched_sent / len(s_tokens)
            min_sent_cov = 0.70 if len(s_tokens) <= 4 else 0.45
            if sent_cov < min_sent_cov:
                unverified_sentences_count += 1
    elif sentences and not claims:
        unverified_sentences_count = cited_sents

    status_scores = {"supported": 1.0, "partial": 0.5, "unsupported": 0.0}
    if effective_statuses:
        verification_score = sum(status_scores[st] for st in effective_statuses) / len(effective_statuses)
        if sentences and unverified_sentences_count > 0:
            covered_ratio = max(0.0, (len(sentences) - unverified_sentences_count) / len(sentences))
            verification_score *= covered_ratio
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

    # Deterministic check for leaked prior-client identifiers from client-sensitive sources.
    leaked_clients = find_leaked_client_identifiers(
        draft,
        sources,
        allowed_context=allowed_context,
        extra_identifiers=extra_client_identifiers,
    )

    # Hard safety caps so a single serious defect cannot be masked by a good average.
    applied_caps: list[str] = []
    top_raw_cosine = max((s.raw_cosine for s in sources), default=0.0)
    if leaked_clients and score > cfg.cap_client_leak:
        score = cfg.cap_client_leak
        applied_caps.append(
            f"Prior client identifier leaked: {', '.join(leaked_clients[:3])} "
            f"(capped at {cfg.cap_client_leak:.0%})"
        )
    if valid_citations_count == 0 and score > cfg.cap_no_citations:
        score = cfg.cap_no_citations
        applied_caps.append(f"No valid citations (capped at {cfg.cap_no_citations:.0%})")
    if top_raw_cosine < cfg.weak_retrieval_cos_threshold and score > cfg.cap_weak_retrieval:
        score = cfg.cap_weak_retrieval
        applied_caps.append(
            f"Weak historical match (top raw cos {top_raw_cosine:.3f} < {cfg.weak_retrieval_cos_threshold:.2f}, "
            f"capped at {cfg.cap_weak_retrieval:.0%})"
        )
    if invalid_citations and score > cfg.cap_invalid_citation:
        score = cfg.cap_invalid_citation
        applied_caps.append(
            f"Invalid citation(s): {', '.join(invalid_citations[:4])} "
            f"(capped at {cfg.cap_invalid_citation:.0%})"
        )
    if unsupported_numbers and score > cfg.cap_unsupported_number:
        score = cfg.cap_unsupported_number
        applied_caps.append(
            f"Unsupported number/standard: {', '.join(unsupported_numbers[:4])} "
            f"(capped at {cfg.cap_unsupported_number:.0%})"
        )
    unsupported_claims_count = sum(1 for st in effective_statuses if st == "unsupported")
    if unsupported_claims_count > 0 and score > cfg.cap_unsupported_claim:
        score = cfg.cap_unsupported_claim
        applied_caps.append(
            f"{unsupported_claims_count} unsupported claim(s) (capped at {cfg.cap_unsupported_claim:.0%})"
        )
    partial_claims_count = sum(1 for st in effective_statuses if st == "partial")
    if partial_claims_count > 0 and score > cfg.cap_partial_claim:
        score = cfg.cap_partial_claim
        applied_caps.append(
            f"{partial_claims_count} partial claim(s) (capped at {cfg.cap_partial_claim:.0%})"
        )
    if uncited_sentences_count > 0 and score > cfg.cap_uncited_sentence:
        score = cfg.cap_uncited_sentence
        applied_caps.append(
            f"{uncited_sentences_count} uncited factual sentence(s) (capped at {cfg.cap_uncited_sentence:.0%})"
        )
    if unverified_sentences_count > 0 and score > cfg.cap_unverified_sentence:
        score = cfg.cap_unverified_sentence
        applied_caps.append(
            f"{unverified_sentences_count} factual sentence(s) missing claim verification "
            f"(capped at {cfg.cap_unverified_sentence:.0%})"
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
