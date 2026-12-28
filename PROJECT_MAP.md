# HistRag

Local workspace for drafting answers from historical documents. Each draft includes source citations and a confidence score for human review.

## File and folder map

| Path | Purpose |
| --- | --- |
| `pyproject.toml`, `uv.lock`, `.python-version` | Python 3.12 project, pinned dependencies and pytest settings. |
| `backend/config.py` | Paths, embedding model, retrieval settings and provider selection from the local `.env`. |
| `backend/cli.py`, `backend/server.py` | Command line and FastAPI entry points. The server also serves the built web app. |
| `backend/core/` | Parsing, chunking, embedding, SQLite storage, retrieval, drafting, privacy, confidence and export. |
| `web/` | React and TypeScript review interface built with Vite. |
| `storage/` | Local documents, approved drafts and projects. Only the search index is disposable. |
| `scripts/` | Download pinned sources and build the historical benchmark questions. |
| `data/` | Raw sources, 301 sections from 83 documents and 50 historical benchmark questions. |
| `benchmarks/` | Model experiments, `RESULTS.md` and machine-readable outputs in `results/`. |
| `tests/evals/` | pytest suite, 42 evaluation cases, fixtures and locally generated reports. |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [learning guide](docs/LEARNING_GUIDE.md) and [design prototypes](docs/prototypes/index.html). |

## Data flow

1. Ingest the corpus, uploads and approved drafts. Qwen3 embeds sections for search in `storage/index.db`.
2. Retrieve matching sections, draft with DeepSeek, verify claims and score confidence.
3. Review citations, edit and export Markdown or Word. Approved drafts can be indexed for reuse.

## Status and commands

The CLI, web review workflow and evaluation suite are implemented. Dense retrieval is the default. Confidence calibration remains open. Historical benchmark questions are separate from the production evaluation cases.

- Rebuild the index with `uv run python -m backend.cli ingest`.
- Build and serve with `npm --prefix web run build && uv run uvicorn backend.server:app --port 8000`.
- Run free checks with `uv run pytest -m "e2e or retrieval"`. The [full suite](tests/evals/README.md) uses paid model calls.
