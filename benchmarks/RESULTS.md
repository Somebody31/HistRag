# HistRag Retrieval Benchmark Results

> The current application uses Qwen3 dense retrieval. Earlier recommendations below record the experiments in order. The standalone `bench-modern.ts` run writes `results/results-modern-onnx.json`. The merge script writes `results/results-modern.json` using the recorded ONNX rows in its source.

Run date: 2026-12-19T03:02:31.499Z  
Runtime: Node `v26.15.0`, `@huggingface/transformers` v4.3.2 (local ONNX on CPU — zero Docker, zero external vector DB)  
Raw machine-readable outputs: [`results.json`](./results/results.json)

## Dataset Summary
- **Historical corpus:** 301 sections across 83 documents (security_policy (125), security_procedure (143), compliance_narrative (33))
- **Section length (words):** min 11, median 99, mean 191.7, p95 700, max 1764
- **Held-out eval set:** 50 queries (zero document overlap with corpus verified automatically)
- **Avg expected relevant sections per query:** 2.88 (theoretical **max Recall@1 = 36.3%**, since 1 slot can only retrieve 1 of ~2.9 expected sections!)
- **Query length (words):** min 18, median 47, mean 43.8, max 66

## Plain-English Metric Guide
- **Recall@K:** Out of all relevant historical sections for a query, what fraction appeared in the top K results? (Higher is better. Note the theoretical Recall@1 ceiling above.)
- **Hit@1 / Hit@5:** What fraction of queries got *at least one* relevant historical section at #1 / in the top 5?
- **MRR@5 (Mean Reciprocal Rank):** How high up was the *first* relevant section? (1.0 = always #1; 0.5 = average #2.)
- **NDCG@5:** Rewards putting *all* relevant sections near the top, not just finding one. (Higher is better.)
- **Avg Query:** Average end-to-end time per query in milliseconds (embedding + scoring + fusion/reranking), measured after a warmup run.

## 1. Main Comparison (Section-Level Chunking)

| Strategy | Recall@1 | Recall@3 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 | Index Time | Avg Query | Disk |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 (Okapi) | 24.8% | 42.7% | 51.2% | 0.758 | 0.534 | 68.0% | 86.0% | 0.01s | 0.4 ms | 0 MB |
| all-MiniLM-L6-v2 (fp32) | 21.3% | 43.0% | 54.3% | 0.711 | 0.526 | 56.0% | 92.0% | 29.40s | 7.1 ms | 86.9 MB |
| bge-small-en-v1.5 (fp32) | 27.5% | 54.3% | 64.2% | 0.827 | 0.645 | 74.0% | 94.0% | 55.60s | 13.3 ms | 127.6 MB |
| bge-base-en-v1.5 (fp32) | 27.2% | 43.0% | 52.8% | 0.780 | 0.554 | 72.0% | 88.0% | 117.13s | 41.6 ms | 416.3 MB |
| gte-small (fp32) | 28.5% | 49.3% | 64.8% | 0.837 | 0.643 | 76.0% | 94.0% | 57.24s | 13.6 ms | 127.6 MB |
| e5-small-v2 (fp32) | 25.7% | 48.3% | 59.0% | 0.763 | 0.589 | 68.0% | 90.0% | 57.37s | 15.0 ms | 127.6 MB |
| mxbai-embed-xsmall-v1 (fp32) | 15.8% | 40.8% | 51.0% | 0.614 | 0.472 | 42.0% | 90.0% | 29.38s | 8.1 ms | 92.3 MB |
| Hybrid RRF (1:1) — bge-small-en-v1.5 (fp32) + BM25 | 26.3% | 53.2% | 67.2% | 0.821 | 0.652 | 74.0% | 94.0% | 55.61s | 13.8 ms | 127.6 MB |
| Hybrid Weighted (0.7/0.3) — bge-small-en-v1.5 (fp32) + BM25 | 27.0% | 58.3% | 71.5% | 0.837 | 0.691 | 74.0% | 94.0% | 55.61s | 13.8 ms | 127.6 MB |
| Hybrid Weighted (0.5/0.5) — bge-small-en-v1.5 (fp32) + BM25 | 25.2% | 55.8% | 67.5% | 0.805 | 0.652 | 70.0% | 94.0% | 55.61s | 13.8 ms | 127.6 MB |
| Hybrid RRF + Rerank (ms-marco-MiniLM-L-6-v2, top-20) | 27.7% | 50.7% | 63.2% | 0.826 | 0.639 | 74.0% | 96.0% | 55.61s | 2059.3 ms | 215.1 MB |

## 1b. Breakdown by Query Type

### Query Type: `policy_section_draft` (25 queries)
| Strategy | Recall@1 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 (Okapi) | 25.3% | 53.0% | 0.800 | 0.568 | 72.0% | 88.0% |
| all-MiniLM-L6-v2 (fp32) | 23.0% | 55.3% | 0.757 | 0.555 | 64.0% | 92.0% |
| bge-small-en-v1.5 (fp32) | 28.0% | 64.3% | 0.847 | 0.664 | 80.0% | 92.0% |
| bge-base-en-v1.5 (fp32) | 25.3% | 51.7% | 0.760 | 0.541 | 72.0% | 84.0% |
| gte-small (fp32) | 25.7% | 68.3% | 0.815 | 0.650 | 72.0% | 96.0% |
| e5-small-v2 (fp32) | 25.3% | 68.3% | 0.819 | 0.668 | 72.0% | 100.0% |
| mxbai-embed-xsmall-v1 (fp32) | 16.0% | 51.0% | 0.648 | 0.480 | 44.0% | 96.0% |
| Hybrid RRF (1:1) — bge-small-en-v1.5 (fp32) + BM25 | 30.7% | 68.7% | 0.893 | 0.698 | 88.0% | 92.0% |
| Hybrid Weighted (0.7/0.3) — bge-small-en-v1.5 (fp32) + BM25 | 28.0% | 72.0% | 0.860 | 0.718 | 80.0% | 92.0% |
| Hybrid Weighted (0.5/0.5) — bge-small-en-v1.5 (fp32) + BM25 | 29.3% | 69.3% | 0.873 | 0.701 | 84.0% | 92.0% |
| Hybrid RRF + Rerank (ms-marco-MiniLM-L-6-v2, top-20) | 25.7% | 65.7% | 0.811 | 0.660 | 72.0% | 96.0% |

### Query Type: `rfp_security_questionnaire` (25 queries)
| Strategy | Recall@1 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| BM25 (Okapi) | 24.3% | 49.3% | 0.717 | 0.500 | 64.0% | 84.0% |
| all-MiniLM-L6-v2 (fp32) | 19.7% | 53.3% | 0.665 | 0.497 | 48.0% | 92.0% |
| bge-small-en-v1.5 (fp32) | 27.0% | 64.0% | 0.808 | 0.625 | 68.0% | 96.0% |
| bge-base-en-v1.5 (fp32) | 29.0% | 54.0% | 0.800 | 0.566 | 72.0% | 92.0% |
| gte-small (fp32) | 31.3% | 61.3% | 0.860 | 0.636 | 80.0% | 92.0% |
| e5-small-v2 (fp32) | 26.0% | 49.7% | 0.707 | 0.510 | 64.0% | 80.0% |
| mxbai-embed-xsmall-v1 (fp32) | 15.7% | 51.0% | 0.579 | 0.464 | 40.0% | 84.0% |
| Hybrid RRF (1:1) — bge-small-en-v1.5 (fp32) + BM25 | 22.0% | 65.7% | 0.748 | 0.607 | 60.0% | 96.0% |
| Hybrid Weighted (0.7/0.3) — bge-small-en-v1.5 (fp32) + BM25 | 26.0% | 71.0% | 0.813 | 0.664 | 68.0% | 96.0% |
| Hybrid Weighted (0.5/0.5) — bge-small-en-v1.5 (fp32) + BM25 | 21.0% | 65.7% | 0.737 | 0.604 | 56.0% | 96.0% |
| Hybrid RRF + Rerank (ms-marco-MiniLM-L-6-v2, top-20) | 29.7% | 60.7% | 0.840 | 0.618 | 76.0% | 96.0% |
## 2. Quantization Check (`q8` vs `fp32`)

| Strategy | Recall@1 | Recall@3 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 | Index Time | Avg Query | Disk |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| bge-small-en-v1.5 (q8 dense) | 29.2% | 54.3% | 64.8% | 0.843 | 0.655 | 78.0% | 92.0% | 44.53s | 10.4 ms | 33.1 MB |
| bge-small-en-v1.5 (q8) + BM25 RRF | 27.2% | 53.2% | 66.5% | 0.831 | 0.652 | 76.0% | 94.0% | 44.54s | 10.9 ms | 33.1 MB |

### Follow-up Verification (`verify-q8-hybrid.ts`, batch-16 query embedding)

| Strategy | Recall@1 | Recall@3 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 | Disk |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| bge-small-en-v1.5 (q8 dense) | 28.2% | 54.0% | 65.8% | 0.832 | 0.656 | 76.0% | 92.0% | 33.1 MB |
| **bge-small-en-v1.5 (q8) + BM25 Weighted (0.7/0.3)** | **27.7%** | **60.2%** | **71.5%** | **0.847** | **0.696** | **76.0%** | **94.0%** | **33.1 MB** |
| bge-small-en-v1.5 (q8) + BM25 Weighted (0.5/0.5) | 24.7% | 55.8% | 67.5% | 0.795 | 0.650 | 68.0% | 94.0% | 33.1 MB |
| gte-small (fp32 dense) | 28.5% | 49.3% | 64.8% | 0.837 | 0.643 | 76.0% | 94.0% | 127.6 MB |
| gte-small (fp32) + BM25 Weighted (0.7/0.3) | 27.0% | 57.8% | 69.2% | 0.831 | 0.675 | 74.0% | 94.0% | 127.6 MB |

*(Note: slight `q8` dense delta vs `results.json` — e.g. NDCG@5 `0.656` vs `0.655` — comes from batch-16 padding vs single-query embedding inside `verify-q8-hybrid.ts`.)*

## 3. Chunking Sensitivity (Section-Level vs Fixed-Size Overlapping Chunks)

When a section is split into multiple overlapping chunks, retrieval scores are rolled back up to parent section IDs via **max-pool aggregation** (each section gets the score of its single best-matching chunk) so every strategy is judged on the exact same section-level ground truth.

| Strategy | Recall@1 | Recall@3 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 | Index Time | Avg Query | Disk |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Section-level (dense: bge-small-en-v1.5) | 27.5% | 54.3% | 64.2% | 0.827 | 0.645 | 74.0% | 94.0% | 55.60s | 13.3 ms | 127.6 MB |
| Section-level (Hybrid RRF) | 26.3% | 53.2% | 67.2% | 0.821 | 0.652 | 74.0% | 94.0% | 55.61s | 13.8 ms | 127.6 MB |
| fixed-180w-40ov (525 chunks, dense) | 29.8% | 53.0% | 64.3% | 0.852 | 0.654 | 80.0% | 96.0% | 67.03s | 14.7 ms | 127.6 MB |
| fixed-180w-40ov (525 chunks, Hybrid RRF) | 25.7% | 50.2% | 63.0% | 0.810 | 0.618 | 72.0% | 94.0% | 67.06s | 15.8 ms | 127.6 MB |
| fixed-100w-25ov (834 chunks, dense) | 28.0% | 51.8% | 68.3% | 0.820 | 0.664 | 74.0% | 96.0% | 61.33s | 14.4 ms | 127.6 MB |
| fixed-100w-25ov (834 chunks, Hybrid RRF) | 24.7% | 51.3% | 63.7% | 0.783 | 0.619 | 66.0% | 94.0% | 61.35s | 15.8 ms | 127.6 MB |

## 4. Key Findings & Recommendation

- **Best dense-only embedding model:** `Xenova/bge-small-en-v1.5` (bge-small-en-v1.5 (fp32)) — Recall@5 = **64.2%**, MRR@5 = **0.827**, NDCG@5 = **0.645**, Avg Query = **13.3 ms**, Disk = **127.6 MB**.
- **Lexical baseline (Okapi BM25):** Recall@5 = **51.2%**, MRR@5 = **0.758**, Avg Query = **0.4 ms** (zero model download, zero RAM overhead).
- **Best overall strategy (by NDCG@5, tie-broken by MRR@5 then Recall@5):** **Hybrid Weighted (0.7/0.3) — bge-small-en-v1.5 (fp32) + BM25** — Recall@5 = **71.5%**, MRR@5 = **0.837**, NDCG@5 = **0.691**, Avg Query = **13.8 ms**.

### Recommended Stack for HistRag (Simple, TypeScript-Only, No Heavy Infra)
1. **Embedding model:** **`Xenova/bge-small-en-v1.5` (`dtype: "q8"`, `pooling: "cls"`, `normalize: true`)** via `@huggingface/transformers` v4.3.2 on Node 26 — **33.1 MB** on disk (nearly 4x smaller than `fp32`), **10.4 ms/query** on CPU, and beats both `bge-base-en-v1.5` (416.3 MB, NDCG@5 `0.554`) and `all-MiniLM-L6-v2` (86.9 MB, NDCG@5 `0.526`). Use the official query prefix: `"Represent this sentence for searching relevant passages: "` (no prefix for corpus documents).
2. **Retrieval:** **Hybrid Min-Max Weighted Fusion (`0.7` dense cosine + `0.3` Okapi BM25)** at section level — reaches **Recall@5 = 71.5%, Recall@3 = 60.2%, Hit@1 = 76.0%, Hit@5 = 94.0%, MRR@5 = 0.847, NDCG@5 = 0.696** (follow-up `q8`) / **0.691** (`fp32` in `results.json`). Adds only ~0.4 ms/query over dense-only and requires **zero external vector database** (301 vectors × 384 dims × 4 bytes ≈ 450 KB in memory).
3. **Skip the cross-encoder reranker (for now):** `Xenova/ms-marco-MiniLM-L-6-v2` over top-20 candidates lowered NDCG@5 (`0.652 → 0.639`) and Recall@5 (`67.2% → 63.2%`) while adding **+2,045 ms/query (149x slower)** and **+87.5 MB** disk. Not worth the complexity or latency.
4. **Chunking:** Keep **section-level chunking** (`docTitle + " | " + sectionTitle + "\n\n" + content`) — simpler to cite, 301 chunks instead of 834, and best overall hybrid score (`0.691` NDCG@5). *(Only 5% of corpus sections exceed 700 words; if future documents contain long multi-page sections, splitting only long sections is easy to add later because `src/core/` isolates the chunker behind a clean interface.)*
5. **LLM generation:** DeepSeek API verified live (`benchmarks/test-deepseek.ts`, key redacted) — `GET /models` returns `["deepseek-flash", "deepseek-v4-pro"]`; calling `POST /chat/completions` with `model: "deepseek-chat"` returns HTTP 200 in **150 ms** and routes to `deepseek-flash`.

> **Notes:**
> - `bge-small-en-v1.5` (384d) and `gte-small` (384d) both substantially outperformed `bge-base-en-v1.5` (768d) on this 50-query security/compliance benchmark (`0.645`/`0.643` vs `0.554` NDCG@5), all using their official upstream pooling modes (`cls` for BGE v1.5, `mean` for GTE). For a small, domain-consistent corpus, compact retrieval-tuned models are faster, smaller, and better here.
> - The `0.7 / 0.3` hybrid weight was chosen upfront alongside `0.5 / 0.5` and untuned RRF (`k=60`). Re-evaluate weights if your eval set grows well past 50 queries (small deltas like `±0.01` NDCG@5 are within noise on 50 items).

## Methodology & Fairness Notes
- Every query was formatted identically across all retrievers: `sectionTitle + "\n\n" + queryText`.
- Every corpus section was indexed identically: `docTitle + " | " + sectionTitle + "\n\n" + content` (plus each model's official instruction prefix if specified in its model card).
- Pooling modes match each model's upstream `1_Pooling/config.json`: `cls` for BGE v1.5 models; `mean` for MiniLM, GTE, E5, and mxbai-embed-xsmall-v1.
- Okapi BM25 uses `k1 = 1.5`, `b = 0.75`, Lucene non-negative IDF, lowercase alphanumeric tokenization with English stopwords removed, summing over unique query terms.
- Reranking uses `Xenova/ms-marco-MiniLM-L-6-v2` over the top 20 candidates produced by Hybrid RRF (1:1).
- Latency excludes initial model download/load time and warms up 1 dummy query first.
- From the repository root, `npm --prefix benchmarks run bench` reads `data/corpus.json` and `data/eval_pairs.json`. Run in a disposable copy because it rewrites this report and `results/results.json`.

---

## 5. Top-Down Modern Model Ladder (2025–2026 Models, Largest Fitting → Smallest)

Hardware: **NVIDIA GeForce GTX 1660 SUPER (6 GiB VRAM total, ~5.1–5.56 GiB free, Turing TU116 sm_75, no Tensor Cores)**, 12-core Intel i5-10400F CPU, 15 GiB RAM.  
Unified raw outputs: [`results-modern.json`](./results/results-modern.json) (plus [`results-tier1-gguf.json`](./results/results-tier1-gguf.json), [`results-gguf-extra.json`](./results/results-gguf-extra.json), [`results-gguf-smaller.json`](./results/results-gguf-smaller.json), [`results-gemma2-gguf.json`](./results/results-gemma2-gguf.json), [`results-gemma2-cuda.json`](./results/results-gemma2-cuda.json)).

> **Key Answers on Requested Models:**
> - **No official `Qwen3-Embedding-0.8B` exists** — official sizes are `0.6B`, `4B`, `8B` (plus `Qwen3-VL-Embedding-2B`/`8B`). `Qwen3-Embedding-4B` (`Q4_K_M`, 2.38 GB) is the largest official Qwen3 embedding model that fits safely inside 6 GiB VRAM with compute headroom (`4.45 / 6.70 GB` used via Vulkan).
> - **`google/embeddinggemma-300m` is `gated=manual`**, while **`onnx-community/embeddinggemma-300m-ONNX`** and **`ggml-org/embeddinggemma-300M-GGUF`** are openly downloadable (`gated=False`).
> - **`google/embeddinggemma-2` (Sep 2026, Apache 2.0) is ungated** and was verified across BOTH PyTorch CUDA (`fp32`: **0.629** NDCG@5) and Vulkan GGUF (`Q8_0`: **0.621** NDCG@5) — with identical semantic sanity scores (`0.800/0.570` vs `0.799/0.571`).

### 5a. Top-Down Embedding Comparison (Section-Level, 301 Sections / 50 Queries, max R@1 = 36.3%)

| Tier | Model & Strategy | Runtime | Dims | R@1 | R@3 | R@5 | Hit@1 | Hit@5 | MRR@5 | NDCG@5 | Index | Avg Query | Disk | VRAM |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **T1 (4B)** | **Octen-Embedding-4B (Q4_K_M, dense)** | TS `node-llama-cpp` Vulkan | 2560 | 29.7% | **67.5%** | **79.8%** | 82.0% | **100.0%** | 0.896 | **0.776** | 516.5s | 556.4 ms | 2381.0 MB | 4.63 GB |
| T1 (4B) | Octen-Embedding-4B + BM25 (0.8/0.2) | TS `node-llama-cpp` Vulkan | 2560 | 28.3% | 67.7% | 76.8% | 78.0% | 100.0% | 0.875 | 0.751 | 516.6s | 557.3 ms | 2381.0 MB | 4.63 GB |
| T1 (4B) | Octen-Embedding-4B + BM25 (0.7/0.3) | TS `node-llama-cpp` Vulkan | 2560 | 28.3% | 65.3% | 73.5% | 78.0% | 96.0% | 0.863 | 0.725 | 516.6s | 557.4 ms | 2381.0 MB | 4.63 GB |
| **T1 (4B)** | **Qwen3-Embedding-4B (Q4_K_M, dense)** | TS `node-llama-cpp` Vulkan | 2560 | **33.7%** | 63.5% | 75.2% | **92.0%** | 98.0% | **0.940** | 0.762 | 441.7s | 743.0 ms | 2381.0 MB | 4.45 GB |
| T1 (4B) | Qwen3-Embedding-4B + BM25 (0.8/0.2) | TS `node-llama-cpp` Vulkan | 2560 | 29.0% | 64.2% | 75.3% | 80.0% | 98.0% | 0.878 | 0.741 | 441.8s | 743.6 ms | 2381.0 MB | 4.45 GB |
| T1 (4B) | Qwen3-Embedding-4B + BM25 (0.7/0.3) | TS `node-llama-cpp` Vulkan | 2560 | 28.3% | 62.8% | 74.7% | 78.0% | 98.0% | 0.860 | 0.728 | 441.8s | 743.9 ms | 2381.0 MB | 4.45 GB |
| **T2 (0.6B)** | **Qwen3-Embedding-0.6B (Q8_0, dense)** | TS `node-llama-cpp` Vulkan | 1024 | 30.3% | 62.8% | 73.3% | 82.0% | 98.0% | 0.884 | **0.730** | **37.3s** | **62.6 ms** | 609.5 MB | ~2.32 GB |
| T2 (0.6B) | Qwen3-Embedding-0.6B + BM25 (0.8/0.2) | TS `node-llama-cpp` Vulkan | 1024 | 29.3% | 62.5% | 73.0% | 80.0% | 96.0% | 0.868 | 0.723 | 37.3s | 63.1 ms | 609.5 MB | ~2.32 GB |
| T2 (0.6B) | Qwen3-Embedding-0.6B + BM25 (0.7/0.3) | TS `node-llama-cpp` Vulkan | 1024 | 29.3% | 61.2% | 72.3% | 80.0% | 96.0% | 0.862 | 0.712 | 37.3s | 63.1 ms | 609.5 MB | ~2.32 GB |
| **T2 (0.6B)** | **jina-embeddings-v5-text-small-retrieval (fp32, dense)**† | Python PyTorch CUDA | 1024 | 31.7% | 62.3% | 70.8% | **86.0%** | 98.0% | **0.902** | 0.725 | 34.4s | 42.0 ms | ~1.19 GB | 2.51 GB |
| T2 (0.6B) | jina-embeddings-v5-text-small-retrieval + BM25 (0.8/0.2)† | Python PyTorch CUDA | 1024 | 30.0% | 60.2% | 72.0% | 82.0% | 94.0% | 0.872 | 0.721 | 34.4s | 42.0 ms | ~1.19 GB | 2.51 GB |
| T2 (0.6B) | jina-embeddings-v5-text-small-retrieval + BM25 (0.7/0.3)† | Python PyTorch CUDA | 1024 | 29.3% | 59.5% | 71.7% | 80.0% | 94.0% | 0.858 | 0.706 | 34.4s | 42.0 ms | ~1.19 GB | 2.51 GB |
| **T2 (0.6B)** | **harrier-oss-v1-0.6b (official fp32, dense)** | Python PyTorch CUDA | 1024 | 29.3% | 56.8% | 69.2% | 80.0% | 96.0% | 0.872 | 0.693 | 34.4s | 44.6 ms | ~1.19 GB | 2.51 GB |
| T2 (0.6B) | harrier-oss-v1-0.6b (official fp32) + BM25 (0.8/0.2) | Python PyTorch CUDA | 1024 | 31.0% | 61.2% | 70.7% | 84.0% | 96.0% | 0.891 | 0.711 | 34.4s | 44.6 ms | ~1.19 GB | 2.51 GB |
| T2 (0.6B) | harrier-oss-v1-0.6b (official fp32) + BM25 (0.7/0.3) | Python PyTorch CUDA | 1024 | 28.0% | 58.8% | 69.7% | 76.0% | 96.0% | 0.848 | 0.689 | 34.4s | 44.6 ms | ~1.19 GB | 2.51 GB |
| T2 (0.6B) | harrier-oss-v1-0.6b (Q8_0 GGUF, dense)* | TS `node-llama-cpp` Vulkan | 1024 | 1.3% | 3.8% | 7.5% | 4.0% | 22.0% | 0.092 | 0.058 | 59.6s | 98.1 ms | 609.8 MB | 2.52 GB |
| T2 (740M) | embeddinggemma-2 (fp32 CUDA, dense) | Python PyTorch CUDA | 768 | 26.0% | 51.8% | 65.3% | 70.0% | 96.0% | 0.801 | 0.629 | 11.4s | 43.0 ms | ~1.49 GB | 3.14 GB |
| T2 (740M) | embeddinggemma-2 (Q8_0 GGUF, dense) | TS `node-llama-cpp` Vulkan | 768 | 26.7% | 50.7% | 63.3% | 72.0% | 94.0% | 0.801 | 0.621 | 35.0s | 42.7 ms | 295.5 MB | 1.96 GB |
| T2 (740M) | embeddinggemma-2 (Q8_0) + BM25 (0.8/0.2) | TS `node-llama-cpp` Vulkan | 768 | 28.0% | 52.7% | 67.7% | 76.0% | 94.0% | 0.837 | 0.663 | 35.0s | 43.2 ms | 295.5 MB | 1.96 GB |
| **T3 (308M)** | **embeddinggemma-300m (q8 ONNX, dense)** | TS Transformers.js CPU | 768 | 29.2% | 60.3% | 74.2% | 80.0% | 96.0% | 0.868 | **0.728** | 199.9s | 340.4 ms | 315.6 MB | 0 GB |
| T3 (308M) | embeddinggemma-300m (q8) + BM25 (0.8/0.2) | TS Transformers.js CPU | 768 | 30.2% | 61.0% | 72.7% | 82.0% | 98.0% | 0.887 | 0.726 | 199.9s | 341.1 ms | 315.6 MB | 0 GB |
| T3 (308M) | embeddinggemma-300m (Q8_0 GGUF, dense)* | TS `node-llama-cpp` Vulkan | 768 | 26.5% | 50.5% | 63.5% | 72.0% | 96.0% | 0.812 | 0.625 | 13.8s | 38.2 ms | 318.1 MB | ~1.75 GB |
| T3 (270M) | harrier-oss-v1-270m (q8 ONNX, dense) | TS Transformers.js CPU | 640 | 26.2% | 45.7% | 55.0% | 70.0% | 88.0% | 0.773 | 0.568 | 175.6s | 124.0 ms | 347.4 MB | 0 GB |
| T4 (33M) | bge-small-en-v1.5 (q8 ONNX, dense) | TS Transformers.js CPU | 384 | 29.2% | 54.3% | 64.8% | 78.0% | 92.0% | 0.843 | 0.655 | 61.2s | 17.6 ms | **33.1 MB** | 0 GB |
| T4 (33M) | bge-small-en-v1.5 (q8) + BM25 (0.8/0.2) | TS Transformers.js CPU | 384 | 28.3% | 59.2% | 72.8% | 78.0% | 94.0% | 0.853 | 0.706 | 61.2s | 18.1 ms | **33.1 MB** | 0 GB |

*\*Conversion & license caveats:*
- `mradermacher/harrier-oss-v1-0.6b-GGUF` scored near-random (`0.058` NDCG@5) — confirmed broken third-party GGUF export! Official `microsoft/harrier-oss-v1-0.6b` (PyTorch CUDA `fp32`, MIT) scored **`0.693` dense / `0.711` hybrid (0.8/0.2)**.
- `†` `jinaai/jina-embeddings-v5-text-small-retrieval` (pre-merged official retrieval weights of `jinaai/jina-embeddings-v5-text-small`, `Query: ` / `Document: ` prompts, `max_seq_len=1024`) uses **`CC-BY-NC-4.0` (non-commercial!)**. Raw outputs saved in [`results-jina-harrier-cuda.json`](./results/results-jina-harrier-cuda.json).
- `ggml-org/embeddinggemma-300M-GGUF` scored `0.103` NDCG@5 lower (`0.625`) than `onnx-community/embeddinggemma-300m-ONNX` (`0.728`) — likely pooling/dense-projection difference in the GGUF export.
- Redundant CPU-heavy ONNX runs (`Qwen3-Embedding-0.6B-ONNX`, `embeddinggemma-2-ONNX`) were canceled per user CPU-usage request once GPU/official CUDA results were measured.

**Critical Insight — Strong Embeddings Don't Need BM25 Crutches:**
For the tiny 33M `bge-small-en-v1.5 (q8)`, adding BM25 jumped NDCG@5 from **`0.655 → 0.706` (+0.051)**. For modern **4B and 0.6B** models, **BM25 actually hurt**:
- `Octen-Embedding-4B`: `0.776` dense → `0.751` (0.8/0.2) → `0.725` (0.7/0.3)
- `Qwen3-Embedding-4B`: `0.762` dense → `0.741` (0.8/0.2) → `0.728` (0.7/0.3)
- `Qwen3-Embedding-0.6B`: `0.730` dense → `0.723` (0.8/0.2) → `0.712` (0.7/0.3)

---

## 6. Modern GPU Reranker Benchmark (Python CUDA on GTX 1660 SUPER)

Both top TypeScript embedders achieved **100.0% Hit@20** ([`top20-candidates.json`](./results/top20-candidates.json)):
- `Qwen3-Embedding-0.6B (Q8_0)` top-20 ceiling: **Recall@20 = 91.3%, Hit@20 = 100.0%**
- `Octen-Embedding-4B (Q4_K_M)` top-20 ceiling: **Recall@20 = 94.3%, Hit@20 = 100.0%**

Raw outputs: [`results-rerank.json`](./results/results-rerank.json).

> **Hardware Finding (Turing TU116 / `sm_75`):** The GTX 1660 SUPER has **no Tensor Cores**. Under PyTorch `2.16.0+cu132`, `fp16` GEMMs hit a slow fallback (`0.56 TFLOPS` fp16 vs `1.36 TFLOPS` fp32), making `bge-reranker-v2-m3` **7.1× faster in `fp32`** (`1.75 s` vs `12.5 s` per 20-pair test). Both Python rerankers below ran in `fp32`.

| Strategy | R@1 | R@3 | R@5 | Hit@1 | Hit@5 | MRR@5 | NDCG@5 | Avg Query | Peak VRAM | vs. Base NDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| *Base:* `Qwen3-Embedding-0.6B` (dense, TS Vulkan) | 30.3% | 62.8% | 73.3% | 82.0% | 98.0% | 0.884 | **0.730** | **62.6 ms** | ~2.32 GB | baseline |
| + `Qwen3-Reranker-0.6B` (fp32, PyTorch CUDA) | 28.0% | 60.2% | 71.3% | 74.0% | 98.0% | 0.842 | 0.698 | +3894.0 ms | 2.97 GB | **-0.032** |
| + `bge-reranker-v2-m3` (fp32, PyTorch CUDA) | 24.3% | 55.7% | 65.3% | 66.0% | 94.0% | 0.782 | 0.633 | +2647.8 ms | 2.50 GB | **-0.097** |
| *Base:* `Octen-Embedding-4B` (dense, TS Vulkan) | 29.7% | 67.5% | 79.8% | 82.0% | 100.0% | 0.896 | **0.776** | **556.4 ms** | 4.63 GB | baseline |
| + `Qwen3-Reranker-0.6B` (fp32, PyTorch CUDA) | 28.0% | 60.2% | 72.0% | 74.0% | 98.0% | 0.842 | 0.702 | +3984.4 ms | 2.97 GB | **-0.074** |
| + `bge-reranker-v2-m3` (fp32, PyTorch CUDA) | 25.3% | 54.3% | 64.7% | 68.0% | 94.0% | 0.792 | 0.631 | +2613.6 ms | 2.50 GB | **-0.145** |

*Skipped after timing out on GTX 1660 SUPER:*
- `Qwen/Qwen3-Reranker-4B` (4-bit `bitsandbytes`, 5.4/6.0 GiB VRAM): >7 min at 100% GPU without completing the first 50×20 candidate set (>10 s/query — impractical for interactive RAG).
- `jinaai/jina-reranker-v3.5` (0.6B listwise, `CC-BY-NC-4.0` non-commercial): >5 min at 100% GPU on first query batch under `transformers 5.27.1` + Turing `sm_75`.

**Verdict on Pure Reranking (All 3 Earlier Rerankers Tested)** (`ms-marco-MiniLM-L-6-v2`, `bge-reranker-v2-m3`, `Qwen3-Reranker-0.6B`): **SKIP pure overwrite reranking today.** Every pure reranker *lowered* NDCG@5 and Recall@5 while adding `2.1–4.0 seconds/query` *(note: `ms-marco-MiniLM-L-6-v2` kept `Hit@1` flat at `74%` and bumped `MRR@5` `0.821→0.826` and `Hit@5` `94%→96%`, while dropping `Recall@5` `67.2%→63.2%` and `NDCG@5` `0.652→0.639`)*. See the independent `gpt-6.3-astra (xhigh)` forensic audit (`#49`): root causes include full-overwrite discarding strong dense rankings, 512-token truncation on ~22–24% of pairs (plus a MiniLM JS truncation bug dropping trailing `[SEP]` on 86/340 visible pairs), incomplete multi-section eval labels (e.g. `eval-rfp-05`), and policy-drafting vs web-QA task mismatch. Offline dense+reranker RRF fusion recovered losses (e.g. `Octen-4B + BGE-v2-m3` 2:1 dense RRF reached `0.792` NDCG@5, exploratory).

### 6b. Follow-Up Reranker Tests (No 512-Token Cutoff, Custom Instruction, RRF Fusion)

Tested in `fp32` on GTX 1660 SUPER CUDA following `#48`, `#50`, and `#51`:
- **`jinaai/jina-reranker-v3.5`** (`CC-BY-NC-4.0`, non-commercial; native LBNL listwise, `max_doc_length=8192` — **0 truncated pairs**). Raw outputs: [`results-jina-reranker-v35.json`](./results/results-jina-reranker-v35.json).
- **`Qwen/Qwen3-Reranker-0.6B` (fixed)** (Apache-2.0; `max_length=1536` — only **22/1000** pairs truncated — plus custom HistRag operational-clause instruction; all 20 scores & ranks saved). Raw outputs: [`results-qwen3-reranker-06b-fixed.json`](./results/results-qwen3-reranker-06b-fixed.json).

| Strategy | R@1 | R@3 | R@5 | Hit@1 | Hit@5 | MRR@5 | NDCG@5 | Rerank Latency | Peak VRAM | vs. Base NDCG@5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| *Base:* `Qwen3-Embedding-0.6B` (dense, TS Vulkan) | 30.3% | 62.8% | 73.3% | 82.0% | 98.0% | 0.884 | **0.730** | 0 ms (62.6 ms total) | ~2.32 GB | baseline |
| `jina-reranker-v3.5` (pure overwrite, 0 trunc, CC-BY-NC-4.0) | 28.2% | 58.8% | 73.2% | 76.0% | 96.0% | 0.847 | 0.711 | +6450.4 ms | 5.03 GB | **-0.019** |
| `jina-reranker-v3.5` + RRF `1:1` | 28.8% | 62.3% | 73.2% | 78.0% | 94.0% | 0.852 | 0.722 | +6450.4 ms | 5.03 GB | -0.008 |
| `jina-reranker-v3.5` + RRF `2:1 dense` | **31.0%** | **63.5%** | 72.7% | **84.0%** | 96.0% | **0.889** | **0.734** | +6450.4 ms | 5.03 GB | +0.004 |
| `Qwen3-Reranker-0.6B` fixed (pure, 1536 tok + HistRag prompt) | 25.3% | 55.0% | 70.3% | 68.0% | 94.0% | 0.783 | 0.665 | +5906.9 ms | 3.26 GB | **-0.065** |
| `Qwen3-Reranker-0.6B` fixed + RRF `1:1` | 27.5% | **64.3%** | 73.8% | 74.0% | 94.0% | 0.827 | 0.712 | +5906.9 ms | 3.26 GB | -0.018 |
| `Qwen3-Reranker-0.6B` fixed + RRF `2:1 dense` | 29.7% | 63.0% | **75.2%** | 80.0% | **98.0%** | 0.874 | **0.735** | +5906.9 ms | 3.26 GB | +0.005 |
| *Base:* `Octen-Embedding-4B` (dense, TS Vulkan) | 29.7% | 67.5% | 79.8% | 82.0% | 100.0% | 0.896 | **0.776** | 0 ms (556.4 ms total) | 4.63 GB | baseline |
| `jina-reranker-v3.5` (pure overwrite, 0 trunc, CC-BY-NC-4.0) | 29.2% | 58.0% | 70.7% | 78.0% | 96.0% | 0.856 | 0.697 | +5950.9 ms | 5.12 GB | **-0.079** |
| `jina-reranker-v3.5` + RRF `1:1` | **31.7%** | 66.2% | 76.8% | **86.0%** | 98.0% | **0.911** | 0.765 | +5950.9 ms | 5.12 GB | -0.011 |
| `jina-reranker-v3.5` + RRF `2:1 dense` | 29.7% | 65.8% | **80.5%** | 82.0% | **100.0%** | 0.898 | **0.781** | +5950.9 ms | 5.12 GB | +0.005 |

**Bottom Line for `Qwen3-Embedding-0.6B` + Reranker:** Even without 512-token truncation, pure overwrite reranking *still* hurt every retriever (`-0.019` to `-0.079`). Dense-weighted `RRF 2:1` fusion recovered the loss and edged `+0.004` to `+0.005` NDCG@5 (well within 50-query noise), at **`+5.9–6.5 s/query` (~100× slower!)**, `3.3–5.1 GB` extra VRAM, and Python complexity (`CC-BY-NC-4.0` for Jina). Upgrading directly to **`Octen-Embedding-4B` or `Qwen3-Embedding-4B` (Q4_K_M, TS Vulkan, zero Python)** delivers **~10× the accuracy gain (`+0.046` NDCG@5, `100%` Hit@5 / `92%` Hit@1) at ~10× faster query latency (`0.56–0.74 s` vs `~6.0 s`)**.

---

## 7. Final Updated Recommendation (100% TypeScript, Zero Python!)

| Priority | Best Pick | Exact Config | Key Scores | Trade-off |
| --- | --- | --- | --- | --- |
| **Best Overall Accuracy (Single-Stage)** | **`Octen-Embedding-4B (Q4_K_M)`** *(or `Qwen3-Embedding-4B Q4_K_M` for #1 precision)* | `node-llama-cpp` Vulkan GPU, **dense only** (no BM25, no reranker), `contextSize=4096` | Octen: **NDCG@5 0.776, R@5 79.8%, Hit@5 100.0%**, 556 ms/q. Qwen3-4B: **Hit@1 92.0%, MRR@5 0.940**, NDCG@5 0.762, 743 ms/q | 2.38 GB disk, 4.5–4.6 GB VRAM, ~7–8.5 min one-time ingest (instant thereafter!) |
| **Best Balanced / Fast Daily Driver** | **`Qwen3-Embedding-0.6B (Q8_0)`** | `node-llama-cpp` Vulkan GPU, **dense only**, `contextSize=4096` | **NDCG@5 0.730, R@5 73.3%, Hit@1 82.0%, Hit@5 98.0%, MRR@5 0.884** | **609 MB disk, 37s ingest, 62.6 ms/q**, ~2.3 GB VRAM — sweet spot for fast iteration! |
| **Zero-GPU / Tiny Laptop Fallback** | `Xenova/bge-small-en-v1.5 (q8)` | `@huggingface/transformers` CPU, **Hybrid 0.8/0.2** (+ Okapi BM25) | NDCG@5 **0.706**, R@5 72.8%, Hit@5 94.0%, MRR@5 0.853 | **33.1 MB disk, 18 ms/q**, zero GPU required |

*(Because `src/config.ts` wraps the embedder behind a single tiny interface, you can start with `Qwen3-Embedding-0.6B (Q8_0)` for blazing 37s rebuilds or swap to `Octen-Embedding-4B` / `Qwen3-Embedding-4B` with a **1-line config change**! Keep pure-TS Okapi BM25 in the repo as optional fallback for zero-GPU mode or exact acronym/clause lookup.)*

---

## 8. Live Generation Speed Benchmark (2026-12-21)

Measured the current drafting path end to end on commit `18cf9cf`: `Qwen/Qwen3-Embedding-0.6B` retrieval (`dense`, `top_k=5`, CUDA `float32`) followed by DeepSeek `deepseek-flash` drafting and a separate claim-verification call. No judge-quality call was included.

- **Sample:** 10 held-out eval questions (first 5 policy-draft and first 5 RFP-questionnaire cases).
- **Protocol:** Sequential calls in a fresh Python process; one separate warmup request excluded from stats. Timings use `time.perf_counter()`.
- **Hardware:** NVIDIA GeForce GTX 1660 SUPER, CUDA.
- **First-request note:** The warmup retrieval took `11.15 s` because the local embedding model loads lazily on first use; total warmup time was `26.40 s`. Steady-state numbers below exclude that one-time load.

### Summary (milliseconds)

| Stage | Mean | Median | Min | Max |
| --- | ---: | ---: | ---: | ---: |
| Retrieval (query embedding + cosine search) | 141.55 | 104.16 | 37.36 | 306.51 |
| Draft generation (DeepSeek API) | 8,018.06 | 5,844.61 | 1,926.77 | 17,322.42 |
| Claim verification (DeepSeek API) | 7,174.02 | 4,594.85 | 1,503.28 | 24,090.16 |
| Confidence scoring (local Python) | 1.41 | 1.17 | 0.23 | 2.97 |
| **Total per question** | **15,335.04** | **12,747.04** | **3,467.64** | **38,094.84** |

By question type, median total time was **19.50 s** for policy-section drafts and **9.51 s** for RFP questionnaire answers.

### Output and API-token context

- Median draft length: **383.5 words** (range 77–722); median claims checked: **14** (range 2–35).
- Median API completion tokens: **1,579** for drafting and **1,911** for verification. These counts include hidden reasoning tokens reported by the API.
- Reasoning tokens accounted for **73.1%** of drafting completion tokens and **56.7%** of verification completion tokens across the sample.
- Median throughput measured against total completion tokens: **270.5 tokens/s** for drafting and **351.1 tokens/s** for verification. This is API throughput, not visible-text-only writing speed.

### Per-question results

| ID | Type | Retrieval (ms) | Draft (ms) | Verify (ms) | Total (ms) | Words | Claims |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `eval-hb-01` | Policy | 206.84 | 17,322.42 | 2,837.15 | 20,367.47 | 448 | 20 |
| `eval-hb-02` | Policy | 110.95 | 4,749.18 | 13,183.07 | 18,044.13 | 390 | 17 |
| `eval-hb-03` | Policy | 259.76 | 15,989.82 | 3,253.29 | 19,504.15 | 578 | 24 |
| `eval-hb-04` | Policy | 97.36 | 6,158.25 | 7,750.75 | 14,008.56 | 377 | 15 |
| `eval-hb-05` | Policy | 227.75 | 13,773.97 | 24,090.16 | 38,094.84 | 722 | 35 |
| `eval-rfp-01` | RFP | 37.36 | 1,926.77 | 1,503.28 | 3,467.64 | 77 | 2 |
| `eval-rfp-02` | RFP | 57.22 | 3,803.85 | 5,936.41 | 9,799.01 | 543 | 12 |
| `eval-rfp-03` | RFP | 306.51 | 5,530.98 | 3,226.25 | 9,064.76 | 239 | 8 |
| `eval-rfp-04` | RFP | 66.56 | 6,880.94 | 2,564.99 | 9,514.34 | 331 | 13 |
| `eval-rfp-05` | RFP | 45.18 | 4,044.47 | 7,394.82 | 11,485.52 | 240 | 8 |

**Bottom line:** local retrieval and confidence scoring are negligible; almost all latency is the two sequential DeepSeek calls. Typical end-to-end time is ~13 seconds per question, with large variance driven mainly by API reasoning/output length (3.5–38.1 seconds observed).
