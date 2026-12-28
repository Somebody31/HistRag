import fs from "node:fs";
import path from "node:path";
import {
  AutoModel,
  AutoTokenizer,
  env,
  pipeline,
} from "@huggingface/transformers";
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
  queryDocId: string;
  queryDocTitle: string;
  sectionTitle: string;
  queryText: string;
  expectedDocIds: string[];
  expectedSectionIds: string[];
}

interface ModernModelSpec {
  id: string;
  label: string;
  mode: "pipeline" | "sentence_embedding";
  dtype: "q8" | "q4" | "fp32";
  pooling?: "cls" | "mean" | "last_token";
  queryPrefix: string;
  docPrefix: string;
  batchSize: number;
  maxLength: number;
  notes: string;
}

const MODELS: ModernModelSpec[] = [
  {
    id: "Xenova/bge-small-en-v1.5",
    label: "bge-small-en-v1.5 (q8 baseline)",
    mode: "pipeline",
    dtype: "q8",
    pooling: "cls",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    batchSize: 32,
    maxLength: 512,
    notes: "Current Phase 1 winner (33M params, 384d)",
  },
  {
    id: "onnx-community/embeddinggemma-300m-ONNX",
    label: "embeddinggemma-300m (q8)",
    mode: "sentence_embedding",
    dtype: "q8",
    queryPrefix: "task: search result | query: ",
    docPrefix: "title: none | text: ",
    batchSize: 8,
    maxLength: 512,
    notes: "Gemma 300M ONNX mirror (ungated; google/embeddinggemma-300m is gated=manual); do not use fp16",
  },
  {
    id: "onnx-community/harrier-oss-v1-270m-ONNX",
    label: "harrier-oss-v1-270m (q8)",
    mode: "sentence_embedding",
    dtype: "q8",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ",
    docPrefix: "",
    batchSize: 8,
    maxLength: 512,
    notes: "Microsoft Harrier 270M multilingual decoder embedder (last-token pooled inside ONNX)",
  },
  {
    id: "onnx-community/Qwen3-Embedding-0.6B-ONNX",
    label: "Qwen3-Embedding-0.6B (q8)",
    mode: "pipeline",
    dtype: "q8",
    pooling: "last_token",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:",
    docPrefix: "",
    batchSize: 4,
    maxLength: 512,
    notes: "Smallest official Qwen3-Embedding model (0.6B; no official 0.8B exists)",
  },
];

function variantDiskBytes(dirPath: string, dtype: "q8" | "q4" | "fp32"): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      total += fs.statSync(full).size;
    } else if (entry.isDirectory() && entry.name === "onnx") {
      const files = fs.readdirSync(full);
      const prefixes =
        dtype === "q8"
          ? ["model_quantized.onnx", "model_int8.onnx"]
          : dtype === "q4"
            ? ["model_q4.onnx"]
            : ["model.onnx"];
      const matched = prefixes.find((p) => files.includes(p));
      if (matched) {
        total += fs.statSync(path.join(full, matched)).size;
        const dataFile = `${matched}_data`;
        if (files.includes(dataFile)) {
          total += fs.statSync(path.join(full, dataFile)).size;
        }
      }
    }
  }
  return total;
}

function l2Normalize(vec: Float32Array): Float32Array {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) sq += vec[i] * vec[i];
  const norm = Math.sqrt(sq);
  if (norm === 0) return vec;
  const out = new Float32Array(vec.length);
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm;
  return out;
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))];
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

function evaluateRankings(rankedLists: string[][], evalPairs: EvalPair[]) {
  const all = [];
  const byType = new Map<string, Array<Omit<EvalSummary, "queries">>>();
  const perQuery = [];
  for (let i = 0; i < evalPairs.length; i++) {
    const pair = evalPairs[i];
    const ranked = rankedLists[i];
    const expected = new Set(pair.expectedSectionIds);
    const m = {
      recallAt1: recallAtK(ranked, expected, 1),
      recallAt3: recallAtK(ranked, expected, 3),
      recallAt5: recallAtK(ranked, expected, 5),
      hitRateAt1: hitRateAtK(ranked, expected, 1),
      hitRateAt3: hitRateAtK(ranked, expected, 3),
      hitRateAt5: hitRateAtK(ranked, expected, 5),
      mrrAt5: reciprocalRankAtK(ranked, expected, 5),
      ndcgAt5: ndcgAtK(ranked, expected, 5),
    };
    all.push(m);
    const qt = pair.queryType ?? "unknown";
    const bucket = byType.get(qt) ?? [];
    bucket.push(m);
    byType.set(qt, bucket);
    perQuery.push({
      id: pair.id,
      queryType: qt,
      top5: ranked.slice(0, 5),
      expected: pair.expectedSectionIds,
      mrr5: round4(m.mrrAt5),
      recall5: round4(m.recallAt5),
      hit1: m.hitRateAt1,
    });
  }
  const byQueryType: Record<string, EvalSummary> = {};
  for (const [k, v] of byType.entries()) byQueryType[k] = roundSummary(averageMetrics(v));
  return { summary: roundSummary(averageMetrics(all)), byQueryType, perQuery };
}

function rankByCosine(queryVec: Float32Array, docVecs: Float32Array[], ids: string[]): ScoredId[] {
  const scores: ScoredId[] = new Array(docVecs.length);
  for (let i = 0; i < docVecs.length; i++) {
    scores[i] = { id: ids[i], score: cosineSimilarity(queryVec, docVecs[i]) };
  }
  scores.sort((a, b) => b.score - a.score);
  return scores;
}

async function main() {
  const corpus: CorpusItem[] = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../data/corpus.json"), "utf8"),
  );
  const evalPairs: EvalPair[] = JSON.parse(
    fs.readFileSync(path.resolve(import.meta.dirname, "../data/eval_pairs.json"), "utf8"),
  );
  const chunks = chunkBySection(corpus);
  const docIds = chunks.map((c) => c.chunkId);
  const docTexts = chunks.map((c) => c.text);
  const queryTexts = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);

  const bm25T0 = performance.now();
  const bm25 = new BM25Index(chunks.map((c) => ({ id: c.chunkId, text: c.text })));
  const bm25BuildMs = performance.now() - bm25T0;
  bm25.search(queryTexts[0]);
  const bm25Scores: ScoredId[][] = [];
  const bm25Lats: number[] = [];
  for (const q of queryTexts) {
    const t0 = performance.now();
    bm25Scores.push(bm25.search(q));
    bm25Lats.push(performance.now() - t0);
  }
  const avgBm25Ms = bm25Lats.reduce((a, b) => a + b, 0) / bm25Lats.length;
  console.log(`Corpus: ${corpus.length} sections, Eval: ${evalPairs.length} queries, BM25 avgQ=${round2(avgBm25Ms)}ms`);

  const allResults: Array<Record<string, unknown>> = [];
  const perQueryOutputs: Record<string, unknown> = {};
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const spec of MODELS) {
    console.log(`\n=== ${spec.label} (${spec.id}) ===`);
    try {
      const loadT0 = performance.now();
      let embedBatch: (texts: string[], prefix: string, bs: number, label?: string) => Promise<Float32Array[]>;
      let disposeFn: () => Promise<void>;

      if (spec.mode === "pipeline") {
        const ext = await pipeline("feature-extraction", spec.id, { dtype: spec.dtype });
        embedBatch = async (texts, prefix, bs, label) => {
          const out: Float32Array[] = [];
          for (let i = 0; i < texts.length; i += bs) {
            const slice = texts.slice(i, i + bs).map((t) => `${prefix}${t}`);
            const t = await ext(slice, { pooling: spec.pooling!, normalize: true });
            const [n, d] = t.dims;
            const flat = t.data as Float32Array;
            for (let j = 0; j < n; j++) {
              out.push(Float32Array.from(flat.subarray(j * d, (j + 1) * d)));
            }
            if (label && (i + bs >= texts.length || ((i / bs) % 10 === 0 && i > 0))) {
              console.log(`  [${label}] ${Math.min(i + bs, texts.length)}/${texts.length}`);
            }
          }
          return out;
        };
        disposeFn = () => ext.dispose();
      } else {
        const tokenizer = await AutoTokenizer.from_pretrained(spec.id);
        const model = await AutoModel.from_pretrained(spec.id, { dtype: spec.dtype });
        embedBatch = async (texts, prefix, bs, label) => {
          const out: Float32Array[] = [];
          for (let i = 0; i < texts.length; i += bs) {
            const slice = texts.slice(i, i + bs).map((t) => `${prefix}${t}`);
            const inputs = await tokenizer(slice, {
              padding: true,
              truncation: true,
              max_length: spec.maxLength,
            });
            const res = await model(inputs);
            const emb = res.sentence_embedding;
            if (!emb) {
              throw new Error(`Model output missing sentence_embedding (keys: ${Object.keys(res).join(", ")})`);
            }
            const [n, d] = emb.dims;
            const flat = emb.data as Float32Array;
            for (let j = 0; j < n; j++) {
              out.push(l2Normalize(Float32Array.from(flat.subarray(j * d, (j + 1) * d))));
            }
            if (label && (i + bs >= texts.length || ((i / bs) % 10 === 0 && i > 0))) {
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

      // Sanity probe timing on 1 query before committing to full indexing
      const p0 = performance.now();
      const [probeVec] = await embedBatch([queryTexts[0]], spec.queryPrefix, 1);
      const probeMs = performance.now() - p0;
      const dims = probeVec.length;
      console.log(`  Warmup/probe dim=${dims} singleQ=${probeMs.toFixed(1)}ms`);

      // Index full corpus
      const idxT0 = performance.now();
      const docVecs = await embedBatch(docTexts, spec.docPrefix, spec.batchSize, "index");
      const idxMs = performance.now() - idxT0;
      console.log(`  Indexed ${docVecs.length} sections in ${(idxMs / 1000).toFixed(1)}s`);

      // Single-query live latency + scoring
      const denseScores: ScoredId[][] = [];
      const qLats: number[] = [];
      for (let i = 0; i < queryTexts.length; i++) {
        const t0 = performance.now();
        const [qv] = await embedBatch([queryTexts[i]], spec.queryPrefix, 1);
        denseScores.push(rankByCosine(qv, docVecs, docIds));
        qLats.push(performance.now() - t0);
      }
      const avgQ = qLats.reduce((a, b) => a + b, 0) / qLats.length;

      const evalDense = evaluateRankings(
        denseScores.map((r) => r.map((x) => x.id)),
        evalPairs,
      );
      const denseName = `${spec.label} (dense)`;
      perQueryOutputs[denseName] = evalDense.perQuery;
      allResults.push({
        name: denseName,
        modelId: spec.id,
        dtype: spec.dtype,
        mode: spec.mode,
        pooling: spec.pooling ?? "onnx_sentence_embedding",
        queryPrefix: spec.queryPrefix,
        docPrefix: spec.docPrefix,
        dims,
        weightDense: 1.0,
        metrics: evalDense.summary,
        byQueryType: evalDense.byQueryType,
        loadMs: round2(loadMs),
        indexBuildMs: round2(idxMs),
        avgQueryLatencyMs: round2(avgQ),
        p95QueryLatencyMs: round2(p95(qLats)),
        modelDiskMB: diskMB,
        notes: spec.notes,
      });
      console.log(
        `  DENSE -> R@1=${formatPct(evalDense.summary.recallAt1)} R@3=${formatPct(evalDense.summary.recallAt3)} R@5=${formatPct(evalDense.summary.recallAt5)} Hit@1=${formatPct(evalDense.summary.hitRateAt1)} Hit@5=${formatPct(evalDense.summary.hitRateAt5)} MRR@5=${evalDense.summary.mrrAt5.toFixed(3)} NDCG@5=${evalDense.summary.ndcgAt5.toFixed(3)} avgQ=${round2(avgQ)}ms`,
      );

      for (const wDense of [0.7, 0.8]) {
        const hybridRanked: string[][] = [];
        const hybridLats: number[] = [];
        for (let i = 0; i < evalPairs.length; i++) {
          const t0 = performance.now();
          const fused = weightedScoreFusion(denseScores[i], bm25Scores[i], wDense);
          hybridLats.push(qLats[i] + bm25Lats[i] + (performance.now() - t0));
          hybridRanked.push(fused.map((x) => x.id));
        }
        const evH = evaluateRankings(hybridRanked, evalPairs);
        const hName = `${spec.label} + BM25 (${wDense}/${round2(1 - wDense)})`;
        perQueryOutputs[hName] = evH.perQuery;
        const avgHQ = hybridLats.reduce((a, b) => a + b, 0) / hybridLats.length;
        allResults.push({
          name: hName,
          modelId: spec.id,
          dtype: spec.dtype,
          mode: spec.mode,
          pooling: spec.pooling ?? "onnx_sentence_embedding",
          queryPrefix: spec.queryPrefix,
          docPrefix: spec.docPrefix,
          dims,
          weightDense: wDense,
          metrics: evH.summary,
          byQueryType: evH.byQueryType,
          loadMs: round2(loadMs),
          indexBuildMs: round2(idxMs + bm25BuildMs),
          avgQueryLatencyMs: round2(avgHQ),
          p95QueryLatencyMs: round2(p95(hybridLats)),
          modelDiskMB: diskMB,
          notes: spec.notes,
        });
        console.log(
          `  HYBRID ${wDense}/${round2(1 - wDense)} -> R@1=${formatPct(evH.summary.recallAt1)} R@3=${formatPct(evH.summary.recallAt3)} R@5=${formatPct(evH.summary.recallAt5)} Hit@1=${formatPct(evH.summary.hitRateAt1)} Hit@5=${formatPct(evH.summary.hitRateAt5)} MRR@5=${evH.summary.mrrAt5.toFixed(3)} NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} avgQ=${round2(avgHQ)}ms`,
        );
      }

      await disposeFn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [FAIL] ${spec.id}: ${msg}`);
      skipped.push({ id: spec.id, reason: msg });
    }
  }

  const outPath = path.resolve(import.meta.dirname, "results/results-modern-onnx.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        runDate: new Date().toISOString(),
        nodeVersion: process.version,
        corpusSections: corpus.length,
        evalQueries: evalPairs.length,
        maxPossibleRecallAt1: round4(
          evalPairs.reduce((s, p) => s + 1 / p.expectedSectionIds.length, 0) / evalPairs.length,
        ),
        bm25AvgQueryLatencyMs: round2(avgBm25Ms),
        bm25IndexBuildMs: round2(bm25BuildMs),
        results: allResults,
        skipped,
        perQueryOutputs,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nSaved ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
