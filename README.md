# HistRag

**Local-first Retrieval-Augmented Generation (RAG) workspace for grounded document drafting with inline citations, independent claim verification, client-privacy redaction, and human-in-the-loop review.**

Teams responding to RFPs, security questionnaires, compliance narratives, and proposals repeatedly rewrite answers that already exist across historical policies and past responses. Standard LLM drafting fails on three fronts: **hallucinated metrics/certifications**, **uncalibrated trust**, and **prior-client leakage**. HistRag addresses all three with a deterministic verification pipeline, hard confidence caps, and a review UI where every approved section can be fed back into the searchable library.

---

## Core Capabilities

- **Grounded Drafting with Inline Citations:** Retrieves the top-$K$ historical sections and drafts responses strictly from `[S1]..[SK]`, emitting `[TBD: specify ...]` whenever requested details are missing from source material.
- **Two-Pass Claim Verification:** A separate temperature-`0` verifier pass decomposes each draft into atomic claims, grades each (`supported` / `partial` / `unsupported`), and extracts verbatim evidence quotes.
- **Honest Confidence Scoring & Hard Safety Caps:** Combines raw unnormalized cosine similarity ($R$), deterministic regex grounding checks ($G$), and claim verification ($V$) via `0.30*R + 0.30*G + 0.40*V`, bounded by hard ceilings for missing citations, unsupported numbers/standards, weak retrieval, or client leaks.
- **Prior-Client Privacy Protection:** Deterministically extracts and redacts prior customer identifiers from historical RFPs, proposals, and saved approved drafts before prompting and during customer-facing export.
- **Human-in-the-Loop (HITL) Review & Memory Loop:** Inspect source hits, toggle included sources, regenerate with custom guidance, edit drafts (automatically invalidating stale AI confidence), export to Markdown or Word (`.docx`), and promote approved answers back into `storage/approved/` for future reuse.
- **Zero External Infrastructure:** Local PyTorch embeddings (`Qwen/Qwen3-Embedding-0.6B`), a disposable SQLite + `float32` BLOB search index (`storage/index.db`), and a single FastAPI server serving both `/api/*` and the built React SPA.

---

## Architecture

```mermaid
flowchart TD
  subgraph Ingest["1. Ingestion (Rebuildable)"]
    direction TD
    S["Source Files\ndata/corpus.json · storage/docs/ · storage/approved/"]
    P["parse.py — Extract PDF / DOCX / MD / TXT"]
    C["chunk.py — Section-level chunks + content hashes"]
    E["embed.py — Qwen3-Embedding-0.6B (local float32)"]
    DB[("storage/index.db\nSQLite + float32 BLOBs")]
    S --> P --> C --> E --> DB
  end

  subgraph Pipeline["2. Retrieve, Draft & Verify"]
    direction TD
    Q["Target Project / RFP Questions"]
    R["retrieve.py — Dense cosine (raw unnormalized scores)"]
    PR["privacy.py — Prior-client identifier redaction"]
    G["generate.py — DeepSeek draft + independent verify_claims"]
    CF["confidence.py — 0.30*R + 0.30*G + 0.40*V + hard caps"]
    Q --> R
    DB --> R
    R --> PR --> G --> CF
  end

  subgraph Review["3. HITL Review & Export"]
    direction TD
    UI["React Review UI / CLI — Edit, Approve, Regenerate"]
    EX["export.py — Markdown / DOCX + Citations Appendix"]
    CF --> UI --> EX
    UI -.->|"Save approved draft"| S
  end
```

All RAG logic lives in [`backend/core/`](backend/core/) behind four swap-friendly Python `Protocol` interfaces in [`backend/core/types.py`](backend/core/types.py) (`Embedder`, `Store`, `Retriever`, `Generator`). The CLI, FastAPI server, and pytest evaluation suite all call the same core modules.

---

## Quickstart

### Prerequisites

- **Python 3.12+** and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** and `npm` (for building the React review interface)
- A **DeepSeek** API key (`DEEPSEEK_API_KEY`) or **Fireworks AI** API key (`FIREWORKS_API_KEY`)
- *(Optional)* NVIDIA CUDA GPU — defaults to `cuda` with automatic CPU fallback

### 1. Install Dependencies

```bash
uv sync
npm --prefix web install
```

### 2. Configure `.env`

Create a `.env` file at the repository root (never committed; ignored by `.gitignore`):

```dotenv
# Direct DeepSeek API (default)
DEEPSEEK_API_KEY=sk-...

# Or use Fireworks AI for both drafting and eval judging:
# FIREWORKS_API_KEY=fw_...
```

### 3. Build the Search Index

Indexes the bundled historical corpus (`data/corpus.json` — 301 sections across 83 documents), plus any files in `storage/docs/` and `storage/approved/`:

```bash
uv run python -m backend.cli ingest
```

### 4. Run the Web Application

```bash
npm --prefix web run build
uv run uvicorn backend.server:app --port 8000
```

Open **http://localhost:8000**. FastAPI serves both the REST API (`/api/*`, OpenAPI docs at `/docs`) and the production React bundle (`web/dist/`).

### 5. CLI Usage

Draft a single question directly from the terminal and export to Markdown or Word:

```bash
uv run python -m backend.cli draft "How is customer data encrypted at rest and in transit?" --out draft.md
```

---

## Confidence Scoring & Guardrails

Every generated draft is scored in [`backend/core/confidence.py`](backend/core/confidence.py):

| Component | Weight | What It Measures |
| --- | ---: | --- |
| **Retrieval ($R$)** | `0.30` | Average **raw** cosine similarity of cited sources linearly scaled across fixed bounds (`0.40` → `0.0`, `0.70` → `1.0`). Never batch-normalized. |
| **Grounding ($G$)** | `0.30` | Deterministic citation coverage across factual sentences plus per-source boundary verification of numbers, ranges, dates, currency, percentages, durations, and standards (`AES-256`, `SOC 2`, `TLS 1.3`, etc.). |
| **Verification ($V$)** | `0.40` | Independent judge verdicts (`supported=1.0`, `partial=0.5`, `unsupported=0.0`) with deterministic checks for verbatim evidence presence, negation polarity agreement, and 1-to-1 sentence coverage. |

**Badge thresholds:** `High` (`≥ 0.80`), `Medium` (`≥ 0.55`), `Low` (`< 0.55`).

**Hard safety caps** (configured in [`backend/config.py`](backend/config.py)) prevent a high weighted average from masking critical issues:

| Condition | Max Score |
| --- | ---: |
| No valid citations or prior-client identifier leak | `0.35` |
| Unsupported number, date, percentage, currency, or standard | `0.45` |
| Invalid `[S#]` citation, unsupported claim, or weak retrieval (`< 0.45` raw cosine) | `0.50` |
| Uncited or unverified factual sentence | `0.65` |
| Unresolved `[TBD: ...]` placeholder | `0.70` |
| Partially supported claim | `0.75` |

---

## Configuration

All runtime settings are centralized in [`backend/config.py`](backend/config.py) and configurable via `.env`:

| Variable | Default | Description |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | `""` | API key for direct DeepSeek drafting and verification. |
| `FIREWORKS_API_KEY` | `""` | Optional Fireworks AI key (automatically selected when set). |
| `HISTRAG_LLM_MODEL` | `deepseek-flash` | LLM model override (`deepseek-v4p1-flash-1214` when using Fireworks). |
| `HISTRAG_LLM_BASE_URL` | `https://api.deepseek.com` | OpenAI-compatible inference base URL. |
| `HISTRAG_EMBEDDING_MODEL` | `Qwen/Qwen3-Embedding-0.6B` | Hugging Face embedding model ID. |
| `HISTRAG_EMBEDDING_DEVICE` | `cuda` | `cuda` (auto-falls back to `cpu`) or `cpu`. |
| `HISTRAG_EMBEDDING_DTYPE` | `float32` | `float32` by default (avoids slow `fp16` fallback on Turing GPUs without Tensor Cores). |
| `HISTRAG_FUSION` | `dense` | Retrieval mode: `dense`, `minmax`, `dbsf`, or `rrf`. |
| `HISTRAG_BM25_WEIGHT` | `0.0` | BM25 blend weight when `HISTRAG_FUSION != dense`. |
| `HISTRAG_TOP_K` | `5` | Number of historical sections retrieved per target section. |

---

## HTTP API Overview

| Method & Endpoint | Purpose |
| --- | --- |
| `GET /api/health` | Service status, active embedding/LLM models, and indexed document/section counts. |
| `GET /api/library` | List all indexed historical documents and total section count. |
| `POST /api/library/ingest` | Upload a file (`.pdf`, `.docx`, `.md`, `.txt`) or paste text, chunk, embed, and index. |
| `DELETE /api/library/{doc_id}` | Delete a document from storage and index, invalidating stale project references. |
| `GET /api/projects` | List saved drafting projects with section and approval counts. |
| `POST /api/projects` | Create a project from pasted questions/headings or an uploaded target file. |
| `GET /api/projects/{project_id}` | Fetch project state, automatically reconciling source snapshots against `index.db`. |
| `POST /api/projects/{project_id}/generate` | Run retrieval, drafting, claim verification, and confidence scoring for all or selected sections. |
| `POST /api/sections/{section_id}/regenerate` | Re-run a single section with optional guidance and an explicit subset of historical sources. |
| `PATCH /api/sections/{section_id}` | Save manual draft edits, update review status, or change selected sources. |
| `POST /api/sections/{section_id}/save-to-library` | Persist an approved section to `storage/approved/` and index it for future retrieval. |
| `GET /api/projects/{project_id}/export` | Export a project as Markdown (`format=md`) or Word (`format=docx`) with optional citations appendix. |

---

## Retrieval Benchmarks

Evaluated on 50 held-out security policy and RFP questionnaire queries against 301 historical sections (zero document overlap; theoretical max Recall@1 = 36.3% due to 2.88 average relevant sections per query). Full methodology and results live in [`benchmarks/RESULTS.md`](benchmarks/RESULTS.md).

| Model & Strategy | Recall@5 | Hit@1 | Hit@5 | MRR@5 | NDCG@5 | Avg Query |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Okapi BM25 (lexical baseline) | 51.2% | 68.0% | 86.0% | 0.758 | 0.534 | 0.4 ms |
| `bge-small-en-v1.5` (`q8`) + BM25 (0.7/0.3) | 71.5% | 76.0% | 94.0% | 0.847 | 0.696 | 10.9 ms |
| **`Qwen3-Embedding-0.6B` (dense — default)** | **73.3%** | **82.0%** | **98.0%** | **0.884** | **0.730** | **62.6 ms** |
| `Octen-Embedding-4B` (`Q4_K_M`, dense) | 79.8% | 82.0% | 100.0% | 0.896 | 0.776 | 556.4 ms |

**Why dense-only by default:** Modern 0.6B–4B embedding models outperformed BM25 fusion across every tested weight, and cross-encoder rerankers degraded NDCG@5 while adding 2–6s/query of latency.

---

## Testing & Evaluation

The test suite uses `pytest` markers to separate free deterministic checks from paid LLM evaluations (see [`tests/evals/README.md`](tests/evals/README.md)):

```bash
# Fast deterministic checks (API, parsing, privacy, export, retrieval — no LLM API cost)
uv run pytest -m "e2e or retrieval"

# Full evaluation suite (includes DeepEval draft quality & confidence calibration; uses paid LLM calls)
uv run pytest
```

Frontend type-check and production build:

```bash
npm --prefix web run build
```

---

## Repository Structure

| Path | Purpose |
| --- | --- |
| [`backend/config.py`](backend/config.py) | Centralized settings, model defaults, confidence weights, and safety caps. |
| [`backend/core/`](backend/core/) | Core RAG pipeline: parsing, chunking, embedding, SQLite store, retrieval, drafting, privacy, confidence, and export. |
| [`backend/cli.py`](backend/cli.py), [`backend/server.py`](backend/server.py) | CLI and FastAPI entry points wrapping `backend/core/`. |
| [`web/`](web/) | React + TypeScript + Vite human-in-the-loop review interface. |
| [`data/`](data/) | Historical corpus (`corpus.json`), 50 benchmark queries (`eval_pairs.json`), and pinned raw sources. |
| [`storage/`](storage/) | Local runtime files (`docs/`, `approved/`, `projects/`, and disposable `index.db` — gitignored). |
| [`benchmarks/`](benchmarks/) | Embedding, fusion, and reranker experiments plus [`RESULTS.md`](benchmarks/RESULTS.md). |
| [`tests/evals/`](tests/evals/) | Pytest E2E, retrieval, draft quality, and calibration suites. |
| [`docs/`](docs/) | [`ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`LEARNING_GUIDE.md`](docs/LEARNING_GUIDE.md), and UI prototypes. |
| [`PROJECT_MAP.md`](PROJECT_MAP.md) | 1-page quick map of files, data flow, and current status. |
