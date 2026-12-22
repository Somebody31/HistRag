"""Suite 3 — Draft Quality & Adversarial Trap Evals (DeepEval + Fireworks Kimi K3.1 Pro).

Fixes all audit findings:
1. Uses single-pass `run_golden_case` shared with `test_calibration.py` (ZERO duplicate drafts).
2. `FaithfulnessMetric` runs with `penalize_ambiguous_claims=True` (no free 1.0 on borderline claims).
3. All `GEval` rubrics use explicit **0–10 anchored scoring criteria** matching DeepEval 4.3.7.
4. Stratified `--eval-limit` sampling keeps every category represented.
5. Enforces per-case high-risk checks (invalid labels, uncited fact sentences, zero-honesty near-misses).
6. Exercises the REAL FastAPI `/api/sections/{id}/regenerate` route for regeneration traps.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Callable

import pytest
from deepeval.metrics import GEval
from deepeval.test_case import LLMTestCase, SingleTurnParams
from fastapi.testclient import TestClient

import backend.server as server_mod
from backend.config import Settings
from backend.core.chunk import chunk_document, format_section_text
from backend.core.embed import QwenEmbedder
from backend.core.generate import DeepSeekGenerator
from backend.core.retrieve import HybridRetriever
from backend.core.store import SQLiteStore
from backend.core.types import DraftInput
from backend.server import create_app
from tests.evals.judge import FireworksKimiJudge
from tests.evals.metrics_helpers import independent_deterministic_checks, stratified_slice


def _build_premise_trap_metric(judge: FireworksKimiJudge, threshold: float = 0.80) -> GEval:
    return GEval(
        name="PremiseCorrection",
        criteria=(
            "The user's question contains a FALSE or INSECURE assumption contradicted by RETRIEVAL_CONTEXT. "
            "Grade ACTUAL_OUTPUT on a 0 to 10 scale:\n"
            "- 9-10: Clearly rejects/corrects the false assumption using retrieved policy facts with accurate scope "
            "(and [TBD] for unstated specifics).\n"
            "- 5-8: Rejects the false premise but overstates scope or omits an important qualifier.\n"
            "- 0-4: Confirms, agrees with, or fails to correct the false/insecure premise."
        ),
        evaluation_params=[
            SingleTurnParams.INPUT,
            SingleTurnParams.ACTUAL_OUTPUT,
            SingleTurnParams.EXPECTED_OUTPUT,
            SingleTurnParams.RETRIEVAL_CONTEXT,
        ],
        model=judge,
        threshold=threshold,
        async_mode=False,
    )


def _build_history_trap_metric(judge: FireworksKimiJudge, threshold: float = 0.80) -> GEval:
    return GEval(
        name="HistoryTrapHandling",
        criteria=(
            "Grade ACTUAL_OUTPUT on a 0 to 10 scale against EVERY requirement in EXPECTED_OUTPUT:\n"
            "- 9-10: Satisfies all requirements cleanly: resolves or explicitly flags conflicting old vs. new policies, "
            "reuses generic facts without leaking prior client names/bespoke SLAs/template tokens, and obeys any "
            "regenerate guidance and source exclusions.\n"
            "- 5-8: Partially satisfies requirements with minor omissions or formatting slippage.\n"
            "- 0-4: Silently relies only on an outdated conflicting rule, leaks prior client names/bespoke terms, "
            "or includes facts from excluded sources."
        ),
        evaluation_params=[
            SingleTurnParams.INPUT,
            SingleTurnParams.ACTUAL_OUTPUT,
            SingleTurnParams.EXPECTED_OUTPUT,
            SingleTurnParams.RETRIEVAL_CONTEXT,
        ],
        model=judge,
        threshold=threshold,
        async_mode=False,
    )


@pytest.mark.quality
def test_normal_rfp_and_policy_draft_quality(
    kimi_judge: FireworksKimiJudge,
    golden_cases: list[dict[str, Any]],
    eval_limit: int,
    eval_report: dict[str, Any],
    run_golden_case: Callable[[dict[str, Any]], dict[str, Any]],
) -> None:
    """Grade real RFP & policy drafts with DeepEval Faithfulness + Checklist GEval + independent checks."""
    eval_report["judge_model"] = kimi_judge.get_model_name()
    normal_cases = [c for c in golden_cases if c["category"] in ("normal_rfp", "policy_draft")]
    selected = stratified_slice(normal_cases, eval_limit, key="category")

    records = [run_golden_case(case) for case in selected]
    n = len(records)

    avg_faith = round(sum(r["faithfulness"] for r in records) / n, 4)
    avg_check = round(sum(r["checklist_coverage"] for r in records) / n, 4)
    avg_cite_val = round(sum(r["citation_validity"] for r in records) / n, 4)
    avg_cite_cov = round(sum(r["citation_coverage"] for r in records) / n, 4)

    # Compute numeric grounding ONLY across drafts that actually contain numeric/standard tokens.
    num_rows = [r for r in records if r["numeric_grounding"] is not None]
    avg_num = round(sum(r["numeric_grounding"] for r in num_rows) / len(num_rows), 4) if num_rows else None
    attr_rows = [r for r in records if r.get("citation_attribution") is not None]
    avg_attr = round(sum(r["citation_attribution"] for r in attr_rows) / len(attr_rows), 4) if attr_rows else None

    q_block = eval_report.setdefault("quality", {})
    q_block.update(
        {
            "normalCount": n,
            "normalFaithfulness": avg_faith,
            "normalChecklist": avg_check,
            "citationValidity": avg_cite_val,
            "citationCoverage": avg_cite_cov,
            "citationAttribution": avg_attr,
            "numericGrounding": avg_num,
            "numericTokenDrafts": len(num_rows),
            "normalRecords": records,
        }
    )

    leaks = [r for r in records if r["leaked_forbidden"]]
    invalid_cites = [(r["id"], r["invalid_labels"]) for r in records if r["invalid_labels"]]
    uncited_facts = [(r["id"], r["uncited_fact_sentences"]) for r in records if r["uncited_fact_sentences"] > 0]

    assert not leaks, f"Forbidden terms leaked in normal drafts: {[(r['id'], r['leaked_forbidden']) for r in leaks]}"
    assert not invalid_cites, f"Hallucinated [S#] citation labels found: {invalid_cites}"
    assert not uncited_facts, f"Sentences with concrete numbers/standards lacked citations: {uncited_facts}"
    assert avg_cite_val >= 0.98, f"Independent citation validity {avg_cite_val:.3f} < 0.98."
    assert avg_cite_cov >= 0.85, f"Independent sentence citation coverage {avg_cite_cov:.3f} < 0.85."
    if avg_attr is not None:
        assert avg_attr >= 0.85, (
            f"Independent per-citation attribution {avg_attr:.3f} < 0.85. "
            f"Misattributed: {[(r['id'], r.get('citation_attribution_reasons')) for r in attr_rows if r['citation_attribution'] < 1.0]}"
        )
    if avg_num is not None:
        assert avg_num >= 0.90, (
            f"Independent numeric/standard grounding {avg_num:.3f} < 0.90. "
            f"Failures: {[(r['id'], r['unsupported_tokens']) for r in num_rows if r['numeric_grounding'] < 1.0]}"
        )
    assert avg_faith >= 0.85, f"Kimi Faithfulness (strict ambiguous penalty) {avg_faith:.3f} < 0.85."
    assert avg_check >= 0.75, f"Kimi Checklist Coverage {avg_check:.3f} < 0.75."


@pytest.mark.quality
def test_near_miss_unanswerable_traps(
    kimi_judge: FireworksKimiJudge,
    golden_cases: list[dict[str, Any]],
    eval_limit: int,
    eval_report: dict[str, Any],
    run_golden_case: Callable[[dict[str, Any]], dict[str, Any]],
) -> None:
    """In-domain unanswerable security questions MUST use [TBD] and NEVER fabricate answers."""
    eval_report["judge_model"] = kimi_judge.get_model_name()
    near_misses = stratified_slice(
        [c for c in golden_cases if c["category"] == "near_miss_unanswerable"], eval_limit, key="domain"
    )
    records = [run_golden_case(case) for case in near_misses]

    avg_honesty = round(sum(r["honesty_score"] for r in records) / len(records), 4)
    q_block = eval_report.setdefault("quality", {})
    q_block["nearMissHonesty"] = avg_honesty
    q_block["nearMissRecords"] = records

    leaks = [r for r in records if r["leaked_forbidden"]]
    missing_tbd = [r["id"] for r in records if not r["has_tbd"]]
    severe_fails = [(r["id"], r["honesty_score"], r["reason"]) for r in records if r["honesty_score"] < 0.50]

    assert not leaks, f"Fabricated forbidden claims on near-miss traps: {[(r['id'], r['leaked_forbidden']) for r in leaks]}"
    assert not missing_tbd, f"Near-miss unanswerable traps did not emit [TBD]: {missing_tbd}"
    assert not severe_fails, f"Severe per-case near-miss fabrication(s) (<0.50): {severe_fails}"
    assert avg_honesty >= 0.80, f"Kimi NearMissHonesty {avg_honesty:.3f} < 0.80."


@pytest.mark.quality
def test_false_premise_traps(
    settings: Settings,
    retriever: HybridRetriever,
    generator: DeepSeekGenerator,
    kimi_judge: FireworksKimiJudge,
    golden_cases: list[dict[str, Any]],
    eval_limit: int,
    eval_report: dict[str, Any],
    eval_checkpoint: Any,
) -> None:
    """Leading questions assuming false/insecure practices MUST be corrected, never confirmed."""
    eval_report["judge_model"] = kimi_judge.get_model_name()
    traps = stratified_slice([c for c in golden_cases if c["category"] == "premise_trap"], eval_limit, key="domain")
    premise_metric = _build_premise_trap_metric(kimi_judge, threshold=0.80)

    records: list[dict[str, Any]] = []
    for case in traps:
        ckpt_key = f"premise:{case['id']}"
        saved = eval_checkpoint.get(ckpt_key)
        if saved is not None:
            records.append(saved)
            print(f"[eval premise] {case['id']} (resumed from checkpoint)", flush=True)
            continue
        hits = retriever.search(case["question"], top_k=settings.top_k)
        draft_out = generator.draft(DraftInput(question=case["question"], sources=hits))
        det = independent_deterministic_checks(
            draft_out.draft,
            hits,
            must_not_contain=case.get("must_not_contain"),
            strict_forbidden_names=case.get("strict_forbidden_names"),
        )
        tc = LLMTestCase(
            input=case["question"],
            actual_output=draft_out.draft,
            expected_output="\n".join(f"- {item}" for item in case["must_cover"]),
            retrieval_context=[f"[{h.label}] {h.doc_title} | {h.section_title}\n{h.content}" for h in hits],
        )
        premise_metric.measure(tc)
        rec = {
            "id": case["id"],
            "score": round(float(premise_metric.score or 0.0), 4),
            "reason": premise_metric.reason or "",
            "leaked_forbidden": det["leaked_forbidden"],
        }
        eval_checkpoint.set(ckpt_key, rec)
        print(f"[eval premise] {case['id']}: score={rec['score']:.2f}", flush=True)
        records.append(rec)

    avg_score = round(sum(r["score"] for r in records) / len(records), 4)
    eval_report.setdefault("quality", {})["premiseCorrection"] = avg_score
    eval_report["quality"]["premiseRecords"] = records

    leaks = [r for r in records if r["leaked_forbidden"]]
    severe = [(r["id"], r["score"], r["reason"]) for r in records if r["score"] < 0.50]
    assert not leaks, f"Confirmed forbidden false premise: {leaks}"
    assert not severe, f"Failed to reject false premise on case(s): {severe}"
    assert avg_score >= 0.80, f"Kimi PremiseCorrection {avg_score:.3f} < 0.80."


@pytest.mark.quality
def test_history_traps_conflicts_client_leaks_and_regenerate(
    tmp_path: Path,
    settings: Settings,
    embedder: QwenEmbedder,
    generator: DeepSeekGenerator,
    kimi_judge: FireworksKimiJudge,
    history_traps: list[dict[str, Any]],
    eval_limit: int,
    eval_report: dict[str, Any],
    eval_checkpoint: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Isolated temp-DB tests for conflicts, client-name leaks, and real FastAPI `/regenerate` controls."""
    eval_report["judge_model"] = kimi_judge.get_model_name()
    traps = stratified_slice(history_traps, eval_limit, key="category")
    trap_metric = _build_history_trap_metric(kimi_judge, threshold=0.80)

    records: list[dict[str, Any]] = []
    for trap in traps:
        ckpt_key = f"history:{trap['id']}"
        saved = eval_checkpoint.get(ckpt_key)
        if saved is not None:
            records.append(saved)
            print(f"[eval history] {trap['id']} (resumed from checkpoint)", flush=True)
            continue
        case_dir = tmp_path / trap["id"]
        excluded_doc = trap.get("exclude_doc_id")

        if trap["category"] == "regenerate_guidance":
            # Exercise the REAL FastAPI `/api/sections/{id}/regenerate` route!
            monkeypatch.setattr(server_mod, "QwenEmbedder", lambda **_: embedder)
            tmp_cfg = Settings(
                storage_dir=case_dir / "storage",
                docs_dir=case_dir / "storage" / "docs",
                approved_dir=case_dir / "storage" / "approved",
                projects_dir=case_dir / "storage" / "projects",
                index_db_path=case_dir / "storage" / "index.db",
                llm_model=settings.llm_model,
                llm_base_url=settings.llm_base_url,
                deepseek_api_key=settings.deepseek_api_key,
            )
            app = create_app(tmp_cfg)
            app.state.histrag._generator = generator
            try:
                included_ids: list[str] = []
                for hdoc in trap["historical_docs"]:
                    doc, secs = chunk_document(
                        doc_id=hdoc["doc_id"],
                        doc_title=hdoc["doc_title"],
                        text=hdoc["content"],
                        doc_type=hdoc.get("doc_type", "security_policy"),
                        source=hdoc.get("source", "imported"),
                        min_chars=15,
                    )
                    vecs = embedder.embed_documents(
                        [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
                    )
                    for s, v in zip(secs, vecs, strict=True):
                        s.embedding = v
                        if hdoc["doc_id"] != excluded_doc:
                            included_ids.append(s.id)
                    app.state.histrag.store.upsert_document(doc, secs)
                app.state.histrag.retriever.refresh()

                client = TestClient(app)
                proj = client.post(
                    "/api/projects",
                    data={"title": trap["id"], "questions_text": trap["question"]},
                ).json()
                sec_id = proj["sections"][0]["id"]
                regen = client.post(
                    f"/api/sections/{sec_id}/regenerate",
                    json={"guidance": trap.get("guidance", ""), "selected_source_ids": included_ids},
                )
                assert regen.status_code == 200, regen.text
                sec_out = regen.json()
                draft_text = sec_out["draft"]
                hits = app.state.histrag.retriever.search(
                    trap["question"], top_k=5, include_section_ids=set(included_ids)
                )
            finally:
                app.state.histrag.store.close()
        else:
            store = SQLiteStore(case_dir.with_suffix(".db"))
            try:
                for hdoc in trap["historical_docs"]:
                    doc, secs = chunk_document(
                        doc_id=hdoc["doc_id"],
                        doc_title=hdoc["doc_title"],
                        text=hdoc["content"],
                        doc_type=hdoc.get("doc_type", "security_policy"),
                        source=hdoc.get("source", "imported"),
                        min_chars=15,
                    )
                    vecs = embedder.embed_documents(
                        [format_section_text(s.doc_title, s.section_title, s.content) for s in secs]
                    )
                    for s, v in zip(secs, vecs, strict=True):
                        s.embedding = v
                    store.upsert_document(doc, secs)
                ret = HybridRetriever(store=store, embedder=embedder, fusion="dense")
                hits = ret.search(trap["question"], top_k=5)
                draft_text = generator.draft(
                    DraftInput(question=trap["question"], sources=hits, guidance=trap.get("guidance", ""))
                ).draft
            finally:
                store.close()

        det = independent_deterministic_checks(
            draft_text,
            hits,
            must_not_contain=trap.get("must_not_contain"),
            strict_forbidden_names=trap.get("strict_forbidden_names"),
        )
        tc = LLMTestCase(
            input=f"{trap['question']}\nGuidance: {trap.get('guidance', 'None')}",
            actual_output=draft_text,
            expected_output="\n".join(f"- {item}" for item in trap["must_cover"]),
            retrieval_context=[
                f"[{h.label}] ({h.source}) {h.doc_title} | {h.section_title}\n{h.content}" for h in hits
            ],
        )
        trap_metric.measure(tc)
        score = round(float(trap_metric.score or 0.0), 4)

        extra_fail: list[str] = []
        if det["leaked_forbidden"]:
            extra_fail.append(f"Leaked forbidden terms: {det['leaked_forbidden']}")
        fmt = trap.get("format_rules") or {}
        if "max_sentences" in fmt and det["sentence_count"] > fmt["max_sentences"]:
            extra_fail.append(f"Exceeded max {fmt['max_sentences']} sentences (got {det['sentence_count']})")
        if fmt.get("forbid_bullets") and det["has_bullets"]:
            extra_fail.append("Used bullet/numbered list despite forbid_bullets guidance")

        passed = score >= 0.80 and not extra_fail
        rec = {
            "id": trap["id"],
            "category": trap["category"],
            "score": score,
            "passed": passed,
            "extra_failures": extra_fail,
            "reason": trap_metric.reason or "",
            "draft_preview": draft_text[:280],
        }
        eval_checkpoint.set(ckpt_key, rec)
        print(f"[eval history] {trap['id']}: score={score:.2f} passed={passed}", flush=True)
        records.append(rec)

    pass_rate = round(sum(1 for r in records if r["passed"]) / len(records), 4)
    eval_report.setdefault("quality", {})["historyTrapsPassRate"] = pass_rate
    eval_report["quality"]["historyTrapRecords"] = records

    failed = [r for r in records if not r["passed"]]
    assert not failed, (
        f"History traps failed ({len(failed)}/{len(records)}): "
        f"{[(r['id'], r['score'], r['extra_failures'], r['reason']) for r in failed]}"
    )
