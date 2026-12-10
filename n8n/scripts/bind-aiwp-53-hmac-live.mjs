/**
 * Paste N8N_WEBHOOK_HMAC_SECRET into live AIWP 53 "Sign Callback Next.js".
 * Does not print the secret. Reads from AIwebsite .env.local.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

const envText = fs.readFileSync("D:/Projects/AIwebsite/.env.local", "utf8");
const lines = envText.split(/\r?\n/);
const key = lines
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();
const hmac = lines
  .find((l) => l.startsWith("N8N_WEBHOOK_HMAC_SECRET="))
  ?.slice("N8N_WEBHOOK_HMAC_SECRET=".length)
  .trim();
if (!key) throw new Error("N8N_API_KEY missing");
if (!hmac || hmac.length < 16) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing/short");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

async function api(method, pathname, body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
const sign = w53.nodes.find((n) => n.name === "Sign Callback Next.js");
if (!sign) throw new Error("Sign Callback Next.js missing");

const before = String(sign.parameters?.jsCode || "");
if (!before.includes("PASTE_SAME_SECRET_AS_N8N_WEBHOOK_HMAC_SECRET")) {
  console.log(JSON.stringify({ ok: true, alreadyBound: true, active: w53.active }, null, 2));
  process.exit(0);
}

sign.parameters.jsCode = before.replaceAll(
  "PASTE_SAME_SECRET_AS_N8N_WEBHOOK_HMAC_SECRET",
  hmac,
);

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const check = await api("GET", `/api/v1/workflows/${ID53}`);
const sign2 = check.nodes.find((n) => n.name === "Sign Callback Next.js");
const code = String(sign2?.parameters?.jsCode || "");

console.log(
  JSON.stringify(
    {
      ok: true,
      active: check.active,
      hmacPlaceholderRemaining: code.includes("PASTE_SAME_SECRET"),
      secretValueLogged: false,
    },
    null,
    2,
  ),
);
