"""
Follow-up test of Qwen/Qwen3-Reranker-0.6B (fp32, Apache-2.0) on Qwen3-Embedding-0.6B
top-20 with all 3 fixes from @codex-auditor's #49 audit:
  1. max_length = 1536 (eliminates 512-token cutoff on long policy clauses)
  2. Custom HistRag instruction favoring concrete operational clauses over generic Overviews
  3. Saves ALL 20 scores & ranks and reports pure rerank, RRF (1:1), and RRF (2:1 dense).

Uses logits_to_keep=1 and adaptive batch size (bs=2, falling back to bs=1 on OOM)
to stay safely inside GTX 1660 SUPER 6 GiB VRAM in float32.
"""
import gc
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
OUT_PATH = BENCH_DIR / "results" / "results-qwen3-reranker-06b-fixed.json"

CUSTOM_TASK = (
    "Given a target compliance/security policy section to draft or an RFP security "
    "questionnaire item, judge whether this historical section provides concrete "
    "operational policies, procedures, controls, or specific facts that directly "
    "answer or support drafting it (prefer specific operational clauses over generic "
    "Overview/Background introductions)."
)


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
    cdata = json.loads(CAND_PATH.read_text(encoding="utf-8"))["candidates"]["qwen3_0.6b"]
    queries = cdata["queries"]

    model_id = "Qwen/Qwen3-Reranker-0.6B"
    p(f"GPU: {torch.cuda.get_device_name(0)} | PyTorch {torch.__version__}")
    p(f"Loading {model_id} (fp32, max_length=1536, logits_to_keep=1, custom HistRag instruction)...")
    torch.cuda.reset_peak_memory_stats()
    t0 = time.perf_counter()
    tok = AutoTokenizer.from_pretrained(model_id, padding_side="left")
    model = AutoModelForCausalLM.from_pretrained(
        model_id, dtype=torch.float32, attn_implementation="sdpa"
    ).cuda().eval()
    load_ms = (time.perf_counter() - t0) * 1000.0
    p(f"Loaded in {load_ms/1000:.1f}s | baseVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB")

    t_no = tok.convert_tokens_to_ids("no")
    t_yes = tok.convert_tokens_to_ids("yes")
    prefix = (
        '<|im_start|>system\nJudge whether the Document meets the requirements based on the Query '
        'and the Instruct provided. Note that the answer can only be "yes" or "no".<|im_end|>\n'
        '<|im_start|>user\n'
    )
    suffix = "<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n"
    p_toks = tok.encode(prefix, add_special_tokens=False)
    s_toks = tok.encode(suffix, add_special_tokens=False)
    max_len = 1536
    max_body = max_len - len(p_toks) - len(s_toks)
    oom_fallbacks = 0
    truncated_pairs = 0

    @torch.inference_mode()
    def score_batch(batch_pairs):
        nonlocal truncated_pairs
        enc = tok(batch_pairs, padding=False, truncation=False, return_attention_mask=False)
        for j, ids in enumerate(enc["input_ids"]):
            if len(ids) > max_body:
                truncated_pairs += 1
                enc["input_ids"][j] = ids[:max_body]
        enc["input_ids"] = [p_toks + ids + s_toks for ids in enc["input_ids"]]
        padded = tok.pad(enc, padding=True, return_tensors="pt").to("cuda")
        logits = model(**padded, logits_to_keep=1).logits[:, -1, :]
        pair_logits = torch.stack([logits[:, t_no], logits[:, t_yes]], dim=1).float()
        return torch.nn.functional.log_softmax(pair_logits, dim=1)[:, 1].exp().cpu().tolist()

    @torch.inference_mode()
    def score_fn(query, docs):
        nonlocal oom_fallbacks
        pairs = [f"<Instruct>: {CUSTOM_TASK}\n<Query>: {query}\n<Document>: {d}" for d in docs]
        scores = []
        i = 0
        while i < len(pairs):
            bs = 2
            chunk = pairs[i:i+bs]
            try:
                scores.extend(score_batch(chunk))
                i += len(chunk)
            except torch.OutOfMemoryError:
                oom_fallbacks += 1
                gc.collect()
                torch.cuda.empty_cache()
                for single in chunk:
                    scores.extend(score_batch([single]))
                i += len(chunk)
        return scores

    # Sanity check
    sc = score_fn("What encryption protects data at rest?", [
        "All customer data is encrypted at rest using AES-256.",
        "Our office is located in downtown Seattle with bike parking.",
    ])
    p(f"Sanity: AES={sc[0]:.4f} Seattle={sc[1]:.4f}")

    # Reset truncation counter after sanity check
    truncated_pairs = 0
    torch.cuda.reset_peak_memory_stats()

    rows, by_type, per_q, lats = [], {}, [], []
    for idx, q in enumerate(queries):
        cands = q["top20"]
        docs = [doc_map[x["id"]] for x in cands]
        torch.cuda.synchronize()
        tq = time.perf_counter()
        scores = score_fn(q["queryText"], docs)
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
            p(f"  [qwen3_0.6b] {idx+1}/{len(queries)} | avg={sum(lats)/len(lats):.1f}ms/q | trunc={truncated_pairs} | peakVRAM={torch.cuda.max_memory_allocated()/1e9:.2f}GB | oom={oom_fallbacks}")

    pure_sum = summarize(rows)
    avg_ms = round(sum(lats) / len(lats), 2)
    p95_ms = round(sorted(lats)[min(len(lats) - 1, int(0.95 * len(lats)))], 2)
    vram = round(torch.cuda.max_memory_allocated() / 1e9, 2)
    p(
        f"[PURE RERANK] R@1={pure_sum['recallAt1']*100:.1f}% R@3={pure_sum['recallAt3']*100:.1f}% "
        f"R@5={pure_sum['recallAt5']*100:.1f}% Hit@1={pure_sum['hitRateAt1']*100:.1f}% "
        f"Hit@5={pure_sum['hitRateAt5']*100:.1f}% MRR@5={pure_sum['mrrAt5']:.3f} "
        f"NDCG@5={pure_sum['ndcgAt5']:.3f} avgQ={avg_ms:.1f}ms p95={p95_ms:.1f}ms "
        f"peakVRAM={vram:.2f}GB trunc={truncated_pairs}/1000"
    )

    fusions = {}
    for label_f, wd, wr in [("RRF 1:1", 1.0, 1.0), ("RRF 2:1 dense", 2.0, 1.0)]:
        f_rows, f_bt = [], {}
        for pq_item in per_q:
            fused = sorted(
                pq_item["top20Scored"],
                key=lambda x: wd / (60.0 + x["denseRank"]) + wr / (60.0 + x["rerankRank"]),
                reverse=True,
            )
            m = metrics_for_ranking([x["id"] for x in fused], pq_item["expected"])
            f_rows.append(m)
            f_bt.setdefault(pq_item["queryType"], []).append(m)
        fs = summarize(f_rows)
        fusions[label_f] = {"metrics": fs, "byQueryType": {k: summarize(v) for k, v in f_bt.items()}}
        p(
            f"[{label_f}] R@1={fs['recallAt1']*100:.1f}% R@3={fs['recallAt3']*100:.1f}% "
            f"R@5={fs['recallAt5']*100:.1f}% Hit@1={fs['hitRateAt1']*100:.1f}% "
            f"Hit@5={fs['hitRateAt5']*100:.1f}% MRR@5={fs['mrrAt5']:.3f} NDCG@5={fs['ndcgAt5']:.3f}"
        )

    OUT_PATH.write_text(json.dumps({
        "runDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "gpu": torch.cuda.get_device_name(0),
        "torchVersion": torch.__version__,
        "modelId": model_id,
        "license": "Apache-2.0",
        "dtype": "fp32",
        "maxLength": max_len,
        "customInstruction": CUSTOM_TASK,
        "baseRetriever": "qwen3_0.6b",
        "baseRecallAt20": cdata["recallAt20"],
        "truncatedPairsOutOf1000": truncated_pairs,
        "oomFallbacks": oom_fallbacks,
        "loadMs": round(load_ms, 1),
        "avgRerankLatencyMs": avg_ms,
        "p95RerankLatencyMs": p95_ms,
        "peakVramGB": vram,
        "sanityCheck": {"AES": round(sc[0], 4), "Seattle": round(sc[1], 4)},
        "pureRerank": {"metrics": pure_sum, "byQueryType": {k: summarize(v) for k, v in by_type.items()}},
        "fusionComparisons": fusions,
        "perQueryOutputs": per_q,
    }, indent=2), encoding="utf-8")
    p(f"Saved {OUT_PATH}")


if __name__ == "__main__":
    main()
