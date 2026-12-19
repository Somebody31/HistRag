import fs from "node:fs";
import path from "node:path";
import { env, pipeline } from "@huggingface/transformers";
import { BM25Index } from "./bm25.js";
import { chunkBySection, type CorpusItem } from "./chunker.js";
import {
  averageMetrics,
  cosineSimilarity,
  hitRateAtK,
  ndcgAtK,
  recallAtK,
  reciprocalRankAtK,
  weightedScoreFusion,
} from "./metrics.js";

env.cacheDir = path.resolve(import.meta.dirname, ".cache/hf");

interface EvalPair {
  id: string;
  sectionTitle: string;
  queryText: string;
  expectedSectionIds: string[];
}

async function runModel(
  modelId: string,
  dtype: "fp32" | "q8",
  pooling: "cls" | "mean",
  queryPrefix: string,
  corpus: CorpusItem[],
  evalPairs: EvalPair[],
  bScores: ReturnType<BM25Index["search"]>[],
  weights: number[],
) {
  const chunks = chunkBySection(corpus);
  const texts = chunks.map((c) => c.text);
  const ids = chunks.map((c) => c.chunkId);
  const qs = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);

  const ext = await pipeline("feature-extraction", modelId, { dtype });
  const embedAll = async (arr: string[], prefix: string, bs: number) => {
    const out: Float32Array[] = [];
    for (let i = 0; i < arr.length; i += bs) {
      const t = await ext(
        arr.slice(i, i + bs).map((x) => prefix + x),
        { pooling, normalize: true },
      );
      const [n, d] = t.dims;
      const f = t.data as Float32Array;
      for (let j = 0; j < n; j++) out.push(Float32Array.from(f.subarray(j * d, (j + 1) * d)));
    }
    return out;
  };
  const cVecs = await embedAll(texts, "", 32);
  const qVecs = await embedAll(qs, queryPrefix, 16);

  for (const wDense of weights) {
    const ms = qVecs.map((qv, i) => {
      const dRanked = cVecs
        .map((cv, j) => ({ id: ids[j], score: cosineSimilarity(qv, cv) }))
        .sort((a, b) => b.score - a.score);
      const ranked = (wDense === 1 ? dRanked : weightedScoreFusion(dRanked, bScores[i], wDense)).map(
        (x) => x.id,
      );
      const exp = new Set(evalPairs[i].expectedSectionIds);
      return {
        recallAt1: recallAtK(ranked, exp, 1),
        recallAt3: recallAtK(ranked, exp, 3),
        recallAt5: recallAtK(ranked, exp, 5),
        hitRateAt1: hitRateAtK(ranked, exp, 1),
        hitRateAt3: hitRateAtK(ranked, exp, 3),
        hitRateAt5: hitRateAtK(ranked, exp, 5),
        mrrAt5: reciprocalRankAtK(ranked, exp, 5),
        ndcgAt5: ndcgAtK(ranked, exp, 5),
      };
    });
    const avg = averageMetrics(ms);
    console.log(
      `${modelId} (${dtype}, pool=${pooling}, wDense=${wDense}) -> R@1=${(avg.recallAt1 * 100).toFixed(1)}% R@3=${(avg.recallAt3 * 100).toFixed(1)}% R@5=${(avg.recallAt5 * 100).toFixed(1)}% Hit@1=${(avg.hitRateAt1 * 100).toFixed(1)}% Hit@5=${(avg.hitRateAt5 * 100).toFixed(1)}% MRR@5=${avg.mrrAt5.toFixed(3)} NDCG@5=${avg.ndcgAt5.toFixed(3)}`,
    );
  }
  await ext.dispose();
}

async function main() {
  const corpus: CorpusItem[] = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../data/corpus.json"), "utf8"),
  );
  const evalPairs: EvalPair[] = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../data/eval_pairs.json"), "utf8"),
  );
  const chunks = chunkBySection(corpus);
  const qs = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);
  const bm25 = new BM25Index(chunks.map((c) => ({ id: c.chunkId, text: c.text })));
  const bScores = qs.map((q) => bm25.search(q));

  // 1. Check bge-small q8 with weighted hybrid fusion (0.7/0.3 and 0.5/0.5)
  await runModel(
    "Xenova/bge-small-en-v1.5",
    "q8",
    "cls",
    "Represent this sentence for searching relevant passages: ",
    corpus,
    evalPairs,
    bScores,
    [1, 0.7, 0.5],
  );
  // 2. Check gte-small with weighted hybrid fusion (0.7/0.3) just to compare top-2 dense winners
  await runModel("Xenova/gte-small", "fp32", "mean", "", corpus, evalPairs, bScores, [1, 0.7]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
