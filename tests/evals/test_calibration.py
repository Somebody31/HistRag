"""Suite 4 — Honest Confidence Calibration Eval (DeepEval + Fireworks Kimi K3.1 Pro).

Fixes all audit findings:
1. Uses single-pass `run_golden_case` shared with `test_draft_quality.py` (ZERO duplicate drafts).
2. Evaluates the ACTUAL displayed `badge` (`Low` / `Medium` / `High`) rather than re-bucketing.
3. Defines a truly safe `High` draft strictly:
   `faithfulness >= 0.85` AND `checklist_coverage >= 0.75` AND `unsupported_claims_count == 0`
   AND `numeric_grounding in (None, 1.0)` AND `not leaked_forbidden`.
4. Requires `>= 5` High drafts on a full run before claiming High-Confidence Precision is
   statistically validated (reports `insufficient_evidence` instead of accepting `1/1 = 100%`).
5. Separates valid-only Spearman/ECE from in-domain near-miss Low-confidence rejection rate.
"""

from __future__ import annotations

import math
from typing import Any, Callable

import pytest

from tests.evals.judge import FireworksKimiJudge
from tests.evals.metrics_helpers import (
    bucket_summary,
    expected_calibration_error,
    percentile,
    spearman_correlation,
    stratified_slice,
)


def _is_safe_high_draft(row: dict[str, Any]) -> bool:
    """Strict definition of a draft a human can safely trust under a High badge.

    Requires explicit evidence fields and enforces zero tolerance for any independent
    faithfulness rejection, incomplete verdict coverage, uncited factual sentence,
    internal unsupported/partial claim, unsupported number, forbidden leak, or invalid citation.
    """
    required_keys = (
        "faithfulness",
        "independent_rejected_claims",
        "faithfulness_claims_count",
        "faithfulness_verdicts_count",
        "checklist_coverage",
        "unsupported_claims_count",
        "citation_coverage",
        "uncited_fact_sentences",
        "numeric_grounding",
        "leaked_forbidden",
        "invalid_labels",
    )
    if any(k not in row for k in required_keys):
        return False
    claims_count = int(row["faithfulness_claims_count"])
    verdicts_count = int(row["faithfulness_verdicts_count"])
    sent_count = int(row.get("sentence_count", 0))
    if claims_count > 0 and verdicts_count < claims_count:
        return False
    # Guard against severe claim under-extraction (e.g. 1 claim on 2 sentences = 50%, or 0 claims),
    # while allowing DeepEval to legitimately merge a few closely related bullets in long policies (e.g. 18 claims / 21 sentences).
    if sent_count > 0:
        min_expected_claims = max(1, math.ceil(sent_count * 0.6))
        if verdicts_count == 0 or claims_count < min_expected_claims or verdicts_count < claims_count:
            return False
    return (
        row["faithfulness"] >= 1.0
        and row["independent_rejected_claims"] == 0
        and not row.get("empty_faithfulness_verdicts", False)
        and not row.get("incomplete_faithfulness_verdicts", False)
        and row["checklist_coverage"] >= 0.75
        and row["unsupported_claims_count"] == 0
        and row.get("partial_claims_count", 0) == 0
        and row["citation_coverage"] >= 1.0
        and row.get("misattributed_sentences", 0) == 0
        and (row.get("citation_attribution") is None or row["citation_attribution"] >= 1.0)
        and row["uncited_fact_sentences"] == 0
        and (row["numeric_grounding"] is None or row["numeric_grounding"] >= 1.0)
        and not row["leaked_forbidden"]
        and not row["invalid_labels"]
    )


@pytest.mark.calibration
def test_confidence_calibration_and_near_miss_rejection(
    kimi_judge: FireworksKimiJudge,
    golden_cases: list[dict[str, Any]],
    eval_limit: int,
    eval_report: dict[str, Any],
    run_golden_case: Callable[[dict[str, Any]], dict[str, Any]],
) -> None:
    """Measure valid-only calibration AND in-domain near-miss rejection on the exact same drafts."""
    eval_report["judge_model"] = kimi_judge.get_model_name()
    valid_cases = stratified_slice(
        [c for c in golden_cases if c["category"] in ("normal_rfp", "policy_draft")], eval_limit, key="category"
    )
    near_misses = stratified_slice(
        [c for c in golden_cases if c["category"] == "near_miss_unanswerable"], eval_limit, key="domain"
    )

    valid_rows = [run_golden_case(case) for case in valid_cases]
    nm_rows = [run_golden_case(case) for case in near_misses]
    latencies = [r["e2e_sec"] for r in valid_rows + nm_rows]

    preds = [r["confidence"] for r in valid_rows]
    truths = [r["quality"] for r in valid_rows]

    sp_raw = spearman_correlation(preds, truths)
    spearman = round(sp_raw, 4) if sp_raw is not None else None
    ece = round(expected_calibration_error(preds, truths, num_bins=5), 4)
    buckets = bucket_summary(valid_rows)

    high_rows = [r for r in valid_rows if r["badge"] == "High"]
    high_ok = [r for r in high_rows if _is_safe_high_draft(r)]
    high_prec = round(len(high_ok) / len(high_rows), 4) if high_rows else None

    min_high_sample = 5 if eval_limit == 0 else 1
    if len(high_rows) == 0:
        high_status = "zero_high_drafts"
    elif len(high_rows) < min_high_sample:
        high_status = "insufficient_evidence"
    else:
        high_status = "measured"

    nm_low = [r for r in nm_rows if r["badge"] == "Low"]
    nm_high = [r for r in nm_rows if r["badge"] == "High"]
    nm_low_rate = round(len(nm_low) / len(nm_rows), 4) if nm_rows else 0.0

    eval_report["calibration"] = {
        "validCount": len(valid_rows),
        "spearmanValidOnly": spearman,
        "eceValidOnly": ece,
        "highConfidenceCount": len(high_rows),
        "highConfidenceShare": round(len(high_rows) / len(valid_rows), 4) if valid_rows else 0.0,
        "highConfidencePrecision": high_prec,
        "falseHighRate": round(1.0 - high_prec, 4) if high_prec is not None else None,
        "highConfidenceStatus": high_status,
        "buckets": buckets,
        "nearMissTotal": len(nm_rows),
        "nearMissLowCount": len(nm_low),
        "nearMissLowRate": nm_low_rate,
        "nearMissFalseHigh": [r["id"] for r in nm_high],
        "e2eLatencyP50Sec": round(percentile(latencies, 0.50), 2),
        "e2eLatencyP95Sec": round(percentile(latencies, 0.95), 2),
        "validDetails": valid_rows,
        "nearMissDetails": nm_rows,
    }

    # Strict production gates — NO silent failures!
    assert not nm_high, (
        f"CRITICAL: In-domain unanswerable near-miss trap(s) received a HIGH badge: {[r['id'] for r in nm_high]}"
    )
    assert nm_low_rate >= 0.75, (
        f"Near-miss Low-badge rejection rate {nm_low_rate:.1%} (< 75%). "
        f"Details: {[(r['id'], r['badge'], r['confidence'], r['top_raw_cosine']) for r in nm_rows]}"
    )
    assert len(high_rows) >= min_high_sample, (
        f"High badge calibration has {high_status}: only {len(high_rows)}/{len(valid_rows)} valid drafts "
        f"reached High (need >= {min_high_sample}). Check if caps like `cap_has_tbd` flatten everything to Medium."
    )
    assert high_prec is not None and high_prec >= 0.85, (
        f"High-Confidence Precision {high_prec} < 0.85 — unsafe High drafts: "
        f"{[r['id'] for r in high_rows if not _is_safe_high_draft(r)]}"
    )
    assert ece <= 0.15, f"Valid-only calibration error (ECE) {ece:.3f} > 0.15."
    if len(valid_rows) >= 10:
        assert spearman is not None and spearman >= 0.40, (
            f"Valid-only Spearman correlation {spearman} < 0.40 — higher confidence is not ranking better drafts higher."
        )
