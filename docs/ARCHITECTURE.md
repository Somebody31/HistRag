# HistRag Architecture

> **Status:** Final v2 — user locked in **`Qwen/Qwen3-Embedding-0.6B`** (dense-only, zero reranker) with a **Python backend (`uv` + `FastAPI` + PyTorch CUDA `fp32`)** and a **TypeScript React (`Vite` + `React`) thin HITL frontend**. Ready for Phase 2 Slice 1 implementation.

HistRag is a small, beginner-friendly web app that generates new documents (RFP/RFI responses, proposals, security questionnaires, manuals, compliance reports) by reusing **historical similar documents** with inline citations, an honest confidence score, and a human review workflow.

---

## 1. Plain-English Glossary

| Term | Meaning |
| --- | --- |
| **RAG (Retrieval-Augmented Generation)** | Instead of asking an AI model to write from memory, the app first *searches* your past documents for relevant sections and pastes them into the AI prompt as reference material. |
| **Chunking** | Splitting a long document into smaller pieces (here, one section per piece) so search finds the exact relevant answer instead of an entire 40-page file. |
| **Embedding** | A list of numbers (a *vector*) that represents the *meaning* of a piece of text. Texts with similar meanings have vectors that point in similar directions. |
| **Cosine Similarity** | A score from `0` to `1` measuring how closely two embedding vectors match in meaning (higher = more similar). |
| **BM25 (Keyword Search)** | Classic keyword search matching exact words, acronyms, and numbers (like `SOC 2`, `AES-256`, `TLS 1.3`). Kept as an optional off-by-default fallback/fusion hook in `backend/config.py`. |
| **Fusion (`dense`, `minmax`, `dbsf`, `rrf`)** | Ways to combine meaning search (embeddings) with keyword search (BM25). Our benchmarks showed `Qwen3-Embedding-0.6B` performs **best with `dense` alone** — no BM25 needed. |
| **Reranker** | An optional second-stage model that re-sorts the top candidates. Tested thoroughly across 4 rerankers — skipped by default (see Section 5.2). |
| **Protocol (Python Interface)** | A tiny contract describing *what* methods a component must have (like `embed(texts)`), so you can swap implementations without rewriting callers. |
| **Inline Citation** | A tag like `[S1]` inside a generated sentence pointing back to the exact historical section the claim came from. |
| **HITL (Human-in-the-Loop)** | A review UI where a person approves, edits, or regenerates every section before exporting — the AI drafts, the human signs off. |

---

## 2. Design Principles & Anti-Rewrite Safeguards

To make sure you **never have to throw this project away and start over**:

1. **Strict boundary separation (`backend/core/`):** All core RAG logic (parsing, chunking, embedding, retrieval, generation, confidence scoring, export) lives in `backend/core/` and knows **nothing** about FastAPI, HTTP, or React. The CLI, eval suite, and FastAPI server all call the exact same `backend/core/` functions.
2. **One config & 4 tiny swap-friendly `Protocol` interfaces:** All model names, paths, fusion mode, BM25 weight, reranker toggle, and confidence weights live in one file (`backend/config.py`). Tiny Python `Protocol` interfaces in `backend/core/types.py` (`Embedder`, `Store`, `Retriever`, `Generator`) mean swapping an embedding model, LLM provider, chunker, or database is a **1-line config change or 1 small file swap** — never a rewrite.
3. **Rebuildable index from source-of-truth files:** Your raw documents and approved reusable sections stay clean on disk (`storage/docs/` and `storage/approved/`). Your human edits live in readable JSON files (`storage/projects/`). The search index (`storage/index.db` — sections + vectors) is a **disposable build artifact**: you can delete it anytime and regenerate it cleanly in one command (`uv run python -m backend.cli ingest`) without losing a single document or human edit.
4. **Incremental vertical slices with git checkpoints:** Build in 3 small working milestones (Section 10), committing to `git` and updating the 1-page `PROJECT_MAP.md` after each milestone so you always have a working app to fall back to.
5. **No premature complexity:** Zero Docker, zero Postgres/Qdrant/Pinecone daemons, minimal dependencies, strict Pydantic/type annotations at every boundary, and honest calculated confidence scores (no hardcoded values).
6. **One server in production:** FastAPI (`uvicorn`) serves both `/api/*` and the built React static frontend (`web/dist/`) from one port (`http://localhost:8000`).

---

## 3. Verified Tech Stack

All versions below were verified directly on this machine (`Python 3.14.10`, `uv 0.14.0`, `Node v26.15.0`, PyPI JSON API, and `npm`).

| Layer | Choice | Verified Version | Why |
| --- | --- | --- | --- |
| Backend Runtime | Python + `uv` | `Python 3.14.10` / `uv 0.14.0` | Clean virtualenv (`backend/.venv`) with native GPU CUDA acceleration for `Qwen3-Embedding-0.6B`. |
| Embeddings (Local GPU) | `torch` + `transformers` (`Qwen/Qwen3-Embedding-0.6B`) | `torch 2.16.0+cu132`, `transformers 5.27.1` | Official Apache-2.0 weights on GTX 1660 SUPER in **`fp32`** *(TU116/cu132 quirk: `fp32` is **7.1× faster** than `fp16` on this GPU!)*. ~`2.5 GB` VRAM, ~`35s` ingest, ~`42 ms/query`. |
| Reranker | **Disabled by default** (`reranker_enabled = False`) | — | Benchmarked 4 rerankers + GPT-6.3-Astra forensic audit (`#49`, `#55`): pure reranking hurt every retriever; `RRF 2:1` gained only `+0.004–0.005` (noise) at `+5.9–6.5 s/q`. Hook kept in config only. |
| Database | Built-in `sqlite3` | `SQLite 3.55.0` | Disposable index file `storage/index.db` holding `documents`, `sections`, and raw `float32` embedding BLOBs (~`1.2 MB` for `301 × 1024d`). |
| Numerical Ops | `numpy` | `2.5.5` | Fast vectorized cosine similarity over `float32` matrix (sub-millisecond for thousands of sections). |
| LLM Backend | DeepSeek API via `openai` Python SDK | `openai 3.74.1` | Pointed at `base_url="https://api.deepseek.com"` with `DEEPSEEK_API_KEY` from `.env`. Verified live (`#7`): `['deepseek-flash', 'deepseek-v4-pro']`; default `deepseek-flash` (`deepseek-chat` maps to `deepseek-flash`). |
| File Parsing | `pypdf` + `python-docx` + stdlib | `pypdf 7.4.1`, `python-docx 1.2.0` | Extracts clean text from `.pdf`, `.docx`, `.md`, and `.txt`. |
| Export | Built-in Markdown + `python-docx` | `python-docx 1.2.0` | Exports approved drafts as `.md` or `.docx` (headings, paragraphs, citations appendix). |
| Validation & Config | `pydantic` + `python-dotenv` | `2.14.4` / `1.2.4` | Validates API payloads, `.env` settings, and structured JSON responses from DeepSeek. |
| API Server | `fastapi` + `uvicorn` + `python-multipart` | `0.168.3` / `0.58.0` / `0.0.37` | Tiny, typed Python web API with automatic `/docs` and file upload support; serves built `web/dist/` on one port. |
| HITL Frontend | `vite` + `react` + `react-dom` (TypeScript) | `vite@8.4.4` / `react@19.3.1` | Thin, fast, beginner-friendly TypeScript SPA calling `/api/*` (zero RAG logic in browser). |

> **Security Note:** `.env` holds `DEEPSEEK_API_KEY`. It must stay in `.gitignore` and never be logged, committed, or sent to the browser. All DeepSeek calls happen on the Python server only.

> **Hardware Note (GTX 1660 SUPER, Turing TU116 / `sm_75`):** This GPU has **no Tensor Cores**. Under `torch 2.16.0+cu132`, `fp16` hits a slow fallback (`0.56 TFLOPS` vs `1.36 TFLOPS` in `fp32`). Therefore `backend/config.py` explicitly defaults to `torch_dtype = "float32"` (~`2.5 GB` VRAM, comfortably inside 6 GiB VRAM).

---

## 4. High-Level Data Flow

```mermaid
flowchart LR
  subgraph Ingest["1. Historical Library Ingestion (Rebuildable)"]
    U1["Source-of-Truth Files\nstorage/docs/ & storage/approved/"] --> P["core/parse.py\nExtract raw text"]
    P --> C["core/chunk.py\nSection-level splitting"]
    C --> E["core/embed.py\nQwen3-Embedding-0.6B (CUDA fp32)"]
    E --> DB[("storage/index.db\nDISPOSABLE SQLite + float32 BLOBs")]
  end

  subgraph Generate["2. Match, Draft & Score (backend/core/)"]
    Q["New Target Doc\nor RFP Questions"] --> R["core/retrieve.py\nDense cosine (configurable fusion)"]
    DB --> R
    R --> G["core/generate.py\nDeepSeek draft + [S#] citations"]
    G --> V["core/confidence.py\nRetrieval + Grounding + Claim Check"]
  end

  subgraph HITL["3. Thin Interfaces (CLI / Eval / React UI)"]
    V --> UI["React Review UI (or CLI / Eval)\nSources + Draft + Score Breakdown"]
    UI -->|"Approve / Edit / Regenerate"| UI
    UI --> EX["core/export.py\nMarkdown / DOCX"]
    UI -.->|"Write .md to storage/approved/\n+ re-index"| U1
  end
```

### 4.1 Swappable Core Interfaces (`backend/core/types.py`)

Every piece that might change later hides behind a tiny Python `Protocol` configured in `backend/config.py`:

```python
class Embedder(Protocol):
    def embed_documents(self, texts: list[str]) -> np.ndarray: ...  # shape (n, dim), L2-normalized float32
    def embed_query(self, text: str) -> np.ndarray: ...             # shape (dim,), L2-normalized float32

class Store(Protocol):
    def upsert_document(self, doc: HistoricalDoc, sections: list[SectionRecord]) -> None: ...
    def delete_document(self, doc_id: str) -> None: ...
    def list_documents(self) -> list[HistoricalDocSummary]: ...
    def get_all_sections_with_vectors(self) -> list[SectionVectorRow]: ...
    def clear(self) -> None: ...  # Used by `ingest` for clean full rebuilds

class Retriever(Protocol):
    def search(self, query: str, section_title: str = "", top_k: int = 5) -> list[RetrievalHit]: ...

class Generator(Protocol):
    def draft(self, req: DraftInput) -> DraftOutput: ...
    def verify_claims(self, draft: str, sources: list[RetrievalHit]) -> list[ClaimVerification]: ...
```

> **Why this prevents rewrites:** Want to upgrade from `Qwen3-Embedding-0.6B` to `Octen-Embedding-4B` later? Change `embedding_model` in `backend/config.py` and re-run `ingest`. Want to swap DeepSeek for OpenAI or Claude? Swap the `Generator` implementation. Want to try hybrid BM25 (`minmax`/`dbsf`/`rrf`)? Flip `fusion` and `bm25_weight` in `backend/config.py`. The React UI, FastAPI routes, CLI, evals, and confidence scorer stay untouched.

---

## 5. Core Pipeline Design

### 5.1 Historical Document Ingestion (`core/parse.py` -> `core/chunk.py` -> `core/store.py`)

1. **Parse:** Accept `.md`, `.txt`, `.pdf` (`pypdf`), and `.docx` (`python-docx`).
2. **Section-level chunking (benchmarked winner `#13`):** Split primarily by headings (`#`, numbered sections like `2.1 Security`, or uppercase heading lines) so each chunk is one coherent, citable section with its `section_title`.
   - Format indexed text identically to the benchmark: `f"{doc_title} | {section_title}\n\n{content}"` (**no** doc prefix for `Qwen3-Embedding-0.6B`).
   - In the real corpus (`data/corpus.json`), median section length is **99 words** (mean **191.7**, p95 **700**). Section-level chunking outperformed fixed overlapping chunks and yields far cleaner citations (301 sections vs 525–834 fragments).
   - Skip pure metadata sections (`Revision History`, `Document Control`, stubs `< 80 chars`).
3. **Metadata attached to each section:**
   - `id`, `doc_id`, `doc_title`, `doc_type` (e.g., `security_policy`, `security_procedure`, `compliance_narrative`, `rfp`, `proposal`, `manual`, `other`)
   - `section_title`, `content`
   - `source` (`imported` or `approved_draft` for reused outputs)
   - `metadata` (JSON: repo/path, license, domain, optional `soc2Controls`, tags, char/word counts)
   - `created_at`
4. **Embed & store:**
   - Encode with `Qwen/Qwen3-Embedding-0.6B` (`last_token` pooling, L2-normalized `float32`, `1024` dims, `max_seq_len=1024` on CUDA `fp32`).
   - Store vectors as raw `float32` BLOBs in `storage/index.db` (`301 × 1024 × 4 bytes ≈ 1.2 MB`).

### 5.2 Similarity Matching / Retrieval (`core/retrieve.py`)

**Default config (`backend/config.py`):**
```python
embedding_model: str = "Qwen/Qwen3-Embedding-0.6B"
embedding_device: str = "cuda"          # Falls back to "cpu" if CUDA unavailable
embedding_dtype: str = "float32"        # 7.1× faster than fp16 on GTX 1660 SUPER (sm_75)
embedding_max_length: int = 1024
query_instruction: str = (
    "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:"
)
fusion: Literal["dense", "minmax", "dbsf", "rrf"] = "dense"
bm25_weight: float = 0.0                # Optional lexical blend (default off)
reranker_enabled: bool = False          # Hook kept off by default
top_k: int = 5
```

**Why `dense` only + zero reranker?** Verified across 33 embedding runs + 4 reranker runs + GPT-6.3-Astra forensic audit (`#40`, `#41`, `#46`, `#49`, `#54`, `#55`):
- **`Qwen3-Embedding-0.6B` (`Q8_0` GGUF baseline, 301 sections / 50 queries):** **`Recall@5 = 73.3%`, `Recall@3 = 62.8%`, `Recall@1 = 30.3%` (max `36.3%`), `Hit@1 = 82.0%`, `Hit@5 = 98.0%`, `MRR@5 = 0.884`, `NDCG@5 = 0.730`**. *(Official PyTorch CUDA `fp32` score will be logged and confirmed on the very first Slice 1 `eval` run.)*
- Adding BM25 actually **hurt** `Qwen3-Embedding-0.6B` (`0.730 → 0.723` at `0.8/0.2` and `0.712` at `0.7/0.3`). Keeping `core/bm25.py` + `fusion` selectable in config preserves flexibility with zero active overhead.
- Pure overwrite reranking **hurt every tested retriever** (`Qwen3-Reranker-0.6B`: `-0.032` at 512 tok / `-0.065` at 1536 tok; `bge-reranker-v2-m3`: `-0.097`; `jina-reranker-v3.5`: `-0.019`). Even `RRF 2:1 dense` recovered only `+0.004–0.005` NDCG@5 (within 50-query noise) at **`+5.9–6.5 s/query` (~100× slower)**.

### 5.3 Grounded Draft Generation (`core/generate.py`)

Using the `openai` Python SDK pointed at `https://api.deepseek.com` with `model="deepseek-flash"` (configurable in `backend/config.py`; `deepseek-chat` is a live alias that maps to `deepseek-flash`):
- Pass the incoming requirement/question + the top `K` retrieved historical sections labeled `[S1]`, `[S2]`, ..., `[SK]`.
- Prompt rules:
  1. Write a clear, tailored draft addressing the target question **using only facts from `[S1]..[SK]`**.
  2. Attach inline citations (`[S1]`, `[S2]`) to every factual sentence.
  3. **Do not invent** numbers, SLAs, certifications, dates, or customer names. If a detail is missing from history, write `[TBD: specify <missing detail>]` explicitly.
  4. Return structured JSON (Pydantic-validated): `{ draft, used_section_ids, missing_details }`.
- When the user clicks **Regenerate** in the UI, accept an optional `guidance` note and optionally a toggled subset of historical sources.

### 5.4 Honest, Explainable Confidence Scoring (`core/confidence.py`)

Every generated section gets a **0–100% confidence score** built from three transparent, verifiable signals — **never hardcoded or self-reported by the writer LLM**:

| Component | Weight* | How It Is Measured | What Failure It Catches |
| --- | --- | --- | --- |
| **1. Retrieval Strength (`R`)** | `0.30` | **Raw (unnormalized)** `Qwen3-Embedding-0.6B` cosine similarity of the top cited historical sections (rescaled with fixed calibration bounds tuned in `EVAL_PLAN.md` Suite C — *never* min-max normalized, so unrelated/unanswerable queries stay honestly low). | Weak or irrelevant historical matches ("garbage in"). |
| **2. Grounding & Citation Coverage (`G`)** | `0.30` | Deterministic Python checks (no LLM): (a) fraction of factual sentences with a valid `[S#]` citation pointing to a real retrieved section, (b) share of key terms and **all numbers/percentages/standards** (e.g. `99.9%`, `AES-256`, `SOC 2`) appearing verbatim in cited source text. | Uncited claims, hallucinated citation IDs, invented numbers/SLAs. |
| **3. Claim Verification (`V`)** | `0.40` | A *separate* short DeepSeek call (`deepseek-flash`, JSON mode) extracts factual claims from the draft and grades each against its cited `[S#]` text: `supported = 1.0`, `partial = 0.5`, `unsupported = 0.0`, returning exact `evidence` quotes. | Subtle exaggerations, swapped facts, or answers that distort the historical source. |

*\*Starting weights — tuned and validated against real eval data using `docs/EVAL_PLAN.md`.*

```python
score = 0.30 * R + 0.30 * G + 0.40 * V

# Hard safety caps so one critical flaw cannot be hidden by a high average:
if valid_citations_count == 0:
    score = min(score, 0.35)
if has_unsupported_number_or_date:
    score = min(score, 0.45)
if has_explicit_missing_tbd:
    score = min(score, 0.70)
```

**UI Badges (initial thresholds — calibrated via `EVAL_PLAN.md`):**
- **High (`>= 0.80`):** Strong historical match, all claims verified, no `[TBD]` gaps. Ready for quick human skim + Approve.
- **Medium (`0.55–0.79`):** Partial match or minor `[TBD]` gaps. Inspect highlighted claims.
- **Low (`< 0.55`):** Weak source match, unsupported claim, or missing history. Flagged **Needs Review**.

---

## 6. Storage Layout (Source-of-Truth vs. Disposable Index)

Keeping human data separate from the search index means **rebuilding the index never deletes your work**:

- **Source-of-truth files (keep in backups):**
  - `storage/docs/` — original uploaded historical `.md`, `.txt`, `.pdf`, `.docx` files (plus `data/corpus.json` when seeded).
  - `storage/approved/` — approved draft sections saved back for reuse as clean `.md` files with frontmatter metadata.
  - `storage/projects/<project_id>.json` — active draft projects, human edits, statuses (`pending` / `approved` / `edited`), and saved confidence breakdowns.
- **Disposable build artifact (safe to delete anytime, gitignored):**
  - `storage/index.db` — SQLite index rebuilt cleanly from scratch by running **`uv run python -m backend.cli ingest`** (~`35s` for 301 sections on GTX 1660 SUPER).

### `storage/index.db` Schema (2 tables)

```sql
CREATE TABLE documents (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  doc_type   TEXT NOT NULL,              -- 'security_policy' | 'security_procedure' | 'compliance_narrative' | 'rfp' | 'proposal' | 'manual' | 'other'
  source     TEXT NOT NULL,              -- 'imported' | 'approved_draft'
  filename   TEXT,
  metadata   TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL
);

CREATE TABLE sections (
  id            TEXT PRIMARY KEY,
  doc_id        TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  section_title TEXT NOT NULL,
  content       TEXT NOT NULL,
  position      INTEGER NOT NULL,
  embedding     BLOB,                    -- float32 (1024d Qwen3-Embedding-0.6B) raw bytes
  metadata      TEXT NOT NULL DEFAULT '{}' -- JSON
);
```

---

## 7. API Surface (`backend/server.py`)

| Method & Route | Purpose |
| --- | --- |
| `GET /api/health` | Status check, section count, active model, device (`cuda`/`cpu`), fusion mode. |
| `GET /api/library` | List historical documents & section counts. |
| `POST /api/library/ingest` | Upload `.md`/`.txt`/`.pdf`/`.docx` (or raw text) -> save to `storage/docs/`, parse, chunk, embed, index. |
| `DELETE /api/library/{doc_id}` | Remove a document and its indexed sections. |
| `POST /api/projects` | Create a new target project from uploaded file or pasted questions (auto-split into draft sections). |
| `GET /api/projects/{id}` | Load project JSON + all draft sections, retrieved sources, and confidence breakdowns. |
| `POST /api/projects/{id}/generate` | Generate drafts + confidence scores for one or all sections. |
| `POST /api/sections/{id}/regenerate` | Re-run retrieval/generation with optional user `guidance` note and selected source IDs. |
| `PATCH /api/sections/{id}` | Edit draft text, set status (`approved` / `edited`). |
| `POST /api/sections/{id}/save-to-library` | Write approved section as `.md` in `storage/approved/` and index it (`source='approved_draft'`) for immediate reuse! |
| `GET /api/projects/{id}/export?format=md\|docx` | Download the assembled final document (with optional citations appendix). |

---

## 8. Human-in-the-Loop (HITL) Web UI (`web/`)

A calm, split-pane TypeScript React SPA built with Vite (zero RAG logic in the browser):

1. **Library Tab:** Upload historical docs (drag-and-drop or paste), see document list, type tags, and section counts, or delete outdated docs.
2. **New Draft / Paste Questions:** Paste RFP questions or upload a target template to automatically create a list of sections to fill.
3. **Review Workspace (core screen):**
   - **Left sidebar:** Section list with status icon (`Pending`, `Approved`, `Edited`) and color-coded confidence pill (`High`, `Medium`, `Low`).
   - **Center editor:** Generated draft with clickable `[S#]` citation chips, live edit box, and action bar: **Approve**, **Save Edit**, **Regenerate** (with optional instruction box), and **Save to Library** (re-indexes approved text for future drafts!).
   - **Right panel:**
     - **Confidence Breakdown:** Overall % + bars for Retrieval (`R`), Grounding (`G`), and Claim Verification (`V`), plus flagged unsupported numbers or `[TBD]` gaps.
     - **Historical Sources:** Ranked retrieved sections with similarity scores, toggle checkboxes (include/exclude on next Regenerate), and highlighted matching passages.
4. **Export Button:** One click to download clean `.md` or `.docx`.

---

## 9. Proposed Folder Structure (~18 Small Files)

Compact, strictly separated, ready to become `PROJECT_MAP.md` at Slice 1:

```text
HistRag/
├── .env                          # DEEPSEEK_API_KEY (gitignored)
├── PROJECT_MAP.md                # 1-page live map (created at Slice 1)
├── data/                         # Real public benchmark/demo corpus (Phase 1)
├── benchmarks/                   # Phase 1 model & reranker benchmarks
├── docs/
│   ├── ARCHITECTURE.md           # This file
│   ├── EVAL_PLAN.md              # Automated evaluation & calibration plan
│   └── LEARNING_GUIDE.md         # Zero-jargon beginner guide
├── storage/                      # Local data (gitignored)
│   ├── docs/                     # Source-of-truth uploaded historical files
│   ├── approved/                 # Source-of-truth approved sections (.md)
│   ├── projects/                 # Human draft/edit state (<id>.json)
│   └── index.db                  # DISPOSABLE SQLite + vectors (rebuilt via ingest)
├── backend/                      # Python backend (uv, ~14 small files)
│   ├── pyproject.toml            # Python deps managed by `uv`
│   ├── config.py                 # Single settings file (model, dtype, fusion, weights)
│   ├── cli.py                    # Slice 1 CLI: `ingest` and `draft`
│   ├── server.py                 # Slice 3 thin FastAPI wrapper + serves web/dist
│   ├── core/                     # 100% UI/HTTP-free RAG logic (10 files)
│   │   ├── types.py              # Protocols: Embedder, Store, Retriever, Generator
│   │   ├── store.py              # sqlite3 implementation of Store
│   │   ├── bm25.py               # Optional pure-Python Okapi BM25 (default off)
│   │   ├── parse.py              # MD / TXT / PDF (pypdf) / DOCX (python-docx)
│   │   ├── chunk.py              # Section-level chunking + metadata cleanup
│   │   ├── embed.py              # Qwen3-Embedding-0.6B CUDA fp32 Embedder
│   │   ├── retrieve.py           # Dense cosine + configurable fusion hook
│   │   ├── generate.py           # DeepSeek Generator with [S#] citations
│   │   ├── confidence.py         # R (raw cosine) + G + V scoring & hard caps
│   │   └── export.py             # Markdown + DOCX export builder
│   └── evals/                    # Slice 2 automated eval runner (3 files)
│       ├── metrics.py            # Recall@K, Hit@K, MRR, NDCG, ECE, Spearman
│       ├── judges.py             # Deterministic checks + DeepSeek LLM-as-judge
│       └── run_eval.py           # Automated eval CLI -> console + JSON/MD report
└── web/                          # Slice 3 thin Vite + React + TS HITL UI (6 files)
    ├── package.json              # Scripts: dev, build
    ├── index.html
    ├── vite.config.ts            # Proxies /api to FastAPI (:8000) during dev
    ├── main.tsx                  # React entry point
    ├── api.ts                    # Typed fetch helpers for /api/*
    ├── App.tsx                   # Library, New Draft, Review Workspace, Export
    └── styles.css                # Clean, readable layout & confidence badges
```

*(100% of RAG logic lives in 10 small files inside `backend/core/`. `cli.py`, `server.py`, and `evals/` are thin callers; `web/` has zero RAG logic.)*

---

## 10. Incremental Build Plan (3 Vertical Slices + Git Checkpoints)

Build one small working slice at a time. Commit to `git` and update `PROJECT_MAP.md` after each slice passes so you always have a verified checkpoint and never lose progress:

| Slice | Goal | Commands to Verify | Checkpoint |
| --- | --- | --- | --- |
| **Slice 1 — Core CLI Pipeline** | Build `backend/pyproject.toml`, `backend/config.py`, `backend/core/*`, and `backend/cli.py`. Ingest `data/corpus.json` into `storage/index.db`, retrieve similar sections, generate 1 grounded draft with `[S#]` citations + confidence breakdown, and export `.md`/`.docx`. | `uv run python -m backend.cli ingest` and `uv run python -m backend.cli draft "<question>"` | `git commit` + create 1-page `PROJECT_MAP.md` |
| **Slice 2 — Evals & Smoke Tests** | Build `backend/evals/*` calling the exact same `backend/core/` functions. Run retrieval metrics (confirming official PyTorch CUDA `fp32` `Qwen3-0.6B`), generation faithfulness/citation judges, confidence calibration, and the full ingest -> reuse -> export smoke test. | `uv run python -m backend.evals.run_eval --retrieval` and `--quick` | `git commit` + update `PROJECT_MAP.md` |
| **Slice 3 — Thin HITL Web UI** | Build `backend/server.py` (FastAPI wrapper around `backend/core/`) and `web/*` (Library, New Draft, Review Workspace with Approve / Edit / Regenerate / Save to Library, Export). | `npm --prefix web run build && uv run uvicorn backend.server:app --port 8000` | `git commit` + update `PROJECT_MAP.md` |

---

## 11. Non-Goals (Kept Out Intentionally)

- No Docker, Kubernetes, microservices, or external vector database servers.
- No active reranker by default (all 4 tested rerankers degraded pure ranking or added `~6s/q` for noise-range gains).
- No multi-user auth/RBAC/billing (single-user local tool first).
- No autonomous auto-sending — human review is always required before export.
- No hardcoded/mock confidence scores or fabricated placeholder datasets.
- No fine-tuning custom LLMs (RAG + prompt + continuous library reuse solves this cleanly).

---

## 12. Phase 1 Decisions (Finalized)

| Decision | Locked Choice & Evidence |
| --- | --- |
| Historical corpus & held-out eval dataset | **Done (`#8`, verified `#9`):** 301 sections / 83 real docs in `data/corpus.json` + 50 held-out eval pairs in `data/eval_pairs.json` (0 leakage) |
| Default embedding model | **Locked (`#58`):** `Qwen/Qwen3-Embedding-0.6B` (Apache-2.0, `1024d`, dense-only, PyTorch CUDA `fp32` on GTX 1660 SUPER, ~`2.5 GB` VRAM, ~`35s` ingest, ~`42 ms/query`) |
| Backend / Frontend stack | **Locked (`#58`):** Python backend (`uv` + `FastAPI` + `sqlite3` + `openai` SDK) + thin TypeScript React (`Vite` + `React`) HITL UI |
| Fusion / BM25 | **Locked (`#58`):** Default `"dense"` (`bm25_weight = 0.0`); configurable `fusion: "dense" \| "minmax" \| "dbsf" \| "rrf"` in `backend/config.py` |
| Reranker | **Disabled by default (`#49`, `#55`, `#58`):** `reranker_enabled = False` hook kept in config only |
| Chunking strategy | **Locked (`#13`):** Section-level (`doc_title \| section_title\n\ncontent`) |
| DeepSeek model names verified live | **Verified (`#7`):** `['deepseek-flash', 'deepseek-v4-pro']` (`deepseek-chat` maps to `deepseek-flash`, `150 ms`) |
| Confidence calibration | Starting formula `0.30*R + 0.30*G + 0.40*V` with raw cosine for `R` + hard caps; calibrated in Slice 2 (`docs/EVAL_PLAN.md`) |
