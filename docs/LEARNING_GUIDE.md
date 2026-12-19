# HistRag: A Complete Beginner's Guide (From Zero to Working App)

If you have never built a RAG app before, **you are in the right place.** This guide explains everything we built and tested so far — and what we will build next — in plain everyday English, with **zero assumed background**.

Think of the whole system like an **open-book exam**:

> Instead of asking an AI to memorize your company's past documents and guess answers from memory, we hire a **fast librarian** to flip through your old documents, pull out the 5 most relevant pages, and hand them to a **writer AI** who drafts the new answer *only* from those pages — citing exactly where each fact came from. Then **you** check it and press Approve.

That entire idea has a fancy name: **RAG**. Let's unpack every piece slowly.

---

## 1. The 9 Words You Actually Need to Know

| Term | Plain-English Meaning |
| --- | --- |
| **RAG** (*Retrieval-Augmented Generation*) | The "open-book exam" pattern: *search* your past documents first (**Retrieve**), then give those passages to an AI to write a grounded draft (**Generate**). |
| **Chunking** | Cutting a long document into bite-sized pieces so search can find the exact answer. In HistRag, **1 chunk = 1 section** (like *"Multi-Factor Authentication"*). |
| **Embedding** | Turning a piece of text into a list of numbers (a *meaning fingerprint*). Two texts that mean the same thing — even using different words like *"MFA"* vs *"two-step login"* — get similar number lists. |
| **Cosine Similarity** | A score showing how close two "meaning fingerprints" point in the same direction (higher = more alike in meaning). |
| **BM25 (Keyword Search)** | Classic Ctrl+F-style search on steroids. It looks for **exact matching words** (great for codes like `SOC 2` or `AES-256`, bad at synonyms). |
| **Hybrid Search** | Mixing meaning search (embeddings) + exact word search (BM25) together, hoping to get the best of both worlds. |
| **Reranker** | An optional second librarian who takes the top 20 results from the first librarian and carefully re-reads each pair to re-sort them. (Spoiler: our tests showed we *don't* need one!) |
| **Quantization (`Q4_K_M`, `Q8_0`, `q8`)** | Compressing a big AI model so it fits in your graphics card's memory — like saving a giant photo as a sharp JPEG instead of a massive raw file. `Q4` = ~4 bits per number (smallest); `Q8` = ~8 bits (sharper, still compact); `fp32` = full uncompressed size. |
| **GGUF & ONNX** | Just two file formats for running local AI models on your own computer without paying a cloud API. Both work directly from **TypeScript** (`node-llama-cpp` runs GGUF on your GPU; `@huggingface/transformers` runs ONNX on your CPU). |

---

## 2. Step 1 — Gathering Real Practice Documents (`data/`)

If you test a search engine on fake placeholder text you wrote yourself, it always looks artificially amazing. Instead, we downloaded **real, publicly available** security and compliance documents (the exact kind of repetitive, structured documents companies reuse for RFPs, audits, and policies):

- **The Study Notes (`data/corpus.json`):**
  - **83 real documents**, split cleanly into **301 sections** (~57,700 words total).
  - Pulled from two real open-source libraries: `JupiterOne/security-policy-templates` (184 sections) and `strongdm/comply` (117 sections, including SOC 2 control tags).
  - We cleaned out messy template tags like `{{companyShortName}}` and skipped useless boilerplate like *"Revision History"*.
- **The Exam Questions (`data/eval_pairs.json`):**
  - **50 realistic questions** pulled from **13 completely separate documents** (25 policy sections to draft from `HailBytes/security-policy-templates` + 25 real vendor security questionnaire / RFP questions).
  - For every question, a human-verified list records *which* sections from the 301-section library actually contain the right background facts (about **2.9 relevant sections per question**).

### Why "Zero Data Leakage" Matters
Imagine a student cheating because the exam questions were secretly stapled inside their study notes. That's **data leakage**. We checked automatically (and a second verifier agent double-checked!) that **zero** documents, titles, or verbatim sentences overlap between `eval_pairs.json` and `corpus.json`. The librarian genuinely has to understand meaning to find the right pages.

---

## 3. Step 2 — Testing Librarians Head-to-Head (`benchmarks/`)

Because every AI model claims to be "#1 on the leaderboard," we actually ran **real tests** on *your* PC (**NVIDIA GTX 1660 SUPER with 6 GB VRAM**, 12-core CPU, 15 GB RAM) using the exact same 301 sections and 50 exam questions.

### How We Graded Each Librarian
- **Hit@1:** Did the librarian put a *right* section in the **very first slot (#1)**? *(Easy to picture: 92% = right at #1 on 46 out of 50 questions!)*
- **Hit@5:** Was *at least one* right section anywhere in the **top 5**? *(100% = never missed completely on all 50 questions!)*
- **Recall@5:** Since each question has ~2.9 helpful sections, what fraction of *all* helpful sections made it into the top 5? *(Note: Recall@1 can never pass **36.3%**, because 1 slot can only hold 1 of ~2.9 right sections!)*
- **NDCG@5:** Our best single overall score (`0` to `1`, higher = better). It rewards finding *all* the right sections **and** putting them near the very top.

### The Leaderboard (Biggest Fitting Model → Smallest)

All top models below ran **directly in TypeScript** on your GTX 1660 SUPER GPU (no Python server needed!):

| Model | Size on Disk | Speed per Question | Hit@1 | Hit@5 | Recall@5 | Overall (NDCG@5) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Octen-Embedding-4B (`Q4_K_M`, GPU)** | 2.38 GB | ~556 ms | 82.0% | **100.0%** (50/50!) | **79.8%** | **0.776** |
| **Qwen3-Embedding-4B (`Q4_K_M`, GPU)** | 2.38 GB | ~743 ms | **92.0%** (46/50!) | 98.0% | 75.2% | 0.762 |
| **Qwen3-Embedding-0.6B (`Q8_0`, GPU)** | 609.5 MB | **62.6 ms** | 82.0% | 98.0% (49/50!) | 73.3% | 0.730 |
| `embeddinggemma-300m` (`q8` ONNX, CPU) | 315.6 MB | ~340 ms | 80.0% | 96.0% | 74.2% | 0.728 |
| `bge-small-en-v1.5` (`q8` + BM25, CPU) | **33.1 MB** | **18.1 ms** | 78.0% | 94.0% | 72.8% | 0.706 |
| `embeddinggemma-2` (`fp32`, CUDA GPU) | ~1.49 GB | ~43 ms | 70.0% | 96.0% | 65.3% | 0.629 |

*(Bonus check: there is **no official `Qwen3-Embedding-0.8B`** — Qwen3's official sizes are `0.6B`, `4B`, and `8B`. `4B` at `Q4_K_M` is the biggest one that safely fits inside your 6 GB graphics card!)*

### 4 Surprising Lessons Our Real Tests Proved

1. **Bigger modern GPU models crushed tiny CPU models — right inside TypeScript.**
   `Octen-Embedding-4B` never missed a single question (**100% Hit@5**), `Qwen3-Embedding-4B` nailed the #1 answer **92%** of the time, and `Qwen3-Embedding-0.6B` hit **98% Hit@5** while answering in **62 milliseconds** (faster than a blink!). One-time indexing took ~37 seconds for `Qwen3-0.6B` vs ~7–8.5 minutes for the `4B` models.
2. **Newer isn't automatically better.**
   Even though `google/embeddinggemma-2` is newer (Sept 2026), it scored **0.629** NDCG@5 on our documents — noticeably behind `Octen-4B` (**0.776**) and `Qwen3-0.6B` (**0.730**). This is *exactly* why good engineers test models on their **own** data instead of trusting hype.
3. **Keyword search (BM25) helped the tiny model, but *hurt* the big models.**
   Adding BM25 boosted tiny 33 MB `bge-small` from `0.655 → 0.706` (+0.051). Yet adding BM25 actually **dropped** every strong model (`Octen-4B`: `0.776 → 0.725`; `Qwen3-4B`: `0.762 → 0.728`; `Qwen3-0.6B`: `0.730 → 0.712`). Big modern models already understand exact technical terms *plus* meaning, so naive keyword blending just dragged noisier pages back up.
4. **Every reranker we tried *hurt* accuracy and made search much slower.**
   We tested **4 rerankers** (`ms-marco-MiniLM-L-6-v2` on CPU, plus `bge-reranker-v2-m3`, `Qwen3-Reranker-0.6B`, and `jina-reranker-v3.5` on your GPU) and ran an independent **GPT-6.3-Astra** code audit to be sure. Even after fixing the 512-token cutoff, pure reranking still lowered NDCG@5, and blending dense + reranker scores only gained **`+0.004–0.005`** (noise) while adding **~6 full seconds per question**. So keeping the reranker **off** is clearly the right call! *(Fun hardware discovery: your GTX 1660 SUPER lacks Tensor Cores, so PyTorch `fp32` actually ran **7.1× faster** than `fp16` on it!)*

---

## 4. Step 3 — How the App Will Actually Work (One Real Example)

Once you know the librarian (**`Qwen3-Embedding-0.6B`**, locked in — Apache-2.0, fast, and **98% Hit@5**!), here is what happens every time you use HistRag (a **Python backend** running `FastAPI` + your GPU, paired with a clean **TypeScript React** web UI):

1. **You paste or upload a new question** (say, an RFP asks: *"Does your organization require multi-factor authentication for remote access?"*).
2. **Librarian searches your library (~42–63 ms on your GTX 1660 SUPER):** It turns your question into an embedding using `Qwen3-Embedding-0.6B` (in **`fp32`**, which runs **7× faster** than `fp16` on this GPU!) and grabs the **5 closest historical sections** — labeling them `[S1]`, `[S2]`, ..., `[S5]` — along with their real similarity scores.
3. **Writer AI drafts the answer (DeepSeek `deepseek-flash`):** We send DeepSeek your question + `[S1]..[S5]` with strict instructions: *"Only use facts from these 5 sources. Put `[S1]` after every fact. Never guess numbers or certifications — write `[TBD: ...]` if something is missing."*
4. **Honest Confidence Check (3 signals, zero faking):**
   - **How strong was the match? (`R`, 30%):** Uses the *raw* cosine similarity of the top cited sources. *(If nothing in your library actually talks about the topic, this score honestly stays low!)*
   - **Are the citations & numbers real? (`G`, 30%):** Simple code (no AI needed) verifies every `[S#]` tag actually exists and every number, percentage, or standard (like `99.9%` or `AES-256`) appears word-for-word in the cited source.
   - **Fact-check pass (`V`, 40%):** A *separate* short DeepSeek check reads every claim in the draft side-by-side with its source and grades it `supported`, `partial`, or `unsupported` with an exact quote.
   - **Safety caps:** If a draft has zero citations or invents a number, its score is automatically capped low and flagged **Needs Review**.
5. **You stay in the driver's seat (Web UI):** You see the draft, the confidence breakdown bars, and the exact highlighted source quotes. You can **Approve**, **Edit**, or **Regenerate** (with an instruction like *"make it shorter"*).
6. **Export & Reuse:** Click **Export** to download a clean Markdown (`.md`) or Word (`.docx`) file. Optionally click **Save to Library** on your approved answer so next month's RFP can reuse *it* automatically — your library gets smarter every time you work!

---

## 5. Step 4 — How We Keep This Simple & Never Have to Start Over

Building projects only hurts when everything is tangled together. We designed 4 guardrails so you stay safe as a beginner:

1. **One folder for the brain (`backend/core/`):** All search, drafting, and scoring logic lives in small, plain Python files that know *nothing* about the website or buttons.
2. **One settings file (`backend/config.py`):** Want to switch from `Qwen3-0.6B` to `Octen-4B` or turn on BM25 fusion later? Change **one line** — don't rewrite the app.
3. **Disposable search index (`storage/index.db`):** Your raw documents and approved answers stay as normal readable files on disk (`storage/docs/`, `storage/approved/`), and your edits live in simple JSON files (`storage/projects/`). If you switch models, just delete `storage/index.db` and run `uv run python -m backend.cli ingest` to rebuild the index cleanly without losing any work.
4. **Build in 3 tiny checkpoints + automatic report card (`evals`):**
   - **Slice 1:** Working command-line tool (ingest -> search -> draft -> export) → save a `git` checkpoint.
   - **Slice 2:** Automated `run_eval` report card checking search quality, groundedness, and whether *"80% confident"* truly means *"~80% accurate"* → save a `git` checkpoint.
   - **Slice 3:** Clean web UI calling the exact same brain → save a `git` checkpoint.

At every step, you'll have a working app you can actually understand — and a clean rollback point if you ever want to try something new.

---

## Want to Explore Deeper?
- Technical blueprint & folder map: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Automated evaluation & calibration plan: [`EVAL_PLAN.md`](./EVAL_PLAN.md)
- Raw dataset sources & licenses: [`../data/README.md`](../data/README.md)
- Full benchmark tables: [`../benchmarks/RESULTS.md`](../benchmarks/RESULTS.md)
