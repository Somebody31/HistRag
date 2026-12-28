"""
Benchmark google/embeddinggemma-2 (official Apache 2.0, ungated) on GTX 1660 SUPER CUDA.
Uses float32 (EmbeddingGemma activations do not support fp16 on Turing sm_75 without bf16).
"""
import gc
import json
import math
import time
from pathlib import Path

import torch
from sentence_transformers import SentenceTransformer

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
OUT_PATH = BENCH_DIR / "results" / "results-gemma2-cuda.json"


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
    corpus = json.loads((ROOT / "data" / "corpus.json").read_text(encoding="utf-8"))
    eval_pairs = json.loads((ROOT / "data" / "eval_pairs.json").read_text(encoding="utf-8"))
    doc_ids = [c["id"] for c in corpus]
    doc_texts = [f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}" for c in corpus]
    query_texts = [f"{p['sectionTitle'].strip()}\n\n{p['queryText'].strip()}" for p in eval_pairs]

    # Match exact official prompts from config_sentence_transformers.json
    q_prefix = "task: search result | query: "
    d_prefix = "title: none | text: "

    model_id = "google/embeddinggemma-2"
    print(f"Loading {model_id} on CUDA (float32)...")
    torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    model = SentenceTransformer(model_id, device="cuda", model_kwargs={"dtype": torch.float32})
    model.max_seq_length = 512
    load_ms = (time.perf_counter() - t0) * 1000.0
    print(f"Loaded in {load_ms/1000:.1f}s | peakVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

    # Sanity check
    s_q = model.encode([q_prefix + "What encryption standards protect data at rest?"], normalize_embeddings=True)
    s_d = model.encode([
        d_prefix + "All customer data is encrypted at rest using AES-256.",
        d_prefix + "Our office is located in downtown Seattle with bike parking.",
    ], normalize_embeddings=True)
    print(f"Sanity dim={s_q.shape[1]} sim(AES)={float((s_q @ s_d[0]).item()):.3f} sim(Seattle)={float((s_q @ s_d[1]).item()):.3f}")

    # Index
    t1 = time.perf_counter()
    doc_vecs = model.encode(
        [d_prefix + t for t in doc_texts],
        batch_size=2,
        normalize_embeddings=True,
        show_progress_bar=False,
        convert_to_tensor=True,
    )
    torch.cuda.synchronize()
    idx_ms = (time.perf_counter() - t1) * 1000.0
    print(f"Indexed {len(doc_texts)} sections in {idx_ms/1000:.1f}s | peakVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

    # Single-query latency + scoring
    lats = []
    rows = []
    per_q = []
    for i, qt in enumerate(query_texts):
        torch.cuda.synchronize()
        tq = time.perf_counter()
        qv = model.encode([q_prefix + qt], normalize_embeddings=True, show_progress_bar=False, convert_to_tensor=True)
        sims = (qv @ doc_vecs.T).squeeze(0)
        order = torch.argsort(sims, descending=True).tolist()
        torch.cuda.synchronize()
        lats.append((time.perf_counter() - tq) * 1000.0)
        ranked = [doc_ids[idx] for idx in order]
        m = metrics_for_ranking(ranked, eval_pairs[i]["expectedSectionIds"])
        rows.append(m)
        per_q.append({
            "id": eval_pairs[i]["id"],
            "queryType": eval_pairs[i].get("queryType", "unknown"),
            "top5": ranked[:5],
            "expected": eval_pairs[i]["expectedSectionIds"],
            "mrr5": round(m["mrrAt5"], 4),
            "recall5": round(m["recallAt5"], 4),
            "hit1": m["hitRateAt1"],
        })

    summary = summarize(rows)
    avg_q = round(sum(lats) / len(lats), 2)
    p95_q = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
    vram = round(torch.cuda.max_memory_allocated() / 1e9, 2)
    print(
        f"DENSE -> R@1={summary['recallAt1']*100:.1f}% R@3={summary['recallAt3']*100:.1f}% "
        f"R@5={summary['recallAt5']*100:.1f}% Hit@1={summary['hitRateAt1']*100:.1f}% "
        f"Hit@5={summary['hitRateAt5']*100:.1f}% MRR@5={summary['mrrAt5']:.3f} "
        f"NDCG@5={summary['ndcgAt5']:.3f} avgQ={avg_q:.1f}ms peakVRAM={vram:.2f}GB"
    )
    OUT_PATH.write_text(json.dumps({
        "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gpu": torch.cuda.get_device_name(0),
        "results": [{
            "name": "embeddinggemma-2 (PyTorch CUDA fp32, dense)",
            "modelId": model_id,
            "runtime": "Python PyTorch CUDA (float32)",
            "dtype": "fp32",
            "dims": int(s_q.shape[1]),
            "metrics": summary,
            "loadMs": round(load_ms, 1),
            "indexBuildMs": round(idx_ms, 1),
            "avgQueryLatencyMs": avg_q,
            "p95QueryLatencyMs": p95_q,
            "peakVramGB": vram,
            "sanityCheck": {
                "simGood": round(float((s_q @ s_d[0]).item()), 4),
                "simBad": round(float((s_q @ s_d[1]).item()), 4),
            },
        }],
        "perQueryOutputs": {"embeddinggemma-2 (PyTorch CUDA fp32, dense)": per_q},
    }, indent=2), encoding="utf-8")
    print(f"Saved {OUT_PATH}")
    del model
    gc.collect()
    torch.cuda.empty_cache()


if __name__ == "__main__":
    main()
