import fs from "node:fs";
import path from "node:path";

function loadEnvKey(envPath: string, keyName: string): string {
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const k = line.slice(0, eqIdx).trim();
    if (k === keyName) {
      let v = line.slice(eqIdx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      return v;
    }
  }
  throw new Error(`Key ${keyName} not found in ${envPath}`);
}

async function main() {
  const envPath = path.resolve(import.meta.dirname, "../.env");
  const apiKey = loadEnvKey(envPath, "DEEPSEEK_API_KEY");
  console.log(`DEEPSEEK_API_KEY loaded (length=${apiKey.length}, value redacted)`);

  // 1. Check /models endpoint
  const modelsRes = await fetch("https://api.deepseek.com/models", {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  console.log(`GET /models -> HTTP ${modelsRes.status}`);
  if (modelsRes.ok) {
    const data = (await modelsRes.json()) as { data?: Array<{ id: string }> };
    const ids = (data.data ?? []).map((m) => m.id);
    console.log("Available models:", ids);
  } else {
    console.log("Models error body:", await modelsRes.text());
  }

  // 2. One tiny chat completion test call with deepseek-chat
  const t0 = performance.now();
  const chatRes = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      max_tokens: 10,
      temperature: 0,
    }),
  });
  const ms = (performance.now() - t0).toFixed(0);
  console.log(`POST /chat/completions (deepseek-chat) -> HTTP ${chatRes.status} (${ms} ms)`);
  if (chatRes.ok) {
    const data = (await chatRes.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    console.log("Response model:", data.model);
    console.log("Reply:", JSON.stringify(data.choices?.[0]?.message?.content));
    console.log("Usage:", data.usage);
  } else {
    console.log("Chat error body:", await chatRes.text());
  }
}

main().catch((err) => {
  console.error("DeepSeek check failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
