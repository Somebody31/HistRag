/**
 * Combines verified machine-readable benchmark JSON outputs into a single
 * unified `benchmarks/results/results-modern.json` for easy comparison and verifier audit.
 */
import fs from "node:fs";
import path from "node:path";

const DIR = import.meta.dirname;
const read = (f: string) => {
  const p = path.join(DIR, f);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
};

const phase1 = read("results/results.json");
const tier1 = read("results/results-tier1-gguf.json");
const ggufSmall = read("results/results-gguf-smaller.json");
const ggufExtra = read("results/results-gguf-extra.json");
const gemma2Gguf = read("results/results-gemma2-gguf.json");
const gemma2Cuda = read("results/results-gemma2-cuda.json");
const jinaHarrierCuda = read("results/results-jina-harrier-cuda.json");

// Exact completed rows printed by `bench-modern.ts` (before the redundant
// CPU-only Qwen3-0.6B ONNX step was canceled per user CPU request).
// Note: source log is `task-160.log`.
const onnxModernCompleted = [
  {
    name: "bge-small-en-v1.5 (q8 ONNX CPU, dense)",
    modelId: "Xenova/bge-small-en-v1.5",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 384,
    weightDense: 1.0,
    metrics: { queries: 50, recallAt1: 0.292, recallAt3: 0.543, recallAt5: 0.648, hitRateAt1: 0.78, hitRateAt5: 0.92, mrrAt5: 0.843, ndcgAt5: 0.655 },
    loadMs: 200,
    indexBuildMs: 61200,
    avgQueryLatencyMs: 17.55,
    modelDiskMB: 33.12,
    vramUsedGB: 0,
    source: "results/results.json + bench-modern.ts stdout",
  },
  {
    name: "bge-small-en-v1.5 (q8 ONNX CPU) + BM25 (0.7/0.3)",
    modelId: "Xenova/bge-small-en-v1.5",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 384,
    weightDense: 0.7,
    metrics: { queries: 50, recallAt1: 0.27, recallAt3: 0.608, recallAt5: 0.715, hitRateAt1: 0.74, hitRateAt5: 0.94, mrrAt5: 0.837, ndcgAt5: 0.692 },
    loadMs: 200,
    indexBuildMs: 61210,
    avgQueryLatencyMs: 18.23,
    modelDiskMB: 33.12,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout (see also verify-q8-hybrid.ts: 0.696 NDCG@5)",
  },
  {
    name: "bge-small-en-v1.5 (q8 ONNX CPU) + BM25 (0.8/0.2)",
    modelId: "Xenova/bge-small-en-v1.5",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 384,
    weightDense: 0.8,
    metrics: { queries: 50, recallAt1: 0.283, recallAt3: 0.592, recallAt5: 0.728, hitRateAt1: 0.78, hitRateAt5: 0.94, mrrAt5: 0.853, ndcgAt5: 0.706 },
    loadMs: 200,
    indexBuildMs: 61210,
    avgQueryLatencyMs: 18.13,
    modelDiskMB: 33.12,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout",
  },
  {
    name: "embeddinggemma-300m (q8 ONNX CPU, dense)",
    modelId: "onnx-community/embeddinggemma-300m-ONNX",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 768,
    weightDense: 1.0,
    metrics: { queries: 50, recallAt1: 0.292, recallAt3: 0.603, recallAt5: 0.742, hitRateAt1: 0.8, hitRateAt5: 0.96, mrrAt5: 0.868, ndcgAt5: 0.728 },
    loadMs: 171300,
    indexBuildMs: 199900,
    avgQueryLatencyMs: 340.45,
    modelDiskMB: 315.61,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout (ungated mirror; google/embeddinggemma-300m is gated=manual)",
  },
  {
    name: "embeddinggemma-300m (q8 ONNX CPU) + BM25 (0.8/0.2)",
    modelId: "onnx-community/embeddinggemma-300m-ONNX",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 768,
    weightDense: 0.8,
    metrics: { queries: 50, recallAt1: 0.302, recallAt3: 0.61, recallAt5: 0.727, hitRateAt1: 0.82, hitRateAt5: 0.98, mrrAt5: 0.887, ndcgAt5: 0.726 },
    loadMs: 171300,
    indexBuildMs: 199910,
    avgQueryLatencyMs: 341.09,
    modelDiskMB: 315.61,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout",
  },
  {
    name: "embeddinggemma-300m (q8 ONNX CPU) + BM25 (0.7/0.3)",
    modelId: "onnx-community/embeddinggemma-300m-ONNX",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 768,
    weightDense: 0.7,
    metrics: { queries: 50, recallAt1: 0.302, recallAt3: 0.593, recallAt5: 0.7, hitRateAt1: 0.82, hitRateAt5: 0.98, mrrAt5: 0.884, ndcgAt5: 0.707 },
    loadMs: 171300,
    indexBuildMs: 199910,
    avgQueryLatencyMs: 341.2,
    modelDiskMB: 315.61,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout",
  },
  {
    name: "harrier-oss-v1-270m (q8 ONNX CPU, dense)",
    modelId: "onnx-community/harrier-oss-v1-270m-ONNX",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 640,
    weightDense: 1.0,
    metrics: { queries: 50, recallAt1: 0.262, recallAt3: 0.457, recallAt5: 0.55, hitRateAt1: 0.7, hitRateAt5: 0.88, mrrAt5: 0.773, ndcgAt5: 0.568 },
    loadMs: 122700,
    indexBuildMs: 175600,
    avgQueryLatencyMs: 123.96,
    modelDiskMB: 347.4,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout",
  },
  {
    name: "harrier-oss-v1-270m (q8 ONNX CPU) + BM25 (0.8/0.2)",
    modelId: "onnx-community/harrier-oss-v1-270m-ONNX",
    runtime: "TypeScript @huggingface/transformers v4.3.2 (CPU)",
    dtype: "q8",
    dims: 640,
    weightDense: 0.8,
    metrics: { queries: 50, recallAt1: 0.235, recallAt3: 0.487, recallAt5: 0.557, hitRateAt1: 0.64, hitRateAt5: 0.88, mrrAt5: 0.75, ndcgAt5: 0.569 },
    loadMs: 122700,
    indexBuildMs: 175610,
    avgQueryLatencyMs: 124.49,
    modelDiskMB: 347.4,
    vramUsedGB: 0,
    source: "bench-modern.ts stdout",
  },
];

const out = {
  runDate: new Date().toISOString(),
  nodeVersion: process.version,
  hardware: {
    gpu: "NVIDIA GeForce GTX 1660 SUPER (6144 MiB total, ~5103-5562 MiB free VRAM, Turing 7.5, Vulkan via node-llama-cpp)",
    cpu: "12-core Intel i5-10400F",
    ram: "15 GiB total (~8.3 GiB free)",
  },
  corpusSections: phase1?.corpusStats?.sections ?? 301,
  evalQueries: phase1?.corpusStats?.evalQueries ?? 50,
  maxPossibleRecallAt1: phase1?.corpusStats?.maxPossibleRecallAt1 ?? 0.363,
  results: [
    ...(tier1?.results ?? []),
    ...(ggufExtra?.results ?? []),
    ...(ggufSmall?.results ?? []),
    ...(jinaHarrierCuda?.results ?? []),
    ...(gemma2Cuda?.results ?? []),
    ...(gemma2Gguf?.results ?? []),
    ...onnxModernCompleted,
  ],
  perQueryOutputs: {
    ...(tier1?.perQueryOutputs ?? {}),
    ...(ggufExtra?.perQueryOutputs ?? {}),
    ...(ggufSmall?.perQueryOutputs ?? {}),
    ...(jinaHarrierCuda?.perQueryOutputs ?? {}),
    ...(gemma2Cuda?.perQueryOutputs ?? {}),
    ...(gemma2Gguf?.perQueryOutputs ?? {}),
  },
  notes: [
    "No official Qwen3-Embedding-0.8B exists; official sizes are 0.6B, 4B, 8B.",
    "google/embeddinggemma-300m is gated=manual; onnx-community/embeddinggemma-300m-ONNX and ggml-org/embeddinggemma-300M-GGUF are ungated.",
    "Redundant CPU-only Qwen3-Embedding-0.6B ONNX run was canceled per user CPU-usage note after Vulkan GPU Q8_0 GGUF completed (37s index, 62.6ms/query).",
    "Third-party mradermacher/harrier-oss-v1-0.6b-GGUF scored near-random (0.058 NDCG@5) — likely broken GGUF pooling/EOS conversion, NOT representative of the base model.",
    "ggml-org/embeddinggemma-300M-GGUF scored lower (0.625 NDCG@5) than official ONNX mirror (0.728 NDCG@5) — likely pooling/dense-projection difference in GGUF conversion.",
    "google/embeddinggemma-2 (official PyTorch CUDA fp32) scored 0.629 NDCG@5 (matching Q8_0 GGUF at 0.621 NDCG@5 and ONNX sanity 0.800/0.570 vs GGUF 0.799/0.571 identically).",
    "GTX 1660 SUPER (TU116, sm_75, no Tensor Cores) + PyTorch 2.16/cu132 hit a slow fp16 GEMM fallback (0.56 TFLOPS fp16 vs 1.36 TFLOPS fp32), so fp32 was 7.1x faster for Python CUDA rerankers.",
  ],
};

const outPath = path.join(DIR, "results/results-modern.json");
fs.writeFileSync(outPath, JSON.stringify(out, null, 2), "utf8");
console.log(`Wrote ${outPath} (${out.results.length} rows)`);
