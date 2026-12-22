# HistRag Production Evaluation Suite

Built with **pytest** + **DeepEval 4.x** + **Fireworks AI (Kimi K3.1 Pro)** as an independent judge.

## Key Production Guarantees

1. **Isolated corpus-only index:** Evals automatically build/reuse a clean corpus-only SQLite index under `tests/evals/.cache/` — never polluted by your personal uploads in `storage/index.db`.
2. **Zero duplicate paid drafts:** Quality and calibration share a single-pass session cache (`run_golden_case`), so every golden question is drafted, verified, and judged **at most once** per run.
3. **Production-faithful web input:** Tests retrieval and drafting across **CLI bare questions**, **real FastAPI web-paste titles** (`_split_target_questions`), and **template headings** at production `top_k=5`.
4. **Strict independent judge & checker:** DeepSeek drafts (`deepseek-v4p1-flash-1214`), **Kimi K3.1 Pro** judges via DeepEval (`penalize_ambiguous_claims=True`, 0–10 anchored `GEval` rubrics), and `metrics_helpers.py` enforces word-boundary number/name checks independently of `confidence.py`.
5. **Real app safety & parsing tests:** Covers Word `.docx` tables, 3-page PDFs with boilerplate, multi-line pasted RFPs, unsupported-claim High-badge caps, empty source selections (`[]`), unapproved saves, and export appendix client-name leakage.

## Setup (`.env`)

```env
FIREWORKS_API_KEY=...
# Optional overrides (defaults already point to latest DeepSeek + Kimi K3.1 Pro on Fireworks):
# HISTRAG_LLM_MODEL=accounts/fireworks/models/deepseek-v4p1-flash-1214
# FIREWORKS_JUDGE_MODEL=accounts/fireworks/models/kimi-k3p1-pro
```

## Commands

| Command | What Runs | API Cost |
| --- | --- | --- |
| `uv run pytest -m "e2e or retrieval"` | Parsing, safety controls, FastAPI routes, CLI/Web/Template retrieval | **$0 (free)** |
| `uv run pytest -m quality --eval-limit 4` | Stratified smoke run of DeepEval + Kimi (covers all categories) | Very low |
| `uv run pytest -m quality` | Full DeepEval quality + near-miss + premise + history traps | Moderate |
| `uv run pytest -m calibration` | Valid-only Spearman/ECE, strict High-Confidence Precision, near-miss rejection | Moderate |
| `uv run pytest tests/evals/` | **Full production gate** (single-pass shared drafts across quality & calibration) | Moderate |

Reports (including exact PASS/FAIL test outcomes) are written to `tests/evals/reports/latest.json` and `tests/evals/reports/latest.md`.
