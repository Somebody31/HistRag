# HistRag Production Eval Report — `PASS`

- **Timestamp:** `2026-12-22T02:55:24.638257+00:00`
- **Eval Limit:** `0` (`0` = full suite)
- **Drafter / Verifier LLM:** `accounts/fireworks/models/deepseek-v4p1-flash-1214` (`https://api.fireworks.ai/inference/v1`)
- **Independent Judge LLM:** `not run`
- **Tests Passed:** `25/25`

## Test Outcomes

- `test_deterministic_safety_checker_negative_controls`: **PASSED**
- `test_confidence_cap_blocks_high_badge_on_unsupported_claim`: **PASSED**
- `test_docx_tables_are_extracted_not_dropped`: **PASSED**
- `test_multipage_pdf_extracts_all_pages_and_strips_boilerplate`: **PASSED**
- `test_messy_multiline_pasted_rfp_splits_cleanly`: **PASSED**
- `test_empty_source_selection_does_not_reenable_all_sources`: **PASSED**
- `test_unapproved_section_cannot_be_saved_to_approved_library`: **PASSED**
- `test_export_appendix_does_not_leak_prior_client_names`: **PASSED**
- `test_fastapi_full_hitl_lifecycle_ingest_reuse_export`: **PASSED**
- `test_confidence_caps_partial_claims_and_invalid_citations`: **PASSED**
- `test_rewriting_draft_invalidates_stale_high_confidence`: **PASSED**
- `test_pdf_cleanup_preserves_30_day_and_90_day_retention_lines`: **PASSED**
- `test_index_rebuild_preserves_doc_type_redaction_and_deleted_docs`: **PASSED**
- `test_excluded_sources_are_omitted_from_exported_appendices`: **PASSED**
- `test_multisection_export_tags_and_deepeval_empty_verdict_guard`: **PASSED**
- `test_reusing_approved_answer_redacts_prior_client_name_in_exports`: **PASSED**
- `test_removing_cited_source_invalidates_approved_high_confidence`: **PASSED**
- `test_controlled_unsupported_sentence_never_scores_high_or_safe`: **PASSED**
- `test_index_rebuild_never_reassigns_section_ids_to_different_content`: **PASSED**
- `test_pdf_cleanup_preserves_two_different_effective_dates`: **PASSED**
- `test_production_number_checker_rejects_2_hours_against_72_hours`: **PASSED**
- `test_astra_adversarial_regression_controls`: **PASSED**
- `test_round2_verified_regression_controls`: **PASSED**
- `test_zero_prompt_leakage`: **PASSED**
- `test_retrieval_cli_web_paste_and_template_modes`: **PASSED**

## Retrieval (Production `retriever.search()`, `top_k=5`)

| Mode | Recall@5 | Hit@5 | MRR@5 | NDCG@5 | p50 / p95 Latency |
| --- | --- | --- | --- | --- | --- |
| `cli_bare_question` | `0.800` | `1.000` | `0.982` | `0.815` | `31.36 / 36.48 ms` |
| `web_pasted_question` | `0.821` | `1.000` | `0.982` | `0.825` | `31.98 / 37.97 ms` |
| `template_with_title` | `0.864` | `1.000` | `0.958` | `0.855` | `30.87 / 35.84 ms` |

- **Valid top-1 raw cosine (web paste):** p10=`0.602`, p50=`0.674`, min=`0.557`
- **In-domain near-miss top-1 raw cosine:** p50=`0.476`, max=`0.637`
