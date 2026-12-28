"""
Runs Qwen/Qwen3-Reranker-0.6B (fp32, Apache-2.0) on GTX 1660 SUPER CUDA
using logits_to_keep=1 so full-vocab logits are ONLY computed on the last token
(saves ~1.45 GB VRAM!) and merges cleanly into benchmarks/results/results-rerank.json.
"""
import json
import math
import time
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

ROOT = Path(__file__).resolve().parents[2]
BENCH_DIR = Path(__file__).resolve().parents[1]
CORPUS_PATH = ROOT / "data" / "corpus.json"
CAND_PATH = BENCH_DIR / "results" / "top20-candidates.json"
OUT_PATH = BENCH_DIR / "results" / "results-rerank.json"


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
    corpus = json.loads(CORPUS_PATH.read_text(encoding="utf-8"))
    doc_map = {c["id"]: f"{c['docTitle'].strip()} | {c['sectionTitle'].strip()}\n\n{c['content'].strip()}" for c in corpus}
    cands_all = json.loads(CAND_PATH.read_text(encoding="utf-8"))["candidates"]

    model_id = "Qwen/Qwen3-Reranker-0.6B"
    p(f"Loading {model_id} (fp32, logits_to_keep=1, bs=4)...")
    torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id, padding_side="left")
    model = AutoModelForCausalLM.from_pretrained(
        model_id, dtype=torch.float32, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"Loaded in {load_ms/1000:.1f}s | VRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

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
        for i in range(0, len(pairs), 4):
            enc = tok(pairs[i:i+4], padding=False, truncation="longest_first", return_attention_mask=False, max_length=max_body)
            enc["input_ids"] = [p_toks + ids + s_toks for ids in enc["input_ids"]]
            padded = tok.pad(enc, padding=True, return_tensors="pt").to("cuda")
            logits = model(**padded, logits_to_keep=1).logits[:, -1, :]
            pair_logits = torch.stack([logits[:, t_no], logits[:, t_yes]], dim=1).float()
            scores.extend(torch.nn.functional.log_softmax(pair_logits, dim=1)[:, 1].exp().cpu().tolist())
        return scores

    # Sanity check
    sc = score_fn("What encryption protects data at rest?", [
        "All customer data is encrypted at rest using AES-256.",
        "Our office is located in downtown Seattle with bike parking.",
    ])
    p(f"Sanity scores: AES={sc[0]:.4f} Seattle={sc[1]:.4f}")

    # Load existing results/results-rerank.json and append cleanly
    bundle = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    bundle["results"] = [r for r in bundle["results"] if r["modelId"] != model_id]
    bundle["errors"] = [e for e in bundle.get("errors", []) if e.get("model") != "Qwen3-Reranker-0.6B"]

    for key, cdata in cands_all.items():
        queries = cdata["queries"]
        rows, by_type, per_q, lats = [], {}, [], []
        for idx, q in enumerate(queries):
            cands = q["top20"]
            docs = [doc_map[x["id"]] for x in cands]
            torch.cuda.synchronize()
            tq = time.perf_counter()
            scores = score_fn(q["queryText"], docs)
            torch.cuda.synchronize()
            lats.append((time.perf_counter() - tq) * 1000.0)
            ranked = [cands[i]["id"] for i in sorted(range(len(cands)), key=lambda j: scores[j], reverse=True)]
            m = metrics_for_ranking(ranked, q["expectedSectionIds"])
            rows.append(m)
            qt = q.get("queryType", "unknown")
            by_type.setdefault(qt, []).append(m)
            per_q.append({"id": q["id"], "queryType": qt, "top5": ranked[:5], "expected": q["expectedSectionIds"], "mrr5": round(m["mrrAt5"], 4), "recall5": round(m["recallAt5"], 4), "hit1": m["hitRateAt1"]})
            if (idx + 1) % 10 == 0 or idx == 0:
                p(f"  [{key}] {idx+1}/{len(queries)} ({sum(lats)/len(lats):.1f} ms/q)")

        summary = summarize(rows)
        avg_ms = round(sum(lats) / len(lats), 2)
        p95_ms = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
        vram = round(torch.cuda.max_memory_allocated() / 1e9, 2)
        p(
            f"[{key}] R@1={summary['recallAt1']*100:.1f}% R@3={summary['recallAt3']*100:.1f}% "
            f"R@5={summary['recallAt5']*100:.1f}% Hit@1={summary['hitRateAt1']*100:.1f}% "
            f"Hit@5={summary['hitRateAt5']*100:.1f}% MRR@5={summary['mrrAt5']:.3f} "
            f"NDCG@5={summary['ndcgAt5']:.3f} avgQ={avg_ms:.1f}ms p95={p95_ms:.1f}ms peakVRAM={vram:.2f}GB"
        )
        name = f"Qwen3-Reranker-0.6B (fp32) on {cdata['name']} top-20"
        bundle["results"].append({
            "name": name, "rerankerName": "Qwen3-Reranker-0.6B (fp32)",
            "modelId": model_id, "license": "Apache-2.0", "dtype": "fp32",
            "baseRetriever": key, "baseRecallAt20": cdata["recallAt20"],
            "metrics": summary, "byQueryType": {k: summarize(v) for k, v in by_type.items()},
            "loadMs": round(load_ms, 1), "avgRerankLatencyMs": avg_ms,
            "p95RerankLatencyMs": p95_ms, "peakVramGB": vram,
            "notes": "Official yes/no log_softmax formula (logits_to_keep=1, max_len=512, bs=4, fp32 faster than fp16 on TU116/cu132)",
        })
        bundle["perQueryOutputs"][name] = per_q

    OUT_PATH.write_text(json.dumps(bundle, indent=2), encoding="utf-8")
    p(f"Updated {OUT_PATH}")


if __name__ == "__main__":
    main()
