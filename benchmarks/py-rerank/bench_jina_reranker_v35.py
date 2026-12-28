"""
Benchmarks jinaai/jina-reranker-v3.5 (0.6B listwise, CC-BY-NC-4.0, ungated)
on GTX 1660 SUPER CUDA in float32 (verified faster than fp16 on TU116/cu132).

Preserves FULL candidate text (no premature 512-token truncation — model's
native rerank() supports max_doc_length=8192, max_query_length=1024).
Pairs with Qwen3-Embedding-0.6B top-20 (primary) and Octen-Embedding-4B top-20.
"""
import gc
import json
import math
import time
from pathlib import Path

import torch
from transformers import AutoModel

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
CORPUS_PATH = ROOT / "data" / "corpus.json"
CAND_PATH = BENCH_DIR / "results" / "top20-candidates.json"
OUT_PATH = BENCH_DIR / "results" / "results-jina-reranker-v35.json"


def p(*args, **kwargs):
    print(*args, flush=True, **kwargs)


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


def main():
    assert torch.cuda.is_available(), "CUDA required!"
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    doc_map = {
        c["id"]: f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}"
        for c in corpus
    }
    cands_all = json.loads(CAND_PATH.read_text(encoding="utf-8"))["candidates"]

    model_id = "jinaai/jina-reranker-v3.5"
    p(f"GPU: {torch.cuda.get_device_name(0)} | PyTorch {torch.__version__}")
    p(f"Loading {model_id} (dtype=float32, attn_implementation=sdpa)...")
    torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    model = AutoModel.from_pretrained(
        model_id,
        dtype=torch.float32,
        trust_remote_code=True,
        attn_implementation="sdpa",
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"Loaded in {load_ms/1000:.1f}s | baseVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

    # Sanity check
    sc = model.rerank("What encryption protects data at rest?", [
        "All customer data is encrypted at rest using AES-256.",
        "Our office is located in downtown Seattle with bike parking.",
    ])
    p(f"Sanity: {[(x['index'], round(float(x['relevance_score']), 4)) for x in sc]}")

    results = []
    per_query_outputs = {}

    for key in ["qwen3_0.6b", "octen_4b"]:
        cdata = cands_all[key]
        queries = cdata["queries"]
        p(f"\n=== Reranking {key} top-20 ({len(queries)} queries, FULL text up to 8192 tokens/doc) ===")

        # Warmup 1 short call
        model.rerank(queries[0]["queryText"], [doc_map[x["id"]] for x in queries[0]["top20"][:2]])
        torch.cuda.synchronize()
        torch.cuda.reset_peak_memory_stats()

        rows, by_type, per_q, lats = [], {}, [], []
        oom_fallbacks = 0
        for idx, q in enumerate(queries):
            cands = q["top20"]
            docs = [doc_map[x["id"]] for x in cands]
            torch.cuda.synchronize()
            tq = time.perf_counter()
            try:
                with torch.inference_mode():
                    out = model.rerank(q["queryText"], docs, top_n=len(docs))
                scores = [0.0] * len(docs)
                for item in out:
                    scores[item["index"]] = float(item["relevance_score"])
            except torch.OutOfMemoryError:
                oom_fallbacks += 1
                gc.collect()
                torch.cuda.empty_cache()
                # Score in smaller blocks (5 docs, falling back to 2 if still tight)
                # Note: jina-reranker-v3.5 relevance_score is cosine similarity in [-1, 1].
                scores = [0.0] * len(docs)
                start = 0
                block = 5
                with torch.inference_mode():
                    while start < len(docs):
                        sub = docs[start:start+block]
                        try:
                            out = model.rerank(q["queryText"], sub, top_n=len(sub))
                            for item in out:
                                scores[start + item["index"]] = float(item["relevance_score"])
                            start += len(sub)
                        except torch.OutOfMemoryError:
                            gc.collect()
                            torch.cuda.empty_cache()
                            if block == 1:
                                # Truncate extreme outlier doc only as last resort
                                out = model.rerank(q["queryText"], [docs[start][:12000]], top_n=1)
                                scores[start] = float(out[0]["relevance_score"])
                                start += 1
                            else:
                                block = max(1, block // 2)
            torch.cuda.synchronize()
            lats.append((time.perf_counter() - tq) * 1000.0)

            order = sorted(range(len(cands)), key=lambda j: scores[j], reverse=True)
            ranked = [cands[i]["id"] for i in order]
            rerank_pos = {cands[i]["id"]: pos + 1 for pos, i in enumerate(order)}
            m = metrics_for_ranking(ranked, q["expectedSectionIds"])
            rows.append(m)
            qt = q.get("queryType", "unknown")
            by_type.setdefault(qt, []).append(m)
            per_q.append({
                "id": q["id"], "queryType": qt, "top5": ranked[:5],
                "expected": q["expectedSectionIds"], "mrr5": round(m["mrrAt5"], 4),
                "recall5": round(m["recallAt5"], 4), "hit1": m["hitRateAt1"],
                "top20Scored": [
                    {
                        "id": cands[i]["id"],
                        "denseRank": i + 1,
                        "denseScore": cands[i]["score"],
                        "rerankRank": rerank_pos[cands[i]["id"]],
                        "rerankScore": round(scores[i], 6),
                    }
                    for i in order
                ],
            })
            if idx == 0 or (idx + 1) % 10 == 0:
                p(f"  [{key}] {idx+1}/{len(queries)} | avg={sum(lats)/len(lats):.1f}ms/q | last={lats[-1]:.1f}ms | peakVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB | oomFallbacks={oom_fallbacks}")

        summary = summarize(rows)
        avg_ms = round(sum(lats) / len(lats), 2)
        p95_ms = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
        vram = round(torch.cuda.max_memory_allocated() / 1e9, 2)
        p(
            f"[{key}] R@1={summary['recallAt1']*100:.1f}% R@3={summary['recallAt3']*100:.1f}% "
            f"R@5={summary['recallAt5']*100:.1f}% Hit@1={summary['hitRateAt1']*100:.1f}% "
            f"Hit@5={summary['hitRateAt5']*100:.1f}% MRR@5={summary['mrrAt5']:.3f} "
            f"NDCG@5={summary['ndcgAt5']:.3f} avgQ={avg_ms:.1f}ms p95={p95_ms:.1f}ms peakVRAM={vram:.2f}GB oomFallbacks={oom_fallbacks}"
        )
        name = f"jina-reranker-v3.5 (fp32 listwise) on {cdata['name']} top-20"
        results.append({
            "name": name,
            "rerankerName": "jina-reranker-v3.5 (fp32 listwise)",
            "modelId": model_id,
            "license": "CC-BY-NC-4.0 (NON-COMMERCIAL)",
            "dtype": "fp32",
            "baseRetriever": key,
            "baseRecallAt20": cdata["recallAt20"],
            "metrics": summary,
            "byQueryType": {k: summarize(v) for k, v in by_type.items()},
            "loadMs": round(load_ms, 1),
            "avgRerankLatencyMs": avg_ms,
            "p95RerankLatencyMs": p95_ms,
            "peakVramGB": vram,
            "oomFallbacks": oom_fallbacks,
            "sanityCheck": [(int(x["index"]), round(float(x["relevance_score"]), 4)) for x in sc],
            "notes": "Native LBNL listwise rerank(), full text (max_doc_length=8192, max_query_length=1024), fp32 faster than fp16 on TU116/cu132. CC-BY-NC-4.0 non-commercial!",
        })
        per_query_outputs[name] = per_q

        # Also evaluate RRF fusion (dense rank + reranker rank, k=60)
        for label_f, w_dense, w_rerank in [("RRF 1:1", 1.0, 1.0), ("RRF 2:1 dense", 2.0, 1.0)]:
            f_rows = []
            for pq_item in per_q:
                fused = sorted(
                    pq_item["top20Scored"],
                    key=lambda x: w_dense / (60.0 + x["denseRank"]) + w_rerank / (60.0 + x["rerankRank"]),
                    reverse=True,
                )
                f_rows.append(metrics_for_ranking([x["id"] for x in fused], pq_item["expected"]))
            f_sum = summarize(f_rows)
            p(
                f"  [{key} + {label_f}] R@1={f_sum['recallAt1']*100:.1f}% R@3={f_sum['recallAt3']*100:.1f}% "
                f"R@5={f_sum['recallAt5']*100:.1f}% Hit@1={f_sum['hitRateAt1']*100:.1f}% "
                f"Hit@5={f_sum['hitRateAt5']*100:.1f}% MRR@5={f_sum['mrrAt5']:.3f} NDCG@5={f_sum['ndcgAt5']:.3f}"
            )
            results[-1].setdefault("fusionComparisons", {})[label_f] = f_sum

    OUT_PATH.write_text(json.dumps({
        "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gpu": torch.cuda.get_device_name(0),
        "torchVersion": torch.__version__,
        "results": results,
        "perQueryOutputs": per_query_outputs,
    }, indent=2), encoding="utf-8")
    p(f"\nSaved {OUT_PATH}")


if __name__ == "__main__":
    main()
