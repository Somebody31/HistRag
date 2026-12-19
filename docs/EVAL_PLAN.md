# HistRag Evaluation Plan

> **Status:** Final v2 — real dataset stats (`#8`, verified `#9`) and retrieval baselines/pass gates locked to **`Qwen/Qwen3-Embedding-0.6B`** (`#40`, `#41`, `#58`). Generation & calibration gates will be confirmed on the first Slice 2 eval run.

This document defines a practical, automated evaluation suite so we can **measure** whether HistRag actually finds the right historical sections, writes truthful grounded drafts, and gives **honest** confidence scores.

---

## 1. Plain-English Metrics Glossary

| Metric | Plain-English Meaning | Range |
| --- | --- | --- |
| **Recall@K** | Out of all truly relevant historical sections for a question, what fraction showed up in the top `K` search results? | `0–1` (higher is better) |
| **Hit@K** | What fraction of queries got *at least one* relevant historical section in the top `K` results? | `0–1` (higher is better) |
| **MRR@K (Mean Reciprocal Rank)** | How high up the list was the *first* right answer? Rank 1 = `1.0`, Rank 2 = `0.5`, Rank 3 = `0.33`, missing = `0`. Averaged across all queries. | `0–1` (higher is better) |
| **NDCG@K** | Rewards putting *all* relevant sections near the very top (not just anywhere in the top `K`), especially when a query has multiple relevant historical sections. | `0–1` (higher is better) |
| **Faithfulness (Groundedness)** | What fraction of factual claims in the generated draft are actually supported by the retrieved historical sections (no hallucinations)? | `0–1` (higher is better) |
| **Citation Validity** | Do all `[S#]` citations actually exist in the retrieved list, and do numbers/standards mentioned match the cited source? | `0–1` (higher is better) |
| **Completeness** | Did the draft answer every key point expected in the held-out `referenceAnswer` (without inventing missing details)? | `0–1` (higher is better) |
| **Calibration / ECE** | If the app says *"80% confident"*, is the draft actually ~80% faithful/accurate? **ECE (Expected Calibration Error)** measures the average gap between predicted confidence and real quality. | `0–1` (**lower** is better) |
| **Spearman Correlation** | Does a *higher* confidence score reliably rank better drafts above worse drafts? | `-1 to +1` (higher is better) |

---

## 2. Dataset & Zero-Leakage Rules

- **Source corpus (`data/corpus.json`, 593 KB):** **301 sections** across **83 real public documents** (57,701 words, avg 191.7 words/section), see [data/README.md](../data/README.md):
  - `JupiterOne/security-policy-templates` (CC-BY-SA-4.0, SHA `3b433626`): 184 sections (23 policies + 27 procedure docs)
  - `strongdm/comply` (Apache-2.0, SHA `aab48494`): 117 sections (25 SOC 2 policies + 4 narratives + 4 procedures; includes `metadata.soc2Controls`)
  - Document types (`docType`): `security_procedure` (143), `security_policy` (125), `compliance_narrative` (33).
- **Held-out eval set (`data/eval_pairs.json`, 60 KB):** **50 held-out queries** across **13 unique query docs** (avg 2.88 `expectedSectionIds`/query):
  - **25 `policy_section_draft`** (`eval-hb-01`..`25`): Real sections from 12 held-out `HailBytes/security-policy-templates` NIST CSF docs (MPL-2.0, SHA `c16a680f`), with full real prose `referenceAnswer`.
  - **25 `rfp_security_questionnaire`** (`eval-rfp-01`..`25`): Real enterprise vendor questionnaire items from held-out `security-questionnaire-example-template.json` (CC-BY-SA-4.0), with verbatim short `"yes"/"no"` baseline response + supporting historical citations.
- **Schema (`data/eval_pairs.json`):** `{ id, queryType, queryDocId, queryDocTitle, sectionTitle, queryText, expectedDocIds, expectedSectionIds, referenceAnswer }`.
- **Strict zero leakage:** Every `queryDocId` in `data/eval_pairs.json` MUST be **absent** from `data/corpus.json` (0 `docId` overlap, 0 verbatim 120-char prefix overlap). The eval runner asserts this automatically at startup and fails fast if any overlap is detected.
- **Reproducibility:** Record git commit / config hash, embedding model (`Qwen/Qwen3-Embedding-0.6B`), dtype (`float32`), fusion mode (`dense`), LLM model (`deepseek-flash`), and temperature (`0`) in every eval report. Save **all top-20 scores and ranks** per query (per `#49` audit advice) so future comparisons never lose diagnostic detail.
- **Future label upgrade (optional):** The `#49` audit showed binary `expectedSectionIds` occasionally miss a valid extra historical clause (e.g., `eval-rfp-05` / `j1-proc-access::s16`). Adding graded relevance labels (`direct`, `partial`, `background`, `irrelevant`) is a recommended future improvement before testing any fusion/reranker change again.

---

## 3. Eval Suites (`backend/evals/run_eval.py`)

Four lightweight layers, ordered from **free & instant** to **full end-to-end**:

### Suite A — Retrieval Evals (Deterministic, No LLM Cost)
Runs on all 50 pairs in `data/eval_pairs.json`:
- **Checks:** `Recall@1`, `Recall@3`, `Recall@5`, `Hit@1`, `Hit@5`, `MRR@5`, `NDCG@5`, index build time, average query latency (ms), and saved top-20 scores/ranks.
- **Note on Recall@1 ceiling:** Held-out queries average **2.88** expected relevant sections each, so the theoretical **max Recall@1 is 36.3%** (a single #1 slot can return at most 1 of ~2.9 relevant sections). Always read `Recall@1` alongside `Hit@1`.
- **Locked reference baseline (`#40`, `#41`, `Qwen3-Embedding-0.6B Q8_0`, dense-only):**
  - Overall: **`Recall@1 = 30.3%`**, **`Recall@3 = 62.8%`**, **`Recall@5 = 73.3%`**, **`Hit@1 = 82.0%`**, **`Hit@5 = 98.0%`**, **`MRR@5 = 0.884`**, **`NDCG@5 = 0.730`** (`top-20`: `R@20 = 91.3%`, `Hit@20 = 100.0%`).
  - *Slice 2 note:* First run logs the exact **official PyTorch CUDA `fp32`** `Qwen/Qwen3-Embedding-0.6B` score alongside this GGUF `Q8_0` baseline (expected equal or slightly higher, ~`42 ms/query`, ~`35s` ingest).
- **Regression gates (`-0.03` tolerance below verified baseline):**
  - **`Recall@5 >= 70.0%`** (`70.0%` rounded clean gate vs `73.3% - 3.0% = 70.3%`)
  - **`Hit@5 >= 95.0%`**
  - **`MRR@5 >= 0.854`**
  - **`NDCG@5 >= 0.700`**
  - *(Informational tracking: `Recall@1 >= 27.3%`, `Recall@3 >= 59.8%`, `Hit@1 >= 79.0%`.)*

### Suite B — Generation Evals (Deterministic + LLM-as-Judge)
Runs on a stratified subset (e.g., 20–30 queries for full run, 5 queries for `--quick` smoke run) to keep DeepSeek API cost low and runtime fast:
1. **Deterministic checks (free):**
   - `citationFormatRate`: Valid `[S#]` syntax referencing IDs that actually exist in the retrieved top-`K` set.
   - `numericGroundingRate`: Every number, percentage, duration, or standard token (e.g., `99.9%`, `30 days`, `AES-256`, `SOC 2`) in the draft appears in at least one cited historical section.
   - `tbdHonestyRate`: When expected info is absent from retrieved sources, the draft emits `[TBD: ...]` instead of guessing.
2. **LLM-as-Judge checks (DeepSeek `deepseek-flash`, `temperature=0`, JSON output):**
   - *Bias mitigation:* Give the judge only the draft, retrieved sources, and held-out `referenceAnswer` — **never** show the draft's own confidence score. Use a separate verification prompt from generation.
   - `faithfulness` (`0–1`): Break draft into atomic factual claims; mark each `supported` (`1`), `partial` (`0.5`), or `unsupported` (`0`).
   - `completeness` (`0–1`): Measured on `policy_section_draft` queries (which have full real prose `referenceAnswer` text) — checks how many key facts from `referenceAnswer` are covered. On `rfp_security_questionnaire` queries (whose upstream JSON only has short `"yes"/"no"` baselines), check stance consistency against the baseline instead of prose recall.
   - `rubricQuality` (`1–5` normalized to `0–1`): Clarity, tone appropriateness, conciseness, and absence of copy-paste artifacts (e.g., wrong client name leaked from history).
- **Target Pass Thresholds:** Starting targets to confirm on the first Slice 2 eval run: citation validity `>= 0.98`, numeric grounding `>= 0.95`, faithfulness `>= 0.85`, completeness (`policy_section_draft`) `>= 0.70`, rubric quality `>= 0.75`.

### Suite C — Confidence Calibration Eval
Tests the core promise of HistRag: **can a human trust the confidence badge?**

For every evaluated draft, compare the app's `confidence.score` (from `backend/core/confidence.py`) against the judge's true quality score (`ground_truth = 0.7 * faithfulness + 0.3 * completeness`, exact blend tunable):
1. **Spearman Rank Correlation:** Does higher confidence correlate with higher true quality? (Target: `>= 0.50` positive correlation.)
2. **Confidence Bucket Monotonicity:** Group drafts into Low (`< 0.55`), Medium (`0.55–0.79`), and High (`>= 0.80`). Confirm average faithfulness strictly rises: `mean(Low) < mean(Medium) < mean(High)`.
3. **Expected Calibration Error (ECE):** Bin predicted scores (e.g., 5 bins) and compute weighted average of `|avg_confidence - avg_ground_truth|`. (Target: `<= 0.12`.)
4. **High-Confidence Precision:** Among drafts labeled **High (`>= 0.80`)**, what fraction actually have `faithfulness >= 0.85` and zero hallucinated numbers? (Target: `>= 0.90` — critical so humans don't rubber-stamp a bad draft!)
5. **Adversarial "No-Match" Test (5 unanswerable queries):** Ask about topics NOT in `data/corpus.json`. Verify average confidence stays `< 0.55` (**Low / Needs Review**).

> If High-Confidence Precision is below target, **do not fake the score** — adjust the `R / G / V` weights, raw cosine calibration bounds, or hard caps in `backend/core/confidence.py` using held-out calibration folds.

### Suite D — End-to-End Smoke & Regression Eval
Runs against a temporary SQLite DB (`:memory:` or temp file, never touching `storage/index.db` or `storage/projects/`):
1. Ingest sample `.md`, `.txt`, `.pdf`, and `.docx` fixtures.
2. Retrieve historical sections -> assert non-empty results with valid `dense_cosine` scores.
3. Generate + verify 1 draft section -> assert valid JSON, citations, and confidence breakdown fields (`R`, `G`, `V`, `band`).
4. Simulate user **Edit** -> **Approve** -> **Save to Library** -> confirm the new section is immediately searchable!
5. Export project to `.md` and `.docx` -> confirm non-empty valid files.

---

## 4. CLI Modes & Outputs

| Command | What Runs | Typical Cost / Time |
| --- | --- | --- |
| `uv run python -m backend.evals.run_eval --retrieval` | Suite A only (free, fast check while tuning retrieval/fusion) | `$0` / ~`5s` (with cached index) |
| `uv run python -m backend.evals.run_eval --quick` | Suite A + 5-pair Suite B/C + Suite D smoke test | Pennies / `< 1 min` |
| `uv run python -m backend.evals.run_eval` | Full Suites A + B + C + D on held-out eval set | Low (small DeepSeek API cost) / few mins |

Each run saves:
- `backend/evals/reports/latest.json` — machine-readable metrics + top-20 per-query outputs for regression diffing.
- `backend/evals/reports/latest.md` — concise human-readable summary table, worst 5 failures (for debugging!), and calibration bucket breakdown.

---

## 5. When to Re-Run

- **After changing chunking, embedding model, or `fusion`/`bm25_weight`:** `--retrieval`
- **After changing generation prompts, LLM model, or confidence formula:** full run
- **Before presenting major changes or milestones:** `--quick` (or full if budget allows)

---

## 6. Baseline & Pass Gate Table

| Suite | Metric | Locked Baseline (`Qwen3-0.6B`) | Pass Gate |
| --- | --- | --- | --- |
| A — Retrieval (dense-only) | Recall@1 / Recall@3 / Recall@5 | `30.3%` / `62.8%` / `73.3%` *(R@1 max 36.3%)* | `>= 27.3%` / `>= 59.8%` / **`>= 70.0%`** |
| A — Retrieval (dense-only) | Hit@1 / Hit@5 | `82.0%` / `98.0%` | `>= 79.0%` / **`>= 95.0%`** |
| A — Retrieval (dense-only) | MRR@5 / NDCG@5 | `0.884` / `0.730` | **`>= 0.854`** / **`>= 0.700`** |
| A — Retrieval | Avg Query Latency (GTX 1660 SUPER) | `~42–63 ms` *(GGUF `62.6 ms`; CUDA `fp32` ~`42 ms`)* | `<= 150 ms` |
| B — Generation | Citation Validity | To measure in Slice 2 | `>= 0.98` (proposed) |
| B — Generation | Numeric Grounding | To measure in Slice 2 | `>= 0.95` (proposed) |
| B — Generation | Faithfulness (Judge) | To measure in Slice 2 | `>= 0.85` (proposed) |
| B — Generation | Completeness (`policy_section_draft`) | To measure in Slice 2 | `>= 0.70` (proposed) |
| C — Calibration | High-Conf Precision (`>= 0.80`) | To measure in Slice 2 | `>= 0.90` (proposed) |
| C — Calibration | Spearman Correlation | To measure in Slice 2 | `>= 0.50` (proposed) |
| C — Calibration | ECE | To measure in Slice 2 | `<= 0.12` (proposed) |
| C — Calibration | Unanswerable Avg Conf | To measure in Slice 2 | `< 0.55` (proposed) |
| D — E2E Smoke | Full Round-Trip (Ingest -> Reuse -> Export) | To measure in Slice 2 | `PASS` |
