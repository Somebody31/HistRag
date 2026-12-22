"""Command-line interface for HistRag Slice 1.

Commands:
    uv run python -m backend.cli ingest
    uv run python -m backend.cli draft "<question>" [--out path.md|.docx]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

try:
    import fcntl
except ImportError:  # pragma: no cover - non-POSIX fallback
    fcntl = None  # type: ignore[assignment]

from backend.config import Settings, load_settings
from backend.core.chunk import (
    APPROVED_DRAFT_MIN_CHARS,
    IMPORTED_DOC_MIN_CHARS,
    chunk_document,
    format_section_text,
    load_corpus_json,
    parse_frontmatter,
)
from backend.core.confidence import score_draft
from backend.core.embed import QwenEmbedder
from backend.core.export import write_export
from backend.core.generate import DeepSeekGenerator
from backend.core.parse import SUPPORTED_EXTENSIONS, parse_file
from backend.core.retrieve import HybridRetriever
from backend.core.store import SQLiteStore
from backend.core.types import DraftInput, ExportSection, HistoricalDoc, SectionRecord


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "doc"


def _load_prior_db_doc_metadata(db_path: Path) -> dict[str, dict[str, str]]:
    """Recover existing doc metadata by filename from the previous index.db for legacy imports lacking a manifest."""
    if not db_path.exists():
        return {}
    by_filename: dict[str, dict[str, str]] = {}
    store: SQLiteStore | None = None
    try:
        store = SQLiteStore(db_path)
        for d in store.list_documents():
            if d.filename and d.source == "imported":
                by_filename[d.filename] = {
                    "doc_id": d.id,
                    "title": d.title,
                    "doc_type": d.doc_type,
                }
    except Exception:
        return {}
    finally:
        if store is not None:
            store.close()
    return by_filename


def _load_deleted_doc_ids(settings: Settings) -> set[str]:
    path = settings.docs_dir / "_deleted_docs.json"
    if not path.exists():
        return set()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return {str(x) for x in data} if isinstance(data, list) else set()
    except Exception:
        return set()


def _infer_legacy_doc_type(stem: str, text: str) -> str:
    """Conservatively infer sensitive doc types when a legacy import has neither manifest nor reliable prior DB metadata."""
    norm_stem = re.sub(r"[_-]+", " ", stem)
    probe = f"{norm_stem}\n{text[:300]}"
    if re.search(r"\bproposal\b", probe, re.IGNORECASE):
        return "proposal"
    if re.search(r"\b(?:rfp|questionnaire|prepared\s+for)\b", probe, re.IGNORECASE):
        return "rfp"
    return "other"


def _normalize_legacy_doc_id(raw_id: str, fallback_doc_id: str) -> str:
    """Repair legacy double-prefixed IDs (`doc-doc-...`) produced by older CLI rebuilds."""
    cleaned = raw_id.strip()
    if not cleaned:
        return fallback_doc_id
    while cleaned.startswith("doc-doc-"):
        cleaned = cleaned[len("doc-") :]
    return cleaned


def collect_source_documents(settings: Settings) -> list[tuple[HistoricalDoc, list[SectionRecord]]]:
    """Gather docs from `data/corpus.json`, `storage/docs/`, and `storage/approved/`."""
    bundles: list[tuple[HistoricalDoc, list[SectionRecord]]] = []
    deleted_doc_ids = _load_deleted_doc_ids(settings)

    if settings.corpus_path.exists():
        for doc, secs in load_corpus_json(settings.corpus_path):
            if doc.id not in deleted_doc_ids:
                bundles.append((doc, secs))

    if settings.docs_dir.exists():
        manifest_path = settings.docs_dir / "_manifest.json"
        manifest: dict[str, dict[str, object]] = {}
        if manifest_path.exists():
            try:
                raw_m = json.loads(manifest_path.read_text(encoding="utf-8"))
                if isinstance(raw_m, dict):
                    manifest = raw_m
            except Exception:
                manifest = {}

        prior_db_meta = _load_prior_db_doc_metadata(settings.index_db_path)

        for path in sorted(settings.docs_dir.iterdir()):
            if not path.is_file() or path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            text = parse_file(path)
            entry = manifest.get(path.name) or {}
            prev = prior_db_meta.get(path.name) or {}
            stem_slug = _slug(path.stem)
            fallback_doc_id = stem_slug if stem_slug.startswith("doc-") else f"doc-{stem_slug}"
            raw_doc_id = str(entry.get("doc_id") or prev.get("doc_id") or fallback_doc_id)
            doc_id = _normalize_legacy_doc_id(raw_doc_id, fallback_doc_id)
            doc_title = str(
                entry.get("title")
                or prev.get("title")
                or path.stem.replace("_", " ").replace("-", " ").title()
            )
            inferred_type = _infer_legacy_doc_type(f"{path.stem} {doc_title}", text)
            if entry.get("doc_type"):
                doc_type = str(entry["doc_type"])
            elif prev.get("doc_type") and prev.get("doc_type") != "other":
                doc_type = str(prev["doc_type"])
            else:
                # If prior DB was rebuilt by old CLI (`other` / `doc-doc-`), still recover sensitive RFP/proposal types!
                doc_type = inferred_type
            try:
                doc_min_chars = int(entry.get("min_chars", IMPORTED_DOC_MIN_CHARS))
            except (TypeError, ValueError):
                doc_min_chars = IMPORTED_DOC_MIN_CHARS
            bundles.append(
                chunk_document(
                    doc_id=doc_id,
                    doc_title=doc_title,
                    text=text,
                    doc_type=doc_type,
                    source="imported",
                    filename=path.name,
                    min_chars=doc_min_chars,
                )
            )

    if settings.approved_dir.exists():
        for path in sorted(settings.approved_dir.iterdir()):
            if not path.is_file() or path.suffix.lower() not in {".md", ".markdown", ".txt"}:
                continue
            raw = path.read_text(encoding="utf-8", errors="replace")
            meta, body = parse_frontmatter(raw)
            doc_id = meta.get("doc_id") or f"approved-{_slug(path.stem)}"
            if doc_id in deleted_doc_ids:
                continue
            doc_title = meta.get("title") or path.stem.replace("_", " ").replace("-", " ").title()
            doc_type = meta.get("doc_type") or "approved_response"
            try:
                approved_min_chars = int(meta.get("min_chars", APPROVED_DRAFT_MIN_CHARS))
            except (TypeError, ValueError):
                approved_min_chars = APPROVED_DRAFT_MIN_CHARS
            bundles.append(
                chunk_document(
                    doc_id=doc_id,
                    doc_title=doc_title,
                    text=body.strip(),
                    doc_type=doc_type,
                    source="approved_draft",
                    filename=path.name,
                    metadata=meta,
                    min_chars=approved_min_chars,
                )
            )

    return bundles


@contextmanager
def _index_file_lock(settings: Settings) -> Iterator[None]:
    """Cross-process exclusive lock coordinating CLI atomic rebuilds with API mutations."""
    lock_path = settings.storage_dir / ".index.lock"
    lock_path.parent.mkdir(parents=True, exist_ok=True)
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


def _source_snapshot_signature(settings: Settings) -> tuple[tuple[str, int, int], ...]:
    """Capture a lightweight `(path, mtime_ns, size)` fingerprint of source files and tombstones."""
    entries: list[tuple[str, int, int]] = []
    for folder in (settings.docs_dir, settings.approved_dir):
        if folder.exists():
            for p in sorted(folder.iterdir()):
                if p.is_file():
                    try:
                        st = p.stat()
                        entries.append((str(p), st.st_mtime_ns, st.st_size))
                    except OSError:
                        pass
    if settings.corpus_path.exists():
        try:
            st = settings.corpus_path.stat()
            entries.append((str(settings.corpus_path), st.st_mtime_ns, st.st_size))
        except OSError:
            pass
    return tuple(entries)


def cmd_ingest(settings: Settings) -> int:
    """Rebuild disposable `storage/index.db` atomically from all source-of-truth files."""
    settings.ensure_storage_dirs()
    t0 = time.perf_counter()

    embedder: QwenEmbedder | None = None
    embed_s = 0.0

    # Retry cleanly if a concurrent API upload/delete modified source files while embeddings were computing.
    for _attempt in range(3):
        pre_snap = _source_snapshot_signature(settings)
        bundles = collect_source_documents(settings)
        if not bundles:
            with _index_file_lock(settings):
                if _source_snapshot_signature(settings) != pre_snap:
                    continue
                tmp_empty = settings.index_db_path.with_name(f"{settings.index_db_path.name}.tmp.{os.getpid()}")
                try:
                    empty_store = SQLiteStore(tmp_empty)
                    empty_store.close()
                    os.replace(tmp_empty, settings.index_db_path)
                finally:
                    if tmp_empty.exists():
                        tmp_empty.unlink(missing_ok=True)
            print("No historical documents found; cleared storage/index.db.")
            return 0

        all_sections = [sec for _, secs in bundles for sec in secs]
        texts = [format_section_text(sec.doc_title, sec.section_title, sec.content) for sec in all_sections]

        if embedder is None:
            embedder = QwenEmbedder(
                model_name=settings.embedding_model,
                device=settings.embedding_device,
                dtype=settings.embedding_dtype,
                max_length=settings.embedding_max_length,
                batch_size=settings.embedding_batch_size,
                query_instruction=settings.query_instruction,
            )
        print(
            f"Embedding {len(all_sections)} sections from {len(bundles)} docs "
            f"with {settings.embedding_model} ({embedder.device}, {embedder.dtype_name})..."
        )

        t_embed = time.perf_counter()
        vectors = embedder.embed_documents(texts)
        embed_s += time.perf_counter() - t_embed

        with _index_file_lock(settings):
            if _source_snapshot_signature(settings) != pre_snap:
                if _attempt < 2:
                    # Source files or deletion tombstones changed while embedding; re-collect to never drop uploads or resurrect deletes.
                    continue
                print("Source files changed repeatedly during rebuild; aborted without overwriting live storage/index.db.")
                return 1

            latest_deleted = _load_deleted_doc_ids(settings)
            tmp_db = settings.index_db_path.with_name(f"{settings.index_db_path.name}.tmp.{os.getpid()}")
            if tmp_db.exists():
                tmp_db.unlink()
            store = SQLiteStore(tmp_db)
            recovered_manifest_updates: dict[str, dict[str, object]] = {}
            try:
                cursor = 0
                for doc, secs in bundles:
                    for sec in secs:
                        sec.embedding = vectors[cursor]
                        cursor += 1
                    if doc.id in latest_deleted:
                        continue
                    if doc.source == "imported" and doc.filename and settings.docs_dir.exists():
                        doc_file = settings.docs_dir / doc.filename
                        if not doc_file.exists() and not (
                            settings.corpus_path.exists() and doc.metadata.get("sourcePath")
                        ):
                            continue
                        if doc_file.exists():
                            recovered_manifest_updates[doc.filename] = {
                                "doc_id": doc.id,
                                "title": doc.title,
                                "doc_type": doc.doc_type,
                                "min_chars": IMPORTED_DOC_MIN_CHARS,
                            }
                    elif doc.source == "approved_draft" and doc.filename:
                        if not (settings.approved_dir / doc.filename).exists():
                            continue
                    store.upsert_document(doc, secs)
                total_sections = store.section_count()
                total_docs = len(store.list_documents())
            finally:
                store.close()

            # Atomically swap the completed DB into place under the cross-process lock.
            os.replace(tmp_db, settings.index_db_path)

            if recovered_manifest_updates:
                manifest_path = settings.docs_dir / "_manifest.json"
                existing_manifest: dict[str, dict[str, object]] = {}
                if manifest_path.exists():
                    try:
                        raw_m = json.loads(manifest_path.read_text(encoding="utf-8"))
                        if isinstance(raw_m, dict):
                            existing_manifest = raw_m
                    except Exception:
                        existing_manifest = {}
                changed = False
                for fname, meta_entry in recovered_manifest_updates.items():
                    if fname not in existing_manifest:
                        existing_manifest[fname] = meta_entry
                        changed = True
                if changed:
                    manifest_path.write_text(json.dumps(existing_manifest, indent=2), encoding="utf-8")

        total_s = time.perf_counter() - t0
        dims = int(vectors.shape[1]) if vectors.ndim == 2 else 0
        print(
            f"Done! Indexed {total_docs} documents / {total_sections} sections ({dims}d float32) "
            f"into {settings.index_db_path} in {total_s:.1f}s (embed: {embed_s:.1f}s)."
        )
        return 0
    print("Source files changed repeatedly during rebuild; aborted without overwriting live storage/index.db.")
    return 1


def cmd_draft(
    settings: Settings,
    question: str,
    top_k: int | None = None,
    out_path: str | None = None,
    include_appendix: bool = True,
    guidance: str = "",
) -> int:
    """Retrieve matching sections, generate a grounded draft, score confidence, and optionally export."""
    if not settings.index_db_path.exists():
        print(f"Index not found at {settings.index_db_path}. Run: uv run python -m backend.cli ingest")
        return 1

    k = top_k or settings.top_k
    store = SQLiteStore(settings.index_db_path)
    try:
        if store.section_count() == 0:
            print("Index is empty. Run: uv run python -m backend.cli ingest")
            return 1

        embedder = QwenEmbedder(
            model_name=settings.embedding_model,
            device=settings.embedding_device,
            dtype=settings.embedding_dtype,
            max_length=settings.embedding_max_length,
            batch_size=settings.embedding_batch_size,
            query_instruction=settings.query_instruction,
        )
        retriever = HybridRetriever(
            store=store,
            embedder=embedder,
            fusion=settings.fusion,
            bm25_weight=settings.bm25_weight,
        )
        t_ret = time.perf_counter()
        hits = retriever.search(question, top_k=k)
        ret_ms = (time.perf_counter() - t_ret) * 1000.0
    finally:
        store.close()

    print(f"\n=== Top {len(hits)} Historical Matches ({settings.fusion}, {ret_ms:.0f} ms) ===")
    for hit in hits:
        snippet = " ".join(hit.content.split())[:110]
        print(f"  [{hit.label}] cos={hit.raw_cosine:.3f} | {hit.doc_title} — {hit.section_title}")
        print(f"       {snippet}...")

    generator = DeepSeekGenerator(
        api_key=settings.deepseek_api_key,
        model=settings.llm_model,
        base_url=settings.llm_base_url,
    )
    t_gen = time.perf_counter()
    draft_out = generator.draft(DraftInput(question=question, sources=hits, guidance=guidance))
    claims = generator.verify_claims(draft_out.draft, hits)
    gen_s = time.perf_counter() - t_gen

    conf = score_draft(draft_out.draft, hits, claims, settings=settings, allowed_context=question)

    print(f"\n=== Grounded Draft ({settings.llm_model}, {gen_s:.1f}s) ===")
    print(draft_out.draft)

    if draft_out.missing_details:
        print("\nMissing details flagged:")
        for item in draft_out.missing_details:
            print(f"  - {item}")

    print(f"\n=== Confidence Breakdown: {conf.score:.0%} ({conf.badge}) ===")
    print(f"  Retrieval (R):    {conf.retrieval_score:.0%}  (avg raw cosine: {conf.raw_cosine_avg:.3f})")
    print(f"  Grounding (G):    {conf.grounding_score:.0%}  (valid cited sources: {conf.cited_labels or 'none'})")
    print(f"  Verification (V): {conf.verification_score:.0%}  ({len(conf.claims)} claim(s) verified)")
    if conf.invalid_citations:
        print(f"  Invalid citations: {', '.join(conf.invalid_citations)}")
    if conf.unsupported_numbers:
        print(f"  Unsupported numbers/standards: {', '.join(conf.unsupported_numbers)}")
    if conf.applied_caps:
        print("  Safety caps applied:")
        for cap in conf.applied_caps:
            print(f"    - {cap}")
    if conf.claims:
        print("  Claim verification:")
        for c in conf.claims:
            tag = f"[{c.cited_label}]" if c.cited_label else "[—]"
            print(f"    [{c.status.upper():11s}] {tag} {c.claim}")

    if out_path:
        clean_title = question.strip()
        if len(clean_title) > 80:
            clean_title = clean_title[:80].rsplit(" ", 1)[0].rstrip(" ,.;:") + "…"
        export_sec = ExportSection(
            title=clean_title,
            prompt=question,
            draft=draft_out.draft,
            status="draft",
            confidence=conf,
            sources=hits,
        )
        written = write_export(
            Path(out_path),
            title="HistRag Draft Export",
            sections=[export_sec],
            include_appendix=include_appendix,
        )
        print(f"\nExported draft to: {written}")

    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="HistRag CLI — local grounded drafting engine")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("ingest", help="Rebuild storage/index.db from corpus, docs, and approved drafts")

    draft_p = sub.add_parser("draft", help="Retrieve historical sections and draft a cited response")
    draft_p.add_argument("question", help="Target RFP question or section prompt")
    draft_p.add_argument("--top-k", type=int, default=None, help="Number of historical sections to retrieve")
    draft_p.add_argument("--out", default=None, help="Optional export path (.md or .docx)")
    draft_p.add_argument("--no-appendix", action="store_true", help="Omit the Sources Appendix in export")
    draft_p.add_argument("--guidance", default="", help="Optional revision instruction for the drafter")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = load_settings()

    if args.command == "ingest":
        return cmd_ingest(settings)
    if args.command == "draft":
        return cmd_draft(
            settings,
            question=args.question,
            top_k=args.top_k,
            out_path=args.out,
            include_appendix=not args.no_appendix,
            guidance=args.guidance,
        )
    parser.error(f"Unknown command: {args.command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
