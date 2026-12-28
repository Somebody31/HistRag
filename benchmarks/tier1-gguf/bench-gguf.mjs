import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLlama } from "node-llama-cpp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const MODEL_PATH = path.resolve(__dirname, "../.cache/gguf/Qwen3-Embedding-4B-Q4_K_M.gguf");
const OUT_PATH = path.resolve(__dirname, "../results/results-tier1-gguf.json");

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in",
  "into", "is", "it", "no", "not", "of", "on", "or", "such", "that", "the",
  "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
  "from", "have", "has", "had", "were", "which", "who", "whom", "what", "when",
  "where", "how", "why", "can", "could", "should", "would", "shall", "may", "might",
  "do", "does", "did", "we", "our", "you", "your", "all", "any", "each", "also",
]);

function tokenize(text) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function buildBM25(docs) {
  const k1 = 1.5;
  const b = 0.75;
  const N = docs.length;
  const docFreq = new Map();
  const termFreqs = [];
  const lens = [];
  let totalLen = 0;
  for (const d of docs) {
    const toks = tokenize(d.text);
    const tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    termFreqs.push(tf);
    lens.push(toks.length);
    totalLen += toks.length;
  }
  const avgdl = totalLen / N;
  const idf = new Map();
  for (const [t, df] of docFreq.entries()) {
    idf.set(t, Math.log((N - df + 0.5) / (df + 0.5) + 1));
  }
  return {
    search(query) {
      const qTerms = new Set(tokenize(query));
      const res = [];
      for (let i = 0; i < N; i++) {
        const tfMap = termFreqs[i];
        const norm = k1 * (1 - b + b * (lens[i] / avgdl));
        let score = 0;
        for (const t of qTerms) {
          const tf = tfMap.get(t);
          if (!tf) continue;
          score += (idf.get(t) ?? 0) * ((tf * (k1 + 1)) / (tf + norm));
        }
        res.push({ id: docs[i].id, score });
      }
      return res.sort((a, b) => b.score - a.score);
    },
  };
}

function l2Normalize(arr) {
  let sq = 0;
  for (let i = 0; i < arr.length; i++) sq += arr[i] * arr[i];
  const n = Math.sqrt(sq);
  const out = new Float32Array(arr.length);
  if (n === 0) return out;
  for (let i = 0; i < arr.length; i++) out[i] = arr[i] / n;
  return out;
}

function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

function weightedFuse(denseScores, bm25Scores, wDense) {
  const norm = (items) => {
    const m = new Map();
    let min = Infinity;
    let max = -Infinity;
    for (const it of items) {
      if (it.score < min) min = it.score;
      if (it.score > max) max = it.score;
    }
    const span = max - min;
    for (const it of items) m.set(it.id, span > 0 ? (it.score - min) / span : 0);
    return m;
  };
  const dm = norm(denseScores);
  const bm = norm(bm25Scores);
  const all = new Set([...dm.keys(), ...bm.keys()]);
  const out = [];
  for (const id of all) {
    out.push({ id, score: wDense * (dm.get(id) ?? 0) + (1 - wDense) * (bm.get(id) ?? 0) });
  }
  return out.sort((a, b) => b.score - a.score);
}

function recallAtK(ranked, exp, k) {
  const seen = new Set();
  let hits = 0;
  for (const id of ranked.slice(0, k)) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (exp.has(id)) hits++;
  }
  return hits / exp.size;
}
function hitAtK(ranked, exp, k) {
  return ranked.slice(0, k).some((id) => exp.has(id)) ? 1 : 0;
}
function mrrAtK(ranked, exp, k) {
  for (let i = 0; i < Math.min(k, ranked.length); i++) {
    if (exp.has(ranked[i])) return 1 / (i + 1);
  }
  return 0;
}
function ndcgAtK(ranked, exp, k) {
  const seen = new Set();
  let dcg = 0;
  for (let i = 0; i < Math.min(k, ranked.length); i++) {
    const id = ranked[i];
    if (seen.has(id)) continue;
    seen.add(id);
    if (exp.has(id)) dcg += 1 / Math.log2(i + 2);
  }
  let idcg = 0;
  for (let i = 0; i < Math.min(k, exp.size); i++) idcg += 1 / Math.log2(i + 2);
  return idcg === 0 ? 0 : dcg / idcg;
}

const r4 = (x) => Math.round(x * 10000) / 10000;
const r2 = (x) => Math.round(x * 100) / 100;
const pct = (x) => `${(x * 100).toFixed(1)}%`;

function evalAll(rankedLists, evalPairs) {
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const rows = evalPairs.map((p, i) => {
    const exp = new Set(p.expectedSectionIds);
    const rk = rankedLists[i];
    return {
      id: p.id,
      queryType: p.queryType ?? "unknown",
      recallAt1: recallAtK(rk, exp, 1),
      recallAt3: recallAtK(rk, exp, 3),
      recallAt5: recallAtK(rk, exp, 5),
      hitRateAt1: hitAtK(rk, exp, 1),
      hitRateAt3: hitAtK(rk, exp, 3),
      hitRateAt5: hitAtK(rk, exp, 5),
      mrrAt5: mrrAtK(rk, exp, 5),
      ndcgAt5: ndcgAtK(rk, exp, 5),
      top5: rk.slice(0, 5),
      expected: p.expectedSectionIds,
    };
  });
  const summarize = (list) => ({
    queries: list.length,
    recallAt1: r4(avg(list.map((x) => x.recallAt1))),
    recallAt3: r4(avg(list.map((x) => x.recallAt3))),
    recallAt5: r4(avg(list.map((x) => x.recallAt5))),
    hitRateAt1: r4(avg(list.map((x) => x.hitRateAt1))),
    hitRateAt3: r4(avg(list.map((x) => x.hitRateAt3))),
    hitRateAt5: r4(avg(list.map((x) => x.hitRateAt5))),
    mrrAt5: r4(avg(list.map((x) => x.mrrAt5))),
    ndcgAt5: r4(avg(list.map((x) => x.ndcgAt5))),
  });
  const byQueryType = {};
  for (const qt of new Set(rows.map((r) => r.queryType))) {
    byQueryType[qt] = summarize(rows.filter((r) => r.queryType === qt));
  }
  return {
    summary: summarize(rows),
    byQueryType,
    perQuery: rows.map((r) => ({
      id: r.id,
      queryType: r.queryType,
      top5: r.top5,
      expected: r.expected,
      mrr5: r4(r.mrrAt5),
      recall5: r4(r.recallAt5),
      hit1: r.hitRateAt1,
    })),
  };
}

function p95(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))];
}

async function main() {
  const modelBytes = fs.statSync(MODEL_PATH).size;
  const diskMB = r2(modelBytes / (1024 * 1024));
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, "data/corpus.json"), "utf8"));
  const evalPairs = JSON.parse(fs.readFileSync(path.join(ROOT, "data/eval_pairs.json"), "utf8"));

  const docs = corpus.map((item) => ({
    id: item.id,
    text: `${item.docTitle.trim()} | ${item.sectionTitle.trim()}\n\n${item.content.trim()}`,
  }));
  const queryPrefix =
    "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:";
  const queries = evalPairs.map((p) => `${queryPrefix}${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);
  const rawQueries = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);

  const bm25T0 = performance.now();
  const bm25 = buildBM25(docs);
  const bm25BuildMs = performance.now() - bm25T0;
  const bm25Lats = [];
  const bm25Scores = rawQueries.map((q) => {
    const t0 = performance.now();
    const s = bm25.search(q);
    bm25Lats.push(performance.now() - t0);
    return s;
  });

  const llama = await getLlama();
  const vramBefore = llama.getVramState ? await llama.getVramState() : null;
  console.log(`GPU backend: ${llama.gpu} | VRAM before: ${vramBefore ? (vramBefore.used / 1e9).toFixed(2) + " / " + (vramBefore.total / 1e9).toFixed(2) + " GB" : "n/a"}`);

  const loadT0 = performance.now();
  const model = await llama.loadModel({ modelPath: MODEL_PATH, gpuLayers: "auto" });
  const ctx = await model.createEmbeddingContext({ contextSize: 4096 });
  const loadMs = performance.now() - loadT0;
  const vramAfter = llama.getVramState ? await llama.getVramState() : null;
  console.log(`Loaded Qwen3-Embedding-4B-Q4_K_M (${diskMB} MB) in ${(loadMs / 1000).toFixed(1)}s`);
  console.log(`VRAM after load: ${vramAfter ? (vramAfter.used / 1e9).toFixed(2) + " / " + (vramAfter.total / 1e9).toFixed(2) + " GB (free " + (vramAfter.free / 1e9).toFixed(2) + " GB)" : "n/a"}`);

  // Semantic sanity check
  const sQ = await ctx.getEmbeddingFor(`${queryPrefix}What encryption standards protect data at rest?`);
  const sGood = await ctx.getEmbeddingFor("All customer data is encrypted at rest using AES-256.");
  const sBad = await ctx.getEmbeddingFor("Our office is located in downtown Seattle with bike parking.");
  const simGood = cosine(sQ.vector, sGood.vector);
  const simBad = cosine(sQ.vector, sBad.vector);
  const rawNorm = Math.sqrt(sQ.vector.reduce((a, b) => a + b * b, 0));
  console.log(`Sanity check: dim=${sQ.vector.length} rawNorm=${rawNorm.toFixed(4)} sim(AES-256)=${simGood.toFixed(4)} sim(Seattle)=${simBad.toFixed(4)}`);

  // Index corpus sequentially (note context max length truncation fallback if a doc exceeds 4096)
  const docVecs = [];
  const idxT0 = performance.now();
  for (let i = 0; i < docs.length; i++) {
    let text = docs[i].text;
    let emb;
    try {
      emb = await ctx.getEmbeddingFor(text);
    } catch {
      // Fallback truncate char count if a section exceeds 4096 tokens
      emb = await ctx.getEmbeddingFor(text.slice(0, 10000));
    }
    docVecs.push(l2Normalize(emb.vector));
    if ((i + 1) % 50 === 0 || i + 1 === docs.length) {
      console.log(`  [index] ${i + 1}/${docs.length} (${((performance.now() - idxT0) / 1000).toFixed(1)}s)`);
    }
  }
  const idxMs = performance.now() - idxT0;
  const vramPeak = llama.getVramState ? await llama.getVramState() : null;

  // Query timing
  const denseScores = [];
  const qLats = [];
  for (let i = 0; i < queries.length; i++) {
    const t0 = performance.now();
    const emb = await ctx.getEmbeddingFor(queries[i]);
    const qv = l2Normalize(emb.vector);
    const ranked = docVecs.map((dv, j) => ({ id: docs[j].id, score: cosine(qv, dv) })).sort((a, b) => b.score - a.score);
    qLats.push(performance.now() - t0);
    denseScores.push(ranked);
  }
  const avgQ = qLats.reduce((a, b) => a + b, 0) / qLats.length;

  const evDense = evalAll(denseScores.map((r) => r.map((x) => x.id)), evalPairs);
  console.log(`DENSE -> R@1=${pct(evDense.summary.recallAt1)} R@3=${pct(evDense.summary.recallAt3)} R@5=${pct(evDense.summary.recallAt5)} Hit@1=${pct(evDense.summary.hitRateAt1)} Hit@5=${pct(evDense.summary.hitRateAt5)} MRR@5=${evDense.summary.mrrAt5.toFixed(3)} NDCG@5=${evDense.summary.ndcgAt5.toFixed(3)} avgQ=${r2(avgQ)}ms`);

  const results = [
    {
      name: "Qwen3-Embedding-4B (Q4_K_M GGUF, dense)",
      modelId: "Qwen/Qwen3-Embedding-4B-GGUF",
      runtime: `TypeScript node-llama-cpp (${llama.gpu})`,
      dtype: "Q4_K_M",
      dims: sQ.vector.length,
      weightDense: 1.0,
      metrics: evDense.summary,
      byQueryType: evDense.byQueryType,
      loadMs: r2(loadMs),
      indexBuildMs: r2(idxMs),
      avgQueryLatencyMs: r2(avgQ),
      p95QueryLatencyMs: r2(p95(qLats)),
      modelDiskMB: diskMB,
      vramUsedGB: vramPeak ? r2(vramPeak.used / 1e9) : null,
      vramDeltaGB: vramBefore && vramPeak ? r2((vramPeak.used - vramBefore.used) / 1e9) : null,
      sanityCheck: { rawNorm: r4(rawNorm), simGood: r4(simGood), simBad: r4(simBad) },
    },
  ];
  const perQueryOutputs = {
    "Qwen3-Embedding-4B (Q4_K_M GGUF, dense)": evDense.perQuery,
  };

  for (const wDense of [0.7, 0.8]) {
    const hLats = [];
    const hRanked = evalPairs.map((_, i) => {
      const t0 = performance.now();
      const fused = weightedFuse(denseScores[i], bm25Scores[i], wDense);
      hLats.push(qLats[i] + bm25Lats[i] + (performance.now() - t0));
      return fused.map((x) => x.id);
    });
    const evH = evalAll(hRanked, evalPairs);
    const name = `Qwen3-Embedding-4B (Q4_K_M GGUF) + BM25 (${wDense}/${r2(1 - wDense)})`;
    results.push({
      name,
      modelId: "Qwen/Qwen3-Embedding-4B-GGUF",
      runtime: `TypeScript node-llama-cpp (${llama.gpu})`,
      dtype: "Q4_K_M",
      dims: sQ.vector.length,
      weightDense: wDense,
      metrics: evH.summary,
      byQueryType: evH.byQueryType,
      loadMs: r2(loadMs),
      indexBuildMs: r2(idxMs + bm25BuildMs),
      avgQueryLatencyMs: r2(hLats.reduce((a, b) => a + b, 0) / hLats.length),
      p95QueryLatencyMs: r2(p95(hLats)),
      modelDiskMB: diskMB,
      vramUsedGB: vramPeak ? r2(vramPeak.used / 1e9) : null,
      vramDeltaGB: vramBefore && vramPeak ? r2((vramPeak.used - vramBefore.used) / 1e9) : null,
    });
    perQueryOutputs[name] = evH.perQuery;
    console.log(`HYBRID ${wDense}/${r2(1 - wDense)} -> R@1=${pct(evH.summary.recallAt1)} R@3=${pct(evH.summary.recallAt3)} R@5=${pct(evH.summary.recallAt5)} Hit@1=${pct(evH.summary.hitRateAt1)} Hit@5=${pct(evH.summary.hitRateAt5)} MRR@5=${evH.summary.mrrAt5.toFixed(3)} NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} avgQ=${r2(hLats.reduce((a, b) => a + b, 0) / hLats.length)}ms`);
  }

  fs.writeFileSync(
    OUT_PATH,
    JSON.stringify({ runDate: new Date().toISOString(), nodeVersion: process.version, gpu: llama.gpu, results, perQueryOutputs }, null, 2),
    "utf8",
  );
  console.log(`Saved ${OUT_PATH}`);
  await ctx.dispose();
  await model.dispose();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
