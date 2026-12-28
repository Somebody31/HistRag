import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getLlama } from "node-llama-cpp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const GGUF_DIR = path.resolve(__dirname, "../.cache/gguf");
const OUT_PATH = path.resolve(__dirname, "../results/top20-candidates.json");

const SPECS = [
  {
    key: "qwen3_0.6b",
    name: "Qwen3-Embedding-0.6B (Q8_0 GGUF)",
    file: "Qwen3-Embedding-0.6B-Q8_0.gguf",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:",
    docPrefix: "",
    contextSize: 4096,
  },
  {
    key: "octen_4b",
    name: "Octen-Embedding-4B (Q4_K_M GGUF)",
    file: "Octen-Embedding-4B.Q4_K_M.gguf",
    queryPrefix: "Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery:",
    docPrefix: " ",
    contextSize: 4096,
  },
];

const l2 = (a) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  const n = Math.sqrt(s), o = new Float32Array(a.length);
  if (n > 0) for (let i = 0; i < a.length; i++) o[i] = a[i] / n;
  return o;
};
const cos = (a, b) => {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d;
};

async function main() {
  const only = process.argv[2]; // optional: "qwen3_0.6b" or "octen_4b"
  const corpus = JSON.parse(fs.readFileSync(path.join(ROOT, "data/corpus.json"), "utf8"));
  const evalPairs = JSON.parse(fs.readFileSync(path.join(ROOT, "data/eval_pairs.json"), "utf8"));
  const docs = corpus.map((item) => ({
    id: item.id,
    text: `${item.docTitle.trim()} | ${item.sectionTitle.trim()}\n\n${item.content.trim()}`,
  }));
  const rawQueries = evalPairs.map((p) => `${p.sectionTitle.trim()}\n\n${p.queryText.trim()}`);

  const existing = fs.existsSync(OUT_PATH) ? JSON.parse(fs.readFileSync(OUT_PATH, "utf8")) : { candidates: {} };
  const llama = await getLlama();

  for (const spec of SPECS) {
    if (only && spec.key !== only) continue;
    const modelPath = path.join(GGUF_DIR, spec.file);
    console.log(`=== Dumping top-20 for ${spec.name} ===`);
    const model = await llama.loadModel({ modelPath, gpuLayers: "auto" });
    const ctx = await model.createEmbeddingContext({ contextSize: spec.contextSize });

    const docVecs = [];
    const t0 = performance.now();
    for (let i = 0; i < docs.length; i++) {
      let emb;
      try { emb = await ctx.getEmbeddingFor(`${spec.docPrefix}${docs[i].text}`); }
      catch { emb = await ctx.getEmbeddingFor(`${spec.docPrefix}${docs[i].text.slice(0, 8000)}`); }
      docVecs.push(l2(emb.vector));
      if ((i + 1) % 100 === 0 || i + 1 === docs.length) console.log(`  [index] ${i + 1}/${docs.length} (${((performance.now() - t0) / 1000).toFixed(1)}s)`);
    }

    const qList = [];
    let totalRec20 = 0;
    let totalHit20 = 0;
    for (let i = 0; i < rawQueries.length; i++) {
      const emb = await ctx.getEmbeddingFor(`${spec.queryPrefix}${rawQueries[i]}`);
      const qv = l2(emb.vector);
      const ranked = docVecs.map((dv, j) => ({ id: docs[j].id, score: Math.round(cos(qv, dv) * 10000) / 10000 })).sort((a, b) => b.score - a.score);
      const top20 = ranked.slice(0, 20);
      const exp = new Set(evalPairs[i].expectedSectionIds);
      const hits = top20.filter((x) => exp.has(x.id)).length;
      totalRec20 += hits / exp.size;
      totalHit20 += hits > 0 ? 1 : 0;
      qList.push({
        id: evalPairs[i].id,
        queryType: evalPairs[i].queryType ?? "unknown",
        queryText: rawQueries[i],
        expectedSectionIds: evalPairs[i].expectedSectionIds,
        top20,
      });
    }
    console.log(`  ${spec.key} top-20 ceiling: Recall@20=${((totalRec20 / evalPairs.length) * 100).toFixed(1)}% Hit@20=${((totalHit20 / evalPairs.length) * 100).toFixed(1)}%`);
    existing.candidates[spec.key] = {
      name: spec.name,
      recallAt20: Math.round((totalRec20 / evalPairs.length) * 10000) / 10000,
      hitRateAt20: Math.round((totalHit20 / evalPairs.length) * 10000) / 10000,
      queries: qList,
    };
    fs.writeFileSync(OUT_PATH, JSON.stringify(existing, null, 2), "utf8");
    await ctx.dispose();
    await model.dispose();
  }
  console.log(`Saved ${OUT_PATH}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
