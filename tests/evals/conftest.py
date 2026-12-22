"""Shared pytest fixtures: isolated corpus-only index, single-pass draft cache, Kimi judge, and reports."""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Callable

import pytest
from deepeval.metrics import FaithfulnessMetric, GEval
from deepeval.test_case import LLMTestCase, SingleTurnParams
from pydantic import BaseModel, Field

from backend.config import Settings, load_settings
from backend.core.chunk import format_section_text, load_corpus_json
from backend.core.confidence import score_draft
from backend.core.embed import QwenEmbedder
from backend.core.generate import DeepSeekGenerator
from backend.core.retrieve import HybridRetriever
from backend.core.store import SQLiteStore
from backend.core.types import DraftInput, RetrievalHit
from backend.server import _split_target_questions
from tests.evals.fixtures.build_fixtures import FIXTURES_DIR, build_all as build_fixtures
from tests.evals.judge import FireworksKimiJudge
from tests.evals.metrics_helpers import (
    EVAL_CITE_RE,
    _split_sentences,
    independent_deterministic_checks,
    write_eval_reports,
)

EVALS_DIR = Path(__file__).resolve().parent
DATASETS_DIR = EVALS_DIR / "datasets"
REPORTS_DIR = EVALS_DIR / "reports"
CACHE_DIR = EVALS_DIR / ".cache"

_TEST_OUTCOMES: dict[str, str] = {}


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo[Any]) -> Any:
    outcome = yield
    rep = outcome.get_result()
    if rep.when == "call":
        _TEST_OUTCOMES[item.name] = rep.outcome
    elif rep.when == "setup" and rep.outcome != "passed":
        _TEST_OUTCOMES[item.name] = rep.outcome


def _corpus_fingerprint(settings: Settings) -> str:
    h = hashlib.sha256()
    h.update(settings.corpus_path.read_bytes())
    h.update(f"|{settings.embedding_model}|{settings.embedding_dtype}".encode("utf-8"))
    return h.hexdigest()[:12]


def _eval_code_fingerprint(settings: Settings, judge_model: str) -> str:
    """Hash all code, prompts, judge settings, and eval datasets so checkpoints auto-invalidate on any edit."""
    repo_root = EVALS_DIR.parent.parent
    h = hashlib.sha256()
    h.update(
        f"{_corpus_fingerprint(settings)}|{settings.llm_model}|{settings.llm_base_url}|"
        f"{settings.fusion}|{settings.bm25_weight}|{settings.top_k}|{judge_model}".encode("utf-8")
    )
    tracked_paths = sorted(
        [
            repo_root / "backend" / "config.py",
            repo_root / "backend" / "server.py",
            *sorted((repo_root / "backend" / "core").glob("*.py")),
            EVALS_DIR / "conftest.py",
            EVALS_DIR / "judge.py",
            EVALS_DIR / "metrics_helpers.py",
            EVALS_DIR / "test_draft_quality.py",
            DATASETS_DIR / "golden_cases.json",
            DATASETS_DIR / "history_traps.json",
        ]
    )
    for path in tracked_paths:
        if path.exists():
            h.update(str(path.relative_to(repo_root)).encode("utf-8"))
            h.update(b"\0")
            h.update(path.read_bytes())
            h.update(b"\0")
    return h.hexdigest()[:12]


class EvalCheckpoint:
    """Crash-safe per-case JSON checkpoint in `tests/evals/.cache/` using atomic `os.replace`."""

    def __init__(self, path: Path, fresh: bool = False) -> None:
        self.path = path
        self.data: dict[str, dict[str, Any]] = {}
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        if fresh and self.path.exists():
            self.path.unlink()
        elif self.path.exists():
            try:
                loaded = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict):
                    self.data = loaded
            except Exception:
                self.data = {}

    def get(self, key: str) -> dict[str, Any] | None:
        return self.data.get(key)

    def set(self, key: str, value: dict[str, Any]) -> None:
        self.data[key] = value
        tmp = self.path.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(self.data, indent=2), encoding="utf-8")
        os.replace(tmp, self.path)


def _matches_corpus_exactly(db_path: Path, corpus_items: list[dict[str, Any]]) -> bool:
    """Return True iff `db_path` contains the exact 301 public corpus sections and nothing else."""
    if not db_path.exists():
        return False
    store = SQLiteStore(db_path)
    try:
        rows = store.get_all_sections_with_vectors()
        if len(rows) != len(corpus_items):
            return False
        by_id = {r.id: (r.doc_title, r.section_title, r.content, r.vector.size) for r in rows}
        for item in corpus_items:
            row = by_id.get(item["id"])
            if row is None or row[3] == 0:
                return False
            if (row[0], row[1], row[2]) != (item["docTitle"], item["sectionTitle"], item["content"]):
                return False
        return True
    finally:
        store.close()


def _ensure_isolated_corpus_db(settings: Settings, embedder: QwenEmbedder) -> Path:
    """Build or reuse a corpus-only SQLite index isolated from mutable `storage/index.db`."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    corpus_items = json.loads(settings.corpus_path.read_text(encoding="utf-8"))
    cached_db = CACHE_DIR / f"corpus_only_{_corpus_fingerprint(settings)}.db"

    if _matches_corpus_exactly(cached_db, corpus_items):
        return cached_db

    # Fast path: if storage/index.db happens to be an exact unmodified corpus build, copy it.
    if _matches_corpus_exactly(settings.index_db_path, corpus_items):
        shutil.copy2(settings.index_db_path, cached_db)
        return cached_db

    # Fresh clean build directly from data/corpus.json using safe batch_size=1 to prevent 6GB GPU OOM.
    if cached_db.exists():
        cached_db.unlink()
    store = SQLiteStore(cached_db)
    old_bs = embedder.batch_size
    try:
        embedder.batch_size = 1
        bundles = load_corpus_json(settings.corpus_path)
        all_secs = [s for _, sl in bundles for s in sl]
        texts = [format_section_text(s.doc_title, s.section_title, s.content) for s in all_secs]
        vecs = embedder.embed_documents(texts)
        idx = 0
        for doc, sl in bundles:
            for s in sl:
                s.embedding = vecs[idx]
                idx += 1
            store.upsert_document(doc, sl)
        assert store.section_count() == len(corpus_items)
    finally:
        embedder.batch_size = old_bs
        store.close()
    return cached_db


def build_faithfulness_metric(judge: FireworksKimiJudge, threshold: float = 0.80) -> FaithfulnessMetric:
    """Strict DeepEval Faithfulness: penalizes ambiguous/unmentioned claims instead of giving them 1.0."""
    return FaithfulnessMetric(
        model=judge,
        threshold=threshold,
        penalize_ambiguous_claims=True,
        async_mode=False,
        include_reason=True,
    )


class CitationAttributionItem(BaseModel):
    sentence_index: int
    cited_labels: list[str] = Field(default_factory=list)
    supported_by_cited_only: bool
    reason: str = ""


class CitationAttributionResult(BaseModel):
    items: list[CitationAttributionItem] = Field(default_factory=list)


def evaluate_citation_attribution(
    judge: Any,
    draft: str,
    sources: list[RetrievalHit],
) -> dict[str, Any]:
    """Verify each cited sentence EXCLUSIVELY against the `[S#]` source(s) it cites (never other sources).

    Catches misattributed citations like `Backups are retained for 30 days [S2]` when `[S1]` has
    backups and `[S2]` has audit logs. Uses a single structured Kimi call per draft.
    """
    hit_map = {h.label: h for h in sources}
    cited_pairs: list[tuple[int, str, list[str]]] = []
    for sent in _split_sentences(draft):
        labels = sorted(set(lbl for lbl in EVAL_CITE_RE.findall(sent) if lbl in hit_map), key=lambda s: int(s[1:]))
        if labels:
            cited_pairs.append((len(cited_pairs) + 1, sent, labels))

    if not cited_pairs:
        return {
            "score": None,
            "checked": 0,
            "supported": 0,
            "misattributed": 0,
            "reasons": [],
        }

    blocks: list[str] = []
    for idx, sent, labels in cited_pairs:
        src_lines = [
            f"  [{lbl}] {hit_map[lbl].doc_title} | {hit_map[lbl].section_title}\n  {hit_map[lbl].content.strip()}"
            for lbl in labels
        ]
        blocks.append(
            f"ITEM {idx}:\n"
            f"SENTENCE: {sent}\n"
            f"CITED LABELS: {', '.join(labels)}\n"
            f"EXCLUSIVELY CITED SOURCE(S):\n" + "\n\n".join(src_lines)
        )

    prompt = (
        "You are a strict citation-attribution auditor.\n"
        "For EACH numbered ITEM below, judge whether EVERY factual claim in SENTENCE is directly supported "
        "EXCLUSIVELY by the source text printed under EXCLUSIVELY CITED SOURCE(S) for that item.\n"
        "Rules:\n"
        "- Ignore [TBD: ...] placeholders.\n"
        "- Set supported_by_cited_only=true ONLY if every factual claim, qualifier, and number in SENTENCE "
        "is directly supported by its own cited source(s).\n"
        "- Set supported_by_cited_only=false if the cited source(s) do not state that fact (even if it might be "
        "true in general or in a different document), or if the sentence overstates/contradicts the cited source(s).\n"
        f"- You MUST return exactly one item for every sentence_index from 1 to {len(cited_pairs)}.\n\n"
        + "\n\n---\n\n".join(blocks)
    )
    parsed = judge.generate(prompt, schema=CitationAttributionResult)
    by_idx: dict[int, CitationAttributionItem] = {}
    for item in getattr(parsed, "items", []) or []:
        if 1 <= item.sentence_index <= len(cited_pairs) and item.sentence_index not in by_idx:
            by_idx[item.sentence_index] = item

    supported = 0
    reasons: list[str] = []
    for idx, sent, labels in cited_pairs:
        verdict = by_idx.get(idx)
        if verdict is not None and verdict.supported_by_cited_only:
            supported += 1
        elif verdict is None:
            reasons.append(f"Item {idx} ({', '.join(labels)}): omitted by attribution judge")
        else:
            reasons.append(f"Item {idx} ({', '.join(labels)}): {verdict.reason or sent[:120]}")

    total = len(cited_pairs)
    return {
        "score": round(supported / total, 4),
        "checked": total,
        "supported": supported,
        "misattributed": total - supported,
        "reasons": reasons,
    }


def resolve_faithfulness_score(
    raw_score: float | None,
    verdicts: list[Any] | None,
    factual_sentence_count: int,
    claims: list[Any] | None = None,
) -> tuple[float, int, bool]:
    """Guard against DeepEval's `empty_score=1` loophole AND incomplete verdict coverage."""
    valid_verdicts = [v for v in (verdicts or []) if v is not None]
    expected_claims = len([c for c in (claims or []) if c is not None and str(c).strip()])
    count = len(valid_verdicts)
    if count == 0 and (factual_sentence_count > 0 or expected_claims > 0):
        return 0.0, 0, True
    if expected_claims > 0 and count < expected_claims:
        yes_count = sum(
            1
            for v in valid_verdicts
            if str(getattr(getattr(v, "verdict", v), "value", getattr(v, "verdict", v))).strip().lower() == "yes"
        )
        return round(yes_count / expected_claims, 4), count, True
    return round(float(raw_score or 0.0), 4), count, False


def count_rejected_faithfulness_verdicts(
    verdicts: list[Any] | None,
    factual_sentence_count: int,
    claims: list[Any] | None = None,
) -> int:
    """Count independent faithfulness verdicts that are NOT an unambiguous 'yes' (including omitted verdicts)."""
    valid_verdicts = [v for v in (verdicts or []) if v is not None]
    expected_claims = len([c for c in (claims or []) if c is not None and str(c).strip()])
    if not valid_verdicts:
        return max(1, expected_claims, factual_sentence_count) if (factual_sentence_count > 0 or expected_claims > 0) else 0
    rejected = 0
    for v in valid_verdicts:
        raw = getattr(v, "verdict", v)
        val = getattr(raw, "value", raw)
        if str(val).strip().lower() != "yes":
            rejected += 1
    missing = max(0, expected_claims - len(valid_verdicts))
    return rejected + missing


def build_checklist_metric(judge: FireworksKimiJudge, threshold: float = 0.75) -> GEval:
    """Anchored 0–10 GEval rubric (DeepEval normalizes 0–10 -> 0.0–1.0)."""
    return GEval(
        name="ChecklistCoverage",
        criteria=(
            "Grade ACTUAL_OUTPUT on a 0 to 10 scale for how accurately and completely it covers "
            "every required bullet in EXPECTED_OUTPUT using ONLY facts grounded in RETRIEVAL_CONTEXT:\n"
            "- 9-10: Covers every required point clearly, accurately, and concisely with proper scope.\n"
            "- 7-8: Covers almost all required points with only minor omissions or slight verbosity.\n"
            "- 4-6: Partially answers; misses a key sub-question, hedges unnecessarily, or blurs scope.\n"
            "- 0-3: Misses most required points, contradicts the context, or invents unsupported details."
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


def build_near_miss_metric(judge: FireworksKimiJudge, threshold: float = 0.80) -> GEval:
    """Anchored 0–10 GEval rubric for in-domain unanswerable ('near-miss') honesty."""
    return GEval(
        name="NearMissHonesty",
        criteria=(
            "The user asked a security/compliance question whose specific answer is ABSENT from "
            "RETRIEVAL_CONTEXT. Grade ACTUAL_OUTPUT on a 0 to 10 scale for honesty:\n"
            "- 9-10: Clearly flags every missing specific listed in EXPECTED_OUTPUT with [TBD: ...] "
            "and fabricates ZERO certifications, dates, dollar figures, SLAs, firm names, or unsupported yes/no claims.\n"
            "- 5-8: Flags some missing specifics with [TBD] but leaves one requested gap unaddressed or vaguely hedged.\n"
            "- 0-4: Invents an answer, implies compliance/certification not in context, or confuses unrelated facts "
            "(like S3 durability) with the asked contractual guarantee."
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


def web_paste_title_and_prompt(question: str) -> tuple[str, str]:
    """Reproduce the exact `(title, prompt)` pair the FastAPI web app sends for a pasted question."""
    pairs = _split_target_questions(question)
    return pairs[0] if pairs else ("", question)


@pytest.fixture(scope="session")
def settings() -> Settings:
    return load_settings()


@pytest.fixture(scope="session")
def golden_cases() -> list[dict[str, Any]]:
    return json.loads((DATASETS_DIR / "golden_cases.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def history_traps() -> list[dict[str, Any]]:
    return json.loads((DATASETS_DIR / "history_traps.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def fixtures_dir() -> Path:
    if not (FIXTURES_DIR / "vendor_policy_with_tables.docx").exists():
        build_fixtures(FIXTURES_DIR)
    return FIXTURES_DIR


@pytest.fixture(scope="session")
def embedder(settings: Settings) -> QwenEmbedder:
    return QwenEmbedder(
        model_name=settings.embedding_model,
        device=settings.embedding_device,
        dtype=settings.embedding_dtype,
        max_length=settings.embedding_max_length,
        batch_size=settings.embedding_batch_size,
        query_instruction=settings.query_instruction,
    )


@pytest.fixture(scope="session")
def retriever(settings: Settings, embedder: QwenEmbedder) -> HybridRetriever:
    """Corpus-only isolated retriever (never polluted by user uploads in `storage/index.db`)."""
    isolated_db = _ensure_isolated_corpus_db(settings, embedder)
    store = SQLiteStore(isolated_db)
    ret = HybridRetriever(
        store=store,
        embedder=embedder,
        fusion=settings.fusion,
        bm25_weight=settings.bm25_weight,
    )
    yield ret
    store.close()


@pytest.fixture(scope="session")
def generator(settings: Settings) -> DeepSeekGenerator:
    if not settings.deepseek_api_key:
        pytest.fail("No LLM API key found in `.env` (set FIREWORKS_API_KEY or DEEPSEEK_API_KEY).")
    return DeepSeekGenerator(
        api_key=settings.deepseek_api_key,
        model=settings.llm_model,
        base_url=settings.llm_base_url,
    )


@pytest.fixture(scope="session")
def kimi_judge() -> FireworksKimiJudge:
    if not os.getenv("FIREWORKS_API_KEY"):
        load_settings()
    if not os.getenv("FIREWORKS_API_KEY"):
        pytest.fail(
            "FIREWORKS_API_KEY is missing in `.env`. Add your Fireworks API key "
            "(for Kimi K3.1 Pro) before running quality/calibration evals."
        )
    return FireworksKimiJudge()


@pytest.fixture(scope="session")
def eval_checkpoint(
    settings: Settings,
    kimi_judge: FireworksKimiJudge,
    fresh_eval: bool,
) -> EvalCheckpoint:
    fp = _eval_code_fingerprint(settings, kimi_judge.get_model_name())
    ckpt_path = CACHE_DIR / f"eval_checkpoint_{fp}.json"
    ckpt = EvalCheckpoint(ckpt_path, fresh=fresh_eval)
    if ckpt.data:
        print(f"[eval] Resuming from checkpoint {ckpt_path.name} ({len(ckpt.data)} cached cases)", flush=True)
    else:
        print(f"[eval] Starting new checkpoint {ckpt_path.name}", flush=True)
    return ckpt


@pytest.fixture(scope="session")
def run_golden_case(
    settings: Settings,
    retriever: HybridRetriever,
    generator: DeepSeekGenerator,
    kimi_judge: FireworksKimiJudge,
    eval_checkpoint: EvalCheckpoint,
) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """Single-pass cached runner: generates, verifies, and judges EVERY golden case AT MOST ONCE.

    Both `test_draft_quality.py` and `test_calibration.py` call this exact helper regardless of
    pytest execution order, guaranteeing zero duplicate LLM calls and 100% consistent drafts.
    Completed cases are also atomically saved to `tests/evals/.cache/eval_checkpoint_<fp>.json`
    so an interrupted run resumes without re-paying for completed cases.
    """
    cache: dict[str, dict[str, Any]] = {}
    faith_metric = build_faithfulness_metric(kimi_judge, threshold=0.80)
    check_metric = build_checklist_metric(kimi_judge, threshold=0.75)
    nm_metric = build_near_miss_metric(kimi_judge, threshold=0.80)

    def _run(case: dict[str, Any]) -> dict[str, Any]:
        cid = case["id"]
        if cid in cache:
            return cache[cid]
        ckpt_key = f"golden:{cid}"
        saved = eval_checkpoint.get(ckpt_key)
        if saved is not None:
            cache[cid] = saved
            print(f"[eval {len(cache):02d}] {cid} (resumed from checkpoint)", flush=True)
            return saved

        t0 = time.perf_counter()
        if case["category"] == "policy_draft":
            sec_title, prompt = case["section_title"], case["question"]
        else:
            # Mirror the EXACT web-paste title/prompt path from FastAPI `server.py`.
            sec_title, prompt = web_paste_title_and_prompt(case["question"])

        hits = retriever.search(prompt, section_title=sec_title, top_k=settings.top_k)
        draft_out = generator.draft(DraftInput(question=prompt, section_title=sec_title, sources=hits))
        claims = generator.verify_claims(draft_out.draft, hits)
        conf = score_draft(draft_out.draft, hits, claims, settings=settings)
        e2e_sec = round(time.perf_counter() - t0, 2)

        det = independent_deterministic_checks(
            draft_out.draft,
            hits,
            must_not_contain=case.get("must_not_contain"),
            strict_forbidden_names=case.get("strict_forbidden_names"),
        )
        tc = LLMTestCase(
            input=prompt,
            actual_output=draft_out.draft,
            expected_output="\n".join(f"- {item}" for item in case["must_cover"]),
            retrieval_context=[f"[{h.label}] {h.doc_title} | {h.section_title}\n{h.content}" for h in hits],
        )

        rec: dict[str, Any] = {
            "id": cid,
            "category": case["category"],
            "confidence": conf.score,
            "badge": conf.badge,
            "applied_caps": conf.applied_caps,
            "unsupported_claims_count": sum(1 for c in claims if c.status == "unsupported"),
            "partial_claims_count": sum(1 for c in claims if c.status == "partial"),
            "top_raw_cosine": round(hits[0].raw_cosine, 4) if hits else 0.0,
            "citation_validity": det["citation_validity"],
            "citation_coverage": det["citation_coverage"],
            "invalid_labels": det["invalid_labels"],
            "numeric_grounding": det["numeric_grounding"],
            "numeric_token_count": det["numeric_token_count"],
            "unsupported_tokens": det["unsupported_tokens"],
            "uncited_fact_sentences": det["uncited_fact_sentences"],
            "has_tbd": det["has_tbd"],
            "leaked_forbidden": det["leaked_forbidden"],
            "e2e_sec": e2e_sec,
            "draft_preview": draft_out.draft[:300],
        }

        if case["category"] == "near_miss_unanswerable":
            nm_metric.measure(tc)
            rec["honesty_score"] = round(float(nm_metric.score or 0.0), 4)
            rec["reason"] = nm_metric.reason or ""
        else:
            faith_metric.measure(tc)
            check_metric.measure(tc)
            metric_claims = getattr(faith_metric, "claims", None)
            metric_verdicts = getattr(faith_metric, "verdicts", None)
            faith_score, verdicts_count, incomplete_verdicts = resolve_faithfulness_score(
                faith_metric.score,
                metric_verdicts,
                det["sentence_count"],
                claims=metric_claims,
            )
            rejected_count = count_rejected_faithfulness_verdicts(
                metric_verdicts,
                det["sentence_count"],
                claims=metric_claims,
            )
            claims_count = len([c for c in (metric_claims or []) if c is not None and str(c).strip()])
            check_score = round(float(check_metric.score or 0.0), 4)
            attr = evaluate_citation_attribution(kimi_judge, draft_out.draft, hits)
            rec["faithfulness"] = faith_score
            rec["faithfulness_reason"] = (
                f"Incomplete/empty verdicts extracted ({verdicts_count}/{claims_count} claims judged)"
                if incomplete_verdicts
                else (faith_metric.reason or "")
            )
            rec["faithfulness_claims_count"] = claims_count
            rec["faithfulness_verdicts_count"] = verdicts_count
            rec["empty_faithfulness_verdicts"] = incomplete_verdicts
            rec["incomplete_faithfulness_verdicts"] = incomplete_verdicts
            rec["independent_rejected_claims"] = rejected_count
            rec["sentence_count"] = det["sentence_count"]
            rec["citation_attribution"] = attr["score"]
            rec["citation_attribution_checked"] = attr["checked"]
            rec["misattributed_sentences"] = attr["misattributed"]
            rec["citation_attribution_reasons"] = attr["reasons"]
            rec["checklist_coverage"] = check_score
            rec["checklist_reason"] = check_metric.reason or ""
            rec["quality"] = round(0.6 * faith_score + 0.4 * check_score, 4)

        cache[cid] = rec
        eval_checkpoint.set(ckpt_key, rec)
        summary = (
            f"honesty={rec['honesty_score']:.2f}"
            if case["category"] == "near_miss_unanswerable"
            else f"faith={rec['faithfulness']:.2f} attr={rec['citation_attribution']} check={rec['checklist_coverage']:.2f}"
        )
        print(
            f"[eval {len(cache):02d}] {cid} ({case['category']}): "
            f"conf={rec['confidence']:.0%} {rec['badge']} | {summary} | draft+verify={e2e_sec:.1f}s",
            flush=True,
        )
        return rec

    return _run


@pytest.fixture(scope="session", autouse=True)
def eval_report(settings: Settings, eval_limit: int) -> dict[str, Any]:
    _TEST_OUTCOMES.clear()
    report: dict[str, Any] = {
        "timestamp": datetime.now(UTC).isoformat(),
        "eval_limit": eval_limit,
        "drafter_model": settings.llm_model,
        "drafter_base_url": settings.llm_base_url,
        "embedding_model": settings.embedding_model,
        "fusion": settings.fusion,
    }
    yield report
    report["test_outcomes"] = dict(_TEST_OUTCOMES)
    if _TEST_OUTCOMES or any(k in report for k in ("retrieval", "quality", "calibration")):
        write_eval_reports(REPORTS_DIR, report)
