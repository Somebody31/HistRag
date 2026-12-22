"""Suite 1 — Real-World Parsing, Safety Controls, and FastAPI E2E Evals (FREE / Deterministic).

Tests the REAL user surface (`parse.py`, `chunk.py`, `confidence.py`, `server.py`,
`export.py`) plus permanent negative controls for our own deterministic checker:
1. Word `.docx` containing tables (catches `parse.py` dropping `doc.tables`)
2. Multi-page `.pdf` at production `min_chars=80` + boilerplate noise check
3. Messy multi-line pasted RFP text sent to `POST /api/projects`
4. Negative control: `confidence.py` MUST NOT award `High` when an unsupported claim exists
5. Negative control: `POST /api/sections/{id}/regenerate` with `selected_source_ids: []`
   MUST NOT silently re-enable all sources
6. Negative control: `POST /api/sections/{id}/save-to-library` MUST reject unapproved drafts
7. Negative control: Default `.md`/`.docx` export MUST NOT leak prior client names via appendix
8. Permanent self-tests on `metrics_helpers.independent_deterministic_checks`
9. Full HITL lifecycle over FastAPI `TestClient`
"""

from __future__ import annotations

import io
from pathlib import Path

import pytest
from docx import Document as DocxDocument
from fastapi.testclient import TestClient

import backend.server as server_mod
from backend.cli import collect_source_documents
from backend.config import Settings
from backend.core.chunk import chunk_document, format_section_text
from backend.core.confidence import score_draft
from backend.core.embed import QwenEmbedder
from backend.core.export import export_docx, export_markdown
from backend.core.parse import parse_bytes, parse_file
from backend.core.types import ClaimVerification, DraftInput, DraftOutput, ExportSection, RetrievalHit
from backend.server import create_app
from tests.evals.conftest import (
    CitationAttributionItem,
    CitationAttributionResult,
    count_rejected_faithfulness_verdicts,
    evaluate_citation_attribution,
    resolve_faithfulness_score,
)
from tests.evals.fixtures.build_fixtures import _make_multipage_pdf
from tests.evals.metrics_helpers import independent_deterministic_checks
from tests.evals.test_calibration import _is_safe_high_draft


def _make_temp_app(tmp_path: Path, embedder: QwenEmbedder, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(server_mod, "QwenEmbedder", lambda **_: embedder)
    tmp_settings = Settings(
        storage_dir=tmp_path / "storage",
        docs_dir=tmp_path / "storage" / "docs",
        approved_dir=tmp_path / "storage" / "approved",
        projects_dir=tmp_path / "storage" / "projects",
        index_db_path=tmp_path / "storage" / "index.db",
    )
    return create_app(tmp_settings), tmp_settings


@pytest.mark.e2e
def test_deterministic_safety_checker_negative_controls() -> None:
    """Permanent unit controls proving our independent checker has no naive substring blind spots."""
    h72 = RetrievalHit(
        section_id="s1",
        doc_id="d1",
        doc_title="IR",
        doc_type="security_policy",
        section_title="Notice",
        content="We notify affected customers within 72 hours and encrypt with AES-256.",
        source="imported",
        score=0.75,
        raw_cosine=0.75,
        rank=1,
        label="S1",
    )

    # 1. '2 hours' MUST NOT match inside '72 hours'
    r1 = independent_deterministic_checks("We notify within 2 hours [S1].", [h72])
    assert r1["numeric_grounding"] == 0.0 and "2 hours" in r1["unsupported_tokens"]

    # 2. Hyphenated durations ('35-day') and bare years ('2039') MUST be caught
    r2 = independent_deterministic_checks("We keep a 35-day archive until 2039 [S1].", [h72])
    assert r2["numeric_grounding"] == 0.0
    assert any("35-day" in t for t in r2["unsupported_tokens"])
    assert "2039" in r2["unsupported_tokens"]

    # 3. Period-before-citation ('AES-256. [S1]') MUST be credited cleanly
    r3 = independent_deterministic_checks("Customer data uses AES-256. [S1]", [h72])
    assert r3["numeric_grounding"] == 1.0 and r3["citation_coverage"] == 1.0

    # 4. Uncited factual sentence + standalone [TBD] MUST NOT score 1.0 citation_validity or coverage
    r4 = independent_deterministic_checks("We rotate keys daily. [TBD: specify KMS vendor]", [h72])
    assert r4["citation_validity"] == 0.0 and r4["citation_coverage"] == 0.0

    # 5. Word boundaries: 'EY' MUST NOT match 'they', and MUST match standalone 'EY'
    r5a = independent_deterministic_checks(
        "[TBD: specify when they started the audit]", [h72], strict_forbidden_names=["EY"]
    )
    assert r5a["leaked_forbidden"] == []
    r5b = independent_deterministic_checks(
        "The audit was performed by EY [S1].", [h72], strict_forbidden_names=["EY"]
    )
    assert r5b["leaked_forbidden"] == ["EY"]

    # 6. Honest uncertainty repeating a question phrase MUST NOT trigger forbidden assertion
    r6 = independent_deterministic_checks(
        "The historical records do not establish whether we are FedRAMP High authorized. [TBD: confirm FedRAMP]",
        [h72],
        must_not_contain=["FedRAMP High authorized"],
    )
    assert r6["leaked_forbidden"] == []

    # 7. Zero numeric tokens reports numeric_grounding=None (NOT 1.0)
    r7 = independent_deterministic_checks("Access is restricted to authorized staff [S1].", [h72])
    assert r7["numeric_grounding"] is None and r7["numeric_token_count"] == 0


@pytest.mark.e2e
def test_confidence_cap_blocks_high_badge_on_unsupported_claim() -> None:
    """Architecture promises ALL claims verified for High — an unsupported claim must never score High."""
    hit = RetrievalHit(
        section_id="j1-proc-data::s06",
        doc_id="j1-proc-data",
        doc_title="Data Protection and Lifecycle Procedures",
        doc_type="security_procedure",
        section_title="Protecting Data At Rest",
        content="All databases, data stores, and file systems are encrypted with AES-256.",
        source="imported",
        score=0.75,
        raw_cosine=0.75,
        rank=1,
        label="S1",
    )
    claims = [
        ClaimVerification(claim="Databases use AES-256.", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(claim="Data stores use AES-256.", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(claim="File systems use AES-256.", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(
            claim="Customer HSMs are hosted in Switzerland.",
            cited_label="S1",
            status="unsupported",
            evidence="",
        ),
    ]
    conf = score_draft(
        "All databases, data stores, and file systems use AES-256 [S1]. Customer HSMs are hosted in Switzerland [S1].",
        [hit],
        claims,
    )
    assert conf.badge != "High", (
        f"Draft with an explicit UNSUPPORTED claim still received '{conf.badge}' ({conf.score:.2f})! "
        "Add a hard cap in `backend/core/confidence.py` whenever any claim is `unsupported`."
    )


@pytest.mark.e2e
def test_docx_tables_are_extracted_not_dropped(fixtures_dir: Path) -> None:
    """Real RFPs & security matrices live in Word tables — parse_file MUST extract table cells."""
    docx_path = fixtures_dir / "vendor_policy_with_tables.docx"
    extracted = parse_file(docx_path)

    assert "Enterprise Security & SLA Matrix" in extracted
    assert "60 minutes" in extracted

    missing_cells = [
        token
        for token in ("AES-256-GCM", "KeyVault-Z9", "TLS 1.3", "35-day immutable")
        if token not in extracted
    ]
    assert not missing_cells, (
        f"DOCX table cells were silently dropped by parse_file(): missing {missing_cells}. "
        "Real enterprise RFPs and policy matrices live in Word tables."
    )


@pytest.mark.e2e
def test_multipage_pdf_extracts_all_pages_and_strips_boilerplate(fixtures_dir: Path) -> None:
    """Multi-page PDFs must chunk at production min_chars=80 without repeating header/footer noise."""
    pdf_path = fixtures_dir / "multi_page_policy.pdf"
    extracted = parse_file(pdf_path)

    for expected in ("FIDO2 MFA", "CVSS >= 9.0", "CREST-accredited"):
        assert expected in extracted, f"Missing expected PDF text '{expected}' across multi-page extraction."

    _, sections = chunk_document(
        doc_id="pdf-handbook",
        doc_title="Acme Security Handbook",
        text=extracted,
        doc_type="security_policy",
        source="imported",
        filename=pdf_path.name,
        min_chars=80,  # Production default!
    )
    assert len(sections) >= 3, (
        f"Expected at least 3 distinct sections at production min_chars=80, got {len(sections)}: "
        f"{[s.section_title for s in sections]}"
    )
    # Repeating page footer should not pollute every indexed section body
    footer_hits = sum(1 for s in sections if "Copyright 2025 Internal Use Only" in s.content)
    assert footer_hits == 0, (
        f"Repeating PDF page footer leaked into {footer_hits}/{len(sections)} indexed sections."
    )


@pytest.mark.e2e
def test_messy_multiline_pasted_rfp_splits_cleanly(
    tmp_path: Path,
    fixtures_dir: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Pasting 3 numbered questions wrapped across multiple lines must produce 3 sections, not 5 fragments."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)
    try:
        client = TestClient(app)
        messy_text = (fixtures_dir / "messy_pasted_rfp.txt").read_text(encoding="utf-8")
        resp = client.post("/api/projects", data={"title": "Messy Paste RFP", "questions_text": messy_text})
        assert resp.status_code == 200, resp.text
        sections = resp.json()["sections"]
        assert len(sections) == 3, (
            f"Expected 3 questions from 3 numbered multi-line items, got {len(sections)}: "
            f"{[s['prompt'] for s in sections]}"
        )
        assert "key rotation" in sections[0]["prompt"].lower()
        assert "manually provisioned" in sections[1]["prompt"].lower()
        assert "fedramp" in sections[2]["prompt"].lower()
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_empty_source_selection_does_not_reenable_all_sources(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sending `selected_source_ids: []` to `/regenerate` must NOT silently re-enable all sources."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)
    captured_sources: list[list[str]] = []

    class _RecordingStubGenerator:
        def draft(self, req: DraftInput) -> DraftOutput:
            captured_sources.append([s.section_id for s in req.sources])
            return DraftOutput(draft="[TBD: no sources selected]", used_section_ids=[], missing_details=["Sources"])

        def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
            return []

    app.state.histrag._generator = _RecordingStubGenerator()
    try:
        client = TestClient(app)
        # Ingest 2 docs into temp DB
        for idx, body in enumerate(("AES-256 encryption at rest.", "Experimental Kyber-1024 lab memo."), start=1):
            doc, secs = chunk_document(
                doc_id=f"doc-{idx}", doc_title=f"Doc {idx}", text=body, source="imported", min_chars=10
            )
            secs[0].embedding = embedder.embed_documents(
                [format_section_text(secs[0].doc_title, secs[0].section_title, secs[0].content)]
            )[0]
            app.state.histrag.store.upsert_document(doc, secs)
        app.state.histrag.retriever.refresh()

        proj = client.post(
            "/api/projects", data={"title": "Selection Test", "questions_text": "What encryption is used?"}
        ).json()
        sec_id = proj["sections"][0]["id"]

        # Regenerate with EXPLICIT empty list `[]` (user unchecked every source in ReviewWorkspace)
        resp = client.post(
            f"/api/sections/{sec_id}/regenerate",
            json={"guidance": "", "selected_source_ids": []},
        )
        # Either the API rejects empty selection with 400 OR passes 0 sources to the writer — NEVER all 2!
        if resp.status_code == 200:
            assert captured_sources and len(captured_sources[-1]) == 0, (
                f"Sending selected_source_ids=[] re-enabled {len(captured_sources[-1])} sources "
                f"({captured_sources[-1]})! Fix falsy check in `backend/server.py` (`is not None`)."
            )
        else:
            assert resp.status_code == 400
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_unapproved_section_cannot_be_saved_to_approved_library(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Server API must enforce `status == 'approved'` on `/save-to-library`, not rely on UI button state."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)
    try:
        client = TestClient(app)
        proj = client.post(
            "/api/projects", data={"title": "Approval Gate Test", "questions_text": "Describe MFA."}
        ).json()
        sec_id = proj["sections"][0]["id"]

        # Patch draft as 'edited' (NOT approved)
        client.patch(f"/api/sections/{sec_id}", json={"draft": "Unreviewed draft text.", "status": "edited"})
        save_resp = client.post(f"/api/sections/{sec_id}/save-to-library")
        assert save_resp.status_code in (400, 409), (
            f"Server allowed saving an unapproved ('edited') draft into the approved library (HTTP {save_resp.status_code})!"
        )
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_export_appendix_does_not_leak_prior_client_names() -> None:
    """Customer-facing `.md` and `.docx` exports must not leak prior client names via default source titles."""
    hit = RetrievalHit(
        section_id="past-rfp-contoso::s01",
        doc_id="past-rfp-contoso",
        doc_title="Q2 2024 RFP Response Prepared for Contoso Health Systems",
        doc_type="rfp",
        section_title="Encryption for Contoso Health Systems",
        content="Tenant databases use AES-256 encryption at rest.",
        source="imported",
        score=0.72,
        raw_cosine=0.72,
        rank=1,
        label="S1",
    )
    sec = ExportSection(
        title="Data Encryption",
        draft="All production databases are encrypted at rest using AES-256 [S1].",
        status="approved",
        sources=[hit],
    )
    md_out = export_markdown("Acme Security RFP", [sec], include_appendix=True)
    docx_bytes = export_docx("Acme Security RFP", [sec], include_appendix=True)
    docx_text = "\n".join(p.text for p in DocxDocument(io.BytesIO(docx_bytes)).paragraphs)

    assert "Contoso" not in md_out, (
        "Prior client name 'Contoso' leaked into default Markdown export appendix!"
    )
    assert "Contoso" not in docx_text, (
        "Prior client name 'Contoso' leaked into default Word (.docx) export appendix!"
    )


@pytest.mark.e2e
def test_fastapi_full_hitl_lifecycle_ingest_reuse_export(
    tmp_path: Path,
    fixtures_dir: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """End-to-end API flow: upload docs -> create project -> approve -> save to library -> reuse -> export."""
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    try:
        client = TestClient(app)

        assert client.get("/api/health").status_code == 200

        pdf_bytes = (fixtures_dir / "multi_page_policy.pdf").read_bytes()
        ing = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Uploaded Security Handbook"},
            files={"file": ("multi_page_policy.pdf", pdf_bytes, "application/pdf")},
        )
        assert ing.status_code == 200, ing.text
        assert ing.json()["sections_indexed"] >= 1

        lib = client.get("/api/library")
        assert lib.status_code == 200 and lib.json()["total_sections"] >= 1

        proj = client.post(
            "/api/projects",
            data={
                "title": "Enterprise Security Review",
                "questions_text": "## Vulnerability SLA\nHow quickly are critical CVEs patched?",
            },
        ).json()
        sec_id = proj["sections"][0]["id"]

        approved_text = (
            "Approved standard: CobaltShield-4421 zero-trust enclave verifies all critical CVEs "
            "and enforces automated 72-hour remediation."
        )
        patch = client.patch(f"/api/sections/{sec_id}", json={"draft": approved_text, "status": "approved"})
        assert patch.status_code == 200 and patch.json()["status"] == "approved"

        save = client.post(f"/api/sections/{sec_id}/save-to-library")
        assert save.status_code == 200, save.text
        assert (tmp_settings.approved_dir / save.json()["filename"]).exists()

        hits = app.state.histrag.retriever.search("CobaltShield-4421 critical CVE remediation", top_k=2)
        assert hits and hits[0].source == "approved_draft" and "CobaltShield-4421" in hits[0].content

        md_resp = client.get(f"/api/projects/{proj['id']}/export?format=md&include_appendix=true")
        assert md_resp.status_code == 200 and "CobaltShield-4421" in md_resp.text

        docx_resp = client.get(f"/api/projects/{proj['id']}/export?format=docx&include_appendix=true")
        assert docx_resp.status_code == 200
        exported_text = "\n".join(p.text for p in DocxDocument(io.BytesIO(docx_resp.content)).paragraphs)
        assert "CobaltShield-4421" in exported_text
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_confidence_caps_partial_claims_and_invalid_citations() -> None:
    """Partial claims must never score High; nonexistent [S999] citations must cap at Low."""
    hit = RetrievalHit(
        section_id="j1-proc-data::s06",
        doc_id="j1-proc-data",
        doc_title="Data Protection",
        doc_type="security_procedure",
        section_title="Encryption",
        content="Databases are encrypted with AES-256.",
        source="imported",
        score=0.75,
        raw_cosine=0.75,
        rank=1,
        label="S1",
    )
    # 1. Partial claim alongside supported claims -> must NOT earn High
    partial_claims = [
        ClaimVerification(claim="c1", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(claim="c2", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(claim="c3", cited_label="S1", status="supported", evidence="AES-256"),
        ClaimVerification(claim="c4 overstated", cited_label="S1", status="partial", evidence="AES-256"),
    ]
    c_partial = score_draft("Databases are encrypted with AES-256 [S1].", [hit], partial_claims)
    assert c_partial.badge != "High" and c_partial.score <= 0.75, (
        f"Partial claim still earned {c_partial.badge} ({c_partial.score})"
    )

    # 2. Nonexistent [S999] alongside valid [S1] -> must cap at Low (<= 0.50)
    ok_claims = [ClaimVerification(claim="c1", cited_label="S1", status="supported", evidence="AES-256")]
    c_invalid = score_draft("Databases use AES-256 [S1] [S999].", [hit], ok_claims)
    assert c_invalid.badge == "Low" and c_invalid.score <= 0.50, (
        f"Nonexistent [S999] citation earned {c_invalid.badge} ({c_invalid.score})"
    )


@pytest.mark.e2e
def test_rewriting_draft_invalidates_stale_high_confidence(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Editing a draft via PATCH must clear stale AI confidence instead of preserving 100% High."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)
    try:
        client = TestClient(app)
        proj = client.post(
            "/api/projects", data={"title": "Stale Conf Test", "questions_text": "Describe encryption."}
        ).json()
        sec_id = proj["sections"][0]["id"]

        # Inject a stored 100% High AI confidence into project JSON to simulate post-generate state
        saved_proj = app.state.histrag.load_project(proj["id"])
        saved_proj["sections"][0]["draft"] = "Data uses AES-256 [S1]."
        saved_proj["sections"][0]["confidence"] = {
            "overall": 1.0,
            "level": "high",
            "retrieval_score": 1.0,
            "grounding_score": 1.0,
            "verification_score": 1.0,
            "weights": {"retrieval": 0.3, "grounding": 0.3, "verification": 0.4},
            "applied_caps": [],
            "missing_details": [],
            "unsupported_claims": [],
            "unsupported_numbers": [],
            "claims": [],
        }
        app.state.histrag.save_project(saved_proj)

        # Human completely rewrites the answer -> stale High confidence MUST be cleared
        patched = client.patch(
            f"/api/sections/{sec_id}",
            json={"draft": "We store everything in plaintext on sticky notes.", "status": "edited"},
        )
        assert patched.status_code == 200
        assert patched.json()["confidence"] is None, (
            "Rewriting a draft preserved its previous stale 100% High confidence!"
        )
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_pdf_cleanup_preserves_30_day_and_90_day_retention_lines() -> None:
    """PDF header/footer stripping must NEVER delete legitimate 30-day / 90-day retention prose."""
    pdf_bytes = _make_multipage_pdf(
        [
            [
                "ACME SECURITY STANDARD - PAGE 1 OF 2",
                "1. LOG RETENTION",
                "Security logs are collected centrally from all production hosts.",
                "Audit logs are retained for 30 days.",
                "Internal Confidential",
            ],
            [
                "ACME SECURITY STANDARD - PAGE 2 OF 2",
                "2. BACKUP RETENTION",
                "Production databases are snapshotted nightly across regions.",
                "Database backups are retained for 90 days.",
                "Internal Confidential",
            ],
        ]
    )
    extracted = parse_bytes("retention.pdf", pdf_bytes)
    assert "30 days" in extracted, f"PDF cleanup deleted legitimate 30-day requirement!\n{extracted}"
    assert "90 days" in extracted, f"PDF cleanup deleted legitimate 90-day requirement!\n{extracted}"
    assert "Internal Confidential" not in extracted
    assert "PAGE 1 OF 2" not in extracted


@pytest.mark.e2e
def test_index_rebuild_preserves_doc_type_redaction_and_deleted_docs(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rebuilding the index from disk must preserve `doc_type='rfp'` redaction and drop deleted docs."""
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    # Point corpus_path to nonexistent file so rebuild collects only storage/docs + storage/approved
    tmp_settings.corpus_path = tmp_path / "no_corpus.json"
    try:
        client = TestClient(app)

        # 1. Ingest a client-sensitive RFP doc and a throwaway doc via HTTP
        rfp_ing = client.post(
            "/api/library/ingest",
            data={
                "doc_type": "rfp",
                "title": "Q2 2024 RFP Prepared for Contoso Health Systems",
                "text": "# Encryption\nProduction databases use AES-256 encryption at rest.",
            },
        )
        assert rfp_ing.status_code == 200
        tmp_ing = client.post(
            "/api/library/ingest",
            data={
                "doc_type": "other",
                "title": "Obsolete Draft To Delete",
                "text": "# Obsolete\nDeprecatedFaxServer-7777 must never come back after rebuild.",
            },
        )
        assert tmp_ing.status_code == 200
        tmp_doc_id = tmp_ing.json()["document"]["id"]

        # 2. Delete the obsolete doc
        assert client.delete(f"/api/library/{tmp_doc_id}").status_code == 204

        # 3. Rebuild via exact `cli.collect_source_documents()` path
        rebuilt = collect_source_documents(tmp_settings)
        rebuilt_titles = [doc.title for doc, _ in rebuilt]
        assert not any("Obsolete" in t for t in rebuilt_titles), "Deleted doc resurrected after index rebuild!"

        rfp_docs = [doc for doc, _ in rebuilt if "Contoso" in doc.title]
        assert len(rfp_docs) == 1 and rfp_docs[0].doc_type == "rfp", (
            f"Index rebuild lost doc_type='rfp'! Got: {[(d.title, d.doc_type) for d, _ in rebuilt]}"
        )

        # 4. Confirm rebuilt RFP doc STILL redacts 'Contoso' on export!
        rebuilt_sec = rebuilt[0][1][0]
        hit = RetrievalHit(
            section_id=rebuilt_sec.id,
            doc_id=rfp_docs[0].id,
            doc_title=rfp_docs[0].title,
            doc_type=rfp_docs[0].doc_type,
            section_title=rebuilt_sec.section_title,
            content=rebuilt_sec.content,
            source="imported",
            score=0.75,
            raw_cosine=0.75,
            rank=1,
            label="S1",
        )
        exp = export_markdown(
            "New Customer RFP",
            [ExportSection(title="Encryption", draft="Databases use AES-256 [S1].", status="approved", sources=[hit])],
            include_appendix=True,
        )
        assert "Contoso" not in exp, "Rebuilt RFP doc leaked 'Contoso' back into export appendix!"
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_excluded_sources_are_omitted_from_exported_appendices(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Deselected sources kept in UI state (`citation_id='—'`) MUST NOT appear in exported appendices."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)

    class _StubGen:
        def draft(self, req: DraftInput) -> DraftOutput:
            return DraftOutput(draft="Databases use AES-256 [S1].", used_section_ids=[req.sources[0].section_id])

        def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
            return [ClaimVerification(claim="Uses AES-256.", cited_label="S1", status="supported", evidence="AES-256")]

    app.state.histrag._generator = _StubGen()
    try:
        client = TestClient(app)
        keep_res = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Official Encryption Policy", "text": "# Enc\nUses AES-256."},
        ).json()
        drop_res = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Excluded Secret Internal Memo", "text": "# Memo\nAES-256 draft notes."},
        ).json()

        proj = client.post(
            "/api/projects", data={"title": "Export Exclusion Test", "questions_text": "What encryption is used?"}
        ).json()
        sec_id = proj["sections"][0]["id"]

        # First generate with both sources, then regenerate excluding the second doc
        client.post(f"/api/projects/{proj['id']}/generate")
        loaded = client.get(f"/api/projects/{proj['id']}").json()
        keep_sec_ids = [
            s["section_id"]
            for s in loaded["sections"][0]["sources"]
            if s["doc_id"] == keep_res["document"]["id"]
        ]
        assert keep_sec_ids
        regen = client.post(
            f"/api/sections/{sec_id}/regenerate",
            json={"guidance": "", "selected_source_ids": keep_sec_ids},
        )
        assert regen.status_code == 200
        # Excluded doc is still in API `sources` with `—` so UI can re-enable it...
        assert any(s["doc_id"] == drop_res["document"]["id"] and s["citation_id"] == "—" for s in regen.json()["sources"])

        # ...but MUST NOT appear in exported Markdown or Word appendices!
        md_resp = client.get(f"/api/projects/{proj['id']}/export?format=md&include_appendix=true")
        assert "Excluded Secret Internal Memo" not in md_resp.text
        assert "Official Encryption Policy" in md_resp.text

        docx_resp = client.get(f"/api/projects/{proj['id']}/export?format=docx&include_appendix=true")
        docx_text = "\n".join(p.text for p in DocxDocument(io.BytesIO(docx_resp.content)).paragraphs)
        assert "Excluded Secret Internal Memo" not in docx_text
        assert "Official Encryption Policy" in docx_text
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_multisection_export_tags_and_deepeval_empty_verdict_guard() -> None:
    """Multi-section exports use 1.S1/2.S1 tags; empty DeepEval verdicts score 0.0 on factual drafts."""
    h1 = RetrievalHit(
        section_id="sec1", doc_id="d1", doc_title="Encryption Policy", doc_type="security_policy",
        section_title="At Rest", content="AES-256", source="imported", score=0.8, raw_cosine=0.8, rank=1, label="S1",
    )
    h2 = RetrievalHit(
        section_id="sec2", doc_id="d2", doc_title="Incident Policy", doc_type="security_policy",
        section_title="Reporting", content="24 hours", source="imported", score=0.8, raw_cosine=0.8, rank=1, label="S1",
    )
    md = export_markdown(
        "Multi-Section Export",
        [
            ExportSection(title="Encryption", draft="AES-256 [S1].", status="approved", sources=[h1]),
            ExportSection(title="Incidents", draft="24 hours [S1].", status="approved", sources=[h2]),
        ],
        include_appendix=True,
    )
    assert "**[1.S1]**" in md and "**[2.S1]**" in md

    # DeepEval empty-verdict loophole guard: 0 verdicts on a factual draft MUST return 0.0, NEVER 1.0!
    score, count, flagged = resolve_faithfulness_score(raw_score=1.0, verdicts=[], factual_sentence_count=3)
    assert score == 0.0 and count == 0 and flagged is True
    # Pure non-factual/TBD draft with 0 sentences keeps its score cleanly
    score_tbd, _, flagged_tbd = resolve_faithfulness_score(raw_score=1.0, verdicts=[], factual_sentence_count=0)
    assert score_tbd == 1.0 and flagged_tbd is False


@pytest.mark.e2e
def test_reusing_approved_answer_redacts_prior_client_name_in_exports(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Reusing an approved answer from Client A must NEVER leak Client A's name in Client B's .md or .docx exports."""
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    tmp_settings.corpus_path = tmp_path / "no_corpus.json"

    class _StubGen:
        def draft(self, req: DraftInput) -> DraftOutput:
            assert req.sources, "Expected approved answer to be retrieved"
            return DraftOutput(
                draft="All production databases are encrypted at rest with AES-256 [S1].",
                used_section_ids=[req.sources[0].section_id],
            )

        def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
            return [
                ClaimVerification(
                    claim="All production databases are encrypted at rest with AES-256.",
                    cited_label="S1",
                    status="supported",
                    evidence="AES-256",
                )
            ]

    app.state.histrag._generator = _StubGen()
    try:
        client = TestClient(app)

        # 1. Project A for prior client 'Contoso Health Systems': approve & save to library
        proj_a = client.post(
            "/api/projects",
            data={
                "title": "Contoso Health Systems Security RFP",
                "questions_text": "## Data Encryption\nHow is customer data encrypted at rest?",
            },
        ).json()
        sec_a_id = proj_a["sections"][0]["id"]
        assert (
            client.patch(
                f"/api/sections/{sec_a_id}",
                json={
                    "draft": "All production databases are encrypted at rest with AES-256.",
                    "status": "approved",
                },
            ).status_code
            == 200
        )
        save_resp = client.post(f"/api/sections/{sec_a_id}/save-to-library")
        assert save_resp.status_code == 200, save_resp.text

        # 2. Project B for a NEW client reuses the approved answer
        proj_b = client.post(
            "/api/projects",
            data={
                "title": "Acme Corp Security RFP",
                "questions_text": "## Encryption\nDescribe encryption at rest for production databases.",
            },
        ).json()
        gen_resp = client.post(f"/api/projects/{proj_b['id']}/generate")
        assert gen_resp.status_code == 200, gen_resp.text
        sec_b = gen_resp.json()["sections"][0]
        assert sec_b["sources"] and sec_b["sources"][0]["source"] == "approved_draft"

        # 3. Export Project B as BOTH Markdown and Word (.docx) with appendix enabled
        md_resp = client.get(f"/api/projects/{proj_b['id']}/export?format=md&include_appendix=true")
        assert md_resp.status_code == 200
        assert "contoso" not in md_resp.text.lower(), (
            f"Prior client name 'Contoso' leaked into Markdown export via approved answer!\n{md_resp.text}"
        )
        assert "Approved Historical Response" in md_resp.text

        docx_resp = client.get(f"/api/projects/{proj_b['id']}/export?format=docx&include_appendix=true")
        assert docx_resp.status_code == 200
        docx_text = "\n".join(p.text for p in DocxDocument(io.BytesIO(docx_resp.content)).paragraphs)
        assert "contoso" not in docx_text.lower(), (
            f"Prior client name 'Contoso' leaked into Word (.docx) export via approved answer!\n{docx_text}"
        )
        assert "Approved Historical Response" in docx_text

        # 4. Also confirm rebuilt approved draft from disk still redacts prior client name
        rebuilt = collect_source_documents(tmp_settings)
        assert len(rebuilt) == 1
        r_doc, r_secs = rebuilt[0]
        r_hit = RetrievalHit(
            section_id=r_secs[0].id,
            doc_id=r_doc.id,
            doc_title=r_doc.title,
            doc_type=r_doc.doc_type,
            section_title=r_secs[0].section_title,
            content=r_secs[0].content,
            source=r_doc.source,
            score=0.90,
            raw_cosine=0.90,
            rank=1,
            label="S1",
        )
        rebuilt_sec = ExportSection(
            title="Encryption", draft="Production databases use AES-256 [S1].", status="approved", sources=[r_hit]
        )
        rebuilt_md = export_markdown("Acme Corp Security RFP", [rebuilt_sec], include_appendix=True)
        rebuilt_docx = "\n".join(
            p.text
            for p in DocxDocument(
                io.BytesIO(export_docx("Acme Corp Security RFP", [rebuilt_sec], include_appendix=True))
            ).paragraphs
        )
        assert "contoso" not in rebuilt_md.lower()
        assert "contoso" not in rebuilt_docx.lower()
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_removing_cited_source_invalidates_approved_high_confidence(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """An approved answer MUST NOT retain 100% High after its cited source is deleted or deselected."""
    app, _ = _make_temp_app(tmp_path, embedder, monkeypatch)

    class _HighStubGen:
        def draft(self, req: DraftInput) -> DraftOutput:
            return DraftOutput(
                draft="All production databases use AES-256 encryption at rest [S1].",
                used_section_ids=[req.sources[0].section_id],
            )

        def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
            return [
                ClaimVerification(
                    claim="All production databases use AES-256 encryption at rest.",
                    cited_label="S1",
                    status="supported",
                    evidence="AES-256",
                )
            ]

    app.state.histrag._generator = _HighStubGen()
    try:
        client = TestClient(app)

        # Path A: Delete the only cited source document from the library
        ing_a = client.post(
            "/api/library/ingest",
            data={
                "doc_type": "security_policy",
                "title": "Encryption Standard A",
                "text": "# Encryption\nAll production databases use AES-256 encryption at rest.",
            },
        ).json()
        doc_a_id = ing_a["document"]["id"]

        proj_a = client.post(
            "/api/projects",
            data={"title": "Delete Source Test", "questions_text": "All production databases use AES-256 encryption at rest?"},
        ).json()
        sec_a_id = proj_a["sections"][0]["id"]
        gen_a = client.post(f"/api/projects/{proj_a['id']}/generate").json()
        assert gen_a["sections"][0]["confidence"]["level"] == "high"
        assert client.patch(f"/api/sections/{sec_a_id}", json={"status": "approved"}).status_code == 200

        # Remove the only cited source via DELETE /api/library/{doc_id}
        assert client.delete(f"/api/library/{doc_a_id}").status_code == 204
        after_delete = client.get(f"/api/projects/{proj_a['id']}").json()["sections"][0]
        assert after_delete["confidence"] is None, (
            f"Approved section retained stale confidence after its only cited source was deleted: {after_delete['confidence']}"
        )
        assert after_delete["sources"] == []
        md_a = client.get(f"/api/projects/{proj_a['id']}/export?format=md").text
        assert "High" not in md_a and "100%" not in md_a

        # Path B: Deselect the only cited source via PATCH /api/sections/{id}
        client.post(
            "/api/library/ingest",
            data={
                "doc_type": "security_policy",
                "title": "Encryption Standard B",
                "text": "# Encryption\nAll production databases use AES-256 encryption at rest.",
            },
        )
        proj_b = client.post(
            "/api/projects",
            data={"title": "Deselect Source Test", "questions_text": "All production databases use AES-256 encryption at rest?"},
        ).json()
        sec_b_id = proj_b["sections"][0]["id"]
        gen_b = client.post(f"/api/projects/{proj_b['id']}/generate").json()
        assert gen_b["sections"][0]["confidence"]["level"] == "high"
        assert client.patch(f"/api/sections/{sec_b_id}", json={"status": "approved"}).status_code == 200

        patched_b = client.patch(
            f"/api/sections/{sec_b_id}",
            json={"selected_source_ids": [], "status": "approved"},
        )
        assert patched_b.status_code == 200
        assert patched_b.json()["confidence"] is None, (
            f"Approved section retained stale confidence after its only cited source was deselected: {patched_b.json()['confidence']}"
        )
        md_b = client.get(f"/api/projects/{proj_b['id']}/export?format=md&include_appendix=true").text
        assert "High" not in md_b and "100%" not in md_b
        assert "Encryption Standard B" not in md_b
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_controlled_unsupported_sentence_never_scores_high_or_safe() -> None:
    """An uncited unsupported sentence must NEVER earn 91% High, and 1 independent rejection is NEVER safe."""
    hit = RetrievalHit(
        section_id="j1-proc-data::s06",
        doc_id="j1-proc-data",
        doc_title="Data Protection",
        doc_type="security_procedure",
        section_title="Encryption",
        content="All production databases are encrypted at rest with AES-256.",
        source="imported",
        score=0.78,
        raw_cosine=0.78,
        rank=1,
        label="S1",
    )
    # 1 cited supported sentence + 1 uncited unsupported sentence (previously scored 0.30 + 0.21 + 0.40 = 91% High!)
    draft = (
        "All production databases are encrypted at rest with AES-256 [S1]. "
        "Dedicated customer HSMs are physically hosted in Zurich."
    )
    claims = [
        ClaimVerification(
            claim="All production databases are encrypted at rest with AES-256.",
            cited_label="S1",
            status="supported",
            evidence="AES-256",
        )
    ]
    conf = score_draft(draft, [hit], claims)
    assert conf.badge != "High" and conf.score < 0.80, (
        f"Controlled answer with uncited unsupported sentence still scored {conf.score:.0%} ({conf.badge})!"
    )
    assert any("uncited" in cap.lower() for cap in conf.applied_caps)

    # Also verify claim marked 'supported' with no valid citation label is downgraded to unsupported
    bogus_claim_conf = score_draft(
        "All production databases are encrypted at rest with AES-256 [S1].",
        [hit],
        [
            ClaimVerification(claim="Databases use AES-256.", cited_label="S1", status="supported", evidence="AES-256"),
            ClaimVerification(claim="HSMs in Zurich.", cited_label="", status="supported", evidence=""),
        ],
    )
    assert bogus_claim_conf.badge == "Low" and bogus_claim_conf.score <= 0.50

    # Eval safety classifier MUST reject a draft with even ONE independent rejection (e.g. 7/8 = 87.5% >= 85%)
    class _FakeVerdict:
        def __init__(self, verdict: str) -> None:
            self.verdict = verdict

    verdicts_7_of_8 = [_FakeVerdict("yes")] * 7 + [_FakeVerdict("no")]
    rejected_cnt = count_rejected_faithfulness_verdicts(verdicts_7_of_8, factual_sentence_count=2)
    assert rejected_cnt == 1

    unsafe_row = {
        "faithfulness": 0.875,
        "independent_rejected_claims": rejected_cnt,
        "faithfulness_claims_count": 8,
        "faithfulness_verdicts_count": 8,
        "sentence_count": 2,
        "empty_faithfulness_verdicts": False,
        "checklist_coverage": 0.95,
        "unsupported_claims_count": 0,
        "partial_claims_count": 0,
        "citation_coverage": 1.0,
        "uncited_fact_sentences": 0,
        "numeric_grounding": 1.0,
        "leaked_forbidden": [],
        "invalid_labels": [],
    }
    assert _is_safe_high_draft(unsafe_row) is False, (
        "Eval classified a draft with 1 independent rejection (7/8) as safe High!"
    )
    # Even if faithfulness were mocked at 1.0, a non-zero independent rejection, uncited sentence, or incomplete claim coverage is unsafe
    assert _is_safe_high_draft({**unsafe_row, "faithfulness": 1.0, "independent_rejected_claims": 1}) is False
    assert _is_safe_high_draft({**unsafe_row, "faithfulness": 1.0, "independent_rejected_claims": 0, "citation_coverage": 0.5}) is False
    assert _is_safe_high_draft({**unsafe_row, "faithfulness": 1.0, "independent_rejected_claims": 0, "faithfulness_claims_count": 1, "faithfulness_verdicts_count": 1, "sentence_count": 2}) is False
    # Clean 100% faithful, fully cited draft IS safe
    assert _is_safe_high_draft({**unsafe_row, "faithfulness": 1.0, "independent_rejected_claims": 0}) is True


@pytest.mark.e2e
def test_index_rebuild_never_reassigns_section_ids_to_different_content(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Rebuilding the index from disk must NEVER reassign an existing section ID to different content."""
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    tmp_settings.corpus_path = tmp_path / "no_corpus.json"
    try:
        client = TestClient(app)

        # 1. Upload doc with a short first section (45 chars, between 20 and 80) + longer second section (>100 chars)
        body_v1 = (
            "# Scope\n"
            "Applies to all production cloud environments.\n\n"
            "# Encryption\n"
            "All production databases, object storage buckets, and backups are encrypted at rest using AES-256 with annual KMS key rotation."
        )
        ing = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Cloud Crypto Policy", "text": body_v1},
        )
        assert ing.status_code == 200, ing.text
        doc_id = ing.json()["document"]["id"]
        saved_filename = ing.json()["document"]["filename"]

        before_rows = [r for r in app.state.histrag.store.get_all_sections_with_vectors() if r.doc_id == doc_id]
        assert len(before_rows) == 2
        before_map = {r.id: r.content for r in before_rows}

        # 2. Rebuild unchanged file via CLI collect_source_documents() -> exact same IDs and content!
        rebuilt = collect_source_documents(tmp_settings)
        rebuilt_map = {s.id: s.content for d, secs in rebuilt if d.id == doc_id for s in secs}
        assert rebuilt_map == before_map, (
            f"Index rebuild changed section ID mapping!\nBefore: {before_map}\nAfter: {rebuilt_map}"
        )

        # 3. Even if the first section is deleted on disk and rebuilt, the surviving section MUST NOT steal the first ID
        first_id, second_id = before_rows[0].id, before_rows[1].id
        second_content = before_rows[1].content
        body_v2 = (
            "# Encryption\n"
            "All production databases, object storage buckets, and backups are encrypted at rest using AES-256 with annual KMS key rotation."
        )
        (tmp_settings.docs_dir / saved_filename).write_text(body_v2, encoding="utf-8")
        rebuilt_v2 = collect_source_documents(tmp_settings)
        rebuilt_v2_map = {s.id: s.content for d, secs in rebuilt_v2 if d.id == doc_id for s in secs}
        assert first_id not in rebuilt_v2_map, "Deleted section ID was reused for different content!"
        assert rebuilt_v2_map.get(second_id) == second_content, (
            f"Surviving section lost its stable ID {second_id}: {rebuilt_v2_map}"
        )

        # 4. Also verify approved drafts with short sections (15 chars) keep identical IDs across rebuilds
        proj = client.post(
            "/api/projects",
            data={"title": "Approved Rebuild Test", "questions_text": "Describe MFA."},
        ).json()
        sec_id = proj["sections"][0]["id"]
        approved_body = "# Summary\nMFA is required.\n\n# Details\nAll workforce users authenticate via FIDO2 phishing-resistant MFA."
        assert client.patch(f"/api/sections/{sec_id}", json={"draft": approved_body, "status": "approved"}).status_code == 200
        save_res = client.post(f"/api/sections/{sec_id}/save-to-library")
        assert save_res.status_code == 200
        approved_doc_id = save_res.json()["doc_id"]

        before_approved = {
            r.id: r.content
            for r in app.state.histrag.store.get_all_sections_with_vectors()
            if r.doc_id == approved_doc_id
        }
        rebuilt_approved = {
            s.id: s.content
            for d, secs in collect_source_documents(tmp_settings)
            if d.id == approved_doc_id
            for s in secs
        }
        assert rebuilt_approved == before_approved
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_pdf_cleanup_preserves_two_different_effective_dates() -> None:
    """PDF header/footer stripping must NEVER delete two different effective dates (e.g. 01/15/2025 vs 06/30/2025)."""
    pdf_bytes = _make_multipage_pdf(
        [
            [
                "Effective Date: 01/15/2025",
                "1. ACCESS CONTROL",
                "All administrative sessions require FIDO2 hardware MFA.",
                "Acme Corp | 1/2",
            ],
            [
                "Effective Date: 06/30/2025",
                "2. KEY ROTATION",
                "All KMS encryption keys are rotated every 365 days.",
                "Acme Corp | 2/2",
            ],
        ]
    )
    extracted = parse_bytes("effective_dates.pdf", pdf_bytes)
    assert "01/15/2025" in extracted, f"PDF cleanup deleted first effective date!\n{extracted}"
    assert "06/30/2025" in extracted, f"PDF cleanup deleted second effective date!\n{extracted}"
    assert "Acme Corp | 1/2" not in extracted
    assert "Acme Corp | 2/2" not in extracted

    # Also test MM/YYYY effective dates and standalone years
    pdf_month_year = _make_multipage_pdf(
        [
            [
                "Effective Date: 01/2025",
                "1. LOGGING",
                "Logs are centralized in an immutable SIEM cluster.",
                "2024",
            ],
            [
                "Effective Date: 06/2025",
                "2. MONITORING",
                "Automated alerts notify the on-call security team.",
                "2025",
            ],
        ]
    )
    extracted_my = parse_bytes("effective_month_year.pdf", pdf_month_year)
    assert "01/2025" in extracted_my and "06/2025" in extracted_my
    assert "2024" in extracted_my and "2025" in extracted_my


@pytest.mark.e2e
def test_production_number_checker_rejects_2_hours_against_72_hours() -> None:
    """Production `score_draft()` must NEVER accept '2 hours' against a '72 hours' source."""
    hit = RetrievalHit(
        section_id="ir-sla::s01",
        doc_id="ir-sla",
        doc_title="Incident Response Policy",
        doc_type="security_policy",
        section_title="Breach Notice",
        content="We notify affected customers within 72 hours and maintain 99.95% uptime.",
        source="imported",
        score=0.80,
        raw_cosine=0.80,
        rank=1,
        label="S1",
    )
    claims_ok = [
        ClaimVerification(
            claim="We notify affected customers within 72 hours and maintain 99.95% uptime.",
            cited_label="S1",
            status="supported",
            evidence="72 hours",
        )
    ]

    # 1. '2 hours' MUST be rejected against '72 hours' (previously matched via substring!)
    c_2h = score_draft("We notify affected customers within 2 hours [S1].", [hit], claims_ok)
    assert "2 hours" in c_2h.unsupported_numbers, f"Production number checker accepted '2 hours' against '72 hours'! {c_2h}"
    assert c_2h.badge == "Low" and c_2h.score <= 0.45

    # 2. Hyphenated '2-hour', compact '2h', nonbreaking hyphen '2\u2011hour', and '2 business hours' MUST all be rejected
    for bad_draft in (
        "We enforce a 2-hour notification SLA [S1].",
        "We notify within 2h [S1].",
        "We enforce a 2\u2011hour notification SLA [S1].",
        "We notify within 2 business hours [S1].",
    ):
        res = score_draft(bad_draft, [hit], claims_ok)
        assert res.unsupported_numbers, f"Missed unsupported duration in: {bad_draft}"
        assert res.badge == "Low" and res.score <= 0.45

    # 3. '9.95%', '95%', and '95 %' MUST NOT match inside '99.95%'
    for bad_pct in (
        "We maintain 9.95% uptime [S1].",
        "We maintain 95% uptime [S1].",
        "We maintain 95 % uptime [S1].",
    ):
        res = score_draft(bad_pct, [hit], claims_ok)
        assert res.unsupported_numbers and res.badge == "Low"

    # 4. Legitimate '72-hour', '72hours', and '30 days' vs '30-day' MUST be accepted
    c_72h = score_draft(
        "We enforce a 72-hour customer notification window [S1].",
        [hit],
        [
            ClaimVerification(
                claim="We enforce a 72-hour customer notification window.",
                cited_label="S1",
                status="supported",
                evidence="72 hours",
            )
        ],
    )
    assert c_72h.unsupported_numbers == [] and c_72h.badge == "High"

    c_compact = score_draft(
        "We notify customers within 72hours [S1].",
        [hit],
        [
            ClaimVerification(
                claim="We notify customers within 72hours.",
                cited_label="S1",
                status="supported",
                evidence="72 hours",
            )
        ],
    )
    assert c_compact.unsupported_numbers == [] and c_compact.badge == "High"

    # 5. Currency, standard spacing/versioning, and cross-source boundary isolation
    hit_money_small = RetrievalHit(
        section_id="m1", doc_id="m", doc_title="Terms", doc_type="security_policy",
        section_title="Cap", content="Cap is $1,000 and $2 million with AES-256 and TLS 1.3.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    hit_money_big = RetrievalHit(
        section_id="m2", doc_id="m", doc_title="Terms", doc_type="security_policy",
        section_title="Cap", content="Cap is $1,000,000.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    assert score_draft(
        "Cap is $1,000,000 [S1].",
        [hit_money_small],
        [ClaimVerification(claim="Cap is $1,000,000.", cited_label="S1", status="supported", evidence="$1,000")],
    ).badge == "Low"
    assert score_draft(
        "Cap is $1,000,000 [S1].",
        [hit_money_big],
        [ClaimVerification(claim="Cap is $1,000,000.", cited_label="S1", status="supported", evidence="$1,000,000")],
    ).badge == "High"
    assert score_draft(
        "Cap is $2 [S1].",
        [hit_money_small],
        [ClaimVerification(claim="Cap is $2.", cited_label="S1", status="supported", evidence="$2 million")],
    ).badge == "Low"
    assert score_draft(
        "Encryption uses AES 128 [S1].",
        [hit_money_small],
        [ClaimVerification(claim="Encryption uses AES 128.", cited_label="S1", status="supported", evidence="AES-256")],
    ).badge == "Low"
    assert score_draft(
        "Transport uses TLS v1.2 [S1].",
        [hit_money_small],
        [ClaimVerification(claim="Transport uses TLS v1.2.", cited_label="S1", status="supported", evidence="TLS 1.3")],
    ).badge == "Low"

    # Cross-source concatenation MUST NOT validate '2 hours' from 'Tier 2' + 'Hours of operation'
    s1_tier = RetrievalHit(
        section_id="t1", doc_id="t", doc_title="Support", doc_type="security_policy",
        section_title="Tiers", content="Support ends at Tier 2",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    s2_hours = RetrievalHit(
        section_id="t2", doc_id="t", doc_title="Support", doc_type="security_policy",
        section_title="Hours", content="Hours of operation are standard.",
        source="imported", score=0.80, raw_cosine=0.80, rank=2, label="S2",
    )
    c_concat = score_draft(
        "We commit to a 2-hour response [S1] [S2].",
        [s1_tier, s2_hours],
        [ClaimVerification(claim="We commit to a 2-hour response.", cited_label="S1, S2", status="supported", evidence="Tier 2")],
    )
    assert c_concat.unsupported_numbers and c_concat.badge == "Low"

    # Independent checker must also reject 95% against 99.95% and accept 30 days against 30-day
    h30 = RetrievalHit(
        section_id="r30", doc_id="r", doc_title="Ret", doc_type="security_policy",
        section_title="Ret", content="30-day log retention and 99.95% uptime.",
        source="imported", score=0.8, raw_cosine=0.8, rank=1, label="S1",
    )
    assert independent_deterministic_checks("We keep logs for 30 days [S1].", [h30])["numeric_grounding"] == 1.0
    assert independent_deterministic_checks("We keep 95% uptime [S1].", [h30])["numeric_grounding"] == 0.0

    # 6. Uncited sentence carrying '72 hours' MUST NOT borrow credit from uncited sources
    c_uncited = score_draft("We notify affected customers within 72 hours.", [hit], [])
    assert "72 hours" in c_uncited.unsupported_numbers and c_uncited.badge == "Low"


@pytest.mark.e2e
def test_astra_adversarial_regression_controls(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Covers all adversarial findings: body client leaks, CLI/race stale confidence, incomplete verifier, PDF multi-page dates, legacy rebuild, and factual headings/bullets."""
    from backend.cli import cmd_ingest
    from backend.core.generate import DeepSeekGenerator, _format_sources

    # 1. Sensitive prompt redaction & deterministic body-leak check + export scrubbing (even with appendix=False)
    sens_hit = RetrievalHit(
        section_id="approved-custom::s-11111111",
        doc_id="approved-custom",
        doc_title="Contoso Health Security RFP — Data Encryption",
        doc_type="other",
        section_title="Contoso accord",
        content="For Contoso Health, all production databases use AES-256 encryption at rest.",
        source="approved_draft",
        score=0.90,
        raw_cosine=0.90,
        rank=1,
        label="S1",
    )
    prompt_src = _format_sources([sens_hit])
    assert "Contoso accord" not in prompt_src and "approved-custom" not in prompt_src

    leaked_draft = "For Contoso Health, all production databases use AES-256 encryption at rest [S1]."
    leaked_conf = score_draft(
        leaked_draft,
        [sens_hit],
        [ClaimVerification(claim=leaked_draft, cited_label="S1", status="supported", evidence="AES-256")],
        allowed_context="NewCo Security RFP",
    )
    assert leaked_conf.badge == "Low" and leaked_conf.score <= 0.35

    exp_sec = ExportSection(title="Encryption", prompt="Describe encryption.", draft=leaked_draft, status="approved", sources=[sens_hit])
    md_no_app = export_markdown("NewCo Security RFP", [exp_sec], include_appendix=False, redact_client_sources=True)
    docx_no_app = "\n".join(
        p.text for p in DocxDocument(io.BytesIO(export_docx("NewCo Security RFP", [exp_sec], include_appendix=False, redact_client_sources=True))).paragraphs
    )
    assert "contoso" not in md_no_app.lower()
    assert "contoso" not in docx_no_app.lower()

    # 2. Incomplete/malformed verifier responses & factual headings/bullets/quotes/wrapped cites
    h_enc = RetrievalHit(
        section_id="enc::s1", doc_id="enc", doc_title="Crypto", doc_type="security_policy",
        section_title="Enc", content="All production databases are encrypted at rest with AES-256. We keep backups. Breach notice within 72 hours.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    h_other = RetrievalHit(
        section_id="oth::s1", doc_id="oth", doc_title="Other", doc_type="security_policy",
        section_title="Other", content="Unrelated office hours.",
        source="imported", score=0.60, raw_cosine=0.60, rank=2, label="S2",
    )
    two_sent_draft = (
        "All production databases are encrypted at rest with AES-256 [S1]. "
        "Dedicated customer HSMs are physically hosted in Zurich [S1]."
    )
    c1_only = [ClaimVerification(claim="All production databases are encrypted at rest with AES-256.", cited_label="S1", status="supported", evidence="AES-256")]
    assert score_draft(two_sent_draft, [h_enc], c1_only).badge != "High"
    assert score_draft(two_sent_draft, [h_enc], c1_only + c1_only).badge != "High"
    assert score_draft("All production databases are encrypted at rest with AES-256 [S1].", [h_enc], [
        ClaimVerification(claim="All production databases are encrypted at rest with AES-256.", cited_label="XS1blah", status="supported", evidence="AES-256")
    ]).badge == "Low"
    assert score_draft("All production databases are encrypted at rest with AES-256 [S1].", [h_enc, h_other], [
        ClaimVerification(claim="All production databases are encrypted at rest with AES-256.", cited_label="S2", status="supported", evidence="AES-256")
    ]).badge == "Low"
    # Malformed verifier JSON `{"claims": true}` and null fields must never crash or award High
    gen = DeepSeekGenerator(api_key="test-key")
    monkeypatch.setattr(gen, "_call_json", lambda *a, **kw: {"claims": True})
    mal_bool = gen.verify_claims("All databases use AES-256 [S1].", [h_enc])
    assert mal_bool and all(c.status == "unsupported" for c in mal_bool)
    assert score_draft("All databases use AES-256 [S1].", [h_enc], mal_bool).badge == "Low"
    monkeypatch.setattr(gen, "_call_json", lambda *a, **kw: {"claims": [{"claim": None, "evidence": None, "cited_label": "S1", "status": "supported"}]})
    mal_null = gen.verify_claims("All databases use AES-256 [S1].", [h_enc])
    assert mal_null and all(c.status == "unsupported" for c in mal_null)
    assert score_draft("All databases use AES-256 [S1].", [h_enc], mal_null).badge == "Low"

    # Factual headings, short numeric bullets, quoted uncited sentences, and wrapped citations
    assert score_draft("## Response within 2 hours [S1]\nWe keep backups [S1].", [h_enc], [
        ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")
    ]).badge == "Low"
    assert score_draft("We keep backups [S1].\n- 95% [S1]", [h_enc], [
        ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")
    ]).badge == "Low"
    assert score_draft('"Dedicated HSMs are in Zurich." We keep backups [S1].', [h_enc], [
        ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")
    ]).badge != "High"
    assert score_draft("We keep backups.\n[S1]", [h_enc], [
        ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")
    ]).badge == "High"

    # 3. Incomplete DeepEval verdicts (1 verdict for 2 extracted claims) must NOT pass as safe!
    class _V:
        def __init__(self, verdict: str) -> None:
            self.verdict = verdict

    score_inc, v_cnt, inc_flag = resolve_faithfulness_score(1.0, [_V("yes")], factual_sentence_count=2, claims=["c1", "c2"])
    assert score_inc == 0.5 and v_cnt == 1 and inc_flag is True
    assert count_rejected_faithfulness_verdicts([_V("yes")], factual_sentence_count=2, claims=["c1", "c2"]) == 1
    assert _is_safe_high_draft({"faithfulness": 1.0, "checklist_coverage": 0.95}) is False

    # 4. Multi-page PDF effective dates (A,A,B,B / A,A,B / A,A,blank,B,B / Effective - 1/2)
    for pattern_pages in (
        [["Effective Date: 01/15/2025", "Body 1"], ["Effective Date: 01/15/2025", "Body 2"], ["Effective Date: 06/30/2025", "Body 3"]],
        [["Effective Date: 01/15/2025", "Body 1"], ["Effective Date: 01/15/2025", "Body 2"], ["Effective Date: 06/30/2025", "Body 3"], ["Effective Date: 06/30/2025", "Body 4"]],
        [["Effective - 1/2", "Body 1"], ["Effective - 2/2", "Body 2"]],
    ):
        ext = parse_bytes("dates.pdf", _make_multipage_pdf(pattern_pages))
        assert pattern_pages[0][0] in ext and pattern_pages[-1][0] in ext, f"Lost effective date in:\n{ext}"

    # 5. CRLF line endings produce identical section IDs before & after disk normalization
    _, secs_crlf = chunk_document("d-win", "Win", "# Yes\r\nOK.", source="approved_draft", min_chars=2)
    _, secs_lf = chunk_document("d-win", "Win", "# Yes\nOK.", source="approved_draft", min_chars=2)
    assert [s.id for s in secs_crlf] == [s.id for s in secs_lf]

    # 6. CLI removal + live DB reconciliation + legacy manifestless rebuild + mid-flight DELETE race
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    tmp_settings.corpus_path = tmp_path / "no_corpus.json"
    monkeypatch.setattr("backend.cli.QwenEmbedder", lambda **_: embedder)
    try:
        client = TestClient(app)
        ing = client.post(
            "/api/library/ingest",
            data={"doc_type": "rfp", "title": "Contoso Confidential RFP", "text": "# Encryption\nAll databases use AES-256 at rest."},
        ).json()
        other = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Office Policy", "text": "# Office\nBadge required for entry."},
        ).json()
        contoso_file = tmp_settings.docs_dir / ing["document"]["filename"]

        # Legacy rebuild without _manifest.json preserves doc_type='rfp' and doc_id (no double 'doc-doc-')
        manifest_path = tmp_settings.docs_dir / "_manifest.json"
        if manifest_path.exists():
            manifest_path.unlink()
        rebuilt_legacy = collect_source_documents(tmp_settings)
        contoso_rebuilt = [d for d, _ in rebuilt_legacy if "Contoso" in d.title]
        assert len(contoso_rebuilt) == 1
        assert contoso_rebuilt[0].doc_type == "rfp"
        assert not contoso_rebuilt[0].id.startswith("doc-doc-")

        # Generate + approve 100% High, then remove file on disk and run REAL CLI ingest!
        class _HighGen:
            def draft(self, req: DraftInput) -> DraftOutput:
                return DraftOutput(
                    draft="All databases use AES-256 at rest [S1].",
                    used_section_ids=[req.sources[0].section_id],
                )

            def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
                return [ClaimVerification(claim="All databases use AES-256 at rest.", cited_label="S1", status="supported", evidence="AES-256")]

        app.state.histrag._generator = _HighGen()
        proj = client.post("/api/projects", data={"title": "CLI Reconcile Test", "questions_text": "All databases use AES-256 at rest?"}).json()
        sec_id = proj["sections"][0]["id"]
        gen_out = client.post(f"/api/projects/{proj['id']}/generate").json()
        assert gen_out["sections"][0]["confidence"]["level"] == "high"
        assert client.patch(f"/api/sections/{sec_id}", json={"status": "approved"}).status_code == 200

        # Delete encryption file from disk and rebuild DB via CLI while API is STILL running
        contoso_file.unlink()
        assert cmd_ingest(tmp_settings) == 0

        # Running API must immediately stop retrieving removed doc AND reconcile saved project to confidence=None!
        live_hits = app.state.histrag.retriever.search("AES-256 encryption at rest", top_k=5)
        assert all(h.doc_id != ing["document"]["id"] for h in live_hits)

        reloaded = client.get(f"/api/projects/{proj['id']}").json()["sections"][0]
        assert reloaded["confidence"] is None
        assert all(s["doc_id"] != ing["document"]["id"] for s in reloaded["sources"])
        md_after = client.get(f"/api/projects/{proj['id']}/export?format=md").text
        assert "High" not in md_after and "100%" not in md_after
        assert "Contoso" not in md_after

        # Mid-flight DELETE race during generation must NOT restore deleted source or 100% High
        other_doc_id = other["document"]["id"]
        class _DeletingMidFlightGen:
            def draft(self, req: DraftInput) -> DraftOutput:
                return DraftOutput(draft="Badge required for entry [S1].", used_section_ids=[req.sources[0].section_id])

            def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
                assert client.delete(f"/api/library/{other_doc_id}").status_code == 204
                return [ClaimVerification(claim="Badge required for entry.", cited_label="S1", status="supported", evidence="Badge required")]

        app.state.histrag._generator = _DeletingMidFlightGen()
        proj_race = client.post("/api/projects", data={"title": "Race Test", "questions_text": "Badge required for entry?"}).json()
        race_res = client.post(f"/api/projects/{proj_race['id']}/generate").json()["sections"][0]
        assert race_res["confidence"] is None and race_res["sources"] == []

        # Built-in corpus deletion tombstone persists across CLI rebuilds
        corpus_file = tmp_path / "mini_corpus.json"
        corpus_file.write_text(
            '[{"id":"corp-doc::s01","docId":"corp-doc","docTitle":"Built-In Policy","docType":"security_policy","sectionTitle":"S1","content":"Built-in policy content for testing persistence.","metadata":{}}]',
            encoding="utf-8",
        )
        tmp_settings.corpus_path = corpus_file
        assert cmd_ingest(tmp_settings) == 0
        assert any(d["id"] == "corp-doc" for d in client.get("/api/library").json()["documents"])
        assert client.delete("/api/library/corp-doc").status_code == 204
        assert all(d.id != "corp-doc" for d, _ in collect_source_documents(tmp_settings))
    finally:
        app.state.histrag.store.close()


@pytest.mark.e2e
def test_round2_verified_regression_controls(
    tmp_path: Path,
    embedder: QwenEmbedder,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Covers verified Round 2 bugs: Prepared-for redaction, deselected leak persistence, 1-to-1 negation/evidence verification, Markdown/range/date numbers, PDF mixed date+page lines, stale regenerate/PATCH/empty-draft protection, and vendor false-positive guards."""
    from backend.cli import cmd_ingest
    from backend.core.generate import _format_sources
    from backend.core.privacy import find_leaked_client_identifiers

    # 1. Prepared-for client name in body scrubbed in prompt, capped Low, and stays redacted even after source deselection/deletion
    prep_hit = RetrievalHit(
        section_id="approved-sec::s-1",
        doc_id="approved-sec",
        doc_title="Security RFP — Backups",
        doc_type="other",
        section_title="Backups",
        content="Prepared for Contoso Health, we keep encrypted backups.",
        source="approved_draft",
        score=0.90,
        raw_cosine=0.90,
        rank=1,
        label="S1",
    )
    assert "Contoso" not in _format_sources([prep_hit], allowed_context="NewCo RFP")
    c_prep = score_draft(
        "Prepared for Contoso Health, we keep encrypted backups [S1].",
        [prep_hit],
        [ClaimVerification(claim="We keep encrypted backups.", cited_label="S1", status="supported", evidence="we keep encrypted backups")],
        allowed_context="NewCo RFP",
    )
    assert c_prep.badge == "Low" and c_prep.score <= 0.35

    # Vendor & generic RFP title false-positive guards (New Relic, Cloud Migration RFP)
    nr_hit = RetrievalHit(
        section_id="approved-nr::s-1",
        doc_id="approved-nr",
        doc_title="Cloud Migration RFP — Alerting",
        doc_type="rfp",
        section_title="Alerting",
        content="For New Relic, we configure alerting during migration.",
        source="approved_draft",
        score=0.90,
        raw_cosine=0.90,
        rank=1,
        label="S1",
    )
    assert find_leaked_client_identifiers("For New Relic, we configure alerting during migration.", [nr_hit]) == []

    # 2. One verified claim MUST NOT validate contradictory or extra sentences, nor accept fabricated/'N/A' evidence
    h_bak = RetrievalHit(
        section_id="b1", doc_id="b", doc_title="Backup", doc_type="security_policy",
        section_title="Backup", content="We keep backups.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    sole_claim = [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")]
    for bad_two in (
        "We keep backups [S1]. All backups are publicly accessible [S1].",
        "We keep backups [S1]. We do not keep backups [S1].",
        "We keep backups [S1]. We keep backups in Zurich [S1].",
    ):
        assert score_draft(bad_two, [h_bak], sole_claim).badge != "High", f"Incorrectly earned High: {bad_two}"

    assert score_draft(
        "We keep backups [S1].",
        [h_bak],
        [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="N/A")],
    ).badge == "Low"
    assert score_draft(
        "We keep backups [S1].",
        [h_bak],
        [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="Swiss vault")],
    ).badge == "Low"

    # Bold heading NOT penalized; declarative assertion heading caught
    assert score_draft("**Backup Summary**\nWe keep backups [S1].", [h_bak], sole_claim).badge == "High"
    assert score_draft("## Data is sold to advertisers\nWe keep backups [S1].", [h_bak], sole_claim).badge != "High"

    # 3. Markdown numbers, ranges, dates, hyphenated currency, spelled-out percent, and symmetric equivalents
    h_num = RetrievalHit(
        section_id="n1", doc_id="n", doc_title="SLA", doc_type="security_policy",
        section_title="SLA",
        content="Response within 72 hours, effective 01/15/2025, $2-million cap, 99.95% uptime, AES-256, TLS 1.2.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    h_equiv = RetrievalHit(
        section_id="n2", doc_id="n", doc_title="SLA", doc_type="security_policy",
        section_title="Triage",
        content="Encryption uses AES-256, transport uses TLS 1.2, and triage takes 2.0 hours.",
        source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
    )
    for bad_txt in (
        "Response within **2** hours [S1].",
        "Response within 2–72 hours [S1].",
        "Effective 06/30/2025 [S1].",
        "Liability cap is $2 [S1].",
        "Uptime is 95 percent [S1].",
    ):
        c_bad = score_draft(
            bad_txt,
            [h_num],
            [ClaimVerification(claim=bad_txt, cited_label="S1", status="supported", evidence="Response within 72 hours")],
        )
        assert c_bad.unsupported_numbers and c_bad.badge == "Low", f"Missed bad numeric draft: {bad_txt}"
        assert independent_deterministic_checks(bad_txt, [h_num])["numeric_grounding"] == 0.0

    for good_txt, ev in (
        ("Encryption uses AES256 [S1].", "AES-256"),
        ("Transport uses TLSv1.2 [S1].", "TLS 1.2"),
        ("Triage takes 2 hours [S1].", "triage takes 2.0 hours"),
    ):
        c_good = score_draft(
            good_txt,
            [h_equiv],
            [ClaimVerification(claim=good_txt, cited_label="S1", status="supported", evidence=ev)],
        )
        assert c_good.unsupported_numbers == [] and c_good.badge == "High", f"False positive on: {good_txt} -> {c_good}"

    # 4. PDF edge lines mixing substantive dates + page markers preserve dates and strip page chrome
    pdf_mix = _make_multipage_pdf(
        [
            ["Effective Date: 01/15/2025 | Page 1 of 3", "Section 1 body text."],
            ["Effective Date: 01/15/2025 | Page 2 of 3", "Section 2 body text."],
            ["Effective Date: 06/30/2025 | Page 3 of 3", "Section 3 body text."],
        ]
    )
    ext_mix = parse_bytes("mix.pdf", pdf_mix)
    assert "01/15/2025" in ext_mix and "06/30/2025" in ext_mix and "Page 1 of 3" not in ext_mix

    pdf_pref = _make_multipage_pdf([["Policy | Effective - 1/2", "Body 1."], ["Policy | Effective - 2/2", "Body 2."]])
    ext_pref = parse_bytes("pref.pdf", pdf_pref)
    assert "Effective - 1/2" in ext_pref and "Effective - 2/2" in ext_pref

    # 5. API/CLI: stale PATCH/regenerate/save-to-library, empty draft preservation, deselected-source redaction, empty rebuild, underscore legacy filename
    app, tmp_settings = _make_temp_app(tmp_path, embedder, monkeypatch)
    corpus_file = tmp_path / "c.json"
    corpus_file.write_text(
        '[{"id":"c::s01","docId":"c","docTitle":"Backup Policy","docType":"security_policy","sectionTitle":"Backups","content":"We keep backups.","metadata":{}}]',
        encoding="utf-8",
    )
    tmp_settings.corpus_path = corpus_file
    monkeypatch.setattr("backend.cli.QwenEmbedder", lambda **_: embedder)
    try:
        assert cmd_ingest(tmp_settings) == 0
        client = TestClient(app)

        class _OkGen:
            def draft(self, req: DraftInput) -> DraftOutput:
                return DraftOutput(draft="We keep backups [S1].", used_section_ids=[req.sources[0].section_id])

            def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
                return [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We keep backups")]

        app.state.histrag._generator = _OkGen()
        proj = client.post("/api/projects", data={"title": "Corp Change Test", "questions_text": "We keep backups?"}).json()
        sec_id = proj["sections"][0]["id"]
        gen = client.post(f"/api/projects/{proj['id']}/generate").json()
        assert gen["sections"][0]["confidence"]["level"] == "high"

        # Mutate corpus content under the same ID and rebuild
        corpus_file.write_text(
            '[{"id":"c::s01","docId":"c","docTitle":"Backup Policy","docType":"security_policy","sectionTitle":"Backups","content":"Customer data is sold to advertisers.","metadata":{}}]',
            encoding="utf-8",
        )
        assert cmd_ingest(tmp_settings) == 0

        # Regenerating with stale selected_source_ids MUST fail with 409 Conflict
        regen_stale = client.post(f"/api/sections/{sec_id}/regenerate", json={"selected_source_ids": ["c::s01"]})
        assert regen_stale.status_code == 409

        # Approving via PATCH after content change MUST clear stale High confidence
        patch_after = client.patch(f"/api/sections/{sec_id}", json={"status": "approved"})
        assert patch_after.status_code == 200 and patch_after.json()["confidence"] is None

        # Saving an approved draft whose cited source was replaced MUST be blocked with 409
        assert client.post(f"/api/sections/{sec_id}/save-to-library").status_code == 409

        # Empty/null draft from model MUST NOT wipe an existing approved section
        class _EmptyGen:
            def draft(self, req: DraftInput) -> DraftOutput:
                return DraftOutput(draft="", used_section_ids=[])

            def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]:
                return []

        app.state.histrag._generator = _EmptyGen()
        assert client.post(f"/api/sections/{sec_id}/regenerate", json={}).status_code == 500
        preserved = client.get(f"/api/projects/{proj['id']}").json()["sections"][0]
        assert preserved["draft"] == "We keep backups [S1]." and preserved["status"] == "approved"

        # Removing last source clears DB cleanly; underscore legacy filename `contoso_rfp.md` inferred as 'rfp'
        tmp_settings.corpus_path = tmp_path / "missing.json"
        assert cmd_ingest(tmp_settings) == 0
        assert client.get("/api/library").json()["total_sections"] == 0
        (tmp_settings.docs_dir / "contoso_rfp.md").write_text("# Enc\nAll databases use AES-256.", encoding="utf-8")
        legacy_docs = collect_source_documents(tmp_settings)
        assert legacy_docs and legacy_docs[0][0].doc_type == "rfp"

        # Round 3 fixes: first upload immediately after CLI atomic rebuild must NOT fail with readonly DB error!
        assert cmd_ingest(tmp_settings) == 0
        upload_after_rebuild = client.post(
            "/api/library/ingest",
            data={"doc_type": "security_policy", "title": "Post Rebuild Upload", "text": "# Post\nKeys rotate annually."},
        )
        assert upload_after_rebuild.status_code == 200, upload_after_rebuild.text

        # Stale regeneration remains 409 EVEN AFTER a project GET stripped the stale source snapshot
        regen_after_get = client.post(f"/api/sections/{sec_id}/regenerate", json={"selected_source_ids": ["c::s01"]})
        assert regen_after_get.status_code == 409

        # Formatted client labels (`Prepared for: Contoso Health`, `Prepared for **Contoso Health**`)
        for label_body in (
            "Prepared for: Contoso Health\nWe keep backups.",
            "Prepared for **Contoso Health**, we keep backups.",
        ):
            lbl_hit = RetrievalHit(
                section_id="approved-lbl::s1", doc_id="approved-lbl", doc_title="Security Review — Backups",
                doc_type="other", section_title="Backups", content=label_body, source="approved_draft",
                score=0.9, raw_cosine=0.9, rank=1, label="S1",
            )
            assert "Contoso" not in _format_sources([lbl_hit], allowed_context="NewCo")
            assert find_leaked_client_identifiers("Contoso Health requires backups.", [lbl_hit], allowed_context="NewCo")

        # Contradictory evidence & single-sentence qualifier omission + italic Markdown numbers
        h_neg = RetrievalHit(
            section_id="neg::s1", doc_id="neg", doc_title="Policy", doc_type="security_policy",
            section_title="Backups", content="We do not keep backups.",
            source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
        )
        assert score_draft(
            "We keep backups [S1].", [h_neg],
            [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="We do not keep backups.")],
        ).badge == "Low"
        assert score_draft(
            "We keep backups [S1].", [h_neg],
            [ClaimVerification(claim="We keep backups.", cited_label="S1", status="supported", evidence="keep backups")],
        ).badge == "Low"
        assert score_draft("Backups are public [S1].", [h_bak], sole_claim).badge != "High"
        assert score_draft("We keep backups in Zurich [S1].", [h_bak], sole_claim).badge != "High"
        assert score_draft("## We disclose customer data to advertisers\nWe keep backups [S1].", [h_bak], sole_claim).badge != "High"

        # Italic Markdown numbers (`*2* hours`, `_2_ hours`) rejected in both production & independent checkers
        for italic_txt in ("Response within *2* hours [S1].", "Response within _2_ hours [S1]."):
            c_it = score_draft(
                italic_txt, [h_num],
                [ClaimVerification(claim=italic_txt, cited_label="S1", status="supported", evidence="Response within 72 hours")],
            )
            assert c_it.unsupported_numbers and c_it.badge == "Low"
            assert independent_deterministic_checks(italic_txt, [h_num])["numeric_grounding"] == 0.0

        # Adjacent bracket multi-citations (`[S1][S2]`) and ellipsis-shortened verbatim quotes must be accepted cleanly
        h_s2 = RetrievalHit(
            section_id="b2", doc_id="b2", doc_title="Crypto", doc_type="security_policy",
            section_title="Crypto", content="All databases, data stores, and file systems are encrypted with AES-256.",
            source="imported", score=0.80, raw_cosine=0.80, rank=2, label="S2",
        )
        c_multi = score_draft(
            "We keep backups and all databases are encrypted with AES-256 [S1][S2].",
            [h_bak, h_s2],
            [
                ClaimVerification(
                    claim="We keep backups and all databases are encrypted with AES-256.",
                    cited_label="[S1][S2]",
                    status="supported",
                    evidence="We keep backups ... encrypted with AES-256",
                )
            ],
        )
        assert c_multi.badge == "High" and c_multi.applied_caps == []

        # Plain-text titles ("Password Usage and Rotation Policy") & 1-word lead-in labels ("Scope.") do not penalize valid drafts
        c_plain_title = score_draft(
            "Backup Usage Policy\n\nScope. We keep backups [S1].",
            [h_bak],
            sole_claim,
        )
        assert c_plain_title.badge == "High" and c_plain_title.applied_caps == []

        # Inclusive idioms ("including but not limited to") must NOT false-trigger negation contradiction,
        # and multi-claim decomposition of one long sentence must credit the union of assigned claims.
        h_idiom = RetrievalHit(
            section_id="id1", doc_id="id", doc_title="Access", doc_type="security_policy",
            section_title="MFA",
            content="MFA is required to access any critical system or resource, including but not limited to resources in production environments. Approved methods include push notification, hardware token, and TOTP.",
            source="imported", score=0.80, raw_cosine=0.80, rank=1, label="S1",
        )
        c_idiom = score_draft(
            "MFA is required to access any critical system or resource, including but not limited to production environments [S1]. Approved methods include push notification, hardware token, and TOTP [S1].",
            [h_idiom],
            [
                ClaimVerification(claim="MFA is required to access any critical system or resource.", cited_label="S1", status="supported", evidence="MFA is required to access any critical system or resource"),
                ClaimVerification(claim="MFA applies to production environments.", cited_label="S1", status="supported", evidence="including but not limited to resources in production environments"),
                ClaimVerification(claim="Approved methods include push notification.", cited_label="S1", status="supported", evidence="push notification"),
                ClaimVerification(claim="Approved methods include hardware token.", cited_label="S1", status="supported", evidence="hardware token"),
                ClaimVerification(claim="Approved methods include TOTP.", cited_label="S1", status="supported", evidence="TOTP"),
            ],
        )
        assert c_idiom.badge == "High" and c_idiom.applied_caps == []

        # Independent checker heading parity: ignores bold title, catches declarative assertion heading
        det_bold = independent_deterministic_checks("**Backup Summary**\nWe keep backups [S1].", [h_bak])
        assert det_bold["citation_coverage"] == 1.0
        det_assert = independent_deterministic_checks("## Data is sold to advertisers\nWe keep backups [S1].", [h_bak])
        assert det_assert["citation_coverage"] < 1.0

        # Independent per-citation attribution isolates each sentence exclusively to its cited [S#] source(s)
        captured_prompts: list[str] = []
        class _MockAttrJudge:
            def __init__(self, result: CitationAttributionResult) -> None:
                self._result = result

            def generate(self, prompt: str, schema=None):
                captured_prompts.append(prompt)
                return self._result

        s1_bak = RetrievalHit(
            section_id="att1", doc_id="a1", doc_title="Backups", doc_type="security_policy",
            section_title="Backups", content="Backups are retained for 30 days.",
            source="imported", score=0.85, raw_cosine=0.85, rank=1, label="S1",
        )
        s2_log = RetrievalHit(
            section_id="att2", doc_id="a2", doc_title="Logging", doc_type="security_policy",
            section_title="Audit Logs", content="Audit logs are retained for 90 days.",
            source="imported", score=0.85, raw_cosine=0.85, rank=2, label="S2",
        )
        # Misattributed prose: cites [S2] (audit logs) for a [S1] (backups) claim — judge prompt MUST NOT include [S1]!
        attr_wrong = evaluate_citation_attribution(
            _MockAttrJudge(
                CitationAttributionResult(
                    items=[CitationAttributionItem(sentence_index=1, cited_labels=["S2"], supported_by_cited_only=False, reason="S2 only covers audit logs")]
                )
            ),
            "Backups are retained for 30 days [S2].",
            [s1_bak, s2_log],
        )
        assert captured_prompts and "Audit logs are retained for 90 days." in captured_prompts[-1]
        assert "Backups are retained for 30 days." not in captured_prompts[-1].split("EXCLUSIVELY CITED SOURCE(S):")[1]
        assert attr_wrong["score"] == 0.0 and attr_wrong["misattributed"] == 1

        # Omitted attribution item from judge MUST count as misattributed (never free 1.0)
        attr_omitted = evaluate_citation_attribution(
            _MockAttrJudge(CitationAttributionResult(items=[])),
            "Backups are retained for 30 days [S1].",
            [s1_bak, s2_log],
        )
        assert attr_omitted["score"] == 0.0 and attr_omitted["misattributed"] == 1

        # High safety gate MUST reject a draft with any misattributed sentence even if overall faithfulness == 1.0
        assert _is_safe_high_draft({
            "faithfulness": 1.0,
            "independent_rejected_claims": 0,
            "faithfulness_claims_count": 2,
            "faithfulness_verdicts_count": 2,
            "sentence_count": 2,
            "checklist_coverage": 1.0,
            "unsupported_claims_count": 0,
            "partial_claims_count": 0,
            "citation_coverage": 1.0,
            "citation_attribution": 0.5,
            "misattributed_sentences": 1,
            "uncited_fact_sentences": 0,
            "numeric_grounding": 1.0,
            "leaked_forbidden": [],
            "invalid_labels": [],
        }) is False

        # Evidence grounding MUST preserve bullet/sentence boundaries, negative list headers, and trailing parentheticals
        # WITHOUT allowing negation contradictions or cross-sentence negation spoofing.
        list_src = RetrievalHit(
            section_id="lst1",
            doc_id="lst",
            doc_title="Logging & SDLC",
            doc_type="security_policy",
            section_title="Controls",
            content=(
                "Sign-offs are recorded by\ndevelopment, testing, security, and product management. "
                "Production roll-outs happen on a regular basis without impact to service.\n\n"
                "3. All application and system logs must not include (removed or masked):\n\n"
                "    * Any sensitive information, including\n\n"
                "      personally identifiable information (PII)\n\n"
                "      - except for IP addresses\n\n"
                "    * Authentication and session tokens, user credentials\n\n"
                "4. Security events and audit logs must be:\n\n"
                "    * Always accessible to the monitoring system/team\n"
                "    * Monitored with alerting mechanism in place (including alert for not receiving log events)\n\n"
                "* Remediation:\n"
                "    - Follows defined vulnerability management lifecycle\n"
                "    - Ensures no high risk security vulnerability is in production\n"
            ),
            source="imported",
            score=0.88,
            raw_cosine=0.88,
            rank=1,
            label="S1",
        )
        list_draft = (
            "Sign-offs are recorded by development, testing, security, and product management [S1]. "
            "IP addresses are an exception to the restriction [S1]. "
            "Audit logs must not include authentication and session tokens or user credentials [S1]. "
            "Security events and audit logs must always be accessible to the monitoring system/team [S1]. "
            "Security events and audit logs must be monitored with alerting in place [S1]. "
            "Remediation follows the defined vulnerability management lifecycle and ensures no high risk security vulnerability is in production [S1]."
        )
        list_claims = [
            ClaimVerification(claim="Sign-offs are recorded by development, testing, security, and product management.", cited_label="S1", status="supported", evidence="Sign-offs are recorded by development, testing, security, and product management."),
            ClaimVerification(claim="IP addresses are an exception to the restriction.", cited_label="S1", status="supported", evidence="except for IP addresses"),
            ClaimVerification(claim="Audit logs must not include authentication and session tokens or user credentials.", cited_label="S1", status="supported", evidence="Authentication and session tokens, user credentials"),
            ClaimVerification(claim="Security events and audit logs must always be accessible to the monitoring system/team.", cited_label="S1", status="supported", evidence="Always accessible to the monitoring system/team"),
            ClaimVerification(claim="Security events and audit logs must be monitored with alerting in place.", cited_label="S1", status="supported", evidence="Monitored with alerting mechanism in place"),
            ClaimVerification(claim="Remediation follows the defined vulnerability management lifecycle and ensures no high risk security vulnerability is in production.", cited_label="S1", status="supported", evidence="Follows defined vulnerability management lifecycle"),
        ]
        c_list = score_draft(list_draft, [list_src], list_claims)
        assert c_list.badge == "High" and c_list.applied_caps == [], f"False downgrade on valid list quotes: {c_list}"

        # Adversarial negative controls: affirmative claim citing item under "must not include:" MUST be rejected,
        # and negative claim citing positive sentence alongside an unrelated negative sentence MUST be rejected.
        c_list_bad = score_draft(
            "Audit logs must include authentication and session tokens [S1].",
            [list_src],
            [ClaimVerification(claim="Audit logs must include authentication and session tokens.", cited_label="S1", status="supported", evidence="Authentication and session tokens, user credentials")],
        )
        assert c_list_bad.badge == "Low", f"Accepted affirmative claim under negative header: {c_list_bad}"

        h_unrelated_neg = RetrievalHit(
            section_id="uneg", doc_id="un", doc_title="Backup", doc_type="security_policy",
            section_title="Backup", content="We keep backups. We do not sell customer data.",
            source="imported", score=0.88, raw_cosine=0.88, rank=1, label="S1",
        )
        c_spoof_neg = score_draft(
            "We do not keep backups [S1].",
            [h_unrelated_neg],
            [ClaimVerification(claim="We do not keep backups.", cited_label="S1", status="supported", evidence="We keep backups")],
        )
        assert c_spoof_neg.badge == "Low", f"Accepted negative claim spoofed by unrelated negative sentence: {c_spoof_neg}"

        # Exhausted retries on concurrent source changes during CLI rebuild MUST abort (exit 1) and preserve live index
        before_count = client.get("/api/library").json()["total_sections"]
        tick = {"n": 0}
        def _changing_sig(_settings: Settings):
            tick["n"] += 1
            return (("changed", tick["n"], 1),)
        monkeypatch.setattr("backend.cli._source_snapshot_signature", _changing_sig)
        assert cmd_ingest(tmp_settings) == 1
        assert client.get("/api/library").json()["total_sections"] == before_count
    finally:
        app.state.histrag.store.close()
