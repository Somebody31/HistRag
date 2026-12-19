# HistRag — Project Map

Local-first workspace that drafts RFP/policy/compliance answers from historical documents with inline `[S#]` citations, an honest confidence score, and human review before export.

## File & Folder Map

| Path | Purpose |
| --- | --- |
| `pyproject.toml` / `.python-version` | Root Python 3.12 + `uv` project (`torch` CUDA, `transformers`, `openai`, `fastapi`, `pypdf`, `python-docx`). |
| `.gitignore` | Ignores `.env`, `storage/`, `.venv/`, `__pycache__/`, `node_modules/`, `web/dist/`, benchmark caches. |
| `backend/config.py` | Single settings file loading `.env` (`Qwen3-Embedding-0.6B` CUDA `fp32`, `dense`, `deepseek-flash`, confidence weights/caps). |
| `backend/cli.py` | Thin CLI entrypoint: `ingest` (rebuild `storage/index.db`) and `draft` (retrieve, draft, score, export). |
| `backend/server.py` | Thin FastAPI wrapper serving `/api/*` (matching `web/src/api.ts`) and built SPA `web/dist/`. |
| `backend/core/types.py` | Pydantic models + 4 swap-friendly `Protocol` contracts (`Embedder`, `Store`, `Retriever`, `Generator`). |
| `backend/core/store.py` | Built-in `sqlite3` store for disposable `storage/index.db` (`documents`, `sections` + `float32` BLOBs). |
| `backend/core/bm25.py` | Pure-Python Okapi BM25 lexical search (kept off by default; activates only if `fusion != "dense"`). |
| `backend/core/parse.py` | Extracts text from `.md`, `.txt`, `.pdf` (`pypdf`), and `.docx` (`python-docx`, preserving headings). |
| `backend/core/chunk.py` | Section-level chunking (`doc_title \| section_title\n\ncontent`), metadata cleanup, `corpus.json` loader. |
| `backend/core/embed.py` | `Qwen/Qwen3-Embedding-0.6B` (`left` pad + `last_token` pool, L2 norm, `fp32`, CUDA w/ CPU fallback). |
| `backend/core/retrieve.py` | Dense cosine retriever with optional `minmax`/`dbsf`/`rrf` fusion; always keeps `raw_cosine`. |
| `backend/core/generate.py` | DeepSeek (`openai` SDK) grounded drafter (`[S#]` + `[TBD]`) and separate claim-verification judge. |
| `backend/core/confidence.py` | Honest `0.30*R + 0.30*G + 0.40*V` scorer (raw cosine `R`, deterministic `G`, judge `V`) + safety caps. |
| `backend/core/export.py` | Exports assembled drafts to `.md` or `.docx` with optional Sources Appendix. |
| `backend/evals/` | Automated evals (`metrics.py`, `judges.py`, `run_eval.py`) + `reports/latest.{json,md}`. |
| `data/` | Phase 1 public dataset: 301 sections / 83 docs (`corpus.json`) + 50 held-out queries (`eval_pairs.json`). |
| `docs/` | `ARCHITECTURE.md` (design spec), `EVAL_PLAN.md` (eval suites), `LEARNING_GUIDE.md` (plain-English guide). |
| `benchmarks/` | Phase 1 embedding/reranker benchmarks and `RESULTS.md` (locked `Qwen3-0.6B` dense-only decision). |
| `storage/` *(gitignored)* | `docs/`, `approved/`, `projects/` (source-of-truth) + disposable `index.db` (rebuilt via `ingest`). |
| `web/` | Thin Vite + React + TypeScript HITL review UI (`api.ts`, `types.ts`, 3 views, zero RAG logic). |

## Data Flow

1. **Ingest:** `data/corpus.json` + `storage/docs/` + `storage/approved/` → `parse.py` → `chunk.py` → `embed.py` (`Qwen3-0.6B` CUDA `fp32`) → `storage/index.db`.
2. **Draft & Score:** Question → `retrieve.py` (raw cosine top-`K` `[S1..SK]`) → `generate.py` (DeepSeek draft + separate claim verification) → `confidence.py` (`R`, `G`, `V`, hard caps) → CLI / Export (`.md`/`.docx`).
3. **Reuse loop (Slice 3):** Approved sections write to `storage/approved/*.md` and re-index as `source='approved_draft'`.

## Status

- **Done (Phase 1):** Real corpus (301 sections), 50 eval pairs, embedding/reranker benchmarks, architecture v2.
- **Done (Slice 1 — Checkpoint 1):** Root `pyproject.toml`, `backend/config.py`, `backend/core/*` (10 UI-free files), `backend/cli.py`.
- **Done (Slice 2 — Checkpoint 2):** `backend/evals/*` verified (`R@5=0.733`, `Hit@5=0.980`, `MRR=0.874`, `NDCG@5=0.727`, `42.1 ms/q`, 5/5 unanswerable caught, Suite D 5/5 PASS).
- **Done (Slice 3 — verifying):** `backend/server.py` FastAPI wrapper wired to built `web/dist/` on one port (`:8000`).

## Quick Commands

- Rebuild index: `uv run python -m backend.cli ingest`
- Draft via CLI: `uv run python -m backend.cli draft "<question>" --out draft.md`
- Run evals: `uv run python -m backend.evals.run_eval --retrieval` (or `--quick`)
- Run web app: `npm --prefix web run build && uv run uvicorn backend.server:app --port 8000`
