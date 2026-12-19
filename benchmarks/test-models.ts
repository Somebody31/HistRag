import {
  AutoModelForSequenceClassification,
  AutoTokenizer,
  env,
  pipeline,
} from "@huggingface/transformers";

// Cache models inside benchmarks/.cache so everything stays self-contained
env.cacheDir = `${import.meta.dirname}/.cache/hf`;

const CANDIDATES = [
  "Xenova/all-MiniLM-L6-v2",
  "Xenova/bge-small-en-v1.5",
  "Xenova/bge-base-en-v1.5",
  "Xenova/gte-small",
  "Xenova/e5-small-v2",
  "mixedbread-ai/mxbai-embed-xsmall-v1",
];

async function probeEmbedding(modelId: string) {
  const t0 = performance.now();
  try {
    const extractor = await pipeline("feature-extraction", modelId, { dtype: "fp32" });
    const loadMs = performance.now() - t0;
    const t1 = performance.now();
    const out = await extractor("What encryption standards do you use for data at rest?", {
      pooling: "mean",
      normalize: true,
    });
    const inferMs = performance.now() - t1;
    console.log(
      `[OK] ${modelId} | dim=${out.dims.at(-1)} | load=${loadMs.toFixed(0)}ms | infer=${inferMs.toFixed(1)}ms`,
    );
    await extractor.dispose();
  } catch (err) {
    console.log(`[FAIL] ${modelId} | ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function probeReranker(modelId: string) {
  const t0 = performance.now();
  try {
    const tokenizer = await AutoTokenizer.from_pretrained(modelId);
    const model = await AutoModelForSequenceClassification.from_pretrained(modelId, {
      dtype: "fp32",
    });
    const loadMs = performance.now() - t0;
    const t1 = performance.now();
    const inputs = tokenizer(["data encryption at rest", "data encryption at rest"], {
      text_pair: [
        "All customer data is encrypted at rest using AES-256.",
        "Our office is located in downtown Seattle.",
      ],
      padding: true,
      truncation: true,
    });
    const out = await model(inputs);
    const inferMs = performance.now() - t1;
    const logits = Array.from(out.logits.data as Float32Array);
    console.log(
      `[OK RERANK] ${modelId} | load=${loadMs.toFixed(0)}ms | infer=${inferMs.toFixed(1)}ms | logits=${logits.map((v) => v.toFixed(3)).join(", ")}`,
    );
    await model.dispose();
  } catch (err) {
    console.log(`[FAIL RERANK] ${modelId} | ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function main() {
  console.log("Probing @huggingface/transformers on Node", process.version);
  for (const id of CANDIDATES) {
    await probeEmbedding(id);
  }
  await probeReranker("Xenova/ms-marco-MiniLM-L-6-v2");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
