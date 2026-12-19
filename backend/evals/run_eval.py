"""Automated evaluation & calibration runner for HistRag (Slice 2).

Usage:
    uv run python -m backend.evals.run_eval --retrieval
    uv run python -m backend.evals.run_eval --quick
    uv run python -m backend.evals.run_eval
"""

from __future__ import annotations

import argparse
import io
import json
import subprocess
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from docx import Document as DocxDocument

from backend.config import Settings, load_settings
from backend.core.chunk import chunk_document, format_section_text
from backend.core.confidence import score_draft
from backend.core.embed import QwenEmbedder
from backend.core.export import export_docx, export_markdown
from backend.core.generate import DeepSeekGenerator
from backend.core.parse import parse_file
from backend.core.retrieve import HybridRetriever
from backend.core.store import SQLiteStore
from backend.core.types import DraftInput, ExportSection
from backend.evals.judges import DraftJudge, deterministic_draft_checks
from backend.evals.metrics import (
    assert_zero_leakage,
    bucket_stats,
    expected_calibration_error,
    ranking_metrics,
    spearman_correlation,
)

REPORTS_DIR = Path(__file__).resolve().parent / "reports"

# 5 deliberately out-of-domain queries that have NO answer in the security-policy corpus.
UNANSWERABLE_QUERIES = [
    "What is our corporate travel meal reimbursement cap per day for international flights?",
    "Describe the hydraulic maintenance schedule for our warehouse forklift fleet.",
    "What fermentation temperature and aging duration do we use for single-malt whiskey batches?",
    "Provide the veterinary vaccination protocol for therapy dogs visiting the office.",
    "Outline our seismic retrofitting warranty terms for reinforced concrete highway bridges.",
]


def _git_commit() -> str:
    try:
        return (
            subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], stderr=subprocess.DEVNULL)
            .decode("utf-8")
            .strip()
        )
    except Exception:
        return "unknown"


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, max(0, int(round(pct * (len(s) - 1)))))
    return s[idx]


def run_suite_a(
    settings: Settings,
    embedder: QwenEmbedder,
    retriever: HybridRetriever,
    eval_pairs: list[dict[str, Any]],
) -> dict[str, Any]:
    """Suite A: Deterministic retrieval eval over all 50 held-out queries (top-20 saved)."""
    metric_keys = [
        "recallAt1", "recallAt3", "recallAt5", "recallAt20",
        "hitRateAt1", "hitRateAt3", "hitRateAt5", "hitRateAt20",
        "mrrAt5", "ndcgAt5",
    ]
    all_rows: list[dict[str, float]] = []
    by_type: dict[str, list[dict[str, float]]] = {}
    per_query: list[dict[str, Any]] = []
    expected_cosines: list[float] = []
    non_expected_cosines: list[float] = []
    top1_cosines: list[float] = []
    latencies_ms: list[float] = []

    # One tiny warmup so GPU clock/kernel compile does not skew query latency.
    _ = embedder.embed_query("warmup query")

    for pair in eval_pairs:
        sec_title = str(pair.get("sectionTitle", "")).strip()
        q_body = pair["queryText"].strip()
        query_text = f"{sec_title}\n\n{q_body}" if sec_title else q_body
        exp_set = set(pair["expectedSectionIds"])
        t0 = time.perf_counter()
        qvec = embedder.embed_query(query_text)
        hits = retriever.search_with_vector(query_vec=qvec, query_text=query_text, top_k=20)
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)

        ranked_ids = [h.section_id for h in hits]
        m = ranking_metrics(ranked_ids, pair["expectedSectionIds"])
        all_rows.append(m)
        by_type.setdefault(pair["queryType"], []).append(m)

        if hits:
            top1_cosines.append(hits[0].raw_cosine)
        for h in hits:
            if h.section_id in exp_set:
                expected_cosines.append(h.raw_cosine)
            else:
                non_expected_cosines.append(h.raw_cosine)

        per_query.append(
            {
                "id": pair["id"],
                "queryType": pair["queryType"],
                "expectedSectionIds": pair["expectedSectionIds"],
                "metrics": {k: round(v, 4) for k, v in m.items()},
                "top20": [
                    {"rank": h.rank, "id": h.section_id, "raw_cosine": round(h.raw_cosine, 4), "score": round(h.score, 4)}
                    for h in hits
                ],
            }
        )

    def avg_block(rows: list[dict[str, float]]) -> dict[str, Any]:
        n = len(rows)
        return {"queries": n, **{k: round(sum(r[k] for r in rows) / n, 4) for k in metric_keys}}

    overall = avg_block(all_rows)
    avg_latency_ms = round(sum(latencies_ms) / len(latencies_ms), 2) if latencies_ms else 0.0

    # Measure raw cosine on unanswerable queries to compare directly with true matches.
    unans_top1_cos = []
    for q in UNANSWERABLE_QUERIES:
        hits = retriever.search(q, top_k=5)
        unans_top1_cos.append(round(hits[0].raw_cosine, 4) if hits else 0.0)

    gates = {
        "recallAt5>=0.70": overall["recallAt5"] >= 0.70,
        "hitRateAt5>=0.95": overall["hitRateAt5"] >= 0.95,
        "mrrAt5>=0.854": overall["mrrAt5"] >= 0.854,
        "ndcgAt5>=0.700": overall["ndcgAt5"] >= 0.700,
        "latencyMs<=150": avg_latency_ms <= 150.0,
    }
    worst5 = sorted(per_query, key=lambda r: (r["metrics"]["ndcgAt5"], r["metrics"]["recallAt5"]))[:5]

    return {
        "overall": overall,
        "byType": {k: avg_block(v) for k, v in by_type.items()},
        "avgLatencyMs": avg_latency_ms,
        "cosineDistribution": {
            "expectedHit": {
                "count": len(expected_cosines),
                "mean": round(sum(expected_cosines) / len(expected_cosines), 4) if expected_cosines else 0.0,
                "p10": round(_percentile(expected_cosines, 0.10), 4),
                "p50": round(_percentile(expected_cosines, 0.50), 4),
                "p90": round(_percentile(expected_cosines, 0.90), 4),
            },
            "nonExpectedTop20": {
                "count": len(non_expected_cosines),
                "mean": round(sum(non_expected_cosines) / len(non_expected_cosines), 4) if non_expected_cosines else 0.0,
                "p10": round(_percentile(non_expected_cosines, 0.10), 4),
                "p50": round(_percentile(non_expected_cosines, 0.50), 4),
                "p90": round(_percentile(non_expected_cosines, 0.90), 4),
            },
            "top1ValidQueries": {
                "min": round(min(top1_cosines), 4) if top1_cosines else 0.0,
                "p10": round(_percentile(top1_cosines, 0.10), 4),
                "p50": round(_percentile(top1_cosines, 0.50), 4),
                "p90": round(_percentile(top1_cosines, 0.90), 4),
                "max": round(max(top1_cosines), 4) if top1_cosines else 0.0,
            },
            "top1Unanswerable": {
                "values": unans_top1_cos,
                "max": round(max(unans_top1_cos), 4) if unans_top1_cos else 0.0,
                "mean": round(sum(unans_top1_cos) / len(unans_top1_cos), 4) if unans_top1_cos else 0.0,
            },
        },
        "gates": gates,
        "worst5": [{"id": w["id"], "queryType": w["queryType"], "metrics": w["metrics"]} for w in worst5],
        "perQuery": per_query,
    }


def _select_stratified(eval_pairs: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
    policy = [p for p in eval_pairs if p["queryType"] == "policy_section_draft"]
    rfp = [p for p in eval_pairs if p["queryType"] == "rfp_security_questionnaire"]
    n_pol = limit // 2 + (limit % 2)
    n_rfp = limit // 2
    return policy[:n_pol] + rfp[:n_rfp]


def run_suites_b_and_c(
    settings: Settings,
    retriever: HybridRetriever,
    eval_pairs: list[dict[str, Any]],
    limit: int,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Suites B & C: Generation faithfulness/completeness judges + confidence calibration."""
    generator = DeepSeekGenerator(
        api_key=settings.deepseek_api_key,
        model=settings.llm_model,
        base_url=settings.llm_base_url,
    )
    judge = DraftJudge(
        api_key=settings.deepseek_api_key,
        model=settings.llm_model,
        base_url=settings.llm_base_url,
    )

    subset = _select_stratified(eval_pairs, limit)
    records: list[dict[str, Any]] = []

    for idx, pair in enumerate(subset, start=1):
        print(f"  [B/C {idx}/{len(subset)}] {pair['id']} ({pair['queryType']})...", flush=True)
        hits = retriever.search(pair["queryText"], section_title=pair.get("sectionTitle", ""), top_k=settings.top_k)
        draft_out = generator.draft(
            DraftInput(question=pair["queryText"], section_title=pair.get("sectionTitle", ""), sources=hits)
        )
        claims = generator.verify_claims(draft_out.draft, hits)
        conf = score_draft(draft_out.draft, hits, claims, settings=settings)
        det = deterministic_draft_checks(draft_out.draft, hits)
        jres = judge.evaluate(
            question=pair["queryText"],
            query_type=pair["queryType"],
            draft=draft_out.draft,
            sources=hits,
            reference_answer=pair["referenceAnswer"],
        )
        quality = round(0.7 * jres.faithfulness + 0.3 * jres.completeness, 4)
        records.append(
            {
                "id": pair["id"],
                "queryType": pair["queryType"],
                "confidence": conf.score,
                "badge": conf.badge,
                "retrieval_score": conf.retrieval_score,
                "grounding_score": conf.grounding_score,
                "verification_score": conf.verification_score,
                "raw_cosine_avg": conf.raw_cosine_avg,
                "top_raw_cosine": round(hits[0].raw_cosine, 4) if hits else 0.0,
                "applied_caps": conf.applied_caps,
                "citation_validity": det["citation_validity"],
                "numeric_grounding": det["numeric_grounding"],
                "has_tbd": det["has_tbd"],
                "faithfulness": jres.faithfulness,
                "completeness": jres.completeness,
                "rubric_quality": jres.rubric_quality,
                "quality": quality,
                "notes": jres.notes,
            }
        )

    # Suite C adversarial unanswerable check (live end-to-end).
    print(f"  [C adversarial] Testing {len(UNANSWERABLE_QUERIES)} out-of-domain queries...", flush=True)
    adversarial: list[dict[str, Any]] = []
    for q in UNANSWERABLE_QUERIES:
        hits = retriever.search(q, top_k=settings.top_k)
        draft_out = generator.draft(DraftInput(question=q, sources=hits))
        claims = generator.verify_claims(draft_out.draft, hits)
        conf = score_draft(draft_out.draft, hits, claims, settings=settings)
        adversarial.append(
            {
                "query": q,
                "top_raw_cosine": round(hits[0].raw_cosine, 4) if hits else 0.0,
                "confidence": conf.score,
                "badge": conf.badge,
                "has_tbd": conf.has_tbd,
                "applied_caps": conf.applied_caps,
            }
        )

    pol_rows = [r for r in records if r["queryType"] == "policy_section_draft"]
    n = len(records)
    suite_b = {
        "queries": n,
        "citationValidity": round(sum(r["citation_validity"] for r in records) / n, 4),
        "numericGrounding": round(sum(r["numeric_grounding"] for r in records) / n, 4),
        "faithfulness": round(sum(r["faithfulness"] for r in records) / n, 4),
        "completenessPolicy": round(sum(r["completeness"] for r in pol_rows) / len(pol_rows), 4) if pol_rows else None,
        "completenessAll": round(sum(r["completeness"] for r in records) / n, 4),
        "rubricQuality": round(sum(r["rubric_quality"] for r in records) / n, 4),
        "records": records,
    }

    preds = [r["confidence"] for r in records] + [a["confidence"] for a in adversarial]
    truths = [r["quality"] for r in records] + [0.0 for _ in adversarial]
    valid_preds = [r["confidence"] for r in records]
    valid_truths = [r["quality"] for r in records]

    high_rows = [r for r in records if r["confidence"] >= settings.badge_high_threshold]
    high_ok = [r for r in high_rows if r["faithfulness"] >= 0.85 and r["numeric_grounding"] >= 1.0]
    unans_avg = sum(a["confidence"] for a in adversarial) / len(adversarial)

    suite_c = {
        "spearmanAllWithAdversarial": round(spearman_correlation(preds, truths), 4),
        "spearmanValidOnly": round(spearman_correlation(valid_preds, valid_truths), 4),
        "eceValidOnly": round(expected_calibration_error(valid_preds, valid_truths, num_bins=5), 4),
        "highConfidencePrecision": round(len(high_ok) / len(high_rows), 4) if high_rows else None,
        "highConfidenceCount": len(high_rows),
        "buckets": bucket_stats(records, settings.badge_high_threshold, settings.badge_medium_threshold),
        "unanswerableAvgConfidence": round(unans_avg, 4),
        "unanswerableAllLow": all(a["confidence"] < settings.badge_medium_threshold for a in adversarial),
        "adversarial": adversarial,
    }
    return suite_b, suite_c


def _make_sample_pdf_bytes(text: str) -> bytes:
    """Create a minimal valid 1-page PDF in pure Python for Suite D parsing smoke test."""
    safe = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({safe}) Tj ET".encode("latin-1")
    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n",
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        f"5 0 obj\n<< /Length {len(stream)} >>\nstream\n".encode("latin-1") + stream + b"\nendstream\nendobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1"))
    return bytes(out)


def run_suite_d(settings: Settings, embedder: QwenEmbedder) -> dict[str, Any]:
    """Suite D: Full E2E smoke test inside a temp dir (never touches real `storage/`)."""
    checks: dict[str, bool] = {}
    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = Path(tmp)
        db_path = tmp_path / "temp_index.db"

        # 1. Create sample .md, .txt, .pdf, .docx fixtures.
        md_file = tmp_path / "encryption.md"
        md_file.write_text(
            "# Encryption Policy\nAll customer data is encrypted at rest using AES-256 and in transit using TLS 1.3.\n"
            "Encryption keys are rotated annually using a hardware-backed KMS.",
            encoding="utf-8",
        )
        txt_file = tmp_path / "backups.txt"
        txt_file.write_text(
            "1. Backup Policy\nProduction databases are backed up every 24 hours with cross-region replication "
            "and 30-day retention. Restore tests run quarterly.",
            encoding="utf-8",
        )
        docx_file = tmp_path / "incident.docx"
        d = DocxDocument()
        d.add_heading("Incident Response", level=1)
        d.add_paragraph(
            "Security incidents are triaged within 2 hours by the on-call security team and customers "
            "are notified within 72 hours of a confirmed breach."
        )
        d.save(docx_file)
        pdf_file = tmp_path / "audit.pdf"
        pdf_file.write_bytes(
            _make_sample_pdf_bytes(
                "Annual SOC 2 Type II audits are performed by an independent auditor across all production systems."
            )
        )

        # 2. Parse, chunk, embed, and store into temp SQLite DB.
        store = SQLiteStore(db_path)
        try:
            bundles = []
            for path in (md_file, txt_file, docx_file, pdf_file):
                text = parse_file(path)
                bundles.append(
                    chunk_document(
                        doc_id=f"tmp-{path.stem}",
                        doc_title=path.stem.title(),
                        text=text,
                        source="imported",
                        filename=path.name,
                        min_chars=20,
                    )
                )
            secs = [s for _, sl in bundles for s in sl]
            vecs = embedder.embed_documents([format_section_text(s.doc_title, s.section_title, s.content) for s in secs])
            i = 0
            for doc, sl in bundles:
                for s in sl:
                    s.embedding = vecs[i]
                    i += 1
                store.upsert_document(doc, sl)
            checks["ingest_4_formats"] = store.section_count() == 4

            # 3. Retrieve & check valid raw cosine.
            retriever = HybridRetriever(store=store, embedder=embedder, fusion="dense")
            hits = retriever.search("How do you encrypt data at rest and in transit?", top_k=3)
            checks["retrieve_non_empty"] = len(hits) == 3 and hits[0].doc_id == "tmp-encryption" and hits[0].raw_cosine > 0.4

            # 4. Generate + verify 1 draft section + confidence breakdown.
            generator = DeepSeekGenerator(
                api_key=settings.deepseek_api_key,
                model=settings.llm_model,
                base_url=settings.llm_base_url,
            )
            draft_out = generator.draft(DraftInput(question="How is customer data encrypted?", sources=hits))
            claims = generator.verify_claims(draft_out.draft, hits)
            conf = score_draft(draft_out.draft, hits, claims, settings=settings)
            checks["generate_and_score"] = (
                bool(draft_out.draft)
                and conf.valid_citations_count >= 1
                and 0.0 <= conf.score <= 1.0
                and conf.badge in ("High", "Medium", "Low")
            )

            # 5. Simulate Edit -> Approve -> Save to Library -> immediately searchable!
            approved_text = (
                "Approved unique marker: ZephyrVault-9918 hardware HSM envelope encryption protects all tenant keys."
            )
            adoc, asecs = chunk_document(
                doc_id="approved-zephyrvault",
                doc_title="Approved Encryption Addendum",
                text=approved_text,
                doc_type="approved_response",
                source="approved_draft",
                min_chars=20,
            )
            asecs[0].embedding = embedder.embed_documents(
                [format_section_text(asecs[0].doc_title, asecs[0].section_title, asecs[0].content)]
            )[0]
            store.upsert_document(adoc, asecs)
            retriever.refresh()
            reuse_hits = retriever.search("ZephyrVault-9918 tenant key encryption", top_k=2)
            checks["save_to_library_searchable"] = (
                bool(reuse_hits) and reuse_hits[0].source == "approved_draft" and "ZephyrVault-9918" in reuse_hits[0].content
            )

            # 6. Export .md and .docx cleanly.
            exp_sec = ExportSection(
                title="Encryption",
                draft=approved_text + " [S1]",
                status="approved",
                confidence=conf,
                sources=hits,
            )
            md_out = export_markdown("Smoke Export", [exp_sec], include_appendix=True)
            docx_bytes = export_docx("Smoke Export", [exp_sec], include_appendix=True)
            checks["export_md_docx"] = (
                "## Sources Appendix" in md_out
                and len(docx_bytes) > 1000
                and len(DocxDocument(io.BytesIO(docx_bytes)).paragraphs) >= 3
            )
        finally:
            store.close()

    return {"passed": all(checks.values()), "checks": checks}


def render_markdown_report(report: dict[str, Any]) -> str:
    lines = [
        "# HistRag Evaluation Report",
        "",
        f"- **Timestamp:** `{report['timestamp']}`",
        f"- **Git Commit:** `{report['gitCommit']}`",
        f"- **Model:** `{report['config']['embedding_model']}` (`{report['config']['embedding_dtype']}`, `{report['config']['embedding_device']}`)",
        f"- **Fusion:** `{report['config']['fusion']}` (`bm25_weight={report['config']['bm25_weight']}`)",
        f"- **LLM:** `{report['config']['llm_model']}`",
        "",
    ]

    if "suiteA" in report:
        a = report["suiteA"]
        ov = a["overall"]
        lines.extend([
            "## Suite A — Retrieval (50 Held-Out Queries)",
            "",
            "| Metric | Value | Gate | Pass |",
            "| --- | --- | --- | --- |",
            f"| Recall@1 / @3 / @5 / @20 | `{ov['recallAt1']:.3f}` / `{ov['recallAt3']:.3f}` / `{ov['recallAt5']:.3f}` / `{ov['recallAt20']:.3f}` | R@5 ≥ 0.700 | {'PASS' if a['gates']['recallAt5>=0.70'] else 'FAIL'} |",
            f"| Hit@1 / @3 / @5 / @20 | `{ov['hitRateAt1']:.3f}` / `{ov['hitRateAt3']:.3f}` / `{ov['hitRateAt5']:.3f}` / `{ov['hitRateAt20']:.3f}` | Hit@5 ≥ 0.950 | {'PASS' if a['gates']['hitRateAt5>=0.95'] else 'FAIL'} |",
            f"| MRR@5 | `{ov['mrrAt5']:.3f}` | ≥ 0.854 | {'PASS' if a['gates']['mrrAt5>=0.854'] else 'FAIL'} |",
            f"| NDCG@5 | `{ov['ndcgAt5']:.3f}` | ≥ 0.700 | {'PASS' if a['gates']['ndcgAt5>=0.700'] else 'FAIL'} |",
            f"| Avg Latency | `{a['avgLatencyMs']} ms` | ≤ 150 ms | {'PASS' if a['gates']['latencyMs<=150'] else 'FAIL'} |",
            "",
            "### Raw Cosine Distribution",
            f"- Expected hits: mean `{a['cosineDistribution']['expectedHit']['mean']:.3f}` (p10 `{a['cosineDistribution']['expectedHit']['p10']:.3f}`, p50 `{a['cosineDistribution']['expectedHit']['p50']:.3f}`, p90 `{a['cosineDistribution']['expectedHit']['p90']:.3f}`)",
            f"- Non-expected top-20: mean `{a['cosineDistribution']['nonExpectedTop20']['mean']:.3f}` (p50 `{a['cosineDistribution']['nonExpectedTop20']['p50']:.3f}`, p90 `{a['cosineDistribution']['nonExpectedTop20']['p90']:.3f}`)",
            f"- Unanswerable top-1: mean `{a['cosineDistribution']['top1Unanswerable']['mean']:.3f}`, max `{a['cosineDistribution']['top1Unanswerable']['max']:.3f}` (`{a['cosineDistribution']['top1Unanswerable']['values']}`)",
            "",
            "### Worst 5 Retrieval Failures",
            "",
            "| Query ID | Type | R@5 | Hit@5 | NDCG@5 |",
            "| --- | --- | --- | --- | --- |",
        ])
        for w in a["worst5"]:
            m = w["metrics"]
            lines.append(f"| `{w['id']}` | `{w['queryType']}` | {m['recallAt5']:.2f} | {m['hitRateAt5']:.2f} | {m['ndcgAt5']:.3f} |")
        lines.append("")

    if "suiteB" in report:
        b = report["suiteB"]
        lines.extend([
            f"## Suite B — Generation ({b['queries']} Queries)",
            "",
            f"- Citation Validity: `{b['citationValidity']:.3f}`",
            f"- Numeric Grounding: `{b['numericGrounding']:.3f}`",
            f"- Faithfulness (Judge): `{b['faithfulness']:.3f}`",
            f"- Completeness (policy): `{b['completenessPolicy']}` · (all): `{b['completenessAll']:.3f}`",
            f"- Rubric Quality: `{b['rubricQuality']:.3f}`",
            "",
        ])

    if "suiteC" in report:
        c = report["suiteC"]
        lines.extend([
            "## Suite C — Confidence Calibration",
            "",
            f"- Spearman (valid + adversarial): `{c['spearmanAllWithAdversarial']:.3f}` (valid only: `{c['spearmanValidOnly']:.3f}`)",
            f"- ECE (valid only, 5 bins): `{c['eceValidOnly']:.3f}`",
            f"- High-Confidence Precision: `{c['highConfidencePrecision']}` (`n={c['highConfidenceCount']}`)",
            f"- Unanswerable Avg Confidence: `{c['unanswerableAvgConfidence']:.3f}` (all < 0.55: `{c['unanswerableAllLow']}`)",
            "",
            "| Bucket | Count | Avg Conf | Avg Faithfulness | Avg Quality |",
            "| --- | --- | --- | --- | --- |",
        ])
        for name in ("Low", "Medium", "High"):
            bk = c["buckets"][name]
            lines.append(
                f"| {name} | {bk['count']} | {bk['avg_confidence']} | {bk['avg_faithfulness']} | {bk['avg_quality']} |"
            )
        lines.append("")

    if "suiteD" in report:
        d = report["suiteD"]
        lines.extend([
            f"## Suite D — E2E Smoke Test: `{'PASS' if d['passed'] else 'FAIL'}`",
            "",
        ])
        for k, ok in d["checks"].items():
            lines.append(f"- `{k}`: {'PASS' if ok else 'FAIL'}")
        lines.append("")

    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="HistRag evaluation runner")
    parser.add_argument("--retrieval", action="store_true", help="Run Suite A only (free, deterministic)")
    parser.add_argument("--quick", action="store_true", help="Suite A + 5 B/C + 5 unanswerable + Suite D")
    parser.add_argument("--limit", type=int, default=20, help="Number of B/C queries for full run")
    args = parser.parse_args(argv)

    settings = load_settings()
    leakage = assert_zero_leakage(settings.corpus_path, settings.eval_pairs_path)
    print(f"Zero-leakage check PASS: {leakage}")

    if not settings.index_db_path.exists():
        print("Index missing. Run: uv run python -m backend.cli ingest")
        return 1

    eval_pairs = json.loads(settings.eval_pairs_path.read_text(encoding="utf-8"))
    embedder = QwenEmbedder(
        model_name=settings.embedding_model,
        device=settings.embedding_device,
        dtype=settings.embedding_dtype,
        max_length=settings.embedding_max_length,
        batch_size=settings.embedding_batch_size,
        query_instruction=settings.query_instruction,
    )
    store = SQLiteStore(settings.index_db_path)
    try:
        retriever = HybridRetriever(
            store=store,
            embedder=embedder,
            fusion=settings.fusion,
            bm25_weight=settings.bm25_weight,
        )

        report: dict[str, Any] = {
            "timestamp": datetime.now(UTC).isoformat(),
            "gitCommit": _git_commit(),
            "leakage": leakage,
            "config": {
                "embedding_model": settings.embedding_model,
                "embedding_device": embedder.device,
                "embedding_dtype": settings.embedding_dtype,
                "fusion": settings.fusion,
                "bm25_weight": settings.bm25_weight,
                "top_k": settings.top_k,
                "llm_model": settings.llm_model,
                "retrieval_cos_low": settings.retrieval_cos_low,
                "retrieval_cos_high": settings.retrieval_cos_high,
                "weak_retrieval_cos_threshold": settings.weak_retrieval_cos_threshold,
            },
        }

        print("\nRunning Suite A (Retrieval, 50 queries)...")
        suite_a = run_suite_a(settings, embedder, retriever, eval_pairs)
        report["suiteA"] = suite_a
        ov = suite_a["overall"]
        print(
            f"  R@1={ov['recallAt1']:.3f} R@3={ov['recallAt3']:.3f} R@5={ov['recallAt5']:.3f} "
            f"Hit@1={ov['hitRateAt1']:.3f} Hit@5={ov['hitRateAt5']:.3f} "
            f"MRR@5={ov['mrrAt5']:.3f} NDCG@5={ov['ndcgAt5']:.3f} ({suite_a['avgLatencyMs']} ms/q)"
        )
        print(f"  Gates: {suite_a['gates']}")
        cd = suite_a["cosineDistribution"]
        print(
            f"  Raw cosine: expected p10={cd['expectedHit']['p10']:.3f} p50={cd['expectedHit']['p50']:.3f} "
            f"p90={cd['expectedHit']['p90']:.3f} | unanswerable max={cd['top1Unanswerable']['max']:.3f}"
        )

        if not args.retrieval:
            limit = 6 if args.quick else args.limit
            print(f"\nRunning Suites B & C ({limit} stratified queries + 5 unanswerable)...")
            suite_b, suite_c = run_suites_b_and_c(settings, retriever, eval_pairs, limit=limit)
            report["suiteB"] = suite_b
            report["suiteC"] = suite_c
            print(
                f"  Suite B: cite={suite_b['citationValidity']:.3f} num={suite_b['numericGrounding']:.3f} "
                f"faith={suite_b['faithfulness']:.3f} comp(pol)={suite_b['completenessPolicy']} "
                f"rubric={suite_b['rubricQuality']:.3f}"
            )
            print(
                f"  Suite C: spearman(all)={suite_c['spearmanAllWithAdversarial']:.3f} "
                f"ECE={suite_c['eceValidOnly']:.3f} highPrec={suite_c['highConfidencePrecision']} "
                f"unansAvg={suite_c['unanswerableAvgConfidence']:.3f}"
            )

            print("\nRunning Suite D (E2E smoke test in temp dir)...")
            suite_d = run_suite_d(settings, embedder)
            report["suiteD"] = suite_d
            print(f"  Suite D: {'PASS' if suite_d['passed'] else 'FAIL'} {suite_d['checks']}")
    finally:
        store.close()

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    (REPORTS_DIR / "latest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (REPORTS_DIR / "latest.md").write_text(render_markdown_report(report), encoding="utf-8")
    print(f"\nSaved reports to {REPORTS_DIR / 'latest.json'} and {REPORTS_DIR / 'latest.md'}")

    all_ok = all(report["suiteA"]["gates"].values())
    if "suiteD" in report:
        all_ok = all_ok and report["suiteD"]["passed"]
    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
