# HistRag Evaluation Report

- **Timestamp:** `2026-12-19T05:39:27.578804+00:00`
- **Git Commit:** `a748817`
- **Model:** `Qwen/Qwen3-Embedding-0.6B` (`float32`, `cuda`)
- **Fusion:** `dense` (`bm25_weight=0.0`)
- **LLM:** `deepseek-flash`

## Suite A — Retrieval (50 Held-Out Queries)

| Metric | Value | Gate | Pass |
| --- | --- | --- | --- |
| Recall@1 / @3 / @5 / @20 | `0.297` / `0.632` / `0.733` / `0.913` | R@5 ≥ 0.700 | PASS |
| Hit@1 / @3 / @5 / @20 | `0.800` / `0.920` / `0.980` / `1.000` | Hit@5 ≥ 0.950 | PASS |
| MRR@5 | `0.874` | ≥ 0.854 | PASS |
| NDCG@5 | `0.727` | ≥ 0.700 | PASS |
| Avg Latency | `42.14 ms` | ≤ 150 ms | PASS |

### Raw Cosine Distribution
- Expected hits: mean `0.587` (p10 `0.491`, p50 `0.591`, p90 `0.684`)
- Non-expected top-20: mean `0.477` (p50 `0.474`, p90 `0.557`)
- Unanswerable top-1: mean `0.302`, max `0.370` (`[0.2966, 0.3171, 0.2513, 0.2758, 0.3697]`)

### Worst 5 Retrieval Failures

| Query ID | Type | R@5 | Hit@5 | NDCG@5 |
| --- | --- | --- | --- | --- |
| `eval-hb-15` | `policy_section_draft` | 0.00 | 0.00 | 0.000 |
| `eval-rfp-05` | `rfp_security_questionnaire` | 0.33 | 1.00 | 0.181 |
| `eval-rfp-06` | `rfp_security_questionnaire` | 0.33 | 1.00 | 0.202 |
| `eval-rfp-07` | `rfp_security_questionnaire` | 0.33 | 1.00 | 0.202 |
| `eval-hb-18` | `policy_section_draft` | 0.33 | 1.00 | 0.296 |

## Suite B — Generation (6 Queries)

- Citation Validity: `1.000`
- Numeric Grounding: `0.833`
- Faithfulness (Judge): `0.947`
- Completeness (policy): `0.6` · (all): `0.633`
- Rubric Quality: `0.775`

## Suite C — Confidence Calibration

- Spearman (valid + adversarial): `0.454` (valid only: `-0.399`)
- ECE (valid only, 5 bins): `0.194`
- High-Confidence Precision: `None` (`n=0`)
- Unanswerable Avg Confidence: `0.500` (all < 0.55: `True`)

| Bucket | Count | Avg Conf | Avg Faithfulness | Avg Quality |
| --- | --- | --- | --- | --- |
| Low | 1 | 0.45 | 0.88 | 0.856 |
| Medium | 5 | 0.7 | 0.96 | 0.852 |
| High | 0 | None | None | None |

## Suite D — E2E Smoke Test: `PASS`

- `ingest_4_formats`: PASS
- `retrieve_non_empty`: PASS
- `generate_and_score`: PASS
- `save_to_library_searchable`: PASS
- `export_md_docx`: PASS
