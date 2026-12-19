"""Thin FastAPI wrapper around `backend/core/` serving `/api/*` and `web/dist/`.

All RAG logic lives in `backend/core/`; this file handles HTTP routing, JSON
project persistence (`storage/projects/<id>.json`), source-of-truth file writes
(`storage/docs/` and `storage/approved/`), and field mapping to `web/src/types.ts`.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from backend.config import Settings, load_settings
from backend.core.chunk import chunk_document, format_section_text
from backend.core.confidence import score_draft
from backend.core.embed import QwenEmbedder
from backend.core.export import export_docx, export_markdown
from backend.core.generate import DeepSeekGenerator
from backend.core.parse import SUPPORTED_EXTENSIONS, parse_bytes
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
    return {
        "citation_id": hit.label,
        "section_id": hit.section_id,
        "doc_id": hit.doc_id,
        "doc_title": hit.doc_title,
        "doc_type": _normalize_doc_type(hit.doc_type),
        "section_title": hit.section_title,
        "content": hit.content,
        "score": round(hit.raw_cosine, 4),
        "rank": hit.rank,
    }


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

    # Otherwise treat each non-empty line (stripping leading bullets/numbers) as one question.
    items: list[tuple[str, str]] = []
    for ln in lines:
        cleaned = re.sub(r"^(?:[-*•]|\d+[.)])\s+", "", ln.strip()).strip()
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

    def get_generator(self) -> DeepSeekGenerator:
        if self._generator is None:
            self._generator = DeepSeekGenerator(
                api_key=self.settings.deepseek_api_key,
                model=self.settings.llm_model,
                base_url=self.settings.llm_base_url,
            )
        return self._generator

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
    ) -> dict[str, Any]:
        include_ids = set(selected_source_ids) if selected_source_ids else None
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
        claims = generator.verify_claims(draft_out.draft, hits)
        conf = score_draft(draft_out.draft, hits, claims, settings=self.settings)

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

        doc, secs = chunk_document(
            doc_id=doc_id,
            doc_title=doc_title,
            text=extracted,
            doc_type=_normalize_doc_type(doc_type),
            source="imported",
            filename=filename,
            min_chars=20,
        )
        vecs = state.embedder.embed_documents(
            [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
        )
        for sec, vec in zip(secs, vecs, strict=True):
            sec.embedding = vec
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
        state.store.delete_document(doc_id)
        state.retriever.refresh()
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
        return state.load_project(project_id)

    @app.post("/api/projects/{project_id}/generate")
    def generate_project(project_id: str, payload: GenerateRequest | None = None) -> dict[str, Any]:
        project = state.load_project(project_id)
        target_ids = set(payload.section_ids) if payload and payload.section_ids else None
        try:
            for sec in project["sections"]:
                if target_ids is None or sec["id"] in target_ids:
                    state._run_draft_pipeline(sec)
        except ValueError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        state.save_project(project)
        return project

    @app.post("/api/sections/{section_id}/regenerate")
    def regenerate_section(section_id: str, payload: RegenerateRequest) -> dict[str, Any]:
        project, sec = state.find_section(section_id)
        try:
            state._run_draft_pipeline(
                sec,
                guidance=(payload.guidance or "").strip(),
                selected_source_ids=payload.selected_source_ids,
            )
        except ValueError as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc
        state.save_project(project)
        return sec

    @app.patch("/api/sections/{section_id}")
    def patch_section(section_id: str, payload: PatchSectionRequest) -> dict[str, Any]:
        project, sec = state.find_section(section_id)
        if payload.draft is not None:
            sec["draft"] = payload.draft
        if payload.status is not None:
            sec["status"] = payload.status
        if payload.selected_source_ids is not None:
            sec["selected_source_ids"] = payload.selected_source_ids
        sec["updated_at"] = _now_iso()
        state.save_project(project)
        return sec

    @app.post("/api/sections/{section_id}/save-to-library")
    def save_to_library(section_id: str) -> dict[str, Any]:
        project, sec = state.find_section(section_id)
        body = (sec.get("draft") or "").strip()
        if not body:
            raise HTTPException(status_code=400, detail="Cannot save an empty draft to the library.")

        doc_id = f"approved-{_slug(sec['id'])}"
        filename = f"{doc_id}.md"
        frontmatter = (
            "---\n"
            f"doc_id: {doc_id}\n"
            f"title: \"{project['title']} — {sec['title']}\"\n"
            "doc_type: other\n"
            f"project_id: {project['id']}\n"
            f"section_id: {sec['id']}\n"
            "---\n\n"
        )
        (cfg.approved_dir / filename).write_text(frontmatter + body + "\n", encoding="utf-8")

        doc, secs = chunk_document(
            doc_id=doc_id,
            doc_title=f"{project['title']} — {sec['title']}",
            text=body,
            doc_type="other",
            source="approved_draft",
            filename=filename,
            metadata={"project_id": project["id"], "section_id": sec["id"]},
            min_chars=10,
        )
        vecs = state.embedder.embed_documents(
            [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
        )
        for s, vec in zip(secs, vecs, strict=True):
            s.embedding = vec
        state.store.upsert_document(doc, secs)
        state.retriever.refresh()

        sec["saved_to_library"] = True
        sec["updated_at"] = _now_iso()
        state.save_project(project)
        return {
            "section_id": sec["id"],
            "doc_id": doc_id,
            "filename": filename,
            "total_sections": state.store.section_count(),
        }

    @app.get("/api/projects/{project_id}/export")
    def export_project(
        project_id: str,
        format: Literal["md", "docx"] = Query("md"),
        include_appendix: bool = Query(True),
    ) -> Response:
        project = state.load_project(project_id)
        export_sections: list[ExportSection] = []
        for sec in project.get("sections", []):
            hits = [
                CoreHit(
                    section_id=s["section_id"],
                    doc_id=s["doc_id"],
                    doc_title=s["doc_title"],
                    doc_type=s.get("doc_type", "other"),
                    section_title=s["section_title"],
                    content=s["content"],
                    source="imported",
                    score=float(s["score"]),
                    raw_cosine=float(s["score"]),
                    rank=int(s["rank"]),
                    label=s["citation_id"],
                )
                for s in (sec.get("sources") or [])
            ]
            conf_obj = None
            raw_conf = sec.get("confidence")
            if isinstance(raw_conf, dict):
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
