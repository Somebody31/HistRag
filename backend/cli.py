"""Command-line interface for HistRag Slice 1.

Commands:
    uv run python -m backend.cli ingest
    uv run python -m backend.cli draft "<question>" [--out path.md|.docx]
"""

from __future__ import annotations

import argparse
import re
import time
from pathlib import Path

from backend.config import Settings, load_settings
from backend.core.chunk import chunk_document, format_section_text, load_corpus_json, parse_frontmatter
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


def collect_source_documents(settings: Settings) -> list[tuple[HistoricalDoc, list[SectionRecord]]]:
    """Gather docs from `data/corpus.json`, `storage/docs/`, and `storage/approved/`."""
    bundles: list[tuple[HistoricalDoc, list[SectionRecord]]] = []

    if settings.corpus_path.exists():
        bundles.extend(load_corpus_json(settings.corpus_path))

    if settings.docs_dir.exists():
        for path in sorted(settings.docs_dir.iterdir()):
            if not path.is_file() or path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            text = parse_file(path)
            doc_id = f"doc-{_slug(path.stem)}"
            doc_title = path.stem.replace("_", " ").replace("-", " ").title()
            bundles.append(
                chunk_document(
                    doc_id=doc_id,
                    doc_title=doc_title,
                    text=text,
                    doc_type="other",
                    source="imported",
                    filename=path.name,
                )
            )

    if settings.approved_dir.exists():
        for path in sorted(settings.approved_dir.iterdir()):
            if not path.is_file() or path.suffix.lower() not in {".md", ".markdown", ".txt"}:
                continue
            raw = path.read_text(encoding="utf-8", errors="replace")
            meta, body = parse_frontmatter(raw)
            doc_id = meta.get("doc_id") or f"approved-{_slug(path.stem)}"
            doc_title = meta.get("title") or path.stem.replace("_", " ").replace("-", " ").title()
            doc_type = meta.get("doc_type") or "approved_response"
            bundles.append(
                chunk_document(
                    doc_id=doc_id,
                    doc_title=doc_title,
                    text=body,
                    doc_type=doc_type,
                    source="approved_draft",
                    filename=path.name,
                    metadata=meta,
                    min_chars=20,
                )
            )

    return bundles


def cmd_ingest(settings: Settings) -> int:
    """Rebuild disposable `storage/index.db` cleanly from all source-of-truth files."""
    settings.ensure_storage_dirs()
    t0 = time.perf_counter()

    bundles = collect_source_documents(settings)
    if not bundles:
        print("No historical documents found in data/corpus.json, storage/docs/, or storage/approved/.")
        return 1

    all_sections = [sec for _, secs in bundles for sec in secs]
    texts = [format_section_text(sec.doc_title, sec.section_title, sec.content) for sec in all_sections]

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
    embed_s = time.perf_counter() - t_embed

    store = SQLiteStore(settings.index_db_path)
    try:
        store.clear()
        cursor = 0
        for doc, secs in bundles:
            for sec in secs:
                sec.embedding = vectors[cursor]
                cursor += 1
            store.upsert_document(doc, secs)
        total_sections = store.section_count()
        total_docs = len(store.list_documents())
    finally:
        store.close()

    total_s = time.perf_counter() - t0
    dims = int(vectors.shape[1]) if vectors.ndim == 2 else 0
    print(
        f"Done! Indexed {total_docs} documents / {total_sections} sections ({dims}d float32) "
        f"into {settings.index_db_path} in {total_s:.1f}s (embed: {embed_s:.1f}s)."
    )
    return 0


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

    conf = score_draft(draft_out.draft, hits, claims, settings=settings)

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
