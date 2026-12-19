"""Document text extraction for `.md`, `.txt`, `.pdf`, and `.docx` files.

Preserves heading structure where available (e.g., DOCX Heading styles become
Markdown `#` headings) so `chunk.py` can split cleanly into citable sections.
"""

from __future__ import annotations

import io
from pathlib import Path

from docx import Document as DocxDocument
from pypdf import PdfReader

SUPPORTED_EXTENSIONS = {".md", ".markdown", ".txt", ".pdf", ".docx"}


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
        pages = [page.extract_text() or "" for page in reader.pages]
        return "\n\n".join(p.strip() for p in pages if p.strip())

    # .docx: convert Word Heading styles into Markdown headings for clean section chunking.
    doc = DocxDocument(io.BytesIO(data))
    blocks: list[str] = []
    for para in doc.paragraphs:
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
    return "\n\n".join(blocks).strip()
