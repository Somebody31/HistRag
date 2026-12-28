import fs from "node:fs";
import path from "node:path";
import { AutoConfig, AutoModel, AutoTokenizer, env } from "@huggingface/transformers";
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
  type EvalSummary,
  type ScoredId,
} from "./metrics.js";
import { bytesToMB, formatPct, modelCachePath, round2, round4 } from "./utils.js";

const CACHE_DIR = path.resolve(import.meta.dirname, ".cache/hf");
env.cacheDir = CACHE_DIR;
const MODEL_ID = "onnx-community/embeddinggemma-2-ONNX";
const OUT_PATH = path.resolve(import.meta.dirname, "results/results-gemma2-onnx.json");

interface EvalPair {
  id: string;
  queryType?: string;
  sectionTitle: string;
  queryText: string;
  expectedSectionIds: string[];
}

function l2(a: Float32Array): Float32Array {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  const n = Math.sqrt(s);
  const o = new Float32Array(a.length);
  if (n > 0) for (let i = 0; i < a.length; i++) o[i] = a[i] / n;
  return o;
}

function variantDiskBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const e of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, e.name);
    if (e.isFile()) total += fs.statSync(full).size;
    else if (e.isDirectory() && e.name === "onnx") {
      const files = fs.readdirSync(full);
      for (const f of ["model_quantized.onnx", "model_quantized.onnx_data"]) {
        if (files.includes(f)) total += fs.statSync(path.join(full, f)).size;
      }
    }
  }
  return total;
}

function p95(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
}
function roundSum(s: EvalSummary): EvalSummary {
  return { queries: s.queries, recallAt1: round4(s.recallAt1), recallAt3: round4(s.recallAt3), recallAt5: round4(s.recallAt5), hitRateAt1: round4(s.hitRateAt1), hitRateAt3: round4(s.hitRateAt3), hitRateAt5: round4(s.hitRateAt5), mrrAt5: round4(s.mrrAt5), ndcgAt5: round4(s.ndcgAt5) };
}
function evalAll(rankedLists: string[][], evalPairs: EvalPair[]) {
  const all = [];
  const byType = new Map<string, Array<Omit<EvalSummary, "queries">>>();
  const perQuery = [];
  for (let i = 0; i < evalPairs.length; i++) {
    const p = evalPairs[i];
    const exp = new Set(p.expectedSectionIds);
    const rk = rankedLists[i];
    const m = { recallAt1: recallAtK(rk, exp, 1), recallAt3: recallAtK(rk, exp, 3), recallAt5: recallAtK(rk, exp, 5), hitRateAt1: hitRateAtK(rk, exp, 1), hitRateAt3: hitRateAtK(rk, exp, 3), hitRateAt5: hitRateAtK(rk, exp, 5), mrrAt5: reciprocalRankAtK(rk, exp, 5), ndcgAt5: ndcgAtK(rk, exp, 5) };
    all.push(m);
    const qt = p.queryType ?? "unknown";
    byType.set(qt, [...(byType.get(qt) ?? []), m]);
    perQuery.push({ id: p.id, queryType: qt, top5: rk.slice(0, 5), expected: p.expectedSectionIds, mrr5: round4(m.mrrAt5), recall5: round4(m.recallAt5), hit1: m.hitRateAt1 });
  }
  const byQueryType: Record<string, EvalSummary> = {};
  for (const [k, v] of byType.entries()) byQueryType[k] = roundSum(averageMetrics(v));
  return { summary: roundSum(averageMetrics(all)), byQueryType, perQuery };
}

async function main() {
  const corpus: CorpusItem[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../data/corpus.json"), "utf8"));
  const evalPairs: EvalPair[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../data/eval_pairs.json"), "utf8"));
  const chunks = chunkBySection(corpus);
  const docIds = chunks.map((c) => c.chunkId);
  const docTexts = chunks.map((c) => c.text);
  const queryTexts = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);
  const qPrefix = "task: search result | query: ";
  const dPrefix = "title: none | text: ";

  const bm25T0 = performance.now();
  const bm25 = new BM25Index(chunks.map((c) => ({ id: c.chunkId, text: c.text })));
  const bm25BuildMs = performance.now() - bm25T0;
  const bm25Lats: number[] = [];
  const bm25Scores = queryTexts.map((q) => { const t0 = performance.now(); const s = bm25.search(q); bm25Lats.push(performance.now() - t0); return s; });

  const loadT0 = performance.now();
  const config = await AutoConfig.from_pretrained(MODEL_ID) as unknown as Record<string, unknown>;
  config.vision_config = null;
  config.audio_config = null;
  const model = await AutoModel.from_pretrained(MODEL_ID, { config: config as never, dtype: "q8" });
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID);
  const loadMs = performance.now() - loadT0;
  const diskMB = bytesToMB(variantDiskBytes(modelCachePath(CACHE_DIR, MODEL_ID)));

  const embedBatch = async (texts: string[], prefix: string, bs: number, label?: string) => {
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += bs) {
      const inputs = await tokenizer(texts.slice(i, i + bs).map((x) => `${prefix}${x}`), { padding: true, truncation: true, max_length: 512 });
      const res = await model(inputs);
      const emb = res.sentence_embedding;
      if (!emb) throw new Error(`Missing sentence_embedding (keys: ${Object.keys(res).join(", ")})`);
      const [n, d] = emb.dims;
      const flat = emb.data as Float32Array;
      for (let j = 0; j < n; j++) out.push(l2(Float32Array.from(flat.subarray(j * d, (j + 1) * d))));
      if (label && (i + bs >= texts.length || (i > 0 && (i / bs) % 10 === 0))) console.log(`  [${label}] ${Math.min(i + bs, texts.length)}/${texts.length}`);
    }
    return out;
  };

  const [sQ] = await embedBatch(["What encryption standards protect data at rest?"], qPrefix, 1);
  const [sG] = await embedBatch(["All customer data is encrypted at rest using AES-256."], dPrefix, 1);
  const [sB] = await embedBatch(["Our office is located in downtown Seattle with bike parking."], dPrefix, 1);
  console.log(`embeddinggemma-2 ONNX text-only q8 (${diskMB} MB) loaded ${(loadMs / 1000).toFixed(1)}s | dim=${sQ.length} | sanity AES=${cosineSimilarity(sQ, sG).toFixed(3)} Seattle=${cosineSimilarity(sQ, sB).toFixed(3)}`);

  const idxT0 = performance.now();
  const docVecs = await embedBatch(docTexts, dPrefix, 8, "index");
  const idxMs = performance.now() - idxT0;

  const denseScores: ScoredId[][] = [];
  const qLats: number[] = [];
  for (const q of queryTexts) {
    const t0 = performance.now();
    const [qv] = await embedBatch([q], qPrefix, 1);
    denseScores.push(docVecs.map((dv, j) => ({ id: docIds[j], score: cosineSimilarity(qv, dv) })).sort((a, b) => b.score - a.score));
    qLats.push(performance.now() - t0);
  }
  const avgQ = qLats.reduce((a, b) => a + b, 0) / qLats.length;

  const results = [];
  const perQueryOutputs: Record<string, unknown> = {};
  const evD = evalAll(denseScores.map((r) => r.map((x) => x.id)), evalPairs);
  const dName = "embeddinggemma-2 (q8 ONNX text-only CPU, dense)";
  perQueryOutputs[dName] = evD.perQuery;
  results.push({ name: dName, modelId: MODEL_ID, runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU text-only)", dtype: "q8", dims: sQ.length, weightDense: 1.0, metrics: evD.summary, byQueryType: evD.byQueryType, loadMs: round2(loadMs), indexBuildMs: round2(idxMs), avgQueryLatencyMs: round2(avgQ), p95QueryLatencyMs: round2(p95(qLats)), modelDiskMB: diskMB, vramUsedGB: 0, sanityCheck: { simGood: round4(cosineSimilarity(sQ, sG)), simBad: round4(cosineSimilarity(sQ, sB)) } });
  console.log(`DENSE -> R@1=${formatPct(evD.summary.recallAt1)} R@3=${formatPct(evD.summary.recallAt3)} R@5=${formatPct(evD.summary.recallAt5)} Hit@1=${formatPct(evD.summary.hitRateAt1)} Hit@5=${formatPct(evD.summary.hitRateAt5)} MRR@5=${evD.summary.mrrAt5.toFixed(3)} NDCG@5=${evD.summary.ndcgAt5.toFixed(3)} idx=${(idxMs / 1000).toFixed(1)}s avgQ=${round2(avgQ)}ms`);

  for (const wd of [0.7, 0.8]) {
    const hLats: number[] = [];
    const hRanked = evalPairs.map((_, i) => { const t0 = performance.now(); const f = weightedScoreFusion(denseScores[i], bm25Scores[i], wd); hLats.push(qLats[i] + bm25Lats[i] + (performance.now() - t0)); return f.map((x) => x.id); });
    const evH = evalAll(hRanked, evalPairs);
    const hName = `embeddinggemma-2 (q8 ONNX text-only CPU) + BM25 (${wd}/${round2(1 - wd)})`;
    perQueryOutputs[hName] = evH.perQuery;
    results.push({ name: hName, modelId: MODEL_ID, runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU text-only)", dtype: "q8", dims: sQ.length, weightDense: wd, metrics: evH.summary, byQueryType: evH.byQueryType, loadMs: round2(loadMs), indexBuildMs: round2(idxMs + bm25BuildMs), avgQueryLatencyMs: round2(hLats.reduce((a, b) => a + b, 0) / hLats.length), p95QueryLatencyMs: round2(p95(hLats)), modelDiskMB: diskMB, vramUsedGB: 0 });
    console.log(`HYBRID ${wd}/${round2(1 - wd)} -> R@1=${formatPct(evH.summary.recallAt1)} R@3=${formatPct(evH.summary.recallAt3)} R@5=${formatPct(evH.summary.recallAt5)} Hit@1=${formatPct(evH.summary.hitRateAt1)} Hit@5=${formatPct(evH.summary.hitRateAt5)} MRR@5=${evH.summary.mrrAt5.toFixed(3)} NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} avgQ=${round2(hLats.reduce((a, b) => a + b, 0) / hLats.length)}ms`);
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify({ runDate: new Date().toISOString(), nodeVersion: process.version, results, perQueryOutputs }, null, 2), "utf8");
  console.log(`Saved ${OUT_PATH}`);
  await model.dispose();
}

main().catch((err) => { console.error(err); process.exit(1); });
