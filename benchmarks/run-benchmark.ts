import fs from "node:fs";
import path from "node:path";
import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env,
  pipeline,
  type FeatureExtractionPipeline,
} from "@huggingface/transformers";
import { BM25Index } from "./bm25.js";
import {
  aggregateToParentSections,
  chunkBySection,
  chunkFixedWords,
  type Chunk,
  type CorpusItem,
} from "./chunker.js";
import {
  averageMetrics,
  cosineSimilarity,
  hitRateAtK,
  ndcgAtK,
  recallAtK,
  reciprocalRankAtK,
  reciprocalRankFusion,
  weightedScoreFusion,
  type EvalSummary,
  type ScoredId,
} from "./metrics.js";
import {
  bytesToMB,
  formatPct,
  modelCachePath,
  modelVariantSizeBytes,
  round2,
  round4,
  textStats,
} from "./utils.js";

// Keep model downloads self-contained inside benchmarks/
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
  referenceAnswer?: string;
}

interface ModelSpec {
  id: string;
  label: string;
  dtype: "fp32" | "q8";
  pooling: "mean" | "cls";
  queryPrefix: string;
  docPrefix: string;
  /** Optional batch size for indexing embeddings. */
  batchSize: number;
}

const MODELS: ModelSpec[] = [
  {
    id: "Xenova/all-MiniLM-L6-v2",
    label: "all-MiniLM-L6-v2 (fp32)",
    dtype: "fp32",
    pooling: "mean",
    queryPrefix: "",
    docPrefix: "",
    batchSize: 32,
  },
  {
    id: "Xenova/bge-small-en-v1.5",
    label: "bge-small-en-v1.5 (fp32)",
    dtype: "fp32",
    pooling: "cls",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    batchSize: 32,
  },
  {
    id: "Xenova/bge-base-en-v1.5",
    label: "bge-base-en-v1.5 (fp32)",
    dtype: "fp32",
    pooling: "cls",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    batchSize: 16,
  },
  {
    id: "Xenova/gte-small",
    label: "gte-small (fp32)",
    dtype: "fp32",
    pooling: "mean",
    queryPrefix: "",
    docPrefix: "",
    batchSize: 32,
  },
  {
    id: "Xenova/e5-small-v2",
    label: "e5-small-v2 (fp32)",
    dtype: "fp32",
    pooling: "mean",
    queryPrefix: "query: ",
    docPrefix: "passage: ",
    batchSize: 32,
  },
  {
    id: "mixedbread-ai/mxbai-embed-xsmall-v1",
    label: "mxbai-embed-xsmall-v1 (fp32)",
    dtype: "fp32",
    pooling: "mean",
    queryPrefix: "Represent this sentence for searching relevant passages: ",
    docPrefix: "",
    batchSize: 32,
  },
];

const RERANKER_ID = "Xenova/ms-marco-MiniLM-L-6-v2";
const RERANK_TOP_K = 20;

interface StrategyResult {
  name: string;
  category: "dense" | "lexical" | "hybrid" | "rerank" | "chunking" | "quantization";
  modelId?: string;
  dtype?: string;
  dims?: number;
  chunkStrategy: string;
  chunkCount: number;
  metrics: EvalSummary;
  byQueryType?: Record<string, EvalSummary>;
  indexBuildMs: number;
  avgQueryLatencyMs: number;
  p95QueryLatencyMs: number;
  modelDiskMB: number;
  rssDeltaMB: number;
  notes?: string;
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))];
}

function formatQueryText(pair: EvalPair): string {
  const title = pair.sectionTitle.trim();
  const body = pair.queryText.trim();
  return title ? `${title}\n\n${body}` : body;
}

function evaluateRankings(
  rankedLists: string[][],
  evalPairs: EvalPair[],
): {
  summary: EvalSummary;
  byQueryType: Record<string, EvalSummary>;
  perQuery: Array<{ id: string; queryType: string; top5: string[]; expected: string[]; mrr5: number; recall5: number; hit1: number }>;
} {
  const perQueryMetrics = [];
  const byTypeBuckets = new Map<string, Array<Omit<EvalSummary, "queries">>>();
  const perQueryDetails = [];
  for (let i = 0; i < evalPairs.length; i++) {
    const pair = evalPairs[i];
    const qType = pair.queryType ?? "unknown";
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
    perQueryMetrics.push(m);
    const bucket = byTypeBuckets.get(qType) ?? [];
    bucket.push(m);
    byTypeBuckets.set(qType, bucket);
    perQueryDetails.push({
      id: pair.id,
      queryType: qType,
      top5: ranked.slice(0, 5),
      expected: pair.expectedSectionIds,
      mrr5: round4(m.mrrAt5),
      recall5: round4(m.recallAt5),
      hit1: m.hitRateAt1,
    });
  }
  const roundSummary = (s: EvalSummary): EvalSummary => ({
    queries: s.queries,
    recallAt1: round4(s.recallAt1),
    recallAt3: round4(s.recallAt3),
    recallAt5: round4(s.recallAt5),
    hitRateAt1: round4(s.hitRateAt1),
    hitRateAt3: round4(s.hitRateAt3),
    hitRateAt5: round4(s.hitRateAt5),
    mrrAt5: round4(s.mrrAt5),
    ndcgAt5: round4(s.ndcgAt5),
  });
  const byQueryType: Record<string, EvalSummary> = {};
  for (const [k, list] of byTypeBuckets.entries()) {
    byQueryType[k] = roundSummary(averageMetrics(list));
  }
  return {
    summary: roundSummary(averageMetrics(perQueryMetrics)),
    byQueryType,
    perQuery: perQueryDetails,
  };
}

async function embedTexts(
  extractor: FeatureExtractionPipeline,
  texts: string[],
  pooling: "mean" | "cls",
  prefix: string,
  batchSize: number,
): Promise<Float32Array[]> {
  const vectors: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize).map((t) => `${prefix}${t}`);
    const out = await extractor(batch, { pooling, normalize: true });
    const [n, dim] = out.dims;
    const flat = out.data as Float32Array;
    for (let j = 0; j < n; j++) {
      // Copy slice so underlying tensor buffer can be garbage-collected
      vectors.push(Float32Array.from(flat.subarray(j * dim, (j + 1) * dim)));
    }
  }
  return vectors;
}

function rankByCosine(
  queryVec: Float32Array,
  chunkVecs: Float32Array[],
  chunkIds: string[],
): ScoredId[] {
  const scores: ScoredId[] = new Array(chunkVecs.length);
  for (let i = 0; i < chunkVecs.length; i++) {
    scores[i] = {
      id: chunkIds[i],
      score: cosineSimilarity(queryVec, chunkVecs[i]),
    };
  }
  scores.sort((a, b) => b.score - a.score);
  return scores;
}

function validateData(corpus: CorpusItem[], evalPairs: EvalPair[]) {
  const corpusDocIds = new Set(corpus.map((c) => c.docId));
  const corpusSectionIds = new Set(corpus.map((c) => c.id));
  if (corpusSectionIds.size !== corpus.length) {
    throw new Error("Duplicate section IDs found in corpus.json");
  }
  for (const pair of evalPairs) {
    if (corpusDocIds.has(pair.queryDocId)) {
      throw new Error(
        `DATA LEAKAGE DETECTED: eval pair ${pair.id} queryDocId "${pair.queryDocId}" is present in corpus.json!`,
      );
    }
    if (!pair.expectedSectionIds || pair.expectedSectionIds.length === 0) {
      throw new Error(`Eval pair ${pair.id} has empty expectedSectionIds`);
    }
    for (const sid of pair.expectedSectionIds) {
      if (!corpusSectionIds.has(sid)) {
        throw new Error(
          `Eval pair ${pair.id} references missing expectedSectionId "${sid}"`,
        );
      }
    }
  }
}

function buildMarkdownReport(data: {
  runDate: string;
  nodeVersion: string;
  corpusStats: {
    sections: number;
    documents: number;
    docTypes: Record<string, number>;
    sectionWords: ReturnType<typeof textStats>;
    evalQueries: number;
    avgExpectedPerQuery: number;
    maxPossibleRecallAt1: number;
    queryWords: ReturnType<typeof textStats>;
  };
  results: StrategyResult[];
  skippedModels: Array<{ id: string; reason: string }>;
  bestDense: StrategyResult;
  bestOverall: StrategyResult;
  chunkingComparison: StrategyResult[];
}): string {
  const rows = (items: StrategyResult[]) =>
    items
      .map(
        (r) =>
          `| ${r.name} | ${formatPct(r.metrics.recallAt1)} | ${formatPct(r.metrics.recallAt3)} | ${formatPct(r.metrics.recallAt5)} | ${r.metrics.mrrAt5.toFixed(3)} | ${r.metrics.ndcgAt5.toFixed(3)} | ${formatPct(r.metrics.hitRateAt1)} | ${formatPct(r.metrics.hitRateAt5)} | ${(r.indexBuildMs / 1000).toFixed(2)}s | ${r.avgQueryLatencyMs.toFixed(1)} ms | ${r.modelDiskMB > 0 ? `${r.modelDiskMB.toFixed(1)} MB` : "0 MB"} |`,
      )
      .join("\n");

  const tableHeader =
    "| Strategy | Recall@1 | Recall@3 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 | Index Time | Avg Query | Disk |\n" +
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |";

  const mainResults = data.results.filter(
    (r) => r.category === "dense" || r.category === "lexical" || r.category === "hybrid" || r.category === "rerank",
  );
  const queryTypeKeys = Object.keys(data.bestOverall.byQueryType ?? {});
  const byTypeSection = queryTypeKeys
    .map((qt) => {
      const qtRows = mainResults
        .filter((r) => r.byQueryType?.[qt])
        .map((r) => {
          const qm = r.byQueryType![qt];
          return `| ${r.name} | ${formatPct(qm.recallAt1)} | ${formatPct(qm.recallAt5)} | ${qm.mrrAt5.toFixed(3)} | ${qm.ndcgAt5.toFixed(3)} | ${formatPct(qm.hitRateAt1)} | ${formatPct(qm.hitRateAt5)} |`;
        })
        .join("\n");
      return `### Query Type: \`${qt}\` (${data.bestOverall.byQueryType![qt].queries} queries)\n| Strategy | Recall@1 | Recall@5 | MRR@5 | NDCG@5 | Hit@1 | Hit@5 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n${qtRows}`;
    })
    .join("\n\n");
  const quantResults = data.results.filter((r) => r.category === "quantization");
  const skippedText =
    data.skippedModels.length > 0
      ? `\n### Skipped / Failed Models\n${data.skippedModels.map((s) => `- \`${s.id}\`: ${s.reason}`).join("\n")}\n`
      : "";

  const docTypeLines = Object.entries(data.corpusStats.docTypes)
    .map(([k, v]) => `${k} (${v})`)
    .join(", ");

  const m = data.bestOverall.metrics;
  const d = data.bestDense.metrics;
  const bm25Res = data.results.find((r) => r.category === "lexical");

  return `# HistRag Retrieval Benchmark Results

Run date: ${data.runDate}  
Runtime: Node \`${data.nodeVersion}\`, \`@huggingface/transformers\` v4.3.2 (local ONNX on CPU — zero Docker, zero external vector DB)  
Raw machine-readable outputs: [\`results.json\`](./results/results.json)

## Dataset Summary
- **Historical corpus:** ${data.corpusStats.sections} sections across ${data.corpusStats.documents} documents (${docTypeLines})
- **Section length (words):** min ${data.corpusStats.sectionWords.minWords}, median ${data.corpusStats.sectionWords.medianWords}, mean ${data.corpusStats.sectionWords.meanWords}, p95 ${data.corpusStats.sectionWords.p95Words}, max ${data.corpusStats.sectionWords.maxWords}
- **Held-out eval set:** ${data.corpusStats.evalQueries} queries (zero document overlap with corpus verified automatically)
- **Avg expected relevant sections per query:** ${data.corpusStats.avgExpectedPerQuery.toFixed(2)} (theoretical **max Recall@1 = ${formatPct(data.corpusStats.maxPossibleRecallAt1)}**, since 1 slot can only retrieve 1 of ~${data.corpusStats.avgExpectedPerQuery.toFixed(1)} expected sections!)
- **Query length (words):** min ${data.corpusStats.queryWords.minWords}, median ${data.corpusStats.queryWords.medianWords}, mean ${data.corpusStats.queryWords.meanWords}, max ${data.corpusStats.queryWords.maxWords}

## Plain-English Metric Guide
- **Recall@K:** Out of all relevant historical sections for a query, what fraction appeared in the top K results? (Higher is better. Note the theoretical Recall@1 ceiling above.)
- **Hit@1 / Hit@5:** What fraction of queries got *at least one* relevant historical section at #1 / in the top 5?
- **MRR@5 (Mean Reciprocal Rank):** How high up was the *first* relevant section? (1.0 = always #1; 0.5 = average #2.)
- **NDCG@5:** Rewards putting *all* relevant sections near the top, not just finding one. (Higher is better.)
- **Avg Query:** Average end-to-end time per query in milliseconds (embedding + scoring + fusion/reranking), measured after a warmup run.

## 1. Main Comparison (Section-Level Chunking)

${tableHeader}
${rows(mainResults)}
${skippedText}
## 1b. Breakdown by Query Type

${byTypeSection}
## 2. Quantization Check (\`q8\` vs \`fp32\`)

${tableHeader}
${rows(quantResults)}

## 3. Chunking Sensitivity (Section-Level vs Fixed-Size Overlapping Chunks)

When a section is split into multiple overlapping chunks, retrieval scores are rolled back up to parent section IDs via **max-pool aggregation** (each section gets the score of its single best-matching chunk) so every strategy is judged on the exact same section-level ground truth.

${tableHeader}
${rows(data.chunkingComparison)}

## 4. Key Findings & Recommendation

- **Best dense-only embedding model:** \`${data.bestDense.modelId}\` (${data.bestDense.name}) — Recall@5 = **${formatPct(d.recallAt5)}**, MRR@5 = **${d.mrrAt5.toFixed(3)}**, NDCG@5 = **${d.ndcgAt5.toFixed(3)}**, Avg Query = **${data.bestDense.avgQueryLatencyMs.toFixed(1)} ms**, Disk = **${data.bestDense.modelDiskMB.toFixed(1)} MB**.
${bm25Res ? `- **Lexical baseline (Okapi BM25):** Recall@5 = **${formatPct(bm25Res.metrics.recallAt5)}**, MRR@5 = **${bm25Res.metrics.mrrAt5.toFixed(3)}**, Avg Query = **${bm25Res.avgQueryLatencyMs.toFixed(1)} ms** (zero model download, zero RAM overhead).` : ""}
- **Best overall strategy (by NDCG@5, tie-broken by MRR@5 then Recall@5):** **${data.bestOverall.name}** — Recall@5 = **${formatPct(m.recallAt5)}**, MRR@5 = **${m.mrrAt5.toFixed(3)}**, NDCG@5 = **${m.ndcgAt5.toFixed(3)}**, Avg Query = **${data.bestOverall.avgQueryLatencyMs.toFixed(1)} ms**.

### Recommended Stack for HistRag (Simple, TypeScript-Only, No Heavy Infra)
1. **Embedding model:** Start with **\`${data.bestDense.modelId}\`** via \`@huggingface/transformers\` v4.3.2 on Node 26 (see quantization table above for whether \`q8\` saves disk/latency with negligible accuracy loss).
2. **Retrieval:** **${data.bestOverall.name}** — local cosine similarity + pure TypeScript Okapi BM25 (no external vector DB needed for this corpus scale; vectors fit easily in memory / SQLite / JSON).
3. **Chunking:** Compare Section-Level vs Fixed-Size Overlapping tables above; pick the simpler Section-Level strategy unless Fixed-Size clearly improves NDCG@5/Recall@5.
4. **LLM generation:** DeepSeek API verified working live (\`GET /models\` returns \`deepseek-flash\` and \`deepseek-v4-pro\`; calling \`deepseek-chat\` succeeds in ~150 ms and routes to \`deepseek-flash\`).

## Methodology & Fairness Notes
- Every query was formatted identically across all retrievers: \`sectionTitle + "\\n\\n" + queryText\`.
- Every corpus section was indexed identically: \`docTitle + " | " + sectionTitle + "\\n\\n" + content\` (plus each model's official instruction prefix if specified in its model card).
- Pooling modes match each model's upstream \`1_Pooling/config.json\`: \`cls\` for BGE v1.5 models; \`mean\` for MiniLM, GTE, E5, and mxbai-embed-xsmall-v1.
- Okapi BM25 uses \`k1 = 1.5\`, \`b = 0.75\`, Lucene non-negative IDF, lowercase alphanumeric tokenization with English stopwords removed, summing over unique query terms.
- Reranking uses \`${RERANKER_ID}\` over the top ${RERANK_TOP_K} candidates produced by Hybrid RRF (1:1).
- Latency excludes initial model download/load time and warms up 1 dummy query first.
- All code is self-contained inside \`benchmarks/\` so \`@verifier\` can independently re-run \`npm run bench\`.
`;
}

async function main() {
  const corpusPath = path.resolve(import.meta.dirname, "../data/corpus.json");
  const evalPath = path.resolve(import.meta.dirname, "../data/eval_pairs.json");
  const corpus: CorpusItem[] = JSON.parse(fs.readFileSync(corpusPath, "utf8"));
  const evalPairs: EvalPair[] = JSON.parse(fs.readFileSync(evalPath, "utf8"));

  console.log(`Loaded corpus: ${corpus.length} sections, eval: ${evalPairs.length} queries`);
  validateData(corpus, evalPairs);
  console.log("Leakage & schema validation passed (0 overlapping docs, all expected IDs exist).");

  const docIds = new Set(corpus.map((c) => c.docId));
  const docTypes: Record<string, number> = {};
  for (const c of corpus) {
    const dt = c.docType || "unknown";
    docTypes[dt] = (docTypes[dt] ?? 0) + 1;
  }
  const sectionChunks = chunkBySection(corpus);
  const queryTexts = evalPairs.map(formatQueryText);
  const sectionTexts = sectionChunks.map((c) => c.text);
  const sectionIds = sectionChunks.map((c) => c.chunkId);
  const avgExpectedPerQuery =
    evalPairs.reduce((s, p) => s + p.expectedSectionIds.length, 0) / evalPairs.length;
  const maxPossibleRecallAt1 =
    evalPairs.reduce((s, p) => s + 1 / p.expectedSectionIds.length, 0) / evalPairs.length;

  const corpusStats = {
    sections: corpus.length,
    documents: docIds.size,
    docTypes,
    sectionWords: textStats(corpus.map((c) => c.content)),
    evalQueries: evalPairs.length,
    avgExpectedPerQuery: round2(avgExpectedPerQuery),
    maxPossibleRecallAt1: round4(maxPossibleRecallAt1),
    queryWords: textStats(queryTexts),
  };

  const results: StrategyResult[] = [];
  const skippedModels: Array<{ id: string; reason: string }> = [];
  const perQueryOutputs: Record<string, ReturnType<typeof evaluateRankings>["perQuery"]> = {};

  // --- 1. BM25-only baseline (Section-Level) ---
  console.log("\n[1/5] Running BM25-only baseline (section-level)...");
  const bm25BuildT0 = performance.now();
  const bm25Index = new BM25Index(sectionChunks.map((c) => ({ id: c.chunkId, text: c.text })));
  const bm25BuildMs = performance.now() - bm25BuildT0;

  // Warmup
  bm25Index.search(queryTexts[0]);

  const bm25QueryScores: ScoredId[][] = [];
  const bm25Latencies: number[] = [];
  for (const q of queryTexts) {
    const t0 = performance.now();
    const res = bm25Index.search(q);
    bm25Latencies.push(performance.now() - t0);
    bm25QueryScores.push(res);
  }
  const bm25Eval = evaluateRankings(
    bm25QueryScores.map((r) => r.map((x) => x.id)),
    evalPairs,
  );
  perQueryOutputs["BM25 (Okapi)"] = bm25Eval.perQuery;
  results.push({
    name: "BM25 (Okapi)",
    category: "lexical",
    chunkStrategy: "section-level",
    chunkCount: sectionChunks.length,
    metrics: bm25Eval.summary,
    byQueryType: bm25Eval.byQueryType,
    indexBuildMs: round2(bm25BuildMs),
    avgQueryLatencyMs: round2(bm25Latencies.reduce((a, b) => a + b, 0) / bm25Latencies.length),
    p95QueryLatencyMs: round2(p95(bm25Latencies)),
    modelDiskMB: 0,
    rssDeltaMB: 0,
  });
  console.log(
    `  BM25 -> R@1=${formatPct(bm25Eval.summary.recallAt1)} R@5=${formatPct(bm25Eval.summary.recallAt5)} MRR@5=${bm25Eval.summary.mrrAt5.toFixed(3)} NDCG@5=${bm25Eval.summary.ndcgAt5.toFixed(3)} avgQ=${round2(bm25Latencies.reduce((a, b) => a + b, 0) / bm25Latencies.length)}ms`,
  );

  // --- 2. Dense embedding models (Section-Level) ---
  console.log("\n[2/5] Running dense embedding models (section-level)...");
  const denseCache = new Map<
    string,
    {
      spec: ModelSpec;
      result: StrategyResult;
      queryScores: ScoredId[][];
      queryLatencies: number[];
    }
  >();

  for (const spec of MODELS) {
    console.log(`  Loading ${spec.label}...`);
    const rssBefore = process.memoryUsage().rss;
    let extractor: FeatureExtractionPipeline;
    try {
      extractor = await pipeline("feature-extraction", spec.id, { dtype: spec.dtype });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [SKIP] ${spec.label}: ${msg}`);
      skippedModels.push({ id: spec.id, reason: msg });
      continue;
    }
    const rssAfter = process.memoryUsage().rss;
    const diskMB = bytesToMB(modelVariantSizeBytes(modelCachePath(CACHE_DIR, spec.id), spec.dtype));

    // Index corpus
    const idxT0 = performance.now();
    const corpusVecs = await embedTexts(
      extractor,
      sectionTexts,
      spec.pooling,
      spec.docPrefix,
      spec.batchSize,
    );
    const idxMs = performance.now() - idxT0;
    const dims = corpusVecs[0]?.length ?? 0;

    // Warmup 1 query
    await embedTexts(extractor, [queryTexts[0]], spec.pooling, spec.queryPrefix, 1);

    // Query timing + scoring
    const qScores: ScoredId[][] = [];
    const qLatencies: number[] = [];
    for (const q of queryTexts) {
      const t0 = performance.now();
      const [qVec] = await embedTexts(extractor, [q], spec.pooling, spec.queryPrefix, 1);
      const ranked = rankByCosine(qVec, corpusVecs, sectionIds);
      qLatencies.push(performance.now() - t0);
      qScores.push(ranked);
    }

    const ev = evaluateRankings(
      qScores.map((r) => r.map((x) => x.id)),
      evalPairs,
    );
    const avgQ = qLatencies.reduce((a, b) => a + b, 0) / qLatencies.length;
    const strat: StrategyResult = {
      name: spec.label,
      category: "dense",
      modelId: spec.id,
      dtype: spec.dtype,
      dims,
      chunkStrategy: "section-level",
      chunkCount: sectionChunks.length,
      metrics: ev.summary,
      byQueryType: ev.byQueryType,
      indexBuildMs: round2(idxMs),
      avgQueryLatencyMs: round2(avgQ),
      p95QueryLatencyMs: round2(p95(qLatencies)),
      modelDiskMB: diskMB,
      rssDeltaMB: bytesToMB(Math.max(0, rssAfter - rssBefore)),
      notes: `pooling=${spec.pooling}, qPrefix=${JSON.stringify(spec.queryPrefix)}, dPrefix=${JSON.stringify(spec.docPrefix)}`,
    };
    results.push(strat);
    perQueryOutputs[spec.label] = ev.perQuery;
    denseCache.set(spec.id, { spec, result: strat, queryScores: qScores, queryLatencies: qLatencies });

    console.log(
      `  ${spec.label} (dim=${dims}) -> R@1=${formatPct(ev.summary.recallAt1)} R@3=${formatPct(ev.summary.recallAt3)} R@5=${formatPct(ev.summary.recallAt5)} MRR@5=${ev.summary.mrrAt5.toFixed(3)} NDCG@5=${ev.summary.ndcgAt5.toFixed(3)} idx=${(idxMs / 1000).toFixed(2)}s avgQ=${round2(avgQ)}ms disk=${diskMB}MB`,
    );

    await extractor.dispose();
  }

  // Pick winning dense model by NDCG@5 -> MRR@5 -> Recall@5 -> lower latency
  const denseResults = Array.from(denseCache.values()).sort((a, b) => {
    const am = a.result.metrics;
    const bm = b.result.metrics;
    if (bm.ndcgAt5 !== am.ndcgAt5) return bm.ndcgAt5 - am.ndcgAt5;
    if (bm.mrrAt5 !== am.mrrAt5) return bm.mrrAt5 - am.mrrAt5;
    if (bm.recallAt5 !== am.recallAt5) return bm.recallAt5 - am.recallAt5;
    return a.result.avgQueryLatencyMs - b.result.avgQueryLatencyMs;
  });
  if (denseResults.length === 0) {
    throw new Error("No embedding models loaded successfully!");
  }
  const winner = denseResults[0];
  console.log(`\n  Winner dense model: ${winner.spec.label}`);

  // --- 3. Hybrid strategies (winning dense model + BM25) ---
  console.log("\n[3/5] Running hybrid strategies...");
  const hybridRrfEqualScores: ScoredId[][] = [];
  const hybridRrfEqualLatencies: number[] = [];
  const hybridMinMax70Scores: ScoredId[][] = [];
  const hybridMinMax70Latencies: number[] = [];
  const hybridMinMax50Scores: ScoredId[][] = [];
  const hybridMinMax50Latencies: number[] = [];

  for (let i = 0; i < evalPairs.length; i++) {
    const dRanked = winner.queryScores[i];
    const bRanked = bm25QueryScores[i];
    const baseMs = winner.queryLatencies[i] + bm25Latencies[i];

    const t0 = performance.now();
    const rrf = reciprocalRankFusion(
      [{ ids: dRanked.map((x) => x.id) }, { ids: bRanked.map((x) => x.id) }],
      60,
    );
    hybridRrfEqualLatencies.push(baseMs + (performance.now() - t0));
    hybridRrfEqualScores.push(rrf);

    const t1 = performance.now();
    const mm70 = weightedScoreFusion(dRanked, bRanked, 0.7);
    hybridMinMax70Latencies.push(baseMs + (performance.now() - t1));
    hybridMinMax70Scores.push(mm70);

    const t2 = performance.now();
    const mm50 = weightedScoreFusion(dRanked, bRanked, 0.5);
    hybridMinMax50Latencies.push(baseMs + (performance.now() - t2));
    hybridMinMax50Scores.push(mm50);
  }

  const hybridConfigs = [
    {
      name: `Hybrid RRF (1:1) — ${winner.spec.label} + BM25`,
      scores: hybridRrfEqualScores,
      lats: hybridRrfEqualLatencies,
    },
    {
      name: `Hybrid Weighted (0.7/0.3) — ${winner.spec.label} + BM25`,
      scores: hybridMinMax70Scores,
      lats: hybridMinMax70Latencies,
    },
    {
      name: `Hybrid Weighted (0.5/0.5) — ${winner.spec.label} + BM25`,
      scores: hybridMinMax50Scores,
      lats: hybridMinMax50Latencies,
    },
  ];
  for (const hc of hybridConfigs) {
    const ev = evaluateRankings(
      hc.scores.map((r) => r.map((x) => x.id)),
      evalPairs,
    );
    perQueryOutputs[hc.name] = ev.perQuery;
    const avgQ = hc.lats.reduce((a, b) => a + b, 0) / hc.lats.length;
    results.push({
      name: hc.name,
      category: "hybrid",
      modelId: winner.spec.id,
      dtype: winner.spec.dtype,
      dims: winner.result.dims,
      chunkStrategy: "section-level",
      chunkCount: sectionChunks.length,
      metrics: ev.summary,
      byQueryType: ev.byQueryType,
      indexBuildMs: round2(winner.result.indexBuildMs + bm25BuildMs),
      avgQueryLatencyMs: round2(avgQ),
      p95QueryLatencyMs: round2(p95(hc.lats)),
      modelDiskMB: winner.result.modelDiskMB,
      rssDeltaMB: winner.result.rssDeltaMB,
    });
    console.log(
      `  ${hc.name} -> R@1=${formatPct(ev.summary.recallAt1)} R@5=${formatPct(ev.summary.recallAt5)} MRR@5=${ev.summary.mrrAt5.toFixed(3)} NDCG@5=${ev.summary.ndcgAt5.toFixed(3)} avgQ=${round2(avgQ)}ms`,
    );
  }

  // --- 4. Hybrid RRF (1:1) + Cross-Encoder Reranker ---
  console.log(`\n[4/5] Running cross-encoder reranker (${RERANKER_ID}) on top-${RERANK_TOP_K}...`);
  try {
    const rssBefore = process.memoryUsage().rss;
    const rrTokenizer = await AutoTokenizer.from_pretrained(RERANKER_ID);
    const rrModel = await AutoModelForSequenceClassification.from_pretrained(RERANKER_ID, {
      dtype: "fp32",
    });
    const rssAfter = process.memoryUsage().rss;
    const rrDiskMB = bytesToMB(modelVariantSizeBytes(modelCachePath(CACHE_DIR, RERANKER_ID), "fp32"));
    const textById = new Map(sectionChunks.map((c) => [c.chunkId, c.text]));

    // Warmup
    {
      const warmIn = rrTokenizer([queryTexts[0]], {
        text_pair: [textById.get(hybridRrfEqualScores[0][0].id) ?? ""],
        padding: true,
        truncation: true,
        max_length: 512,
      });
      await rrModel(warmIn);
    }

    const rrRankedLists: string[][] = [];
    const rrLatencies: number[] = [];
    for (let i = 0; i < evalPairs.length; i++) {
      const q = queryTexts[i];
      const candidates = hybridRrfEqualScores[i].slice(0, RERANK_TOP_K);
      const t0 = performance.now();
      const queriesRepeated = candidates.map(() => q);
      const docs = candidates.map((c) => textById.get(c.id) ?? "");
      const inputs = rrTokenizer(queriesRepeated, {
        text_pair: docs,
        padding: true,
        truncation: true,
        max_length: 512,
      });
      const out = await rrModel(inputs);
      const logits = Array.from(out.logits.data as Float32Array);
      const rescored = candidates
        .map((c, idx) => ({ id: c.id, score: logits[idx] }))
        .sort((a, b) => b.score - a.score)
        .map((x) => x.id);
      const rerankMs = performance.now() - t0;
      rrLatencies.push(hybridRrfEqualLatencies[i] + rerankMs);
      // Append remaining candidates outside top-K just in case
      const rest = hybridRrfEqualScores[i].slice(RERANK_TOP_K).map((x) => x.id);
      rrRankedLists.push([...rescored, ...rest]);
    }
    const ev = evaluateRankings(rrRankedLists, evalPairs);
    const rrName = `Hybrid RRF + Rerank (${RERANKER_ID.split("/")[1]}, top-${RERANK_TOP_K})`;
    perQueryOutputs[rrName] = ev.perQuery;
    const avgQ = rrLatencies.reduce((a, b) => a + b, 0) / rrLatencies.length;
    results.push({
      name: rrName,
      category: "rerank",
      modelId: `${winner.spec.id} + ${RERANKER_ID}`,
      dtype: "fp32",
      chunkStrategy: "section-level",
      chunkCount: sectionChunks.length,
      metrics: ev.summary,
      byQueryType: ev.byQueryType,
      indexBuildMs: round2(winner.result.indexBuildMs + bm25BuildMs),
      avgQueryLatencyMs: round2(avgQ),
      p95QueryLatencyMs: round2(p95(rrLatencies)),
      modelDiskMB: round2(winner.result.modelDiskMB + rrDiskMB),
      rssDeltaMB: bytesToMB(Math.max(0, rssAfter - rssBefore)),
    });
    console.log(
      `  ${rrName} -> R@1=${formatPct(ev.summary.recallAt1)} R@5=${formatPct(ev.summary.recallAt5)} MRR@5=${ev.summary.mrrAt5.toFixed(3)} NDCG@5=${ev.summary.ndcgAt5.toFixed(3)} avgQ=${round2(avgQ)}ms disk=+${rrDiskMB}MB`,
    );
    await rrModel.dispose();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`  [SKIP RERANKER] ${msg}`);
    skippedModels.push({ id: RERANKER_ID, reason: msg });
  }

  // --- 5. Quantization (q8 vs fp32) + Chunking sensitivity ---
  console.log(`\n[5/5] Testing quantization (q8) and chunking sensitivity on ${winner.spec.label}...`);

  // 5a. q8 quantization on winning model
  try {
    const q8Ext = await pipeline("feature-extraction", winner.spec.id, { dtype: "q8" });
    const q8DiskMB = bytesToMB(modelVariantSizeBytes(modelCachePath(CACHE_DIR, winner.spec.id), "q8"));

    const idxT0 = performance.now();
    const corpusVecs = await embedTexts(
      q8Ext,
      sectionTexts,
      winner.spec.pooling,
      winner.spec.docPrefix,
      winner.spec.batchSize,
    );
    const idxMs = performance.now() - idxT0;

    await embedTexts(q8Ext, [queryTexts[0]], winner.spec.pooling, winner.spec.queryPrefix, 1);

    const qScores: ScoredId[][] = [];
    const qLatencies: number[] = [];
    for (const q of queryTexts) {
      const t0 = performance.now();
      const [qVec] = await embedTexts(q8Ext, [q], winner.spec.pooling, winner.spec.queryPrefix, 1);
      qScores.push(rankByCosine(qVec, corpusVecs, sectionIds));
      qLatencies.push(performance.now() - t0);
    }
    const ev = evaluateRankings(
      qScores.map((r) => r.map((x) => x.id)),
      evalPairs,
    );
    const avgQ = qLatencies.reduce((a, b) => a + b, 0) / qLatencies.length;
    results.push({
      name: `${winner.spec.id.split("/")[1]} (q8 dense)`,
      category: "quantization",
      modelId: winner.spec.id,
      dtype: "q8",
      dims: corpusVecs[0]?.length ?? 0,
      chunkStrategy: "section-level",
      chunkCount: sectionChunks.length,
      metrics: ev.summary,
      byQueryType: ev.byQueryType,
      indexBuildMs: round2(idxMs),
      avgQueryLatencyMs: round2(avgQ),
      p95QueryLatencyMs: round2(p95(qLatencies)),
      modelDiskMB: q8DiskMB,
      rssDeltaMB: 0,
      notes: "Disk shows exact q8 ONNX + config/tokenizer size",
    });
    console.log(
      `  ${winner.spec.id.split("/")[1]} (q8) -> R@1=${formatPct(ev.summary.recallAt1)} R@5=${formatPct(ev.summary.recallAt5)} MRR@5=${ev.summary.mrrAt5.toFixed(3)} NDCG@5=${ev.summary.ndcgAt5.toFixed(3)} idx=${(idxMs / 1000).toFixed(2)}s avgQ=${round2(avgQ)}ms disk=${q8DiskMB}MB`,
    );

    // Hybrid RRF with q8
    const rrfQ8: string[][] = [];
    const rrfQ8Lat: number[] = [];
    for (let i = 0; i < evalPairs.length; i++) {
      const t0 = performance.now();
      const fused = reciprocalRankFusion(
        [{ ids: qScores[i].map((x) => x.id) }, { ids: bm25QueryScores[i].map((x) => x.id) }],
        60,
      );
      rrfQ8Lat.push(qLatencies[i] + bm25Latencies[i] + (performance.now() - t0));
      rrfQ8.push(fused.map((x) => x.id));
    }
    const evH = evaluateRankings(rrfQ8, evalPairs);
    const avgHQ = rrfQ8Lat.reduce((a, b) => a + b, 0) / rrfQ8Lat.length;
    results.push({
      name: `${winner.spec.id.split("/")[1]} (q8) + BM25 RRF`,
      category: "quantization",
      modelId: winner.spec.id,
      dtype: "q8",
      dims: corpusVecs[0]?.length ?? 0,
      chunkStrategy: "section-level",
      chunkCount: sectionChunks.length,
      metrics: evH.summary,
      byQueryType: evH.byQueryType,
      indexBuildMs: round2(idxMs + bm25BuildMs),
      avgQueryLatencyMs: round2(avgHQ),
      p95QueryLatencyMs: round2(p95(rrfQ8Lat)),
      modelDiskMB: q8DiskMB,
      rssDeltaMB: 0,
    });
    await q8Ext.dispose();
  } catch (err) {
    console.log(`  [SKIP q8] ${err instanceof Error ? err.message : String(err)}`);
  }

  // 5b. Chunking sensitivity (fixed-size overlapping chunks, max-pooled to parent sections)
  const chunkPlans: Array<{ label: string; chunks: Chunk[] }> = [
    { label: "fixed-180w-40ov", chunks: chunkFixedWords(corpus, 180, 40) },
    { label: "fixed-100w-25ov", chunks: chunkFixedWords(corpus, 100, 25) },
  ];

  // Record section-level baselines inside chunkingComparison for direct side-by-side table
  const chunkingComparison: StrategyResult[] = [
    { ...winner.result, category: "chunking", name: `Section-level (dense: ${winner.spec.id.split("/")[1]})` },
    {
      ...results.find((r) => r.name.startsWith("Hybrid RRF (1:1)"))!,
      category: "chunking",
      name: `Section-level (Hybrid RRF)`,
    },
  ];

  const winExt = await pipeline("feature-extraction", winner.spec.id, { dtype: winner.spec.dtype });
  // Pre-embed all queries once for chunking tests (same model, same queries)
  await embedTexts(winExt, [queryTexts[0]], winner.spec.pooling, winner.spec.queryPrefix, 1);

  for (const plan of chunkPlans) {
    if (plan.chunks.length === sectionChunks.length) {
      console.log(`  Skipping ${plan.label}: corpus sections already <= chunk window (${plan.chunks.length} chunks).`);
      continue;
    }
    const chunkToParent = new Map(plan.chunks.map((c) => [c.chunkId, c.parentSectionId]));
    const cIds = plan.chunks.map((c) => c.chunkId);
    const cTexts = plan.chunks.map((c) => c.text);

    const b0 = performance.now();
    const bm25C = new BM25Index(plan.chunks.map((c) => ({ id: c.chunkId, text: c.text })));
    const bm25CMs = performance.now() - b0;

    const i0 = performance.now();
    const cVecs = await embedTexts(winExt, cTexts, winner.spec.pooling, winner.spec.docPrefix, winner.spec.batchSize);
    const denseCMs = performance.now() - i0;

    const denseParentLists: string[][] = [];
    const hybridParentLists: string[][] = [];
    const denseLats: number[] = [];
    const hybridLats: number[] = [];

    for (const q of queryTexts) {
      const t0 = performance.now();
      const [qVec] = await embedTexts(winExt, [q], winner.spec.pooling, winner.spec.queryPrefix, 1);
      const rawDense = rankByCosine(qVec, cVecs, cIds);
      const parentDense = aggregateToParentSections(rawDense, chunkToParent);
      const dMs = performance.now() - t0;
      denseLats.push(dMs);
      denseParentLists.push(parentDense.map((x) => x.id));

      const t1 = performance.now();
      const rawBm25 = bm25C.search(q);
      const parentBm25 = aggregateToParentSections(rawBm25, chunkToParent);
      const fused = reciprocalRankFusion(
        [{ ids: parentDense.map((x) => x.id) }, { ids: parentBm25.map((x) => x.id) }],
        60,
      );
      hybridLats.push(dMs + (performance.now() - t1));
      hybridParentLists.push(fused.map((x) => x.id));
    }

    const evD = evaluateRankings(denseParentLists, evalPairs);
    const evH = evaluateRankings(hybridParentLists, evalPairs);

    const dRes: StrategyResult = {
      name: `${plan.label} (${plan.chunks.length} chunks, dense)`,
      category: "chunking",
      modelId: winner.spec.id,
      dtype: winner.spec.dtype,
      dims: winner.result.dims,
      chunkStrategy: plan.label,
      chunkCount: plan.chunks.length,
      metrics: evD.summary,
      indexBuildMs: round2(denseCMs),
      avgQueryLatencyMs: round2(denseLats.reduce((a, b) => a + b, 0) / denseLats.length),
      p95QueryLatencyMs: round2(p95(denseLats)),
      modelDiskMB: winner.result.modelDiskMB,
      rssDeltaMB: 0,
    };
    const hRes: StrategyResult = {
      name: `${plan.label} (${plan.chunks.length} chunks, Hybrid RRF)`,
      category: "chunking",
      modelId: winner.spec.id,
      dtype: winner.spec.dtype,
      dims: winner.result.dims,
      chunkStrategy: plan.label,
      chunkCount: plan.chunks.length,
      metrics: evH.summary,
      indexBuildMs: round2(denseCMs + bm25CMs),
      avgQueryLatencyMs: round2(hybridLats.reduce((a, b) => a + b, 0) / hybridLats.length),
      p95QueryLatencyMs: round2(p95(hybridLats)),
      modelDiskMB: winner.result.modelDiskMB,
      rssDeltaMB: 0,
    };
    results.push(dRes, hRes);
    chunkingComparison.push(dRes, hRes);
    console.log(
      `  ${plan.label} (${plan.chunks.length} chunks) -> Dense NDCG@5=${evD.summary.ndcgAt5.toFixed(3)} R@5=${formatPct(evD.summary.recallAt5)} | Hybrid NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} R@5=${formatPct(evH.summary.recallAt5)}`,
    );
  }
  await winExt.dispose();

  // Select best overall strategy (section-level main candidates)
  const mainCandidates = results.filter(
    (r) => r.category === "dense" || r.category === "lexical" || r.category === "hybrid" || r.category === "rerank",
  );
  const bestOverall = [...mainCandidates].sort((a, b) => {
    if (b.metrics.ndcgAt5 !== a.metrics.ndcgAt5) return b.metrics.ndcgAt5 - a.metrics.ndcgAt5;
    if (b.metrics.mrrAt5 !== a.metrics.mrrAt5) return b.metrics.mrrAt5 - a.metrics.mrrAt5;
    if (b.metrics.recallAt5 !== a.metrics.recallAt5) return b.metrics.recallAt5 - a.metrics.recallAt5;
    return a.avgQueryLatencyMs - b.avgQueryLatencyMs;
  })[0];

  const payload = {
    runDate: new Date().toISOString(),
    nodeVersion: process.version,
    corpusStats,
    bestDense: winner.result,
    bestOverall,
    results,
    chunkingComparison,
    skippedModels,
    perQueryOutputs,
  };

  const resultsJsonPath = path.resolve(import.meta.dirname, "results/results.json");
  fs.writeFileSync(resultsJsonPath, JSON.stringify(payload, null, 2), "utf8");

  const reportMd = buildMarkdownReport({
    runDate: payload.runDate,
    nodeVersion: payload.nodeVersion,
    corpusStats,
    results,
    skippedModels,
    bestDense: winner.result,
    bestOverall,
    chunkingComparison,
  });
  const resultsMdPath = path.resolve(import.meta.dirname, "RESULTS.md");
  fs.writeFileSync(resultsMdPath, reportMd, "utf8");

  console.log(`\nSaved:\n  - ${resultsJsonPath}\n  - ${resultsMdPath}`);
  console.log(`\nBest dense:   ${winner.result.name} (NDCG@5=${winner.result.metrics.ndcgAt5}, R@5=${formatPct(winner.result.metrics.recallAt5)})`);
  console.log(`Best overall: ${bestOverall.name} (NDCG@5=${bestOverall.metrics.ndcgAt5}, R@5=${formatPct(bestOverall.metrics.recallAt5)})`);
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
