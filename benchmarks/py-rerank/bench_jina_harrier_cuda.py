"""
Official PyTorch CUDA benchmark on GTX 1660 SUPER (TU116 sm_75, 6 GiB VRAM) for:
  1. jinaai/jina-embeddings-v5-text-small-retrieval (pre-merged retrieval weights
     of jinaai/jina-embeddings-v5-text-small, cc-by-nc-4.0, 1024d, last_token)
  2. microsoft/harrier-oss-v1-0.6b (official MIT weights, 1024d, last_token)

Uses float32 (verified faster than fp16 on TU116/cu132) after a quick sanity warmup.
Saves benchmarks/results/results-jina-harrier-cuda.json (dense + hybrid 0.7/0.3 and 0.8/0.2).
"""
import gc
import json
import math
import re
import time
from pathlib import Path

import torch
from sentence_transformers import SentenceTransformer

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
OUT_PATH = BENCH_DIR / "results" / "results-jina-harrier-cuda.json"

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in",
    "into", "is", "it", "no", "not", "of", "on", "or", "such", "that", "the",
    "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
    "from", "have", "has", "had", "were", "which", "who", "whom", "what", "when",
    "where", "how", "why", "can", "could", "should", "would", "shall", "may", "might",
    "do", "does", "did", "we", "our", "you", "your", "all", "any", "each", "also",
}


def p(*args, **kwargs):
    print(*args, flush=True, **kwargs)


def tokenize(text):
    return [t for t in re.split(r"[^a-z0-9]+", text.lower()) if len(t) > 1 and t not in STOPWORDS]


def build_bm25(doc_ids, doc_texts, k1=1.5, b=0.75):
    N = len(doc_texts)
    tfs, lens, df = [], [], {}
    for txt in doc_texts:
        toks = tokenize(txt)
        tf = {}
        for t in toks:
            tf[t] = tf.get(t, 0) + 1
        for t in tf:
            df[t] = df.get(t, 0) + 1
        tfs.append(tf)
        lens.append(len(toks))
    avgdl = sum(lens) / N
    idf = {t: math.log((N - c + 0.5) / (c + 0.5) + 1.0) for t, c in df.items()}

    def search(query):
        q_terms = set(tokenize(query))
        scores = []
        for i in range(N):
            tfm = tfs[i]
            norm = k1 * (1.0 - b + b * (lens[i] / avgdl))
            sc = 0.0
            for t in q_terms:
                tf = tfm.get(t)
                if tf:
                    sc += idf.get(t, 0.0) * ((tf * (k1 + 1.0)) / (tf + norm))
            scores.append((doc_ids[i], sc))
        scores.sort(key=lambda x: x[1], reverse=True)
        return scores

    return search


def fuse_weighted(dense_scores, bm25_scores, w_dense):
    def norm(items):
        vals = [s for _, s in items]
        lo, hi = min(vals), max(vals)
        sp = hi - lo
        return {doc_id: ((s - lo) / sp if sp > 0 else 0.0) for doc_id, s in items}
    dm = norm(dense_scores)
    bm = norm(bm25_scores)
    all_ids = set(dm) | set(bm)
    out = [(i, w_dense * dm.get(i, 0.0) + (1.0 - w_dense) * bm.get(i, 0.0)) for i in all_ids]
    out.sort(key=lambda x: x[1], reverse=True)
    return out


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


def eval_rankings(ranked_lists, eval_pairs):
    rows, by_type, per_q = [], {}, []
    for i, ep in enumerate(eval_pairs):
        rk = ranked_lists[i]
        m = metrics_for_ranking(rk, ep["expectedSectionIds"])
        rows.append(m)
        qt = ep.get("queryType", "unknown")
        by_type.setdefault(qt, []).append(m)
        per_q.append({
            "id": ep["id"], "queryType": qt, "top5": rk[:5],
            "expected": ep["expectedSectionIds"], "mrr5": round(m["mrrAt5"], 4),
            "recall5": round(m["recallAt5"], 4), "hit1": m["hitRateAt1"],
        })
    return summarize(rows), {k: summarize(v) for k, v in by_type.items()}, per_q


def clear_gpu():
    gc.collect()
    torch.cuda.empty_cache()
    torch.cuda.reset_peak_memory_stats()


def run_model(spec, doc_ids, doc_texts, query_texts, eval_pairs, bm25_scores):
    p(f"\n=== {spec['label']} ({spec['modelId']}) ===")
    clear_gpu()
    t0 = time.perf_counter()
    model = SentenceTransformer(
        spec["modelId"],
        device="cuda",
        model_kwargs={"dtype": torch.float32, "attn_implementation": "sdpa"},
    )
    model.max_seq_length = spec["maxSeqLen"]
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"  Loaded in {load_ms/1000:.1f}s | max_seq_len={model.max_seq_length} | VRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

    # Sanity check with exact official prefixes
    s_q = model.encode([spec["queryPrefix"] + "What encryption standards protect data at rest?"], normalize_embeddings=True)
    s_d = model.encode([
        spec["docPrefix"] + "All customer data is encrypted at rest using AES-256.",
        spec["docPrefix"] + "Our office is located in downtown Seattle with bike parking.",
    ], normalize_embeddings=True)
    sim_good = float((s_q @ s_d[0]).item())
    sim_bad = float((s_q @ s_d[1]).item())
    dims = int(s_q.shape[1])
    p(f"  Sanity: dim={dims} sim(AES)={sim_good:.3f} sim(Seattle)={sim_bad:.3f}")

    # Index corpus
    torch.cuda.synchronize()
    ti = time.perf_counter()
    doc_vecs = model.encode(
        [spec["docPrefix"] + t for t in doc_texts],
        batch_size=spec["batchSize"],
        normalize_embeddings=True,
        show_progress_bar=False,
        convert_to_tensor=True,
    )
    torch.cuda.synchronize()
    idx_ms = (time.perf_counter() - ti) * 1000.0
    vram_gb = round(torch.cuda.max_memory_allocated() / 1e9, 2)
    p(f"  Indexed {len(doc_texts)} sections in {idx_ms/1000:.1f}s | peakVRAM={vram_gb:.2f}GB")

    # Query timing + scoring
    dense_scores_all, q_lats = [], []
    for i, qt in enumerate(query_texts):
        torch.cuda.synchronize()
        tq = time.perf_counter()
        qv = model.encode([spec["queryPrefix"] + qt], normalize_embeddings=True, show_progress_bar=False, convert_to_tensor=True)
        sims = (qv @ doc_vecs.T).squeeze(0)
        order = torch.argsort(sims, descending=True).tolist()
        vals = sims.tolist()
        torch.cuda.synchronize()
        q_lats.append((time.perf_counter() - tq) * 1000.0)
        dense_scores_all.append([(doc_ids[idx], vals[idx]) for idx in order])

    avg_q = round(sum(q_lats) / len(q_lats), 2)
    p95_q = round(sorted(q_lats)[min(len(q_lats) - 1, int(0.95 * len(q_lats)))], 2)

    results, pq = [], {}
    d_sum, d_bt, d_pq = eval_rankings([[x[0] for x in ds] for ds in dense_scores_all], eval_pairs)
    d_name = f"{spec['label']} (dense)"
    pq[d_name] = d_pq
    results.append({
        "name": d_name, "modelId": spec["modelId"], "license": spec["license"],
        "runtime": "Python PyTorch CUDA (float32)", "dtype": "fp32", "dims": dims,
        "pooling": spec["pooling"], "queryPrefix": spec["queryPrefix"], "docPrefix": spec["docPrefix"],
        "maxSeqLen": spec["maxSeqLen"], "weightDense": 1.0, "metrics": d_sum, "byQueryType": d_bt,
        "loadMs": round(load_ms, 1), "indexBuildMs": round(idx_ms, 1),
        "avgQueryLatencyMs": avg_q, "p95QueryLatencyMs": p95_q, "peakVramGB": vram_gb,
        "sanityCheck": {"simGood": round(sim_good, 4), "simBad": round(sim_bad, 4)},
        "notes": spec["notes"],
    })
    p(
        f"  DENSE -> R@1={d_sum['recallAt1']*100:.1f}% R@3={d_sum['recallAt3']*100:.1f}% "
        f"R@5={d_sum['recallAt5']*100:.1f}% Hit@1={d_sum['hitRateAt1']*100:.1f}% "
        f"Hit@5={d_sum['hitRateAt5']*100:.1f}% MRR@5={d_sum['mrrAt5']:.3f} "
        f"NDCG@5={d_sum['ndcgAt5']:.3f} avgQ={avg_q:.1f}ms"
    )

    for wd in [0.7, 0.8]:
        h_ranked = [[x[0] for x in fuse_weighted(dense_scores_all[i], bm25_scores[i], wd)] for i in range(len(eval_pairs))]
        h_sum, h_bt, h_pq = eval_rankings(h_ranked, eval_pairs)
        h_name = f"{spec['label']} + BM25 ({wd}/{round(1-wd,1)})"
        pq[h_name] = h_pq
        results.append({
            "name": h_name, "modelId": spec["modelId"], "license": spec["license"],
            "runtime": "Python PyTorch CUDA (float32)", "dtype": "fp32", "dims": dims,
            "pooling": spec["pooling"], "queryPrefix": spec["queryPrefix"], "docPrefix": spec["docPrefix"],
            "maxSeqLen": spec["maxSeqLen"], "weightDense": wd, "metrics": h_sum, "byQueryType": h_bt,
            "loadMs": round(load_ms, 1), "indexBuildMs": round(idx_ms, 1),
            "avgQueryLatencyMs": avg_q, "p95QueryLatencyMs": p95_q, "peakVramGB": vram_gb,
            "notes": spec["notes"],
        })
        p(
            f"  HYBRID {wd}/{round(1-wd,1)} -> R@1={h_sum['recallAt1']*100:.1f}% R@3={h_sum['recallAt3']*100:.1f}% "
            f"R@5={h_sum['recallAt5']*100:.1f}% Hit@1={h_sum['hitRateAt1']*100:.1f}% "
            f"Hit@5={h_sum['hitRateAt5']*100:.1f}% MRR@5={h_sum['mrrAt5']:.3f} NDCG@5={h_sum['ndcgAt5']:.3f}"
        )

    del model, doc_vecs
    clear_gpu()
    return results, pq


def main():
    assert torch.cuda.is_available(), "CUDA required!"
    p(f"GPU: {torch.cuda.get_device_name(0)} | PyTorch {torch.__version__}")
    corpus = json.loads((ROOT / "data" / "corpus.json").read_text(encoding="utf-8"))
    eval_pairs = json.loads((ROOT / "data" / "eval_pairs.json").read_text(encoding="utf-8"))
    doc_ids = [c["id"] for c in corpus]
    doc_texts = [f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}" for c in corpus]
    query_texts = [f"{ep['sectionTitle'].strip()}\n\n{ep['queryText'].strip()}" for ep in eval_pairs]

    bm25_search = build_bm25(doc_ids, doc_texts)
    bm25_scores = [bm25_search(q) for q in query_texts]

    specs = [
        {
            "label": "harrier-oss-v1-0.6b (official CUDA fp32)",
            "modelId": "microsoft/harrier-oss-v1-0.6b",
            "license": "MIT",
            "pooling": "last_token",
            "queryPrefix": "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ",
            "docPrefix": "",
            "maxSeqLen": 1024,
            "batchSize": 2,
            "notes": "Official Microsoft weights (replaces broken third-party mradermacher GGUF at 0.058 NDCG@5)",
        },
        {
            "label": "jina-embeddings-v5-text-small-retrieval (official CUDA fp32)",
            "modelId": "jinaai/jina-embeddings-v5-text-small-retrieval",
            "license": "CC-BY-NC-4.0 (NON-COMMERCIAL)",
            "pooling": "last_token",
            "queryPrefix": "Query: ",
            "docPrefix": "Document: ",
            "maxSeqLen": 1024,
            "batchSize": 2,
            "notes": "Official pre-merged retrieval weights of jinaai/jina-embeddings-v5-text-small (no trust_remote_code needed; non-commercial license!)",
        },
    ]

    all_results, all_pq, errors = [], {}, []
    for spec in specs:
        try:
            r, pq = run_model(spec, doc_ids, doc_texts, query_texts, eval_pairs, bm25_scores)
            all_results.extend(r)
            all_pq.update(pq)
        except Exception as e:
            p(f"  [FAIL] {spec['modelId']}: {e}")
            errors.append({"model": spec["modelId"], "error": str(e)})
            clear_gpu()

    OUT_PATH.write_text(json.dumps({
        "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gpu": torch.cuda.get_device_name(0),
        "torchVersion": torch.__version__,
        "results": all_results,
        "errors": errors,
        "perQueryOutputs": all_pq,
    }, indent=2), encoding="utf-8")
    p(f"\nSaved {OUT_PATH}")


if __name__ == "__main__":
    main()
