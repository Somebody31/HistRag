"""Section-level chunking and corpus normalization.

Benchmarks showed section-level chunks formatted as:
    "{doc_title} | {section_title}\n\n{content}"
beat fixed overlapping word chunks and produce far cleaner `[S#]` citations.
No document prefix is added for `Qwen/Qwen3-Embedding-0.6B`.
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from backend.core.types import DocSource, HistoricalDoc, SectionRecord

# Canonical min_chars thresholds shared by live API ingest and CLI rebuilds so section IDs never drift.
DEFAULT_MIN_CHARS = 80
IMPORTED_DOC_MIN_CHARS = 20
APPROVED_DRAFT_MIN_CHARS = 10

# Section headings we skip because they contain boilerplate rather than reusable answers.
SKIP_TITLES = frozenset(
    {
        "revision history",
        "document control",
        "table of contents",
        "change log",
        "changelog",
        "version history",
        "approval",
        "approvals",
    }
)

MD_HEADING_RE = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
NUM_HEADING_RE = re.compile(r"^(\d+(?:\.\d+){0,3})[.)]?\s+([A-Z][^\n]{2,80})$")
FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?)\n---\s*\n", re.DOTALL)


def normalize_line_endings(text: str) -> str:
    """Normalize CRLF/CR to LF so Windows-style line endings never change section hashes."""
    return text.replace("\r\n", "\n").replace("\r", "\n")


def section_content_hash(section_title: str, content: str) -> str:
    """Compute a stable revision fingerprint for a section's normalized title and content."""
    norm_title = normalize_line_endings(section_title).strip()
    norm_body = normalize_line_endings(content).strip()
    return hashlib.sha256(f"{norm_title}\n{norm_body}".encode("utf-8")).hexdigest()[:16]


def format_section_text(doc_title: str, section_title: str, content: str) -> str:
    """Build the exact string embedded for each section (no doc prefix for Qwen3)."""
    header = " | ".join(part.strip() for part in (doc_title, section_title) if part.strip())
    body = content.strip()
    return f"{header}\n\n{body}" if header else body


def parse_frontmatter(text: str) -> tuple[dict[str, str], str]:
    """Parse simple `key: value` YAML frontmatter used in `storage/approved/*.md`."""
    match = FRONTMATTER_RE.match(text)
    if not match:
        return {}, text
    meta: dict[str, str] = {}
    for line in match.group(1).splitlines():
        if ":" not in line:
            continue
        key, raw_value = line.split(":", 1)
        val = raw_value.strip()
        if len(val) >= 2 and val[0] == '"' and val[-1] == '"':
            try:
                parsed = json.loads(val)
                val = parsed if isinstance(parsed, str) else val.strip('"')
            except json.JSONDecodeError:
                val = val.strip('"')
        else:
            val = val.strip("'")
        meta[key.strip()] = val
    return meta, text[match.end() :].lstrip()


def _is_heading(line: str) -> str | None:
    stripped = line.strip()
    if not stripped:
        return None
    md_match = MD_HEADING_RE.match(stripped)
    if md_match:
        return md_match.group(2).strip()
    num_match = NUM_HEADING_RE.match(stripped)
    if num_match and len(stripped.split()) <= 12:
        return f"{num_match.group(1)} {num_match.group(2).strip()}"
    # Short ALL-CAPS heading lines (common in PDFs and plain-text policies).
    if (
        3 <= len(stripped) <= 60
        and stripped.isupper()
        and any(ch.isalpha() for ch in stripped)
        and not stripped.endswith((".", ",", ";"))
    ):
        return stripped.title()
    return None


def _should_skip(title: str, content: str, min_chars: int = 80) -> bool:
    norm = re.sub(r"[^a-z\s]", "", title.lower()).strip()
    if norm in SKIP_TITLES:
        return True
    return len(content.strip()) < min_chars


def chunk_document(
    doc_id: str,
    doc_title: str,
    text: str,
    doc_type: str = "other",
    source: DocSource = "imported",
    filename: str | None = None,
    metadata: dict[str, Any] | None = None,
    min_chars: int = 80,
) -> tuple[HistoricalDoc, list[SectionRecord]]:
    """Split a raw document into clean, citable section records."""
    created_at = datetime.now(UTC).isoformat()
    meta = dict(metadata or {})
    text = normalize_line_endings(text)

    raw_sections: list[tuple[str, str]] = []
    current_title = "Overview"
    current_lines: list[str] = []

    for line in text.splitlines():
        heading = _is_heading(line)
        if heading is not None:
            body = "\n".join(current_lines).strip()
            if body:
                raw_sections.append((current_title, body))
            current_title = heading
            current_lines = []
        else:
            current_lines.append(line)

    tail = "\n".join(current_lines).strip()
    if tail:
        raw_sections.append((current_title, tail))

    kept = [(t, c) for t, c in raw_sections if not _should_skip(t, c, min_chars=min_chars)]
    # Fallback: if filtering dropped everything (e.g., a short pasted snippet), keep the whole text.
    if not kept and text.strip():
        kept = [(raw_sections[0][0] if raw_sections else "Overview", text.strip())]

    sections: list[SectionRecord] = []
    seen_digests: dict[str, int] = {}
    for idx, (sec_title, content) in enumerate(kept, start=1):
        word_count = len(content.split())
        content_hash = section_content_hash(sec_title, content)
        digest = content_hash[:8]
        occ = seen_digests.get(digest, 0) + 1
        seen_digests[digest] = occ
        sec_id = f"{doc_id}::s-{digest}" if occ == 1 else f"{doc_id}::s-{digest}-{occ}"
        sections.append(
            SectionRecord(
                id=sec_id,
                doc_id=doc_id,
                doc_title=doc_title,
                doc_type=doc_type,
                section_title=sec_title,
                content=content,
                position=idx,
                metadata={
                    "wordCount": word_count,
                    "charCount": len(content),
                    "source": source,
                    "contentHash": content_hash,
                },
            )
        )

    doc = HistoricalDoc(
        id=doc_id,
        title=doc_title,
        doc_type=doc_type,
        source=source,
        filename=filename,
        metadata=meta,
        created_at=created_at,
    )
    return doc, sections


def load_corpus_json(corpus_path: Path | str) -> list[tuple[HistoricalDoc, list[SectionRecord]]]:
    """Load pre-sectioned `data/corpus.json` into `(HistoricalDoc, sections)` pairs."""
    items = json.loads(Path(corpus_path).read_text(encoding="utf-8"))
    by_doc: dict[str, tuple[HistoricalDoc, list[SectionRecord]]] = {}
    now = datetime.now(UTC).isoformat()

    for item in items:
        doc_id = item["docId"]
        doc_title = item["docTitle"]
        doc_type = item.get("docType", "other")
        raw_meta = dict(item.get("metadata") or {})

        if doc_id not in by_doc:
            doc = HistoricalDoc(
                id=doc_id,
                title=doc_title,
                doc_type=doc_type,
                source="imported",
                filename=raw_meta.get("sourcePath"),
                metadata={
                    k: v for k, v in raw_meta.items() if k in {"source", "sourcePath", "license", "organization"}
                },
                created_at=now,
            )
            by_doc[doc_id] = (doc, [])

        _, sec_list = by_doc[doc_id]
        sec_list.append(
            SectionRecord(
                id=item["id"],
                doc_id=doc_id,
                doc_title=doc_title,
                doc_type=doc_type,
                section_title=item["sectionTitle"],
                content=item["content"],
                position=len(sec_list) + 1,
                metadata=raw_meta,
            )
        )

    return list(by_doc.values())
