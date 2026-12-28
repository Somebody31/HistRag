"""
GPU Reranker Benchmark for HistRag (GTX 1660 SUPER, 6 GiB VRAM, Turing sm_75).
Uses float16 (never bfloat16) and sdpa/eager attention.
Runs strictly sequentially: frees VRAM + gc.collect() between models.
"""
import gc
import json
import math
import time
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoModelForSequenceClassification, AutoTokenizer, BitsAndBytesConfig

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
CORPUS_PATH = ROOT / "data" / "corpus.json"
CAND_PATH = BENCH_DIR / "results" / "top20-candidates.json"
OUT_PATH = BENCH_DIR / "results" / "results-rerank.json"


def load_corpus_map():
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    return {
        c["id"]: f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}"
        for c in corpus
    }


def metrics_for_ranking(ranked_ids, expected_ids):
    exp = set(expected_ids)
    n_exp = len(exp)
    def rec(k):
        return len(set(ranked_ids[:k]) & exp) / n_exp if n_exp else 0.0
    def hit(k):
        return 1.0 if any(x in exp for x in ranked_ids[:k]) else 0.0
    mrr = 0.0
    for i, x in enumerate(ranked_ids[:5]):
        if x in exp:
            mrr = 1.0 / (i + 1)
            break
    seen = set()
    dcg = 0.0
    for i, x in enumerate(ranked_ids[:5]):
        if x in seen:
            continue
        seen.add(x)
        if x in exp:
            dcg += 1.0 / math.log2(i + 2)
    idcg = sum(1.0 / math.log2(i + 2) for i in range(min(5, n_exp)))
    ndcg = dcg / idcg if idcg else 0.0
    return {
        "recallAt1": rec(1), "recallAt3": rec(3), "recallAt5": rec(5),
        "hitRateAt1": hit(1), "hitRateAt3": hit(3), "hitRateAt5": hit(5),
        "mrrAt5": mrr, "ndcgAt5": ndcg,
    }


def summarize(rows):
    n = len(rows)
    keys = ["recallAt1", "recallAt3", "recallAt5", "hitRateAt1", "hitRateAt3", "hitRateAt5", "mrrAt5", "ndcgAt5"]
    out = {"queries": n}
    for k in keys:
        out[k] = round(sum(r[k] for r in rows) / n, 4) if n else 0.0
    return out


def clear_gpu():
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.reset_peak_memory_stats()


def peak_vram_gb():
    if not torch.cuda.is_available():
        return 0.0
    return round(torch.cuda.max_memory_allocated() / 1e9, 2)


def eval_stage(name, license_str, model_id, dtype_label, cand_key, cand_data, doc_map, score_fn, load_ms, notes=""):
    queries = cand_data["queries"]
    rows = []
    by_type = {}
    per_q = []
    lats = []

    # Warmup on 1 query (shortened to 2 candidates for speed)
    w_docs = [doc_map[x["id"]] for x in queries[0]["top20"][:2]]
    score_fn(queries[0]["queryText"], w_docs)
    if torch.cuda.is_available():
        torch.cuda.synchronize()

    for q in queries:
        cands = q["top20"]
        docs = [doc_map[x["id"]] for x in cands]
        if torch.cuda.is_available():
            torch.cuda.synchronize()
        t0 = time.perf_counter()
        scores = score_fn(q["queryText"], docs)
        if torch.cuda.is_available():
            torch.cuda.synchronize()
        lats.append((time.perf_counter() - t0) * 1000.0)

        ranked = [cands[i]["id"] for i in sorted(range(len(cands)), key=lambda idx: scores[idx], reverse=True)]
        m = metrics_for_ranking(ranked, q["expectedSectionIds"])
        rows.append(m)
        qt = q.get("queryType", "unknown")
        by_type.setdefault(qt, []).append(m)
        per_q.append({
            "id": q["id"],
            "queryType": qt,
            "top5": ranked[:5],
            "expected": q["expectedSectionIds"],
            "mrr5": round(m["mrrAt5"], 4),
            "recall5": round(m["recallAt5"], 4),
            "hit1": m["hitRateAt1"],
        })

    summary = summarize(rows)
    by_qt = {k: summarize(v) for k, v in by_type.items()}
    avg_ms = round(sum(lats) / len(lats), 2)
    p95_ms = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
    vram = peak_vram_gb()
    print(
        f"  [{cand_key}] R@1={summary['recallAt1']*100:.1f}% R@3={summary['recallAt3']*100:.1f}% "
        f"R@5={summary['recallAt5']*100:.1f}% Hit@1={summary['hitRateAt1']*100:.1f}% "
        f"Hit@5={summary['hitRateAt5']*100:.1f}% MRR@5={summary['mrrAt5']:.3f} "
        f"NDCG@5={summary['ndcgAt5']:.3f} avgQ={avg_ms:.1f}ms peakVRAM={vram:.2f}GB"
    )
    return {
        "name": f"{name} on {cand_data['name']} top-20",
        "rerankerName": name,
        "modelId": model_id,
        "license": license_str,
        "dtype": dtype_label,
        "baseRetriever": cand_key,
        "baseRecallAt20": cand_data["recallAt20"],
        "metrics": summary,
        "byQueryType": by_qt,
        "loadMs": round(load_ms, 1),
        "avgRerankLatencyMs": avg_ms,
        "p95RerankLatencyMs": p95_ms,
        "peakVramGB": vram,
        "notes": notes,
    }, per_q


def run_bge_reranker_v2_m3(cands_all, doc_map):
    model_id = "BAAI/bge-reranker-v2-m3"
    print(f"\n=== {model_id} (fp16) ===")
    clear_gpu()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForSequenceClassification.from_pretrained(
        model_id, dtype=torch.float16, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    print(f"  Loaded in {load_ms/1000:.1f}s")

    @torch.inference_mode()
    def score_fn(query, docs):
        pairs = [(query, d) for d in docs]
        scores = []
        for i in range(0, len(pairs), 10):
            batch = pairs[i:i+10]
            inp = tok(batch, padding=True, truncation=True, max_length=512, return_tensors="pt").to("cuda")
            logits = model(**inp).logits.view(-1).float().cpu().tolist()
            scores.extend(logits)
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, p = eval_stage("bge-reranker-v2-m3 (fp16)", "Apache-2.0", model_id, "fp16", key, cdata, doc_map, score_fn, load_ms)
        res.append(r)
        pq[r["name"]] = p
    del model, tok
    clear_gpu()
    return res, pq


def run_qwen3_reranker(model_id, label, four_bit, cands_all, doc_map):
    print(f"\n=== {model_id} ({'4-bit bnb' if four_bit else 'fp16'}) ===")
    clear_gpu()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id, padding_side="left")
    if four_bit:
        bnb = BitsAndBytesConfig(
            load_in_4bit=True,
            bnb_4bit_quant_type="nf4",
            bnb_4bit_use_double_quant=True,
            bnb_4bit_compute_dtype=torch.float16,
        )
        model = AutoModelForCausalLM.from_pretrained(
            model_id, quantization_config=bnb, device_map={"": 0}, attn_implementation="sdpa"
        ).eval()
    else:
        model = AutoModelForCausalLM.from_pretrained(
            model_id, dtype=torch.float16, attn_implementation="sdpa"
        ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    print(f"  Loaded in {load_ms/1000:.1f}s")

    token_false_id = tok.convert_tokens_to_ids("no")
    token_true_id = tok.convert_tokens_to_ids("yes")
    prefix = (
        '<|im_start|>system\nJudge whether the Document meets the requirements based on the Query '
        'and the Instruct provided. Note that the answer can only be "yes" or "no".<|im_end|>\n'
        '<|im_start|>user\n'
    )
    suffix = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
    prefix_tokens = tok.encode(prefix, add_special_tokens=False)
    suffix_tokens = tok.encode(suffix, add_special_tokens=False)
    task = "Given a web search query, retrieve relevant passages that answer the query"
    max_body = 768 - len(prefix_tokens) - len(suffix_tokens)
    bs = 2 if four_bit else 5

    @torch.inference_mode()
    def score_fn(query, docs):
        pairs = [f"<Instruct>: {task}\n<Query>: {query}\n<Document>: {d}" for d in docs]
        scores = []
        for i in range(0, len(pairs), bs):
            batch = pairs[i:i+bs]
            enc = tok(batch, padding=False, truncation="longest_first", return_attention_mask=False, max_length=max_body)
            enc["input_ids"] = [prefix_tokens + ids + suffix_tokens for ids in enc["input_ids"]]
            padded = tok.pad(enc, padding=True, return_tensors="pt").to("cuda")
            logits = model(**padded).logits[:, -1, :]
            pair_logits = torch.stack([logits[:, token_false_id], logits[:, token_true_id]], dim=1).float()
            probs = torch.nn.functional.log_softmax(pair_logits, dim=1)[:, 1].exp().cpu().tolist()
            scores.extend(probs)
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, p = eval_stage(
            label, "Apache-2.0", model_id,
            "4bit-nf4" if four_bit else "fp16",
            key, cdata, doc_map, score_fn, load_ms,
            notes="Official Qwen3-Reranker yes/no log_softmax scoring (max_len=768)",
        )
        res.append(r)
        pq[r["name"]] = p
    del model, tok
    clear_gpu()
    return res, pq


def run_jina_reranker_v35(cands_all, doc_map):
    model_id = "jinaai/jina-reranker-v3.5"
    print(f"\n=== {model_id} (fp16 listwise, CC-BY-NC-4.0) ===")
    clear_gpu()
    t0 = time.perf_counter()
    from transformers import AutoModel
    model = AutoModel.from_pretrained(
        model_id, dtype=torch.float16, trust_remote_code=True, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    print(f"  Loaded in {load_ms/1000:.1f}s")

    @torch.inference_mode()
    def score_fn(query, docs):
        # Returns list of dicts with index & relevance_score; map back to input order
        out = model.rerank(query, docs, top_n=len(docs))
        scores = [0.0] * len(docs)
        for item in out:
            scores[item["index"]] = float(item["relevance_score"])
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, p = eval_stage(
            "jina-reranker-v3.5 (fp16 listwise)", "CC-BY-NC-4.0 (NON-COMMERCIAL!)", model_id,
            "fp16", key, cdata, doc_map, score_fn, load_ms,
            notes="Listwise 0.6B reranker — ranks all 20 docs in 1 forward pass. Non-commercial license!",
        )
        res.append(r)
        pq[r["name"]] = p
    del model
    clear_gpu()
    return res, pq


def main():
    assert torch.cuda.is_available(), "CUDA GPU not available!"
    print(f"GPU: {torch.cuda.get_device_name(0)} | PyTorch {torch.__version__}")
    doc_map = load_corpus_map()
    cand_bundle = json.loads(CAND_PATH.read_text(encoding="utf-8"))
    cands_all = cand_bundle["candidates"]
    print(f"Loaded candidate sets: {list(cands_all.keys())}")

    all_results = []
    all_pq = {}
    errors = []

    runners = [
        ("Qwen3-Reranker-4B", lambda: run_qwen3_reranker("Qwen/Qwen3-Reranker-4B", "Qwen3-Reranker-4B (4-bit)", True, cands_all, doc_map)),
        ("jina-reranker-v3.5", lambda: run_jina_reranker_v35(cands_all, doc_map)),
        ("Qwen3-Reranker-0.6B", lambda: run_qwen3_reranker("Qwen/Qwen3-Reranker-0.6B", "Qwen3-Reranker-0.6B (fp16)", False, cands_all, doc_map)),
        ("bge-reranker-v2-m3", lambda: run_bge_reranker_v2_m3(cands_all, doc_map)),
    ]

    for label, fn in runners:
        try:
            r, pq = fn()
            all_results.extend(r)
            all_pq.update(pq)
        except Exception as e:
            print(f"  [FAIL] {label}: {e}")
            errors.append({"model": label, "error": str(e)})
            clear_gpu()

    OUT_PATH.write_text(
        json.dumps(
            {
                "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "gpu": torch.cuda.get_device_name(0),
                "torchVersion": torch.__version__,
                "results": all_results,
                "errors": errors,
                "perQueryOutputs": all_pq,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved {OUT_PATH}")


if __name__ == "__main__":
    main()
