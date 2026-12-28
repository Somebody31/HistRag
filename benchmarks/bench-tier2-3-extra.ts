import fs from "node:fs";
import path from "node:path";
import { AutoModel, AutoTokenizer, env, pipeline } from "@huggingface/transformers";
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

interface EvalPair {
  id: string;
  queryType?: string;
  sectionTitle: string;
  queryText: string;
  expectedSectionIds: string[];
}

interface ExtraSpec {
  id: string;
  label: string;
  mode: "pipeline" | "sentence_embedding";
  dtype: "q8" | "q4";
  pooling?: "cls" | "mean" | "last_token";
  queryPrefix: string;
  docPrefix: string;
  batchSize: number;
  notes: string;
}

const MODELS: ExtraSpec[] = [
  {
    id: "onnx-community/harrier-oss-v1-0.6b-ONNX",
    label: "harrier-oss-v1-0.6b (q8)",
    mode: "sentence_embedding",
    dtype: "q8",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ",
    docPrefix: "",
    batchSize: 4,
    notes: "Microsoft Harrier 0.6B (MIT, Mar 2026, MTEB v2 69.0), ONNX sentence_embedding (last-token pooled)",
  },
  {
    id: "perplexity-ai/pplx-embed-v1-0.6b",
    label: "pplx-embed-v1-0.6b (q8)",
    mode: "pipeline",
    dtype: "q8",
    pooling: "mean",
    queryPrefix: "",
    docPrefix: "",
    batchSize: 4,
    notes: "Perplexity 0.6B (MIT, Jan 2026), mean pooling, no prompt",
  },
  {
    id: "Snowflake/snowflake-arctic-embed-l-v2.0",
    label: "snowflake-arctic-embed-l-v2.0 (q8)",
    mode: "pipeline",
    dtype: "q8",
    pooling: "cls",
    queryPrefix: "query: ",
    docPrefix: "",
    batchSize: 8,
    notes: "Snowflake 568M (Apache 2.0), 1024d, cls pooling, 'query: ' prefix",
  },
  {
    id: "onnx-community/granite-embedding-english-r2-ONNX",
    label: "granite-embedding-english-r2 (q8)",
    mode: "pipeline",
    dtype: "q8",
    pooling: "cls",
    queryPrefix: "",
    docPrefix: "",
    batchSize: 16,
    notes: "IBM Granite 149M (Apache 2.0, Jul 2025, MTEB-v2 Ret 62.8), cls pooling, no prompt",
  },
  {
    id: "MongoDB/mdbr-leaf-ir",
    label: "mdbr-leaf-ir (q8)",
    mode: "sentence_embedding",
    dtype: "q8",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    batchSize: 32,
    notes: "MongoDB LEAF 23M (Apache 2.0, Aug 2025), ONNX sentence_embedding — smaller than bge-small!",
  },
];

function variantDiskBytes(dirPath: string, dtype: "q8" | "q4"): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      total += fs.statSync(full).size;
    } else if (entry.isDirectory() && entry.name === "onnx") {
      const files = fs.readdirSync(full);
      const targets = dtype === "q4" ? ["model_q4.onnx"] : ["model_quantized.onnx", "model_int8.onnx"];
      const matched = targets.find((f) => files.includes(f));
      if (matched) {
        total += fs.statSync(path.join(full, matched)).size;
        const dataFile = `${matched}_data`;
        if (files.includes(dataFile)) total += fs.statSync(path.join(full, dataFile)).size;
      }
    }
  }
  return total;
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) sq += vec[i] * vec[i];
  const n = Math.sqrt(sq);
  const out = new Float32Array(vec.length);
  if (n === 0) return out;
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / n;
  return out;
}

function p95(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
}

function roundSummary(s: EvalSummary): EvalSummary {
  return {
    queries: s.queries,
    recallAt1: round4(s.recallAt1),
    recallAt3: round4(s.recallAt3),
    recallAt5: round4(s.recallAt5),
    hitRateAt1: round4(s.hitRateAt1),
    hitRateAt3: round4(s.hitRateAt3),
    hitRateAt5: round4(s.hitRateAt5),
    mrrAt5: round4(s.mrrAt5),
    ndcgAt5: round4(s.ndcgAt5),
  };
}

function evalAll(rankedLists: string[][], evalPairs: EvalPair[]) {
  const all = [];
  const byType = new Map<string, Array<Omit<EvalSummary, "queries">>>();
  const perQuery = [];
  for (let i = 0; i < evalPairs.length; i++) {
    const p = evalPairs[i];
    const exp = new Set(p.expectedSectionIds);
    const rk = rankedLists[i];
    const m = {
      recallAt1: recallAtK(rk, exp, 1),
      recallAt3: recallAtK(rk, exp, 3),
      recallAt5: recallAtK(rk, exp, 5),
      hitRateAt1: hitRateAtK(rk, exp, 1),
      hitRateAt3: hitRateAtK(rk, exp, 3),
      hitRateAt5: hitRateAtK(rk, exp, 5),
      mrrAt5: reciprocalRankAtK(rk, exp, 5),
      ndcgAt5: ndcgAtK(rk, exp, 5),
    };
    all.push(m);
    const qt = p.queryType ?? "unknown";
    const bucket = byType.get(qt) ?? [];
    bucket.push(m);
    byType.set(qt, bucket);
    perQuery.push({ id: p.id, queryType: qt, top5: rk.slice(0, 5), expected: p.expectedSectionIds, mrr5: round4(m.mrrAt5), recall5: round4(m.recallAt5), hit1: m.hitRateAt1 });
  }
  const byQueryType: Record<string, EvalSummary> = {};
  for (const [k, v] of byType.entries()) byQueryType[k] = roundSummary(averageMetrics(v));
  return { summary: roundSummary(averageMetrics(all)), byQueryType, perQuery };
}

async function main() {
  const corpus: CorpusItem[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../data/corpus.json"), "utf8"));
  const evalPairs: EvalPair[] = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../data/eval_pairs.json"), "utf8"));
  const chunks = chunkBySection(corpus);
  const docIds = chunks.map((c) => c.chunkId);
  const docTexts = chunks.map((c) => c.text);
  const queryTexts = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);

  const bm25T0 = performance.now();
  const bm25 = new BM25Index(chunks.map((c) => ({ id: c.chunkId, text: c.text })));
  const bm25BuildMs = performance.now() - bm25T0;
  bm25.search(queryTexts[0]);
  const bm25Lats: number[] = [];
  const bm25Scores = queryTexts.map((q) => {
    const t0 = performance.now();
    const s = bm25.search(q);
    bm25Lats.push(performance.now() - t0);
    return s;
  });

  const results: Array<Record<string, unknown>> = [];
  const perQueryOutputs: Record<string, unknown> = {};
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const spec of MODELS) {
    console.log(`\n=== ${spec.label} (${spec.id}) ===`);
    try {
      const loadT0 = performance.now();
      let embed: (texts: string[], prefix: string, bs: number, label?: string) => Promise<Float32Array[]>;
      let disposeFn: () => Promise<void>;

      if (spec.mode === "pipeline") {
        const ext = await pipeline("feature-extraction", spec.id, { dtype: spec.dtype });
        embed = async (texts, prefix, bs, label) => {
          const out: Float32Array[] = [];
          for (let i = 0; i < texts.length; i += bs) {
            const t = await ext(texts.slice(i, i + bs).map((x) => `${prefix}${x}`), { pooling: spec.pooling!, normalize: true });
            const [n, d] = t.dims;
            const flat = t.data as Float32Array;
            for (let j = 0; j < n; j++) out.push(Float32Array.from(flat.subarray(j * d, (j + 1) * d)));
            if (label && (i + bs >= texts.length || (i > 0 && (i / bs) % 10 === 0))) {
              console.log(`  [${label}] ${Math.min(i + bs, texts.length)}/${texts.length}`);
            }
          }
          return out;
        };
        disposeFn = () => ext.dispose();
      } else {
        const tokenizer = await AutoTokenizer.from_pretrained(spec.id);
        const model = await AutoModel.from_pretrained(spec.id, { dtype: spec.dtype });
        embed = async (texts, prefix, bs, label) => {
          const out: Float32Array[] = [];
          for (let i = 0; i < texts.length; i += bs) {
            const inputs = await tokenizer(texts.slice(i, i + bs).map((x) => `${prefix}${x}`), { padding: true, truncation: true, max_length: 512 });
            const res = await model(inputs);
            const emb = res.sentence_embedding;
            if (!emb) throw new Error(`Missing sentence_embedding (keys: ${Object.keys(res).join(", ")})`);
            const [n, d] = emb.dims;
            const flat = emb.data as Float32Array;
            for (let j = 0; j < n; j++) out.push(l2Normalize(Float32Array.from(flat.subarray(j * d, (j + 1) * d))));
            if (label && (i + bs >= texts.length || (i > 0 && (i / bs) % 10 === 0))) {
              console.log(`  [${label}] ${Math.min(i + bs, texts.length)}/${texts.length}`);
            }
          }
          return out;
        };
        disposeFn = async () => { await model.dispose(); };
      }

      const loadMs = performance.now() - loadT0;
      const diskMB = bytesToMB(variantDiskBytes(modelCachePath(CACHE_DIR, spec.id), spec.dtype));
      console.log(`  Loaded in ${(loadMs / 1000).toFixed(1)}s | disk=${diskMB} MB`);

      const [probe] = await embed([queryTexts[0]], spec.queryPrefix, 1);
      const dims = probe.length;

      // Semantic sanity check
      const [sQ] = await embed(["What encryption standards protect data at rest?"], spec.queryPrefix, 1);
      const [sGood] = await embed(["All customer data is encrypted at rest using AES-256."], spec.docPrefix, 1);
      const [sBad] = await embed(["Our office is located in downtown Seattle with bike parking."], spec.docPrefix, 1);
      console.log(`  Sanity: dim=${dims} sim(AES)=${cosineSimilarity(sQ, sGood).toFixed(3)} sim(Seattle)=${cosineSimilarity(sQ, sBad).toFixed(3)}`);

      const idxT0 = performance.now();
      const docVecs = await embed(docTexts, spec.docPrefix, spec.batchSize, "index");
      const idxMs = performance.now() - idxT0;

      const denseScores: ScoredId[][] = [];
      const qLats: number[] = [];
      for (const q of queryTexts) {
        const t0 = performance.now();
        const [qv] = await embed([q], spec.queryPrefix, 1);
        const ranked = docVecs.map((dv, j) => ({ id: docIds[j], score: cosineSimilarity(qv, dv) })).sort((a, b) => b.score - a.score);
        qLats.push(performance.now() - t0);
        denseScores.push(ranked);
      }
      const avgQ = qLats.reduce((a, b) => a + b, 0) / qLats.length;

      const evD = evalAll(denseScores.map((r) => r.map((x) => x.id)), evalPairs);
      const dName = `${spec.label} (dense)`;
      perQueryOutputs[dName] = evD.perQuery;
      results.push({ name: dName, modelId: spec.id, dtype: spec.dtype, pooling: spec.pooling ?? "onnx_sentence_embedding", queryPrefix: spec.queryPrefix, dims, weightDense: 1.0, metrics: evD.summary, byQueryType: evD.byQueryType, loadMs: round2(loadMs), indexBuildMs: round2(idxMs), avgQueryLatencyMs: round2(avgQ), p95QueryLatencyMs: round2(p95(qLats)), modelDiskMB: diskMB, notes: spec.notes });
      console.log(`  DENSE (dim=${dims}) -> R@1=${formatPct(evD.summary.recallAt1)} R@3=${formatPct(evD.summary.recallAt3)} R@5=${formatPct(evD.summary.recallAt5)} Hit@1=${formatPct(evD.summary.hitRateAt1)} Hit@5=${formatPct(evD.summary.hitRateAt5)} MRR@5=${evD.summary.mrrAt5.toFixed(3)} NDCG@5=${evD.summary.ndcgAt5.toFixed(3)} idx=${(idxMs / 1000).toFixed(1)}s avgQ=${round2(avgQ)}ms`);

      for (const wDense of [0.7, 0.8]) {
        const hLats: number[] = [];
        const hRanked = evalPairs.map((_, i) => {
          const t0 = performance.now();
          const f = weightedScoreFusion(denseScores[i], bm25Scores[i], wDense);
          hLats.push(qLats[i] + bm25Lats[i] + (performance.now() - t0));
          return f.map((x) => x.id);
        });
        const evH = evalAll(hRanked, evalPairs);
        const hName = `${spec.label} + BM25 (${wDense}/${round2(1 - wDense)})`;
        perQueryOutputs[hName] = evH.perQuery;
        results.push({ name: hName, modelId: spec.id, dtype: spec.dtype, pooling: spec.pooling ?? "onnx_sentence_embedding", queryPrefix: spec.queryPrefix, dims, weightDense: wDense, metrics: evH.summary, byQueryType: evH.byQueryType, loadMs: round2(loadMs), indexBuildMs: round2(idxMs + bm25BuildMs), avgQueryLatencyMs: round2(hLats.reduce((a, b) => a + b, 0) / hLats.length), p95QueryLatencyMs: round2(p95(hLats)), modelDiskMB: diskMB, notes: spec.notes });
        console.log(`  HYBRID ${wDense}/${round2(1 - wDense)} -> R@1=${formatPct(evH.summary.recallAt1)} R@3=${formatPct(evH.summary.recallAt3)} R@5=${formatPct(evH.summary.recallAt5)} Hit@1=${formatPct(evH.summary.hitRateAt1)} Hit@5=${formatPct(evH.summary.hitRateAt5)} MRR@5=${evH.summary.mrrAt5.toFixed(3)} NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} avgQ=${round2(hLats.reduce((a, b) => a + b, 0) / hLats.length)}ms`);
      }

      await disposeFn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [FAIL] ${spec.id}: ${msg}`);
      skipped.push({ id: spec.id, reason: msg });
    }
  }

  const outPath = path.resolve(import.meta.dirname, "results/results-modern-extra.json");
  fs.writeFileSync(outPath, JSON.stringify({ runDate: new Date().toISOString(), nodeVersion: process.version, results, skipped, perQueryOutputs }, null, 2), "utf8");
  console.log(`\nSaved ${outPath}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
