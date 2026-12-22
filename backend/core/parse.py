"""Document text extraction for `.md`, `.txt`, `.pdf`, and `.docx` files.

Preserves heading structure and tables in document order (DOCX Heading styles
become Markdown `#` headings; DOCX tables become Markdown pipe tables) and
strips repeating multi-page PDF header/footer boilerplate so `chunk.py` builds
clean, citable sections.
"""

from __future__ import annotations

import io
import math
import re
from collections import Counter
from pathlib import Path

from docx import Document as DocxDocument
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph
from pypdf import PdfReader

SUPPORTED_EXTENSIONS = {".md", ".markdown", ".txt", ".pdf", ".docx"}


_EXPLICIT_PAGE_WORD_RE = re.compile(
    r"\b(?:page|pg\.?|p\.)\s*\d+(?:\s*(?:of|/)\s*\d+)?\b",
    re.IGNORECASE,
)
_STANDALONE_PAGE_NUM_RE = re.compile(r"^\s*(?:[-–—]\s*)?(\d{1,4})(?:\s*[-–—])?\s*$")
# Slash page counters (`1 / 4`, `Acme Policy | 2/4`) — NEVER dates like `01/15/2025` or `01/2025`.
_STANDALONE_SLASH_PAGE_RE = re.compile(r"^\s*(\d{1,4})\s*/\s*(\d{1,4})\s*$")
_TRAILING_CHROME_SLASH_PAGE_RE = re.compile(r"((?:\s[|—–•-]\s+|\s*[|—–•]\s*))(\d{1,4})\s*/\s*(\d{1,4})\s*$")


def _is_valid_standalone_page_num(raw_n: str, total_pages: int | None) -> bool:
    """Return True only when a standalone number plausibly represents a page number (never a year like 2025)."""
    if raw_n.startswith("0"):
        return False
    n = int(raw_n)
    if n < 1 or (1900 <= n <= 2100):
        return False
    if total_pages is not None and total_pages >= 2 and n > total_pages:
        return False
    return True


def _is_valid_slash_page_pair(raw_n: str, raw_m: str, total_pages: int | None) -> bool:
    """Return True only when `N/M` plausibly represents page N of M, never a calendar date."""
    # Leading zeros (`01/02`, `06/30`, `01/25`) indicate dates/codes, not page counters.
    if raw_n.startswith("0") or raw_m.startswith("0"):
        return False
    n, m = int(raw_n), int(raw_m)
    if n < 1 or m < 2 or n > m:
        return False
    # Never treat 4-digit years (`1/2025`) as a page count.
    if 1900 <= m <= 2100:
        return False
    if total_pages is not None and total_pages >= 2 and m != total_pages:
        return False
    return True


def _has_explicit_page_marker(line: str, total_pages: int | None = None) -> bool:
    stripped = line.strip()
    if _EXPLICIT_PAGE_WORD_RE.search(stripped):
        return True
    m_num = _STANDALONE_PAGE_NUM_RE.match(stripped)
    if m_num and _is_valid_standalone_page_num(m_num.group(1), total_pages):
        return True
    m_solo = _STANDALONE_SLASH_PAGE_RE.match(stripped)
    if m_solo and _is_valid_slash_page_pair(m_solo.group(1), m_solo.group(2), total_pages):
        return True
    m_trail = _TRAILING_CHROME_SLASH_PAGE_RE.search(stripped)
    if m_trail and _is_valid_slash_page_pair(m_trail.group(2), m_trail.group(3), total_pages):
        return True
    return False


def _boilerplate_key(line: str, total_pages: int | None = None) -> str:
    """Normalize ONLY explicit page-number patterns — never dates or arbitrary numbers like 30 days / 90 days."""
    norm = " ".join(line.lower().split()).strip()
    norm = _EXPLICIT_PAGE_WORD_RE.sub("#page#", norm)

    m_num = _STANDALONE_PAGE_NUM_RE.match(norm)
    if m_num and _is_valid_standalone_page_num(m_num.group(1), total_pages):
        return "#page#"

    m_solo = _STANDALONE_SLASH_PAGE_RE.match(norm)
    if m_solo and _is_valid_slash_page_pair(m_solo.group(1), m_solo.group(2), total_pages):
        return "#page#"

    m_trail = _TRAILING_CHROME_SLASH_PAGE_RE.search(norm)
    if m_trail and _is_valid_slash_page_pair(m_trail.group(2), m_trail.group(3), total_pages):
        norm = norm[: m_trail.start()] + f"{m_trail.group(1)}#page#"
    return norm


# Substantive document metadata fields (e.g. Effective Date, Last Updated) anywhere in an edge line.
_SUBSTANTIVE_FIELD_RE = re.compile(
    r"\b(?:effective(?:\s+date)?|last\s+(?:updated|reviewed|revised|modified)|"
    r"(?:review|revision|approval|issue|expiration|expiry|publish(?:ed)?)\s+date|"
    r"policy\s+(?:id|number|owner)|document\s+(?:id|owner)|retention|sla|rto|rpo)"
    r"\s*(?:[:\-–—]|$)",
    re.IGNORECASE,
)


def _strip_page_chrome_only(line: str, total_pages: int | None) -> str:
    """When a line mixes substantive metadata with an explicit page marker, strip ONLY the page marker."""
    cleaned = re.sub(
        r"\s*[|—–•-]?\s*\b(?:page|pg\.?|p\.)\s*\d+(?:\s*(?:of|/)\s*\d+)?\b",
        "",
        line,
        flags=re.IGNORECASE,
    ).strip(" |—–•-")
    return cleaned


def _is_header_footer_candidate(line: str, total_pages: int | None = None) -> bool:
    """Reject normal prose sentences and substantive document metadata fields at page edges."""
    stripped = line.strip()
    if not stripped or len(stripped) > 90:
        return False
    # Never delete substantive fields like "Effective Date: ..." or "Policy | Effective - 1/2" in full.
    if _SUBSTANTIVE_FIELD_RE.search(stripped):
        return False
    # Prose sentences ending in punctuation are body content unless they carry an explicit page marker.
    if stripped.endswith((".", "!", "?")) and not _has_explicit_page_marker(stripped, total_pages):
        return False
    return True


def _strip_pdf_repeating_headers_footers(pages: list[str], total_pages: int | None = None) -> list[str]:
    """Remove repeating single-line headers/footers on >=60% of pages in multi-page PDFs."""
    page_lines = [[ln.strip() for ln in p.splitlines() if ln.strip()] for p in pages]
    if len(page_lines) < 2:
        return ["\n".join(lines) for lines in page_lines]

    effective_total = total_pages if total_pages is not None else len(page_lines)
    top_counts: Counter[str] = Counter()
    bot_counts: Counter[str] = Counter()
    for lines in page_lines:
        if not lines:
            continue
        if _is_header_footer_candidate(lines[0], effective_total):
            top_counts[_boilerplate_key(lines[0], effective_total)] += 1
        if len(lines) > 1 and _is_header_footer_candidate(lines[-1], effective_total):
            bot_counts[_boilerplate_key(lines[-1], effective_total)] += 1

    # Round UP (ceil) so 50% repetition (e.g. 2/4 or 3/6 pages) NEVER satisfies the 60% threshold.
    threshold = max(2, math.ceil(len(page_lines) * 0.6))
    repeating_top = {k for k, c in top_counts.items() if k and c >= threshold}
    repeating_bot = {k for k, c in bot_counts.items() if k and c >= threshold}

    cleaned_pages: list[str] = []
    for lines in page_lines:
        work = list(lines)
        # If an edge line mixes substantive metadata with an explicit page marker, strip only the page marker.
        if work and _SUBSTANTIVE_FIELD_RE.search(work[0]) and _EXPLICIT_PAGE_WORD_RE.search(work[0]):
            work[0] = _strip_page_chrome_only(work[0], effective_total)
        if len(work) > 1 and _SUBSTANTIVE_FIELD_RE.search(work[-1]) and _EXPLICIT_PAGE_WORD_RE.search(work[-1]):
            work[-1] = _strip_page_chrome_only(work[-1], effective_total)

        start = (
            1
            if (
                work
                and _is_header_footer_candidate(work[0], effective_total)
                and _boilerplate_key(work[0], effective_total) in repeating_top
            )
            else 0
        )
        end = (
            len(work) - 1
            if (
                len(work) - start > 1
                and _is_header_footer_candidate(work[-1], effective_total)
                and _boilerplate_key(work[-1], effective_total) in repeating_bot
            )
            else len(work)
        )
        kept = [ln for ln in work[start:end] if ln]
        if kept:
            cleaned_pages.append("\n".join(kept))
    return cleaned_pages


def _format_docx_table(table: Table) -> str:
    """Render a Word table as a clean Markdown pipe table preserving row/column alignment."""
    rows_text: list[list[str]] = []
    for row in table.rows:
        cells = [" ".join(cell.text.split()) for cell in row.cells]
        if any(cells):
            rows_text.append(cells)
    if not rows_text:
        return ""
    col_count = max(len(r) for r in rows_text)
    padded = [r + [""] * (col_count - len(r)) for r in rows_text]
    lines = ["| " + " | ".join(padded[0]) + " |", "| " + " | ".join(["---"] * col_count) + " |"]
    for row in padded[1:]:
        lines.append("| " + " | ".join(row) + " |")
    return "\n".join(lines)


def parse_file(path: Path | str) -> str:
    """Read a supported file from disk and return extracted plain/Markdown text."""
    file_path = Path(path)
    return parse_bytes(file_path.name, file_path.read_bytes())


def parse_bytes(filename: str, data: bytes) -> str:
    """Extract text from raw file bytes using the filename extension."""
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext}'. Supported: {', '.join(sorted(SUPPORTED_EXTENSIONS))}"
        )

    if ext in {".md", ".markdown", ".txt"}:
        return data.decode("utf-8", errors="replace").strip()

    if ext == ".pdf":
        reader = PdfReader(io.BytesIO(data))
        raw_pages = [(page.extract_text() or "").strip() for page in reader.pages]
        non_empty = [p for p in raw_pages if p]
        cleaned = _strip_pdf_repeating_headers_footers(non_empty, total_pages=len(raw_pages))
        return "\n\n".join(cleaned).strip()

    # .docx: walk paragraphs AND tables in exact document order so tables stay under their headings.
    doc = DocxDocument(io.BytesIO(data))
    blocks: list[str] = []
    for child in doc.element.body.iterchildren():
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            text = para.text.strip()
            if not text:
                continue
            style_name = (para.style.name or "") if para.style else ""
            if style_name.lower().startswith("heading"):
                digits = "".join(ch for ch in style_name if ch.isdigit())
                level = max(1, min(6, int(digits) if digits else 2))
                blocks.append(f"{'#' * level} {text}")
            else:
                blocks.append(text)
        elif isinstance(child, CT_Tbl):
            md_table = _format_docx_table(Table(child, doc))
            if md_table:
                blocks.append(md_table)
    return "\n\n".join(blocks).strip()
