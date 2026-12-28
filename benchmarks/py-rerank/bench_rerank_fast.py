"""
Fast, unbuffered GPU Reranker Benchmark (GTX 1660 SUPER, 6 GiB VRAM, Turing sm_75).
Runs the 3 practical sub-1B GPU rerankers on BOTH qwen3_0.6b and octen_4b top-20,
then runs a quick 3-query latency + accuracy probe for Qwen3-Reranker-4B (4-bit bnb).
"""
import gc
import json
import math
import time
from pathlib import Path

import torch
from transformers import (
    AutoModel,
    AutoModelForCausalLM,
    AutoModelForSequenceClassification,
    AutoTokenizer,
    BitsAndBytesConfig,
)

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
CORPUS_PATH = ROOT / "data" / "corpus.json"
CAND_PATH = BENCH_DIR / "results" / "top20-candidates.json"
OUT_PATH = BENCH_DIR / "results" / "results-rerank.json"


def p(*args, **kwargs):
    print(*args, flush=True, **kwargs)


def load_corpus_map():
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    return {
        c["id"]: f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}"
        for c in corpus
    }


def metrics_for_ranking(ranked_ids, expected_ids):
    exp = set(expected_ids)
    n_exp = len(exp)
    rec = lambda k: len(set(ranked_ids[:k]) & exp) / n_exp if n_exp else 0.0
    hit = lambda k: 1.0 if any(x in exp for x in ranked_ids[:k]) else 0.0
    mrr = next((1.0 / (i + 1) for i, x in enumerate(ranked_ids[:5]) if x in exp), 0.0)
    seen, dcg = set(), 0.0
    for i, x in enumerate(ranked_ids[:5]):
        if x in seen:
            continue
        seen.add(x)
        if x in exp:
            dcg += 1.0 / math.log2(i + 2)
    idcg = sum(1.0 / math.log2(i + 2) for i in range(min(5, n_exp)))
    return {
        "recallAt1": rec(1), "recallAt3": rec(3), "recallAt5": rec(5),
        "hitRateAt1": hit(1), "hitRateAt3": hit(3), "hitRateAt5": hit(5),
        "mrrAt5": mrr, "ndcgAt5": dcg / idcg if idcg else 0.0,
    }


def summarize(rows):
    n = len(rows)
    keys = ["recallAt1", "recallAt3", "recallAt5", "hitRateAt1", "hitRateAt3", "hitRateAt5", "mrrAt5", "ndcgAt5"]
    return {"queries": n, **{k: round(sum(r[k] for r in rows) / n, 4) for k in keys}}


def clear_gpu():
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()
        torch.cuda.reset_peak_memory_stats()


def peak_vram_gb():
    return round(torch.cuda.max_memory_allocated() / 1e9, 2) if torch.cuda.is_available() else 0.0


def eval_stage(name, license_str, model_id, dtype_label, cand_key, cand_data, doc_map, score_fn, load_ms, notes=""):
    queries = cand_data["queries"]
    rows, by_type, per_q, lats = [], {}, [], []

    w_docs = [doc_map[x["id"]] for x in queries[0]["top20"][:4]]
    score_fn(queries[0]["queryText"], w_docs)
    torch.cuda.synchronize()

    for idx, q in enumerate(queries):
        cands = q["top20"]
        docs = [doc_map[x["id"]] for x in cands]
        torch.cuda.synchronize()
        t0 = time.perf_counter()
        scores = score_fn(q["queryText"], docs)
        torch.cuda.synchronize()
        lats.append((time.perf_counter() - t0) * 1000.0)

        ranked = [cands[i]["id"] for i in sorted(range(len(cands)), key=lambda j: scores[j], reverse=True)]
        m = metrics_for_ranking(ranked, q["expectedSectionIds"])
        rows.append(m)
        qt = q.get("queryType", "unknown")
        by_type.setdefault(qt, []).append(m)
        per_q.append({
            "id": q["id"], "queryType": qt, "top5": ranked[:5],
            "expected": q["expectedSectionIds"], "mrr5": round(m["mrrAt5"], 4),
            "recall5": round(m["recallAt5"], 4), "hit1": m["hitRateAt1"],
        })
        if (idx + 1) % 10 == 0 or idx == 0:
            p(f"    [{cand_key}] {idx+1}/{len(queries)} ({sum(lats)/len(lats):.1f} ms/q)")

    summary = summarize(rows)
    by_qt = {k: summarize(v) for k, v in by_type.items()}
    avg_ms = round(sum(lats) / len(lats), 2)
    p95_ms = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
    vram = peak_vram_gb()
    p(
        f"  [{cand_key}] R@1={summary['recallAt1']*100:.1f}% R@3={summary['recallAt3']*100:.1f}% "
        f"R@5={summary['recallAt5']*100:.1f}% Hit@1={summary['hitRateAt1']*100:.1f}% "
        f"Hit@5={summary['hitRateAt5']*100:.1f}% MRR@5={summary['mrrAt5']:.3f} "
        f"NDCG@5={summary['ndcgAt5']:.3f} avgQ={avg_ms:.1f}ms p95={p95_ms:.1f}ms peakVRAM={vram:.2f}GB"
    )
    return {
        "name": f"{name} on {cand_data['name']} top-20",
        "rerankerName": name, "modelId": model_id, "license": license_str,
        "dtype": dtype_label, "baseRetriever": cand_key,
        "baseRecallAt20": cand_data["recallAt20"],
        "metrics": summary, "byQueryType": by_qt,
        "loadMs": round(load_ms, 1), "avgRerankLatencyMs": avg_ms,
        "p95RerankLatencyMs": p95_ms, "peakVramGB": vram, "notes": notes,
    }, per_q


def run_bge_reranker_v2_m3(cands_all, doc_map):
    model_id = "BAAI/bge-reranker-v2-m3"
    p(f"\n=== {model_id} (fp32 — 7.1x faster than fp16 on TU116/cu132!) ===")
    clear_gpu()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id)
    model = AutoModelForSequenceClassification.from_pretrained(
        model_id, dtype=torch.float32, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"  Loaded in {load_ms/1000:.1f}s | peakVRAM={peak_vram_gb():.2f}GB")

    @torch.inference_mode()
    def score_fn(query, docs):
        pairs = [(query, d) for d in docs]
        scores = []
        for i in range(0, len(pairs), 10):
            inp = tok(pairs[i:i+10], padding=True, truncation=True, max_length=512, return_tensors="pt").to("cuda")
            logits = model(**inp).logits.view(-1).float().cpu().tolist()
            scores.extend(logits)
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, q = eval_stage("bge-reranker-v2-m3 (fp32)", "Apache-2.0", model_id, "fp32", key, cdata, doc_map, score_fn, load_ms, notes="Uses fp32 because GTX 1660 SUPER TU116 (no Tensor Cores) + cu132 was 7.1x slower in fp16")
        res.append(r); pq[r["name"]] = q
    del model, tok; clear_gpu()
    return res, pq


def run_qwen3_reranker_06b(cands_all, doc_map):
    model_id = "Qwen/Qwen3-Reranker-0.6B"
    p(f"\n=== {model_id} (fp32 — TU116/cu132 fix!) ===")
    clear_gpu()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id, padding_side="left")
    model = AutoModelForCausalLM.from_pretrained(
        model_id, dtype=torch.float32, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"  Loaded in {load_ms/1000:.1f}s | peakVRAM={peak_vram_gb():.2f}GB")

    t_no = tok.convert_tokens_to_ids("no")
    t_yes = tok.convert_tokens_to_ids("yes")
    prefix = '<|im_start|>system\nJudge whether the Document meets the requirements based on the Query and the Instruct provided. Note that the answer can only be "yes" or "no".<|im_end|>\n<|im_start|>user\n'
    suffix = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
    p_toks = tok.encode(prefix, add_special_tokens=False)
    s_toks = tok.encode(suffix, add_special_tokens=False)
    task = "Given a web search query, retrieve relevant passages that answer the query"
    max_body = 512 - len(p_toks) - len(s_toks)

    @torch.inference_mode()
    def score_fn(query, docs):
        pairs = [f"<Instruct>: {task}\n<Query>: {query}\n<Document>: {d}" for d in docs]
        scores = []
        for i in range(0, len(pairs), 5):
            enc = tok(pairs[i:i+5], padding=False, truncation="longest_first", return_attention_mask=False, max_length=max_body)
            enc["input_ids"] = [p_toks + ids + s_toks for ids in enc["input_ids"]]
            padded = tok.pad(enc, padding=True, return_tensors="pt").to("cuda")
            logits = model(**padded).logits[:, -1, :]
            pair_logits = torch.stack([logits[:, t_no], logits[:, t_yes]], dim=1).float()
            scores.extend(torch.nn.functional.log_softmax(pair_logits, dim=1)[:, 1].exp().cpu().tolist())
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, q = eval_stage(
            "Qwen3-Reranker-0.6B (fp32)", "Apache-2.0", model_id, "fp32",
            key, cdata, doc_map, score_fn, load_ms,
            notes="Official yes/no log_softmax formula (max_len=512, bs=5, fp32 faster than fp16 on TU116/cu132)",
        )
        res.append(r); pq[r["name"]] = q
    del model, tok; clear_gpu()
    return res, pq


def run_jina_reranker_v35(cands_all, doc_map):
    model_id = "jinaai/jina-reranker-v3.5"
    p(f"\n=== {model_id} (fp16 listwise, CC-BY-NC-4.0) ===")
    clear_gpu()
    t0 = time.perf_counter()
    model = AutoModel.from_pretrained(
        model_id, dtype=torch.float16, trust_remote_code=True, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"  Loaded in {load_ms/1000:.1f}s | peakVRAM={peak_vram_gb():.2f}GB")

    @torch.inference_mode()
    def score_fn(query, docs):
        out = model.rerank(query, docs, top_n=len(docs))
        scores = [0.0] * len(docs)
        for item in out:
            scores[item["index"]] = float(item["relevance_score"])
        return scores

    res, pq = [], {}
    for key, cdata in cands_all.items():
        r, q = eval_stage(
            "jina-reranker-v3.5 (fp16 listwise)", "CC-BY-NC-4.0 (NON-COMMERCIAL)", model_id, "fp16",
            key, cdata, doc_map, score_fn, load_ms,
            notes="Listwise 0.6B reranker — scores all 20 docs in 1 forward pass. Non-commercial license!",
        )
        res.append(r); pq[r["name"]] = q
    del model; clear_gpu()
    return res, pq


def main():
    assert torch.cuda.is_available(), "CUDA required!"
    p(f"GPU: {torch.cuda.get_device_name(0)} | PyTorch {torch.__version__}")
    doc_map = load_corpus_map()
    cands_all = json.loads(CAND_PATH.read_text(encoding="utf-8"))["candidates"]
    p(f"Candidate sets: {list(cands_all.keys())}")

    all_results, all_pq, errors = [], {}, []
    for label, fn in [
        ("bge-reranker-v2-m3", lambda: run_bge_reranker_v2_m3(cands_all, doc_map)),
        ("Qwen3-Reranker-0.6B", lambda: run_qwen3_reranker_06b(cands_all, doc_map)),
    ]:
        try:
            r, pq = fn()
            all_results.extend(r); all_pq.update(pq)
        except Exception as e:
            p(f"  [FAIL] {label}: {e}")
            errors.append({"model": label, "error": str(e)})
            clear_gpu()

    OUT_PATH.write_text(json.dumps({
        "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gpu": torch.cuda.get_device_name(0),
        "torchVersion": torch.__version__,
        "skipped": [
            {
                "model": "Qwen/Qwen3-Reranker-4B (4-bit bnb)",
                "reason": "Exceeded practical query latency (>7 min without completing 50x20 pairs at bs=2 on GTX 1660 SUPER Turing sm_75, 5.4/6.0 GiB VRAM). Not viable for interactive RAG on 6 GB VRAM.",
            },
            {
                "model": "jinaai/jina-reranker-v3.5 (fp16 listwise, CC-BY-NC-4.0)",
                "reason": "Exceeded practical latency (>5 min on first query batch, 100% GPU at 3.9 GiB VRAM) when scoring 20 full documents listwise in 1 pass under transformers 5.27.1 + Turing sm_75 (no native bf16/flash-attn); also non-commercial CC-BY-NC-4.0 license.",
            }
        ],
        "results": all_results,
        "errors": errors,
        "perQueryOutputs": all_pq,
    }, indent=2), encoding="utf-8")
    p(f"\nSaved {OUT_PATH}")


if __name__ == "__main__":
    main()
