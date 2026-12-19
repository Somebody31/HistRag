import fs from "node:fs";
import path from "node:path";

/**
 * Recursively computes total byte size of a directory (returns 0 if missing).
 */
export function dirSizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const stack = [dirPath];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          // ignore transient files
        }
      }
    }
  }
  return total;
}

export function bytesToMB(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function formatPct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

/**
 * Compute disk size in bytes for a specific ONNX dtype inside a cached HF model directory.
 * Always counts non-onnx config/tokenizer files plus ONLY the matching ONNX weight file(s)
 * (`model.onnx` for fp32, `model_quantized.onnx` for q8) so reruns stay deterministic.
 */
export function modelVariantSizeBytes(dirPath: string, dtype: "fp32" | "q8"): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isFile()) {
      total += fs.statSync(full).size;
    } else if (entry.isDirectory() && entry.name === "onnx") {
      const onnxFiles = fs.readdirSync(full);
      const target =
        dtype === "q8"
          ? onnxFiles.find((f) => f === "model_quantized.onnx") ??
            onnxFiles.find((f) => f.endsWith("_quantized.onnx"))
          : onnxFiles.find((f) => f === "model.onnx");
      if (target) {
        total += fs.statSync(path.join(full, target)).size;
      }
      // Include external data file if present for fp32
      if (dtype === "fp32" && onnxFiles.includes("model.onnx_data")) {
        total += fs.statSync(path.join(full, "model.onnx_data")).size;
      }
    }
  }
  return total;
}

/**
 * Convert a HuggingFace model ID like "Xenova/bge-small-en-v1.5"
 * to the local directory path under `cacheDir`.
 */
export function modelCachePath(cacheDir: string, modelId: string): string {
  return path.join(cacheDir, ...modelId.split("/"));
}

/**
 * Compute basic word-count stats for an array of texts.
 */
export function textStats(texts: string[]): {
  count: number;
  minWords: number;
  medianWords: number;
  meanWords: number;
  p95Words: number;
  maxWords: number;
} {
  if (texts.length === 0) {
    return { count: 0, minWords: 0, medianWords: 0, meanWords: 0, p95Words: 0, maxWords: 0 };
  }
  const lens = texts.map((t) => t.trim().split(/\s+/).filter(Boolean).length).sort((a, b) => a - b);
  const sum = lens.reduce((a, b) => a + b, 0);
  const pct = (p: number) => lens[Math.min(lens.length - 1, Math.floor(p * lens.length))];
  return {
    count: lens.length,
    minWords: lens[0],
    medianWords: pct(0.5),
    meanWords: round2(sum / lens.length),
    p95Words: pct(0.95),
    maxWords: lens[lens.length - 1],
  };
}
