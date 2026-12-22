# HistRag: A Complete Beginner's Guide (From Zero to Working App)

If you have never built a RAG app before, **you are in the right place.** This guide starts with **the exact problem we are solving**, and then explains **everything we built, tested, hardened, and measured** in plain everyday English, with **zero assumed background**.

---

## 1. The Problem Statement (Why HistRag Exists)

Companies repeatedly have to write long, high-stakes documents — **RFPs / RFIs** (*Requests for Proposal / Information*), vendor security questionnaires, compliance policies, and proposals. Almost every answer already exists *somewhere* inside dozens of old PDFs, Word docs, and past approved responses.

That creates two bad options today:
1. **Do it manually:** Teams spend hours hunting through folders, copy-pasting old paragraphs, and fixing mismatched details.
2. **Paste it into a generic AI chatbot:** Fast, but dangerous for real business and compliance work because generic chatbots fail in **4 specific ways**:
   - **Hallucinations:** They invent numbers, SLAs (`99.9%` vs `99.99%`), response windows (`2 hours` vs `72 hours`), or certifications (`SOC 2`, `ISO 27001`) when a detail is missing.
   - **Zero traceability:** You cannot see *which* historical document backed a claim, so reviewing the draft takes almost as long as writing it yourself.
   - **Client confidentiality leaks:** Reusing past RFPs risks accidentally pasting **Client A's** name or custom terms into **Client B's** proposal.
   - **False confidence:** A chatbot sounds 100% sure of itself even when your past documents don't actually cover the question.

### The Goal of HistRag
Build a **local-first, Human-in-the-Loop workspace** that drafts new answers strictly from your own historical documents — with **inline `[S#]` citations**, explicit **`[TBD]` flags** whenever facts are missing, **automatic prior-client redaction**, an **honest confidence score** backed by hard safety caps, and a **review-and-reuse loop** where approved answers make your library smarter over time.

Think of the whole system like an **open-book exam**:

> Instead of asking an AI to memorize your company's past documents and guess answers from memory, we hire a **fast librarian** to flip through your old documents, pull out the 5 most relevant pages, and hand them to a **writer AI** who drafts the new answer *only* from those pages — citing exactly where each fact came from. A **fact-checker** grades every claim, **safety guardrails** block leaks or fake numbers, and **you** review and approve it in a clean web workspace before exporting.

That entire idea has a fancy name: **RAG**. Let's unpack every piece we built.

---

## 2. The 12 Words You Actually Need to Know

| Term | Plain-English Meaning |
| --- | --- |
| **RAG** (*Retrieval-Augmented Generation*) | The "open-book exam" pattern: *search* your past documents first (**Retrieve**), then give those passages to an AI to write a grounded draft (**Generate**). |
| **Chunking** | Cutting a long document into bite-sized pieces so search can find the exact answer. In HistRag, **1 chunk = 1 section** (like *"Multi-Factor Authentication"*). |
| **Embedding** | Turning a piece of text into a list of numbers (a *meaning fingerprint*). Two texts that mean the same thing — even using different words like *"MFA"* vs *"two-step login"* — get similar number lists. |
| **Cosine Similarity** | A score showing how close two "meaning fingerprints" point in the same direction (higher = more alike in meaning). |
| **BM25 (Keyword Search)** | Classic Ctrl+F-style search on steroids. It looks for **exact matching words** (great for codes like `SOC 2` or `AES-256`, bad at synonyms). |
| **Hybrid Search** | Mixing meaning search (embeddings) + exact word search (BM25) together, hoping to get the best of both worlds. |
| **Reranker** | An optional second librarian who takes the top 20 results from the first librarian and carefully re-reads each pair to re-sort them. *(Spoiler: our tests proved we don't need one!)* |
| **Quantization (`Q4_K_M`, `Q8_0`, `fp32`)** | Compressing an AI model so it fits in your graphics card's memory — like saving a giant photo as a sharp JPEG instead of a raw file. `Q4` ≈ 4 bits per number (smallest); `Q8` ≈ 8 bits; `fp32` = full uncompressed 32-bit precision. |
| **Human-in-the-Loop (HITL)** | Keeping a human in the driver's seat. The AI drafts, cites, and flags gaps, while **you** edit, approve, reject, or save answers to the library. |
| **Faithfulness & Attribution** | **Faithfulness** checks whether the draft stuck strictly to the retrieved sources without making things up. **Attribution** checks that each `[S#]` tag points to the *specific* source that actually supports that sentence. |
| **Calibration & ECE** | **Calibration** asks: *"When the app says 85% confident, is it actually right ~85% of the time?"* **ECE** (*Expected Calibration Error*) measures how far off the confidence score is from real accuracy (`0.0` = perfect, lower = better). |
| **Independent Judge** | Using a *different* AI model (**Kimi K3.1 Pro**) to grade the writer AI (**DeepSeek**) during testing, so the writer never grades its own homework. |

---

## 3. Phase 1 — Real Practice Documents & Librarian Benchmarks (`data/`, `benchmarks/`)

### Gathering Real Documents (`data/`)
If you test a search engine on fake placeholder text you wrote yourself, it always looks artificially amazing. Instead, we downloaded **real, publicly available** security and compliance documents (the exact kind of repetitive, structured documents companies reuse for RFPs, audits, and policies):

- **The Study Notes (`data/corpus.json`):**
  - **83 real documents**, split cleanly into **301 sections** (~57,700 words total).
  - Pulled from two real open-source libraries: `JupiterOne/security-policy-templates` (184 sections) and `strongdm/comply` (117 sections, including SOC 2 control tags).
  - Cleaned of messy template tags like `{{companyShortName}}` and useless boilerplate like *"Revision History"*.
- **Zero Data Leakage:** Every test question we evaluated was checked to confirm **zero** overlapping documents, titles, or verbatim sentences with `corpus.json`. The librarian genuinely has to understand meaning to find the right pages.

### Testing Librarians Head-to-Head (`benchmarks/`)
Because every AI model claims to be "#1 on the leaderboard," we ran real benchmarks on **your PC (NVIDIA GTX 1660 SUPER with 6 GB VRAM, 12-core CPU, 15 GB RAM)** using the exact same 301 sections and 50 held-out questions:

- **Hit@1:** Did the librarian put a right section in slot **#1**?
- **Hit@5:** Was at least one right section anywhere in the **top 5**?
- **Recall@5:** Out of all helpful sections (~2.9 per question), what fraction made it into the top 5?
- **NDCG@5:** Best single overall score (`0` to `1`, higher = better), rewarding both finding *all* right sections and ranking them near the top.

| Model | Size on Disk | Speed / Question | Hit@1 | Hit@5 | Recall@5 | Overall (NDCG@5) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Octen-Embedding-4B (`Q4_K_M`, GPU)** | 2.38 GB | ~556 ms | 82.0% | **100.0%** | **79.8%** | **0.776** |
| **Qwen3-Embedding-4B (`Q4_K_M`, GPU)** | 2.38 GB | ~743 ms | **92.0%** | 98.0% | 75.2% | 0.762 |
| **Qwen3-Embedding-0.6B (`Q8_0`, GPU)** | 609.5 MB | **62.6 ms** | 82.0% | **98.0%** | 73.3% | 0.730 |
| `embeddinggemma-300m` (`q8` ONNX, CPU) | 315.6 MB | ~340 ms | 80.0% | 96.0% | 74.2% | 0.728 |
| `bge-small-en-v1.5` (`q8` + BM25, CPU) | **33.1 MB** | **18.1 ms** | 78.0% | 94.0% | 72.8% | 0.706 |
| `embeddinggemma-2` (`fp32`, CUDA GPU) | ~1.49 GB | ~43 ms | 70.0% | 96.0% | 65.3% | 0.629 |

### 4 Surprising Lessons Our Benchmarks Proved
1. **Modern GPU models crushed tiny CPU models — and `Qwen3-Embedding-0.6B` hit the sweet spot.** It is Apache-2.0 licensed, hits **98–100% Hit@5**, rebuilds the entire index in ~37 seconds (vs ~8 minutes for `4B`), and answers in **~30–63 ms** (faster than a blink).
2. **Newer isn't automatically better.** Even though `embeddinggemma-2` is newer, it scored **0.629** NDCG@5 — well behind `Octen-4B` (**0.776**) and `Qwen3-0.6B` (**0.730**). Always test on your own data.
3. **Keyword search (BM25) helped the tiny model, but *hurt* the big models.** BM25 boosted tiny 33 MB `bge-small` (`0.655 → 0.706`), yet dropped every strong model (`Qwen3-0.6B`: `0.730 → 0.712`). Strong embedding models already understand technical terms *and* meaning, so we keep BM25 off by default (available as a 1-line toggle in `backend/config.py`).
4. **Every reranker we tried *hurt* accuracy and added ~6 seconds.** We tested 4 rerankers (`ms-marco-MiniLM-L-6-v2`, `bge-reranker-v2-m3`, `Qwen3-Reranker-0.6B`, and `jina-reranker-v3.5`). None beat plain dense retrieval, so reranking stays **off**. *(Hardware bonus: your GTX 1660 SUPER lacks Tensor Cores, so PyTorch `fp32` actually ran **7.1× faster** than `fp16` on it!)*

### Live End-to-End Speed Benchmark (Dec 2026)
Once the full app was built, we timed 10 real questions end-to-end (`Qwen3-0.6B` CUDA `fp32` + DeepSeek draft + DeepSeek verify):

| Stage | Median Time | What It Means |
| --- | ---: | --- |
| **Local Retrieval** (`Qwen3-0.6B`, GPU) | **104 ms** | Virtually instant (after a one-time ~11s model load). |
| **Draft Generation** (DeepSeek API) | **5.84 s** | 73% of its tokens were hidden reasoning tokens. |
| **Claim Verification** (DeepSeek API) | **4.59 s** | Separate fact-checking pass (~14 claims/draft). |
| **Local Confidence Scoring** (Python) | **1.17 ms** | Instant deterministic checks + safety caps. |
| **Total per Question** | **~12.75 s** | ~9.5 s for RFP answers, ~19.5 s for longer policy sections. |

---

## 4. Slice 1 — The Core RAG Engine & CLI (`backend/core/`, `backend/cli.py`)

All search, drafting, privacy, scoring, and export logic lives in **11 small, UI-free Python files** under `backend/core/`, controlled by a single settings file (`backend/config.py`):

| File | What It Does |
| --- | --- |
| `backend/config.py` | Single place for all settings: embedding model (`Qwen3-0.6B`, CUDA `fp32`), LLM provider (auto-switches to **Fireworks AI** `deepseek-v4p1-flash-1214` when `FIREWORKS_API_KEY` is set, or direct DeepSeek API), confidence weights, and all hard safety caps. |
| `backend/core/parse.py` | Reads `.md`, `.txt`, `.pdf` (`pypdf`), and `.docx` (`python-docx`). Extracts **Word tables** (so requirements inside tables aren't silently dropped!) and strips repeated **PDF header/footer boilerplate** without deleting real effective dates or `30-day` / `90-day` retention lines. |
| `backend/core/chunk.py` | Splits documents into clean section-level chunks (`doc_title \| section_title\n\ncontent`), assigns stable section IDs so index rebuilds never scramble references, and loads `data/corpus.json`. |
| `backend/core/embed.py` | Runs `Qwen/Qwen3-Embedding-0.6B` locally on CUDA (`fp32`, `left` padding + `last_token` pooling, L2-normalized), automatically falling back to CPU if no GPU is available. |
| `backend/core/store.py` | Thread-safe `sqlite3` index (`storage/index.db`) storing document metadata, section text, and `float32` embedding vectors. Completely disposable — delete and rebuild anytime with `ingest`. |
| `backend/core/bm25.py` | Pure-Python Okapi BM25 keyword search (off by default; wakes up only if `fusion != "dense"`). |
| `backend/core/retrieve.py` | Dense cosine retriever returning top-`K` sections (`[S1]..[SK]`) while always preserving the **raw cosine similarity** for honest confidence scoring. |
| `backend/core/generate.py` | Two separate LLM calls via the OpenAI-compatible SDK: **(1) Grounded Drafter** (must cite `[S#]` after every fact and write `[TBD: ...]` for missing info) and **(2) Claim Verifier** (grades every sentence `supported`, `partial`, or `unsupported` with an exact source quote). |
| `backend/core/confidence.py` | Computes the honest confidence score `0.30*R + 0.30*G + 0.40*V` plus hard safety caps (explained below). |
| `backend/core/privacy.py` | Deterministic prior-client redaction shared across prompts, confidence scoring, saved answers, and exports. |
| `backend/core/export.py` | Exports assembled projects to clean Markdown (`.md`) or Word (`.docx`) with an optional **Sources Appendix** (excluding any sources you toggled off and redacting prior client names). |
| `backend/cli.py` | Command-line tool for `ingest` (rebuild `storage/index.db`) and `draft` (retrieve → draft → verify → score → export). |

### How One Question Flows Through the Brain
1. **Question arrives:** e.g. *"Does your organization require multi-factor authentication for remote access?"*
2. **Librarian searches (~30–104 ms):** `Qwen3-Embedding-0.6B` turns the question into a vector and retrieves the 5 closest sections `[S1]..[S5]` with their real cosine scores.
3. **Privacy scrubber runs:** Any prior client names found in historical RFPs or approved responses are redacted before the prompt is sent.
4. **Writer AI drafts:** DeepSeek writes an answer using *only* `[S1]..[S5]`, tagging every fact with `[S#]` and marking gaps as `[TBD: ...]`.
5. **Fact-checker verifies:** A *separate* DeepSeek pass checks every claim against its cited source and returns `supported` / `partial` / `unsupported` + an exact quote.
6. **Honest Confidence Score (`0.30*R + 0.30*G + 0.40*V`):**
   - **`R` (Retrieval, 30%):** Uses the **raw** cosine similarity mapped against fixed bounds (`0.40 → 0.0`, `0.70 → 1.0`). Never min-max normalized against the current batch, so off-topic questions stay honestly low.
   - **`G` (Grounding, 30%):** Pure Python (no AI!) verifies every `[S#]` tag actually exists and checks every number, percentage, date, currency, duration (like `2 hours` vs `72 hours`), and standard (`SOC 2`, `AES-256`) word-for-word against the *specific* cited source.
   - **`V` (Verification, 40%):** Grades the claim-verifier results (`supported=1.0`, `partial=0.5`, `unsupported=0.0`), checking 1-to-1 sentence coverage and negation agreement.
   - **Badges:** `High` (`≥ 0.80`), `Medium` (`0.55–0.79`), `Low` (`< 0.55`).

---

## 5. Slice 3 — The Web App & Human-in-the-Loop Workspace (`backend/server.py`, `web/`)

Instead of running terminal commands, you can use HistRag as a single-port local web app (`http://localhost:8000`):

- **Thin FastAPI Backend (`backend/server.py`):** Exposes clean `/api/*` endpoints (`/api/health`, `/api/library`, `/api/projects`, `/api/projects/{id}/generate`, `/api/sections/{id}/regenerate`, `/api/sections/{id}`, `/api/sections/{id}/save-to-library`, `/api/projects/{id}/export`) and serves the built React app (`web/dist/`).
- **Linear-Inspired Dark Web UI (`web/`):** Built with Vite + React + TypeScript (zero RAG logic in the browser!). Refactored into a clean **collapsible-rail shell** with **progressive disclosure** (keeping the screen calm until you expand details) and responsive layouts across 3 views:
  1. **Review Workspace (`ReviewWorkspace.tsx`):** Side-by-side section list, editable draft canvas, confidence badge + `R / G / V` breakdown bars, claim-by-claim verification quotes, source toggles (check/uncheck which `[S#]` sources to include), **Regenerate** with custom guidance (e.g. *"make it shorter"* or *"focus on SOC 2"*), **Approve**, and **Save to Library**.
  2. **New Draft (`NewDraftView.tsx`):** Paste a messy multi-line RFP questionnaire (automatically split cleanly into individual questions) or create a structured policy draft.
  3. **Library (`LibraryView.tsx`):** Upload `.md`, `.txt`, `.pdf`, or `.docx` documents, see indexed sections, delete documents (preserving metadata and deleted state across rebuilds), and inspect the corpus.
- **The Reuse Loop:** When you approve a great answer and click **Save to Library**, HistRag writes it to `storage/approved/*.md` (redacting any client-specific names) and re-indexes it as `source='approved_draft'` — so next month's RFP automatically benefits from your reviewed work.
- **Thread-Safe Storage:** Fixed a SQLite threading race so concurrent web requests never collide, while keeping `storage/index.db` disposable and your real files safe in `storage/docs/`, `storage/approved/`, and `storage/projects/`.

---

## 6. Production Safety Guardrails We Hardened

Building a demo RAG app takes an afternoon; making one you can actually trust for real RFPs and compliance work required closing subtle failure modes:

1. **Hard Confidence Safety Caps (`backend/core/confidence.py`):** A high average score is never allowed to hide a single fatal flaw. If a draft triggers any rule below, its final score is **hard-capped**:
   - No citations (`≤ 0.35`) or prior-client name leaked (`≤ 0.35`) → forced **Low**
   - Unsupported number / duration / standard (`≤ 0.45`) → forced **Low**
   - Invalid `[S#]` citation (`≤ 0.50`), unsupported claim (`≤ 0.50`), or weak retrieval cosine `< 0.45` (`≤ 0.50`) → forced **Low**
   - Uncited sentence (`≤ 0.65`), unverified sentence (`≤ 0.65`), contains `[TBD]` (`≤ 0.70`), or partial claim (`≤ 0.75`) → **cannot earn a High badge**
2. **Prior-Client Confidentiality (`backend/core/privacy.py`):** Historical RFPs, proposals, and saved approved answers often mention past customers. Deterministic redaction strips prior client identifiers from LLM prompts, flags any accidental leak in confidence scoring, and keeps exported **Sources Appendices** clean.
3. **Stale-Confidence Invalidation (`backend/server.py`):** If you manually rewrite a draft or uncheck a cited source that a `High`-confidence answer depended on, the app automatically clears the stale `High` badge so an edited answer never masquerades as verified.
4. **Honest Empty Selections & Approval Gates:** Unchecking *all* sources (`[]`) stays empty (it won't silently re-enable all sources behind your back), and unapproved sections are blocked from being saved to the approved library.
5. **Stable Section IDs & Metadata Preservation:** Rebuilding `storage/index.db` never reassigns an existing section ID to different content, and preserves document types, redaction rules, and deleted documents.

---

## 7. Production Evaluation Suite (`tests/evals/`)

We replaced our early Slice 2 eval script with a full **production test gate** built on **pytest + DeepEval 4.x + Fireworks AI (Kimi K3.1 Pro)** as an independent judge:

- **Isolated Corpus-Only Index:** Evals build and reuse a clean index in `tests/evals/.cache/` so your personal uploads in `storage/index.db` never pollute test scores.
- **Zero Duplicate API Calls:** Quality and calibration tests share a single-pass session cache (`run_golden_case`) with crash-safe checkpointing, so every question is drafted and judged at most once.
- **42 Realistic Test Cases + Messy File Fixtures:**
  - **36 Golden Cases (`golden_cases.json`):** 16 normal RFP questions, 8 policy drafts, 8 *near-miss unanswerable* traps (sound in-domain, but the library doesn't actually have the answer), and 4 *false-premise* traps (trick questions assuming something untrue).
  - **6 History Traps (`history_traps.json`):** 2 conflicting-source resolution tests, 2 prior-client leakage tests, and 2 regenerate-with-guidance tests.
  - **Real Messy Fixtures:** A `.docx` with tables, a multi-page `.pdf` with repeated headers/footers and real dates/retention windows, and a messy multi-line pasted RFP `.txt`.
  - **3 Production Input Modes:** Tests retrieval across CLI bare questions, real FastAPI web-paste titles, and template headings at `top_k=5`.

### Latest Full-Suite Report Card (`29/30` Tests Passing)

| Area | Metric | Score |
| --- | --- | ---: |
| **Retrieval** (`top_k=5`, ~30 ms median) | Hit@5 (CLI / Web Paste / Template) | **100.0%** across all 3 modes |
| **Retrieval** | NDCG@5 (CLI / Web Paste / Template) | **0.815 / 0.825 / 0.855** |
| **Draft Quality** (Kimi K3.1 Pro judge) | Faithfulness (`penalize_ambiguous_claims=True`) | **99.0%** |
| **Draft Quality** | Independent Per-Citation Attribution | **98.4%** |
| **Draft Quality** | Citation Validity / Coverage | **100.0% / 99.9%** |
| **Draft Quality** | Numeric Grounding (numbers, durations, standards) | **100.0%** |
| **Traps & Safety** | Near-Miss Honesty (`[TBD]`) | **97.5%** |
| **Traps & Safety** | False-Premise Correction | **100.0%** |
| **Traps & Safety** | History Traps (conflicts, client leaks, regenerate) | **100.0%** |
| **E2E, Parsing & App Safety** | All 24 deterministic parsing, privacy, API, & cap tests | **24 / 24 PASSED** |

### The 1 Remaining Item to Tune
The single failing test (`test_confidence_calibration_and_near_miss_rejection`) is **confidence calibration** — not draft quality:
- **Valid-only ECE:** `0.203` (we want the predicted confidence numbers to sit even closer to actual accuracy).
- **Strict High-Confidence Precision:** `81.8%` (`9/11` High-badge drafts met the strict rubric; `0` near-miss traps falsely received High).
- **Near-Miss Low-Confidence Rate (`< 0.55`):** `75%` (`6/8` near-miss traps landed in `Low`, `2/8` landed in `Medium`).

In plain English: the drafts themselves are already very faithful (**99.0%**) and safe (all 24 safety/parsing tests pass, 0 near-miss false Highs), and the next refinement is tightening the confidence formula so the `High` / `Medium` / `Low` scores are even better calibrated.

---

## 8. Quick Commands (Run Everything Yourself)

```bash
# 1. Rebuild the local search index from corpus + storage/docs + storage/approved
uv run python -m backend.cli ingest

# 2. Draft an answer from the command line
uv run python -m backend.cli draft "Does your organization require MFA for remote access?" --out draft.md

# 3. Run the web app (build frontend + start FastAPI on http://localhost:8000)
npm --prefix web run build && uv run uvicorn backend.server:app --port 8000

# 4. Run free deterministic tests (parsing, safety, API lifecycle, retrieval — $0 API cost)
uv run pytest -m "e2e or retrieval"

# 5. Run the full production eval suite (DeepEval + Kimi K3.1 Pro judge)
uv run pytest tests/evals/
```

---

## Want to Explore Deeper?
- Project overview & 1-page file map: [`../PROJECT_MAP.md`](../PROJECT_MAP.md)
- Technical blueprint & architecture: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Production eval suite guide & latest report: [`../tests/evals/README.md`](../tests/evals/README.md) & [`../tests/evals/reports/latest.md`](../tests/evals/reports/latest.md)
- Full embedding, reranker & live speed benchmarks: [`../benchmarks/RESULTS.md`](../benchmarks/RESULTS.md)
- Raw dataset sources & licenses: [`../data/README.md`](../data/README.md)
