"""Export assembled drafts as clean Markdown (`.md`) or Word (`.docx`) files."""

from __future__ import annotations

import io
from pathlib import Path

from docx import Document as DocxDocument

from backend.core.privacy import (
    CLIENT_SENSITIVE_DOC_TYPES,
    is_approved_draft_source,
    redact_leaked_client_identifiers,
)
from backend.core.types import ExportSection, RetrievalHit


def _collect_appendix_sources(sections: list[ExportSection]) -> list[tuple[str, RetrievalHit]]:
    """Gather unique sources across sections, keeping their display label stable."""
    entries: list[tuple[str, RetrievalHit]] = []
    seen: set[str] = set()
    for sec_idx, sec in enumerate(sections, start=1):
        prefix = f"{sec_idx}." if len(sections) > 1 else ""
        for hit in sec.sources:
            # Never include deselected / excluded sources (`label == "—"` or empty) in exports.
            if not hit.label or hit.label.strip() in {"—", "-"}:
                continue
            key = f"{sec.title}::{hit.section_id}" if len(sections) > 1 else hit.section_id
            if key in seen:
                continue
            seen.add(key)
            tag = f"{prefix}{hit.label}" if prefix else hit.label
            entries.append((tag, hit))
    return entries


def _format_appendix_entry(tag: str, hit: RetrievalHit, redact_client_sources: bool) -> str:
    """Format a source appendix line, redacting prior client RFP/proposal/approved-draft titles on customer exports."""
    if redact_client_sources:
        if is_approved_draft_source(hit):
            return f"Approved Historical Response (internal ref {tag})"
        if hit.doc_type in CLIENT_SENSITIVE_DOC_TYPES:
            kind = "Historical RFP Response" if hit.doc_type == "rfp" else "Historical Proposal Reference"
            return f"{kind} (internal ref {tag})"
    return f"{hit.doc_title} — {hit.section_title} (cosine {hit.raw_cosine:.3f}, id: {hit.section_id})"


def _sanitize_draft_for_export(
    title: str,
    sec: ExportSection,
    redact_client_sources: bool,
) -> str:
    """Deterministically scrub leaked prior-client names from exported draft text when redaction is enabled."""
    draft_text = sec.draft.strip()
    if not redact_client_sources or (not sec.sources and not sec.extra_redacted_clients):
        return draft_text
    allowed = f"{title}\n{sec.title}\n{sec.prompt}"
    return redact_leaked_client_identifiers(
        draft_text,
        sec.sources,
        allowed_context=allowed,
        extra_identifiers=sec.extra_redacted_clients,
    )


def export_markdown(
    title: str,
    sections: list[ExportSection],
    include_appendix: bool = True,
    redact_client_sources: bool = True,
) -> str:
    """Render a project or single drafted section into clean Markdown."""
    lines: list[str] = [f"# {title.strip()}", ""]

    for sec in sections:
        lines.append(f"## {sec.title.strip()}")
        if sec.confidence is not None:
            lines.append(
                f"*Status: {sec.status} · Confidence: {sec.confidence.score:.0%} ({sec.confidence.badge})*"
            )
            lines.append("")
        lines.append(_sanitize_draft_for_export(title, sec, redact_client_sources=redact_client_sources))
        lines.append("")

    if include_appendix:
        appendix = _collect_appendix_sources(sections)
        if appendix:
            lines.extend(["---", "", "## Sources Appendix", ""])
            for tag, hit in appendix:
                desc = _format_appendix_entry(tag, hit, redact_client_sources=redact_client_sources)
                lines.append(f"- **[{tag}]** {desc}")
            lines.append("")

    return "\n".join(lines)


def export_docx(
    title: str,
    sections: list[ExportSection],
    include_appendix: bool = True,
    redact_client_sources: bool = True,
) -> bytes:
    """Render a project or single drafted section into `.docx` bytes."""
    doc = DocxDocument()
    doc.add_heading(title.strip(), level=0)

    for sec in sections:
        doc.add_heading(sec.title.strip(), level=1)
        if sec.confidence is not None:
            meta_p = doc.add_paragraph()
            run = meta_p.add_run(
                f"Status: {sec.status}  |  Confidence: {sec.confidence.score:.0%} ({sec.confidence.badge})"
            )
            run.italic = True
        sanitized = _sanitize_draft_for_export(title, sec, redact_client_sources=redact_client_sources)
        for block in sanitized.split("\n\n"):
            text = block.strip()
            if text:
                doc.add_paragraph(text)

    if include_appendix:
        appendix = _collect_appendix_sources(sections)
        if appendix:
            doc.add_page_break()
            doc.add_heading("Sources Appendix", level=1)
            for tag, hit in appendix:
                p = doc.add_paragraph(style="List Bullet")
                lead = p.add_run(f"[{tag}] ")
                lead.bold = True
                p.add_run(_format_appendix_entry(tag, hit, redact_client_sources=redact_client_sources))

    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def write_export(
    out_path: Path | str,
    title: str,
    sections: list[ExportSection],
    include_appendix: bool = True,
) -> Path:
    """Write either `.md` or `.docx` export to disk based on the file extension."""
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    ext = target.suffix.lower()
    if ext == ".docx":
        target.write_bytes(export_docx(title, sections, include_appendix=include_appendix))
    elif ext in {".md", ".markdown"}:
        target.write_text(export_markdown(title, sections, include_appendix=include_appendix), encoding="utf-8")
    else:
        raise ValueError(f"Unsupported export extension '{ext}'. Use '.md' or '.docx'.")
    return target
