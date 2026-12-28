import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLlama } from "node-llama-cpp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const GGUF_DIR = path.resolve(__dirname, "../.cache/gguf");
const OUT_PATH = path.resolve(__dirname, "../results/results-gguf-extra.json");

const SPECS = [
  {
    name: "harrier-oss-v1-0.6b (Q8_0 GGUF, Vulkan GPU)",
    modelId: "mradermacher/harrier-oss-v1-0.6b-GGUF",
    file: "harrier-oss-v1-0.6b.Q8_0.gguf",
    dtype: "Q8_0",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: ",
    docPrefix: "",
    contextSize: 4096,
  },
  {
    name: "Octen-Embedding-4B (Q4_K_M GGUF, Vulkan GPU)",
    modelId: "mradermacher/Octen-Embedding-4B-GGUF",
    file: "Octen-Embedding-4B.Q4_K_M.gguf",
    dtype: "Q4_K_M",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:",
    docPrefix: " ",
    contextSize: 4096,
  },
];

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "if", "in",
  "into", "is", "it", "no", "not", "of", "on", "or", "such", "that", "the",
  "their", "then", "there", "these", "they", "this", "to", "was", "will", "with",
  "from", "have", "has", "had", "were", "which", "who", "whom", "what", "when",
  "where", "how", "why", "can", "could", "should", "would", "shall", "may", "might",
  "do", "does", "did", "we", "our", "you", "your", "all", "any", "each", "also",
]);
const tokenize = (t) => t.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 1 && !STOPWORDS.has(x));
function buildBM25(docs) {
  const k1 = 1.5, b = 0.75, N = docs.length;
  const df = new Map(), tfs = [], lens = [];
  let sum = 0;
  for (const d of docs) {
    const toks = tokenize(d.text), tf = new Map();
    for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    tfs.push(tf); lens.push(toks.length); sum += toks.length;
  }
  const avgdl = sum / N, idf = new Map();
  for (const [t, c] of df.entries()) idf.set(t, Math.log((N - c + 0.5) / (c + 0.5) + 1));
  return {
    search(q) {
      const qt = new Set(tokenize(q)), res = [];
      for (let i = 0; i < N; i++) {
        const tfm = tfs[i], norm = k1 * (1 - b + b * (lens[i] / avgdl));
        let sc = 0;
        for (const t of qt) {
          const tf = tfm.get(t);
          if (tf) sc += (idf.get(t) ?? 0) * ((tf * (k1 + 1)) / (tf + norm));
        }
        res.push({ id: docs[i].id, score: sc });
      }
      return res.sort((a, b) => b.score - a.score);
    },
  };
}
const l2 = (a) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  const n = Math.sqrt(s), o = new Float32Array(a.length);
  if (n > 0) for (let i = 0; i < a.length; i++) o[i] = a[i] / n;
  return o;
};
const cos = (a, b) => {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  const dn = Math.sqrt(na) * Math.sqrt(nb);
  return dn === 0 ? 0 : d / dn;
};
function fuse(ds, bs, wd) {
  const norm = (items) => {
    const m = new Map();
    let min = Infinity, max = -Infinity;
    for (const x of items) { if (x.score < min) min = x.score; if (x.score > max) max = x.score; }
    const sp = max - min;
    for (const x of items) m.set(x.id, sp > 0 ? (x.score - min) / sp : 0);
    return m;
  };
  const dm = norm(ds), bm = norm(bs), ids = new Set([...dm.keys(), ...bm.keys()]);
  return [...ids].map((id) => ({ id, score: wd * (dm.get(id) ?? 0) + (1 - wd) * (bm.get(id) ?? 0) })).sort((a, b) => b.score - a.score);
}
const r4 = (x) => Math.round(x * 10000) / 10000;
const r2 = (x) => Math.round(x * 100) / 100;
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const p95 = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))]; };
function evalAll(rankedLists, evalPairs) {
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const rows = evalPairs.map((p, i) => {
    const exp = new Set(p.expectedSectionIds), rk = rankedLists[i];
    const top1 = rk.slice(0, 1), top3 = rk.slice(0, 3), top5 = rk.slice(0, 5);
    const rec = (arr) => new Set(arr.filter((id) => exp.has(id))).size / exp.size;
    const hit = (arr) => arr.some((id) => exp.has(id)) ? 1 : 0;
    let mrr = 0;
    for (let j = 0; j < Math.min(5, rk.length); j++) if (exp.has(rk[j])) { mrr = 1 / (j + 1); break; }
    let dcg = 0;
    const seen = new Set();
    for (let j = 0; j < Math.min(5, rk.length); j++) {
      if (seen.has(rk[j])) continue; seen.add(rk[j]);
      if (exp.has(rk[j])) dcg += 1 / Math.log2(j + 2);
    }
    let idcg = 0;
    for (let j = 0; j < Math.min(5, exp.size); j++) idcg += 1 / Math.log2(j + 2);
    return { id: p.id, queryType: p.queryType ?? "unknown", r1: rec(top1), r3: rec(top3), r5: rec(top5), h1: hit(top1), h3: hit(top3), h5: hit(top5), mrr, ndcg: idcg ? dcg / idcg : 0, top5, expected: p.expectedSectionIds };
  });
  const sum = (l) => ({ queries: l.length, recallAt1: r4(avg(l.map((x) => x.r1))), recallAt3: r4(avg(l.map((x) => x.r3))), recallAt5: r4(avg(l.map((x) => x.r5))), hitRateAt1: r4(avg(l.map((x) => x.h1))), hitRateAt3: r4(avg(l.map((x) => x.h3))), hitRateAt5: r4(avg(l.map((x) => x.h5))), mrrAt5: r4(avg(l.map((x) => x.mrr))), ndcgAt5: r4(avg(l.map((x) => x.ndcg))) });
  const byQueryType = {};
  for (const qt of new Set(rows.map((r) => r.queryType))) byQueryType[qt] = sum(rows.filter((r) => r.queryType === qt));
  return { summary: sum(rows), byQueryType, perQuery: rows.map((r) => ({ id: r.id, queryType: r.queryType, top5: r.top5, expected: r.expected, mrr5: r4(r.mrr), recall5: r4(r.r5), hit1: r.h1 })) };
}

async function main() {
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, "data/corpus.json"), "utf8"));
  const evalPairs = JSON.parse(fs.readFileSync(path.join(ROOT, "data/eval_pairs.json"), "utf8"));
  const docs = corpus.map((item) => ({ id: item.id, text: `${item.docTitle.trim()} | ${item.sectionTitle.trim()}\n\n${item.content.trim()}` }));
  const rawQueries = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);
  const bm25T0 = performance.now();
  const bm25 = buildBM25(docs);
  const bm25BuildMs = performance.now() - bm25T0;
  const bm25Lats = [];
  const bm25Scores = rawQueries.map((q) => { const t0 = performance.now(); const s = bm25.search(q); bm25Lats.push(performance.now() - t0); return s; });

  const llama = await getLlama();
  const results = [];
  const perQueryOutputs = {};

  for (const spec of SPECS) {
    const modelPath = path.join(GGUF_DIR, spec.file);
    const diskMB = r2(fs.statSync(modelPath).size / (1024 * 1024));
    console.log(`\n=== ${spec.name} (${diskMB} MB) ===`);
    const vBefore = llama.getVramState ? await llama.getVramState() : null;
    const loadT0 = performance.now();
    const model = await llama.loadModel({ modelPath, gpuLayers: "auto" });
    const ctx = await model.createEmbeddingContext({ contextSize: spec.contextSize });
    const loadMs = performance.now() - loadT0;
    const vAfter = llama.getVramState ? await llama.getVramState() : null;

    const sQ = await ctx.getEmbeddingFor(`${spec.queryPrefix}What encryption standards protect data at rest?`);
    const sG = await ctx.getEmbeddingFor(`${spec.docPrefix}All customer data is encrypted at rest using AES-256.`);
    const sB = await ctx.getEmbeddingFor(`${spec.docPrefix}Our office is located in downtown Seattle with bike parking.`);
    console.log(`  Loaded ${(loadMs / 1000).toFixed(1)}s | dim=${sQ.vector.length} | VRAM=${vAfter ? (vAfter.used / 1e9).toFixed(2) + "/" + (vAfter.total / 1e9).toFixed(2) + "GB" : "n/a"} | sanity AES=${cos(sQ.vector, sG.vector).toFixed(3)} Seattle=${cos(sQ.vector, sB.vector).toFixed(3)}`);

    const idxT0 = performance.now();
    const docVecs = [];
    for (let i = 0; i < docs.length; i++) {
      let emb;
      try { emb = await ctx.getEmbeddingFor(`${spec.docPrefix}${docs[i].text}`); }
      catch { emb = await ctx.getEmbeddingFor(`${spec.docPrefix}${docs[i].text.slice(0, 8000)}`); }
      docVecs.push(l2(emb.vector));
      if ((i + 1) % 75 === 0 || i + 1 === docs.length) console.log(`  [index] ${i + 1}/${docs.length} (${((performance.now() - idxT0) / 1000).toFixed(1)}s)`);
    }
    const idxMs = performance.now() - idxT0;

    const denseScores = [];
    const qLats = [];
    for (let i = 0; i < rawQueries.length; i++) {
      const t0 = performance.now();
      const emb = await ctx.getEmbeddingFor(`${spec.queryPrefix}${rawQueries[i]}`);
      const qv = l2(emb.vector);
      const ranked = docVecs.map((dv, j) => ({ id: docs[j].id, score: cos(qv, dv) })).sort((a, b) => b.score - a.score);
      qLats.push(performance.now() - t0);
      denseScores.push(ranked);
    }
    const avgQ = qLats.reduce((a, b) => a + b, 0) / qLats.length;

    const evD = evalAll(denseScores.map((r) => r.map((x) => x.id)), evalPairs);
    const dName = `${spec.name} (dense)`;
    perQueryOutputs[dName] = evD.perQuery;
    results.push({ name: dName, modelId: spec.modelId, runtime: `TypeScript node-llama-cpp (${llama.gpu})`, dtype: spec.dtype, dims: sQ.vector.length, weightDense: 1.0, metrics: evD.summary, byQueryType: evD.byQueryType, loadMs: r2(loadMs), indexBuildMs: r2(idxMs), avgQueryLatencyMs: r2(avgQ), p95QueryLatencyMs: r2(p95(qLats)), modelDiskMB: diskMB, vramUsedGB: vAfter ? r2(vAfter.used / 1e9) : null, vramDeltaGB: vBefore && vAfter ? r2((vAfter.used - vBefore.used) / 1e9) : null });
    console.log(`  DENSE -> R@1=${pct(evD.summary.recallAt1)} R@3=${pct(evD.summary.recallAt3)} R@5=${pct(evD.summary.recallAt5)} Hit@1=${pct(evD.summary.hitRateAt1)} Hit@5=${pct(evD.summary.hitRateAt5)} MRR@5=${evD.summary.mrrAt5.toFixed(3)} NDCG@5=${evD.summary.ndcgAt5.toFixed(3)} idx=${(idxMs / 1000).toFixed(1)}s avgQ=${r2(avgQ)}ms`);

    for (const wd of [0.7, 0.8]) {
      const hLats = [];
      const hRanked = evalPairs.map((_, i) => { const t0 = performance.now(); const f = fuse(denseScores[i], bm25Scores[i], wd); hLats.push(qLats[i] + bm25Lats[i] + (performance.now() - t0)); return f.map((x) => x.id); });
      const evH = evalAll(hRanked, evalPairs);
      const hName = `${spec.name} + BM25 (${wd}/${r2(1 - wd)})`;
      perQueryOutputs[hName] = evH.perQuery;
      results.push({ name: hName, modelId: spec.modelId, runtime: `TypeScript node-llama-cpp (${llama.gpu})`, dtype: spec.dtype, dims: sQ.vector.length, weightDense: wd, metrics: evH.summary, byQueryType: evH.byQueryType, loadMs: r2(loadMs), indexBuildMs: r2(idxMs + bm25BuildMs), avgQueryLatencyMs: r2(hLats.reduce((a, b) => a + b, 0) / hLats.length), p95QueryLatencyMs: r2(p95(hLats)), modelDiskMB: diskMB, vramUsedGB: vAfter ? r2(vAfter.used / 1e9) : null, vramDeltaGB: vBefore && vAfter ? r2((vAfter.used - vBefore.used) / 1e9) : null });
      console.log(`  HYBRID ${wd}/${r2(1 - wd)} -> R@1=${pct(evH.summary.recallAt1)} R@3=${pct(evH.summary.recallAt3)} R@5=${pct(evH.summary.recallAt5)} Hit@1=${pct(evH.summary.hitRateAt1)} Hit@5=${pct(evH.summary.hitRateAt5)} MRR@5=${evH.summary.mrrAt5.toFixed(3)} NDCG@5=${evH.summary.ndcgAt5.toFixed(3)} avgQ=${r2(hLats.reduce((a, b) => a + b, 0) / hLats.length)}ms`);
    }

    await ctx.dispose();
    await model.dispose();
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify({ runDate: new Date().toISOString(), nodeVersion: process.version, gpu: llama.gpu, results, perQueryOutputs }, null, 2), "utf8");
  console.log(`\nSaved ${OUT_PATH}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
