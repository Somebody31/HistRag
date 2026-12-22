"""Thin FastAPI wrapper around `backend/core/` serving `/api/*` and `web/dist/`.

All RAG logic lives in `backend/core/`; this file handles HTTP routing, JSON
project persistence (`storage/projects/<id>.json`), source-of-truth file writes
(`storage/docs/` and `storage/approved/`), and field mapping to `web/src/types.ts`.
"""

from __future__ import annotations

import json
import re
import threading
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Iterator, Literal

try:
    import fcntl
except ImportError:  # pragma: no cover - non-POSIX fallback
    fcntl = None  # type: ignore[assignment]

from fastapi import FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.config import Settings, load_settings
from backend.core.chunk import (
    APPROVED_DRAFT_MIN_CHARS,
    IMPORTED_DOC_MIN_CHARS,
    chunk_document,
    format_section_text,
    section_content_hash,
)
from backend.core.confidence import CITATION_RE, score_draft
from backend.core.embed import QwenEmbedder
from backend.core.export import export_docx, export_markdown
from backend.core.generate import DeepSeekGenerator
from backend.core.parse import SUPPORTED_EXTENSIONS, parse_bytes
from backend.core.privacy import extract_prior_client_identifiers, find_leaked_client_identifiers
from backend.core.retrieve import HybridRetriever
from backend.core.store import SQLiteStore
from backend.core.types import (
    ConfidenceBreakdown as CoreConfidence,
    DraftInput,
    ExportSection,
    RetrievalHit as CoreHit,
)

DOC_TYPES = {
    "security_policy",
    "security_procedure",
    "compliance_narrative",
    "rfp",
    "proposal",
    "manual",
    "other",
}


def _now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "item"


def _normalize_doc_type(doc_type: str | None) -> str:
    val = (doc_type or "other").strip().lower()
    return val if val in DOC_TYPES else "other"


def _to_api_hit(hit: CoreHit) -> dict[str, Any]:
    out: dict[str, Any] = {
        "citation_id": hit.label,
        "section_id": hit.section_id,
        "doc_id": hit.doc_id,
        "doc_title": hit.doc_title,
        "doc_type": _normalize_doc_type(hit.doc_type),
        "source": hit.source,
        "section_title": hit.section_title,
        "content": hit.content,
        "content_hash": section_content_hash(hit.section_title, hit.content),
        "score": round(hit.raw_cosine, 4),
        "rank": hit.rank,
    }
    if hit.metadata:
        out["metadata"] = dict(hit.metadata)
    return out


def _to_api_confidence(
    conf: CoreConfidence,
    settings: Settings,
    missing_details: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "overall": conf.score,
        "level": conf.badge.lower(),
        "retrieval_score": conf.retrieval_score,
        "grounding_score": conf.grounding_score,
        "verification_score": conf.verification_score,
        "weights": {
            "retrieval": settings.conf_weight_retrieval,
            "grounding": settings.conf_weight_grounding,
            "verification": settings.conf_weight_verification,
        },
        "applied_caps": conf.applied_caps,
        "missing_details": list(missing_details or []),
        "unsupported_claims": [c.claim for c in conf.claims if c.status == "unsupported"],
        "unsupported_numbers": conf.unsupported_numbers,
        "claims": [
            {
                "claim": c.claim,
                "citation_id": c.cited_label or None,
                "verdict": c.status,
                "evidence": c.evidence or None,
            }
            for c in conf.claims
        ],
    }


def _split_target_questions(raw_text: str) -> list[tuple[str, str]]:
    """Split pasted RFP questions or Markdown headings into `(title, prompt)` pairs."""
    text = raw_text.strip()
    if not text:
        return []

    lines = text.splitlines()
    # If text contains Markdown headings, group content under each heading.
    if any(re.match(r"^#{1,6}\s+", ln.strip()) for ln in lines):
        sections: list[tuple[str, str]] = []
        cur_title = ""
        cur_body: list[str] = []
        for ln in lines:
            m = re.match(r"^#{1,6}\s+(.+?)\s*$", ln.strip())
            if m:
                if cur_title:
                    prompt = "\n".join(cur_body).strip() or cur_title
                    sections.append((cur_title, prompt))
                cur_title = m.group(1).strip()
                cur_body = []
            else:
                cur_body.append(ln)
        if cur_title:
            prompt = "\n".join(cur_body).strip() or cur_title
            sections.append((cur_title, prompt))
        if sections:
            return sections

    # If text uses numbered items (`1. ...`, `2) ...`), keep wrapped continuation lines
    # grouped with their numbered question instead of splitting every newline into a fragment.
    numbered_re = re.compile(r"^\s*\d+[.)]\s+(.+?)\s*$")
    bullet_re = re.compile(r"^\s*[-*•]\s+(.+?)\s*$")
    if any(numbered_re.match(ln) for ln in lines):
        grouped: list[str] = []
        current_parts: list[str] = []
        for ln in lines:
            m = numbered_re.match(ln)
            if m:
                if current_parts:
                    grouped.append(" ".join(current_parts))
                current_parts = [m.group(1).strip()]
            elif ln.strip():
                if current_parts:
                    current_parts.append(ln.strip())
                else:
                    current_parts = [ln.strip()]
            else:
                if current_parts:
                    grouped.append(" ".join(current_parts))
                    current_parts = []
        if current_parts:
            grouped.append(" ".join(current_parts))

        items: list[tuple[str, str]] = []
        for cleaned in grouped:
            title = cleaned
            if len(title) > 72:
                title = title[:72].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"
            items.append((title, cleaned))
        return items

    # Otherwise treat each non-empty line (stripping leading bullets) as one question.
    items = []
    for ln in lines:
        m_b = bullet_re.match(ln)
        cleaned = m_b.group(1).strip() if m_b else ln.strip()
        if not cleaned:
            continue
        title = cleaned
        if len(title) > 72:
            title = title[:72].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"
        items.append((title, cleaned))
    return items


class GenerateRequest(BaseModel):
    section_ids: list[str] | None = None


class RegenerateRequest(BaseModel):
    guidance: str | None = None
    selected_source_ids: list[str] | None = None


class PatchSectionRequest(BaseModel):
    draft: str | None = None
    status: Literal["pending", "approved", "edited"] | None = None
    selected_source_ids: list[str] | None = None


class AppState:
    """Shared backend resources wired from `backend/config.py`."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.settings.ensure_storage_dirs()
        self.store = SQLiteStore(self.settings.index_db_path)
        self.embedder = QwenEmbedder(
            model_name=self.settings.embedding_model,
            device=self.settings.embedding_device,
            dtype=self.settings.embedding_dtype,
            max_length=self.settings.embedding_max_length,
            batch_size=self.settings.embedding_batch_size,
            query_instruction=self.settings.query_instruction,
        )
        self.retriever = HybridRetriever(
            store=self.store,
            embedder=self.embedder,
            fusion=self.settings.fusion,
            bm25_weight=self.settings.bm25_weight,
        )
        self._generator: DeepSeekGenerator | None = None
        self._mutation_lock = threading.RLock()

    @contextmanager
    def index_file_lock(self) -> Iterator[None]:
        """Cross-process exclusive lock coordinating API DB mutations with CLI atomic rebuilds."""
        lock_path = self.settings.storage_dir / ".index.lock"
        lock_path.parent.mkdir(parents=True, exist_ok=True)
        with self._mutation_lock:
            fh = lock_path.open("a+", encoding="utf-8")
            try:
                if fcntl is not None:
                    fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
                yield
            finally:
                try:
                    if fcntl is not None:
                        fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                finally:
                    fh.close()

    def get_generator(self) -> DeepSeekGenerator:
        if self._generator is None:
            self._generator = DeepSeekGenerator(
                api_key=self.settings.deepseek_api_key,
                model=self.settings.llm_model,
                base_url=self.settings.llm_base_url,
            )
        return self._generator

    def _load_docs_manifest(self) -> dict[str, dict[str, Any]]:
        path = self.settings.docs_dir / "_manifest.json"
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def _save_docs_manifest(self, manifest: dict[str, dict[str, Any]]) -> None:
        path = self.settings.docs_dir / "_manifest.json"
        path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    def _load_deleted_docs(self) -> set[str]:
        path = self.settings.docs_dir / "_deleted_docs.json"
        if not path.exists():
            return set()
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return {str(x) for x in data} if isinstance(data, list) else set()
        except Exception:
            return set()

    def _save_deleted_docs(self, doc_ids: set[str]) -> None:
        path = self.settings.docs_dir / "_deleted_docs.json"
        path.write_text(json.dumps(sorted(doc_ids), indent=2), encoding="utf-8")

    def _extract_client_ids_from_raw_sources(
        self,
        raw_sources: list[dict[str, Any]],
        allowed_context: str = "",
    ) -> list[str]:
        hits: list[CoreHit] = []
        for s in raw_sources:
            raw_source = s.get("source")
            if raw_source not in ("imported", "approved_draft"):
                raw_source = (
                    "approved_draft"
                    if str(s.get("doc_id", "")).startswith("approved-")
                    or str(s.get("section_id", "")).startswith("approved-")
                    else "imported"
                )
            hits.append(
                CoreHit(
                    section_id=str(s.get("section_id", "")),
                    doc_id=str(s.get("doc_id", "")),
                    doc_title=str(s.get("doc_title", "")),
                    doc_type=str(s.get("doc_type", "other")),
                    section_title=str(s.get("section_title", "")),
                    content=str(s.get("content", "")),
                    source=raw_source,  # type: ignore[arg-type]
                    score=float(s.get("score", 0.0)),
                    raw_cosine=float(s.get("score", 0.0)),
                    rank=int(s.get("rank", 1)),
                    label=str(s.get("citation_id", "S1")),
                    metadata=dict(s.get("metadata") or {}),
                )
            )
        return extract_prior_client_identifiers(hits, allowed_context=allowed_context)

    def reconcile_section_with_store(
        self,
        sec: dict[str, Any],
        live_revisions: dict[str, tuple[str, str, str]] | None = None,
        project_title: str = "",
    ) -> bool:
        """Validate saved source snapshots against the current SQLite DB (existence, content hash, classification).

        Preserves client identifiers BEFORE stripping stale sources and tracks `stale_source_ids` so
        subsequent regeneration/PATCH cannot silently accept replaced content.
        """
        revisions = live_revisions if live_revisions is not None else self.store.get_section_revisions()
        sources = sec.get("sources") or []
        used = sec.get("used_section_ids") or []
        selected = sec.get("selected_source_ids") or []
        allowed_ctx = f"{project_title}\n{sec.get('title', '')}\n{sec.get('prompt', '')}"

        stale_sids: set[str] = set()
        kept_sources: list[dict[str, Any]] = []
        removed_active = False
        reclassified = False
        dirty = False

        # Preserve prior-client identifiers from ALL existing snapshots BEFORE any stale entry is discarded.
        existing_known = list(sec.get("known_client_identifiers") or [])
        extracted_before = self._extract_client_ids_from_raw_sources(sources, allowed_context=allowed_ctx)
        merged_known = list(dict.fromkeys([*existing_known, *extracted_before]))

        for s in sources:
            sid = str(s.get("section_id", ""))
            saved_hash = s.get("content_hash") or section_content_hash(
                str(s.get("section_title", "")),
                str(s.get("content", "")),
            )
            live_entry = revisions.get(sid)
            if live_entry is None or live_entry[0] != saved_hash:
                stale_sids.add(sid)
                if s.get("citation_id") not in (None, "", "—", "-") or sid in selected or sid in used:
                    removed_active = True
            else:
                live_doc_type = _normalize_doc_type(live_entry[1])
                live_source = live_entry[2]
                if _normalize_doc_type(s.get("doc_type")) != live_doc_type or s.get("source") != live_source:
                    s = {**s, "doc_type": live_doc_type, "source": live_source}
                    reclassified = True
                    dirty = True
                kept_sources.append(s)

        if reclassified:
            extracted_after = self._extract_client_ids_from_raw_sources(kept_sources, allowed_context=allowed_ctx)
            merged_known = list(dict.fromkeys([*merged_known, *extracted_after]))

        if merged_known != existing_known:
            sec["known_client_identifiers"] = merged_known
            dirty = True

        # If reclassification exposed a prior-client leak inside the draft, invalidate stale High confidence.
        if reclassified and sec.get("confidence") is not None and merged_known:
            if find_leaked_client_identifiers(
                sec.get("draft") or "",
                [],
                allowed_context=allowed_ctx,
                extra_identifiers=merged_known,
            ):
                sec["confidence"] = None
                dirty = True

        for sid in used:
            if sid not in revisions:
                stale_sids.add(sid)
                removed_active = True

        if stale_sids:
            sec["sources"] = kept_sources
            sec["selected_source_ids"] = [sid for sid in selected if sid not in stale_sids]
            sec["used_section_ids"] = [sid for sid in used if sid not in stale_sids]
            prev_stale = list(sec.get("stale_source_ids") or [])
            sec["stale_source_ids"] = sorted(set(prev_stale) | stale_sids)
            if removed_active and sec.get("confidence") is not None:
                sec["confidence"] = None
            dirty = True
        elif dirty:
            sec["sources"] = kept_sources

        # Also guard against stale confidence if draft citations refer to sources no longer present/selected.
        if sec.get("confidence") is not None:
            draft_cites = set(CITATION_RE.findall(sec.get("draft") or ""))
            if draft_cites:
                raw_sel = sec.get("selected_source_ids")
                sel_set = set(raw_sel) if raw_sel is not None else None
                active_labels = {
                    s["citation_id"]
                    for s in (sec.get("sources") or [])
                    if s.get("citation_id") not in (None, "", "—", "-")
                    and (sel_set is None or s["section_id"] in sel_set)
                }
                if not draft_cites.issubset(active_labels):
                    sec["confidence"] = None
                    dirty = True

        if dirty:
            sec["updated_at"] = _now_iso()
        return dirty

    def reconcile_project_with_store(self, project: dict[str, Any]) -> bool:
        """Reconcile every section in a project against the live SQLite DB."""
        revisions = self.store.get_section_revisions()
        dirty = False
        proj_title = str(project.get("title", ""))
        for sec in project.get("sections", []):
            if self.reconcile_section_with_store(sec, live_revisions=revisions, project_title=proj_title):
                dirty = True
        return dirty

    def invalidate_deleted_doc_references(self, doc_id: str) -> None:
        """Remove a deleted library doc from saved project sections and clear stale confidence."""
        prefix = f"{doc_id}::"
        for path in sorted(self.settings.projects_dir.glob("*.json")):
            project = json.loads(path.read_text(encoding="utf-8"))
            dirty = False
            for sec in project.get("sections", []):
                sources = sec.get("sources") or []
                removed_sids = {
                    s["section_id"]
                    for s in sources
                    if s.get("doc_id") == doc_id or str(s.get("section_id", "")).startswith(prefix)
                }
                selected = sec.get("selected_source_ids") or []
                used = sec.get("used_section_ids") or []
                had_ref = (
                    bool(removed_sids)
                    or any(str(sid).startswith(prefix) for sid in selected)
                    or any(str(sid).startswith(prefix) for sid in used)
                )
                if not had_ref:
                    continue
                removed_was_active = (
                    any(
                        (s.get("doc_id") == doc_id or str(s.get("section_id", "")).startswith(prefix))
                        and s.get("citation_id") not in (None, "", "—", "-")
                        for s in sources
                    )
                    or any(sid in removed_sids or str(sid).startswith(prefix) for sid in selected)
                    or any(sid in removed_sids or str(sid).startswith(prefix) for sid in used)
                )
                sec["sources"] = [
                    s
                    for s in sources
                    if s.get("doc_id") != doc_id and not str(s.get("section_id", "")).startswith(prefix)
                ]
                sec["selected_source_ids"] = [
                    sid for sid in selected if sid not in removed_sids and not str(sid).startswith(prefix)
                ]
                sec["used_section_ids"] = [
                    sid for sid in used if sid not in removed_sids and not str(sid).startswith(prefix)
                ]
                if removed_was_active:
                    sec["confidence"] = None
                sec["updated_at"] = _now_iso()
                dirty = True
            if dirty:
                self.save_project(project)

    def project_path(self, project_id: str) -> Path:
        safe = re.sub(r"[^a-zA-Z0-9_-]", "", project_id)
        return self.settings.projects_dir / f"{safe}.json"

    def save_project(self, project: dict[str, Any]) -> None:
        project["updated_at"] = _now_iso()
        path = self.project_path(project["id"])
        path.write_text(json.dumps(project, indent=2), encoding="utf-8")

    def load_project(self, project_id: str) -> dict[str, Any]:
        path = self.project_path(project_id)
        if not path.exists():
            raise HTTPException(status_code=404, detail=f"Project '{project_id}' not found.")
        return json.loads(path.read_text(encoding="utf-8"))

    def find_section(self, section_id: str) -> tuple[dict[str, Any], dict[str, Any]]:
        for path in sorted(self.settings.projects_dir.glob("*.json")):
            project = json.loads(path.read_text(encoding="utf-8"))
            for sec in project.get("sections", []):
                if sec["id"] == section_id:
                    return project, sec
        raise HTTPException(status_code=404, detail=f"Section '{section_id}' not found.")

    def _run_draft_pipeline(
        self,
        sec: dict[str, Any],
        guidance: str = "",
        selected_source_ids: list[str] | None = None,
        project_title: str = "",
    ) -> dict[str, Any]:
        if selected_source_ids is not None and len(selected_source_ids) == 0:
            raise HTTPException(
                status_code=400,
                detail="Select at least one historical source before regenerating.",
            )
        include_ids = set(selected_source_ids) if selected_source_ids is not None else None
        # Retrieve fresh hits (keeping optional user include/exclude filter for Regenerate).
        hits = self.retriever.search(
            query=sec["prompt"],
            section_title=sec["title"],
            top_k=self.settings.top_k,
            include_section_ids=include_ids,
        )
        # Keep existing sources visible if the user filtered down to a subset so they can re-enable later.
        existing_sources = sec.get("sources") or []
        generator = self.get_generator()
        draft_out = generator.draft(
            DraftInput(question=sec["prompt"], section_title=sec["title"], sources=hits, guidance=guidance)
        )
        if not isinstance(draft_out.draft, str) or not draft_out.draft.strip():
            raise ValueError("Model returned an empty or malformed draft; existing section was preserved.")
        claims = generator.verify_claims(draft_out.draft, hits)
        allowed_ctx = f"{project_title}\n{sec['title']}\n{sec['prompt']}"
        new_client_ids = extract_prior_client_identifiers(hits, allowed_context=allowed_ctx)
        merged_client_ids = list(dict.fromkeys([*(sec.get("known_client_identifiers") or []), *new_client_ids]))
        conf = score_draft(
            draft_out.draft,
            hits,
            claims,
            settings=self.settings,
            allowed_context=allowed_ctx,
            extra_client_identifiers=merged_client_ids,
        )

        api_hits = [_to_api_hit(h) for h in hits]
        if include_ids and existing_sources:
            seen_ids = {h["section_id"] for h in api_hits}
            next_rank = len(api_hits) + 1
            for old in existing_sources:
                if old["section_id"] not in seen_ids:
                    api_hits.append({**old, "citation_id": f"—", "rank": next_rank})
                    next_rank += 1

        sec["draft"] = draft_out.draft
        sec["used_section_ids"] = draft_out.used_section_ids
        sec["sources"] = api_hits
        sec["selected_source_ids"] = (
            [sid for sid in selected_source_ids] if selected_source_ids else [h.section_id for h in hits]
        )
        sec["stale_source_ids"] = []
        sec["known_client_identifiers"] = merged_client_ids
        sec["confidence"] = _to_api_confidence(conf, self.settings, missing_details=draft_out.missing_details)
        sec["guidance"] = guidance or None
        sec["status"] = "pending"
        sec["updated_at"] = _now_iso()
        return sec


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or load_settings()
    state = AppState(cfg)
    app = FastAPI(title="HistRag API", version="0.1.0")
    app.state.histrag = state

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        docs = state.store.list_documents()
        sec_count = state.store.section_count()
        return {
            "status": "ok" if cfg.deepseek_api_key else "degraded",
            "embedding_model": cfg.embedding_model,
            "device": state.embedder.device,
            "fusion": cfg.fusion,
            "llm_model": cfg.llm_model,
            "document_count": len(docs),
            "section_count": sec_count,
        }

    @app.get("/api/library")
    def get_library() -> dict[str, Any]:
        docs = state.store.list_documents()
        return {
            "documents": [
                {
                    "id": d.id,
                    "title": d.title,
                    "doc_type": _normalize_doc_type(d.doc_type),
                    "source": d.source,
                    "filename": d.filename,
                    "section_count": d.section_count,
                    "created_at": d.created_at,
                }
                for d in docs
            ],
            "total_sections": state.store.section_count(),
        }

    @app.post("/api/library/ingest")
    async def ingest_document(
        doc_type: str = Form("other"),
        title: str | None = Form(None),
        text: str | None = Form(None),
        file: UploadFile | None = File(None),
    ) -> dict[str, Any]:
        if file is not None and file.filename:
            raw_bytes = await file.read()
            ext = Path(file.filename).suffix.lower()
            if ext not in SUPPORTED_EXTENSIONS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Unsupported file type '{ext}'. Use .md, .txt, .pdf, or .docx.",
                )
            extracted = parse_bytes(file.filename, raw_bytes)
            saved_name = f"{_slug(Path(file.filename).stem)}-{uuid.uuid4().hex[:6]}{ext}"
            (cfg.docs_dir / saved_name).write_bytes(raw_bytes)
            doc_title = (title or Path(file.filename).stem.replace("_", " ").replace("-", " ").title()).strip()
            doc_id = f"doc-{_slug(Path(file.filename).stem)}-{uuid.uuid4().hex[:6]}"
            filename = saved_name
        elif text and text.strip():
            extracted = text.strip()
            doc_title = (title or "Pasted Historical Document").strip()
            doc_id = f"doc-{_slug(doc_title)}-{uuid.uuid4().hex[:6]}"
            saved_name = f"{doc_id}.md"
            (cfg.docs_dir / saved_name).write_text(extracted, encoding="utf-8")
            filename = saved_name
        else:
            raise HTTPException(status_code=400, detail="Provide either a file upload or pasted text.")

        norm_doc_type = _normalize_doc_type(doc_type)
        manifest = state._load_docs_manifest()
        manifest[filename] = {
            "doc_id": doc_id,
            "title": doc_title,
            "doc_type": norm_doc_type,
            "min_chars": IMPORTED_DOC_MIN_CHARS,
        }
        state._save_docs_manifest(manifest)

        doc, secs = chunk_document(
            doc_id=doc_id,
            doc_title=doc_title,
            text=extracted,
            doc_type=norm_doc_type,
            source="imported",
            filename=filename,
            min_chars=IMPORTED_DOC_MIN_CHARS,
        )
        vecs = state.embedder.embed_documents(
            [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
        )
        for sec, vec in zip(secs, vecs, strict=True):
            sec.embedding = vec
        with state.index_file_lock():
            deleted = state._load_deleted_docs()
            if doc_id in deleted:
                deleted.discard(doc_id)
                state._save_deleted_docs(deleted)
            state.store.upsert_document(doc, secs)
            state.retriever.refresh()

        return {
            "document": {
                "id": doc.id,
                "title": doc.title,
                "doc_type": _normalize_doc_type(doc.doc_type),
                "source": doc.source,
                "filename": doc.filename,
                "section_count": len(secs),
                "created_at": doc.created_at,
            },
            "sections_indexed": len(secs),
        }

    @app.delete("/api/library/{doc_id}", status_code=204)
    def delete_document(doc_id: str) -> Response:
        with state.index_file_lock():
            docs_by_id = {d.id: d for d in state.store.list_documents()}
            target = docs_by_id.get(doc_id)
            if target and target.filename:
                if target.source == "approved_draft":
                    f_path = cfg.approved_dir / target.filename
                    if f_path.exists():
                        f_path.unlink()
                else:
                    f_path = cfg.docs_dir / target.filename
                    if f_path.exists():
                        f_path.unlink()
                    manifest = state._load_docs_manifest()
                    if manifest.pop(target.filename, None) is not None:
                        state._save_docs_manifest(manifest)
            # Persist deletion tombstone so built-in corpus docs stay deleted across CLI rebuilds.
            deleted = state._load_deleted_docs()
            deleted.add(doc_id)
            state._save_deleted_docs(deleted)
            state.store.delete_document(doc_id)
            state.retriever.refresh()
            state.invalidate_deleted_doc_references(doc_id)
        return Response(status_code=204)

    @app.get("/api/projects")
    def list_projects() -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        for path in sorted(cfg.projects_dir.glob("*.json")):
            proj = json.loads(path.read_text(encoding="utf-8"))
            secs = proj.get("sections", [])
            items.append(
                {
                    "id": proj["id"],
                    "title": proj["title"],
                    "section_count": len(secs),
                    "approved_count": sum(1 for s in secs if s.get("status") == "approved"),
                    "created_at": proj["created_at"],
                    "updated_at": proj["updated_at"],
                }
            )
        items.sort(key=lambda x: x["updated_at"], reverse=True)
        return items

    @app.post("/api/projects")
    async def create_project(
        title: str = Form(...),
        questions_text: str | None = Form(None),
        file: UploadFile | None = File(None),
    ) -> dict[str, Any]:
        raw_text = ""
        if file is not None and file.filename:
            raw_bytes = await file.read()
            try:
                raw_text = parse_bytes(file.filename, raw_bytes)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
        elif questions_text and questions_text.strip():
            raw_text = questions_text.strip()
        else:
            raise HTTPException(status_code=400, detail="Paste questions/headings or upload a target file.")

        pairs = _split_target_questions(raw_text)
        if not pairs:
            raise HTTPException(status_code=400, detail="No sections or questions found in input.")

        now = _now_iso()
        proj_id = f"proj-{_slug(title)[:24]}-{uuid.uuid4().hex[:6]}"
        sections = [
            {
                "id": f"{proj_id}-s{idx:02d}",
                "project_id": proj_id,
                "title": sec_title,
                "prompt": sec_prompt,
                "position": idx,
                "status": "pending",
                "draft": "",
                "used_section_ids": [],
                "sources": [],
                "selected_source_ids": [],
                "confidence": None,
                "saved_to_library": False,
                "guidance": None,
                "updated_at": now,
            }
            for idx, (sec_title, sec_prompt) in enumerate(pairs, start=1)
        ]
        project = {
            "id": proj_id,
            "title": title.strip(),
            "sections": sections,
            "created_at": now,
            "updated_at": now,
        }
        state.save_project(project)
        return project

    @app.get("/api/projects/{project_id}")
    def get_project(project_id: str) -> dict[str, Any]:
        with state._mutation_lock:
            project = state.load_project(project_id)
            if state.reconcile_project_with_store(project):
                state.save_project(project)
            return project

    @app.post("/api/projects/{project_id}/generate")
    def generate_project(project_id: str, payload: GenerateRequest | None = None) -> dict[str, Any]:
        project = state.load_project(project_id)
        target_ids = set(payload.section_ids) if payload and payload.section_ids else None
        updated_by_id: dict[str, dict[str, Any]] = {}
        try:
            for sec in project["sections"]:
                if target_ids is None or sec["id"] in target_ids:
                    sec_copy = dict(sec)
                    state._run_draft_pipeline(sec_copy, project_title=project["title"])
                    updated_by_id[sec_copy["id"]] = sec_copy
        except ValueError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        with state._mutation_lock:
            # Reload latest project from disk so concurrent edits to untouched sections are preserved.
            latest = state.load_project(project_id)
            latest["sections"] = [updated_by_id.get(s["id"], s) for s in latest["sections"]]
            state.reconcile_project_with_store(latest)
            state.save_project(latest)
        return latest

    @app.post("/api/sections/{section_id}/regenerate")
    def regenerate_section(section_id: str, payload: RegenerateRequest) -> dict[str, Any]:
        project, sec = state.find_section(section_id)
        if payload.selected_source_ids is not None:
            if len(payload.selected_source_ids) == 0:
                raise HTTPException(
                    status_code=400,
                    detail="Select at least one historical source before regenerating.",
                )
            live_revisions = state.store.get_section_revisions()
            saved_by_sid = {s["section_id"]: s for s in (sec.get("sources") or [])}
            stale_known = set(sec.get("stale_source_ids") or [])
            for sid in payload.selected_source_ids:
                if sid in stale_known:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Selected source '{sid}' changed or was removed since this draft was created. Refresh and reselect sources.",
                    )
                live_entry = live_revisions.get(sid)
                if live_entry is None:
                    raise HTTPException(
                        status_code=409,
                        detail=f"Selected source '{sid}' was removed from the library. Refresh and reselect sources.",
                    )
                saved = saved_by_sid.get(sid)
                if saved is not None:
                    saved_hash = saved.get("content_hash") or section_content_hash(
                        str(saved.get("section_title", "")),
                        str(saved.get("content", "")),
                    )
                    if live_entry[0] != saved_hash:
                        raise HTTPException(
                            status_code=409,
                            detail=f"Selected source '{sid}' changed content since this draft was created. Refresh and reselect sources.",
                        )

        sec_copy = dict(sec)
        try:
            state._run_draft_pipeline(
                sec_copy,
                guidance=(payload.guidance or "").strip(),
                selected_source_ids=payload.selected_source_ids,
                project_title=project["title"],
            )
        except ValueError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        with state._mutation_lock:
            latest = state.load_project(project["id"])
            latest["sections"] = [sec_copy if s["id"] == section_id else s for s in latest["sections"]]
            state.reconcile_project_with_store(latest)
            state.save_project(latest)
            for s in latest["sections"]:
                if s["id"] == section_id:
                    return s
        return sec_copy

    @app.patch("/api/sections/{section_id}")
    def patch_section(section_id: str, payload: PatchSectionRequest) -> dict[str, Any]:
        with state._mutation_lock:
            project, sec = state.find_section(section_id)
            state.reconcile_section_with_store(sec, project_title=project["title"])
            if payload.draft is not None:
                if payload.draft.strip() != (sec.get("draft") or "").strip():
                    # Human edited the draft text: invalidate stale AI confidence so it never misleads.
                    sec["confidence"] = None
                sec["draft"] = payload.draft
            if payload.status is not None:
                sec["status"] = payload.status
            if payload.selected_source_ids is not None:
                known_source_ids = {s["section_id"] for s in (sec.get("sources") or [])}
                stale_known = set(sec.get("stale_source_ids") or [])
                filtered_selected = [
                    sid
                    for sid in payload.selected_source_ids
                    if sid not in stale_known and (not known_source_ids or sid in known_source_ids)
                ]
                # If sources were reconciled to empty because all old sources became stale, do not keep stale IDs.
                if not known_source_ids and stale_known:
                    filtered_selected = [sid for sid in payload.selected_source_ids if sid not in stale_known]
                active_cite_map = {
                    s["citation_id"]: s["section_id"]
                    for s in (sec.get("sources") or [])
                    if s.get("citation_id") not in (None, "", "—", "-")
                }
                draft_text = sec.get("draft") or ""
                cited_sids = {
                    active_cite_map[lbl]
                    for lbl in CITATION_RE.findall(draft_text)
                    if lbl in active_cite_map
                } | set(sec.get("used_section_ids") or [])
                new_selected = set(filtered_selected)
                if (cited_sids and not cited_sids.issubset(new_selected)) or (
                    bool(active_cite_map) and not new_selected
                ):
                    # A cited source was removed from selection: invalidate stale AI confidence.
                    sec["confidence"] = None
                sec["selected_source_ids"] = filtered_selected
            sec["updated_at"] = _now_iso()
            state.save_project(project)
            return sec

    @app.post("/api/sections/{section_id}/save-to-library")
    def save_to_library(section_id: str) -> dict[str, Any]:
        with state._mutation_lock:
            project, sec = state.find_section(section_id)
            reconciled = state.reconcile_section_with_store(sec, project_title=project["title"])
            if reconciled:
                state.save_project(project)
            draft_cites = set(CITATION_RE.findall(sec.get("draft") or ""))
            active_labels = {
                s["citation_id"]
                for s in (sec.get("sources") or [])
                if s.get("citation_id") not in (None, "", "—", "-")
            }
            if draft_cites and not draft_cites.issubset(active_labels):
                raise HTTPException(
                    status_code=409,
                    detail="Cited source(s) were removed or modified since this section was approved. Review before saving to the library.",
                )
            if sec.get("status") != "approved":
                raise HTTPException(
                    status_code=400,
                    detail="Approve this section before saving it to the historical library.",
                )
            body = (sec.get("draft") or "").strip()
            if not body:
                raise HTTPException(status_code=400, detail="Cannot save an empty draft to the library.")
            project_id = project["id"]
            safe_project_title = project["title"].replace("\r", " ").replace("\n", " ").strip()
            sec_title = sec["title"]
            sec_id_val = sec["id"]

        doc_id = f"approved-{_slug(sec_id_val)}"
        filename = f"{doc_id}.md"
        safe_title = f"{safe_project_title} — {sec_title}".replace("\r", " ").replace("\n", " ").strip()
        frontmatter = (
            "---\n"
            f"doc_id: {doc_id}\n"
            f"title: {json.dumps(safe_title)}\n"
            "doc_type: other\n"
            f"project_id: {project_id}\n"
            f"project_title: {json.dumps(safe_project_title)}\n"
            f"section_id: {sec_id_val}\n"
            f"min_chars: {APPROVED_DRAFT_MIN_CHARS}\n"
            "---\n\n"
        )
        doc, secs = chunk_document(
            doc_id=doc_id,
            doc_title=safe_title,
            text=body,
            doc_type="other",
            source="approved_draft",
            filename=filename,
            metadata={
                "project_id": project_id,
                "project_title": safe_project_title,
                "section_id": sec_id_val,
            },
            min_chars=APPROVED_DRAFT_MIN_CHARS,
        )
        vecs = state.embedder.embed_documents(
            [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
        )
        for s, vec in zip(secs, vecs, strict=True):
            s.embedding = vec

        # Reload latest project under lock before publishing so concurrent edits to other sections
        # are preserved and mid-flight deletions/edits to this section are caught.
        with state.index_file_lock():
            latest_project = state.load_project(project_id)
            latest_sec = next((s for s in latest_project.get("sections", []) if s["id"] == section_id), None)
            if latest_sec is None:
                raise HTTPException(status_code=404, detail=f"Section '{section_id}' not found.")
            state.reconcile_section_with_store(latest_sec, project_title=latest_project["title"])
            latest_cites = set(CITATION_RE.findall(latest_sec.get("draft") or ""))
            latest_active = {
                s["citation_id"]
                for s in (latest_sec.get("sources") or [])
                if s.get("citation_id") not in (None, "", "—", "-")
            }
            if (
                latest_sec.get("status") != "approved"
                or (latest_sec.get("draft") or "").strip() != body
                or (latest_cites and not latest_cites.issubset(latest_active))
            ):
                state.save_project(latest_project)
                raise HTTPException(
                    status_code=409,
                    detail="Section or its cited sources changed while saving to the library. Review and retry.",
                )

            (cfg.approved_dir / filename).write_text(frontmatter + body + "\n", encoding="utf-8")
            deleted = state._load_deleted_docs()
            if doc_id in deleted:
                deleted.discard(doc_id)
                state._save_deleted_docs(deleted)
            state.store.upsert_document(doc, secs)
            state.retriever.refresh()

            latest_sec["saved_to_library"] = True
            latest_sec["updated_at"] = _now_iso()
            state.save_project(latest_project)
            total_sections = state.store.section_count()

        return {
            "section_id": sec_id_val,
            "doc_id": doc_id,
            "filename": filename,
            "total_sections": total_sections,
        }

    @app.get("/api/projects/{project_id}/export")
    def export_project(
        project_id: str,
        format: Literal["md", "docx"] = Query("md"),
        include_appendix: bool = Query(True),
    ) -> Response:
        with state._mutation_lock:
            project = state.load_project(project_id)
            if state.reconcile_project_with_store(project):
                state.save_project(project)
        export_sections: list[ExportSection] = []
        for sec in project.get("sections", []):
            raw_selected = sec.get("selected_source_ids")
            selected_set = set(raw_selected) if raw_selected is not None else None
            hits = []
            for s in sec.get("sources") or []:
                if s.get("citation_id") in (None, "", "—", "-"):
                    continue
                if selected_set is not None and s["section_id"] not in selected_set:
                    continue
                raw_source = s.get("source")
                if raw_source not in ("imported", "approved_draft"):
                    raw_source = (
                        "approved_draft"
                        if str(s.get("doc_id", "")).startswith("approved-")
                        or str(s.get("section_id", "")).startswith("approved-")
                        else "imported"
                    )
                hits.append(
                    CoreHit(
                        section_id=s["section_id"],
                        doc_id=s["doc_id"],
                        doc_title=s["doc_title"],
                        doc_type=s.get("doc_type", "other"),
                        section_title=s["section_title"],
                        content=s["content"],
                        source=raw_source,  # type: ignore[arg-type]
                        score=float(s["score"]),
                        raw_cosine=float(s["score"]),
                        rank=int(s["rank"]),
                        label=s["citation_id"],
                        metadata=dict(s.get("metadata") or {}),
                    )
                )
            conf_obj = None
            raw_conf = sec.get("confidence")
            draft_text = sec.get("draft", "") or ""
            draft_cited_labels = set(CITATION_RE.findall(draft_text))
            hit_labels = {h.label for h in hits}
            hit_section_ids = {h.section_id for h in hits}
            used_ids = set(sec.get("used_section_ids") or [])
            citations_intact = draft_cited_labels.issubset(hit_labels) and used_ids.issubset(hit_section_ids)
            if isinstance(raw_conf, dict) and citations_intact:
                level = str(raw_conf.get("level", "low")).capitalize()
                badge = level if level in ("High", "Medium", "Low") else "Low"
                conf_obj = CoreConfidence(
                    score=float(raw_conf.get("overall", 0.0)),
                    badge=badge,  # type: ignore[arg-type]
                    retrieval_score=float(raw_conf.get("retrieval_score", 0.0)),
                    grounding_score=float(raw_conf.get("grounding_score", 0.0)),
                    verification_score=float(raw_conf.get("verification_score", 0.0)),
                    raw_cosine_avg=0.0,
                    valid_citations_count=len(sec.get("used_section_ids") or []),
                )
            export_sections.append(
                ExportSection(
                    title=sec["title"],
                    prompt=sec.get("prompt", ""),
                    draft=sec.get("draft", "") or "[TBD: not yet drafted]",
                    status=sec.get("status", "pending"),
                    confidence=conf_obj,
                    sources=hits,
                    extra_redacted_clients=list(sec.get("known_client_identifiers") or []),
                )
            )

        stem = _slug(project["title"]) or "histrag-export"
        if format == "docx":
            data = export_docx(project["title"], export_sections, include_appendix=include_appendix)
            return Response(
                content=data,
                media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                headers={"Content-Disposition": f'attachment; filename="{stem}.docx"'},
            )
        md_text = export_markdown(project["title"], export_sections, include_appendix=include_appendix)
        return Response(
            content=md_text,
            media_type="text/markdown; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{stem}.md"'},
        )

    # Serve built Vite React frontend (`web/dist/`) from the same port in production.
    dist_dir = cfg.root_dir / "web" / "dist"
    assets_dir = dist_dir / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> Response:
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found.")
        if dist_dir.exists():
            candidate = (dist_dir / full_path).resolve()
            if full_path and candidate.is_file() and dist_dir.resolve() in candidate.parents:
                return FileResponse(str(candidate))
            index_file = dist_dir / "index.html"
            if index_file.exists():
                return FileResponse(str(index_file))
        return Response(
            content="HistRag API is running. Build the frontend with `npm --prefix web run build`.",
            media_type="text/plain",
        )

    return app


app = create_app()
