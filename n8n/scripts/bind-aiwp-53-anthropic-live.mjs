/**
 * Bind Anthropic API key into live AIWP 53 "Load Runtime Config" Set node.
 * Host has no Variables feature. Never prints the secret.
 *
 * Usage:
 *   ANTHROPIC_API_KEY=sk-ant-... node n8n/scripts/bind-aiwp-53-anthropic-live.mjs
 *   # or reads from meeting-transcript/.env / AIwebsite/.env.local
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnvFile(path, key) {
  try {
    return fs
      .readFileSync(path, "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith(`${key}=`))
      ?.slice(key.length + 1)
      .trim();
  } catch {
    return undefined;
  }
}

const anthropicKey = (
  process.env.ANTHROPIC_API_KEY ||
  readEnvFile("D:/Projects/meeting transcript/.env", "ANTHROPIC_API_KEY") ||
  readEnvFile("D:/Projects/AIwebsite/.env.local", "ANTHROPIC_API_KEY") ||
  ""
).trim();

const n8nApiKey = readEnvFile("D:/Projects/AIwebsite/.env.local", "N8N_API_KEY");

if (!anthropicKey.startsWith("sk-ant-")) {
  throw new Error("ANTHROPIC_API_KEY missing or not an sk-ant key");
}
if (!n8nApiKey) throw new Error("N8N_API_KEY missing");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": n8nApiKey,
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
    json = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
const config = w53.nodes.find((n) => n.name === "Load Runtime Config");
if (!config) throw new Error("Load Runtime Config node missing");

const assignments = config.parameters?.assignments?.assignments;
if (!Array.isArray(assignments)) {
  throw new Error("Load Runtime Config assignments missing");
}

const keyAssign = assignments.find((a) => a.name === "anthropicApiKey");
if (!keyAssign) throw new Error("anthropicApiKey assignment missing");

keyAssign.value = anthropicKey;
keyAssign.type = "string";

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const check = await api("GET", `/api/v1/workflows/${ID53}`);
const again = check.nodes
  .find((n) => n.name === "Load Runtime Config")
  ?.parameters?.assignments?.assignments?.find((a) => a.name === "anthropicApiKey");

const bound =
  typeof again?.value === "string" &&
  again.value.startsWith("sk-ant-") &&
  !String(again.value).includes("$vars") &&
  !String(again.value).includes("$env");

console.log(
  JSON.stringify(
    {
      ok: true,
      active: check.active,
      anthropicBoundInLoadRuntimeConfig: bound,
      keyPrefix: bound ? "sk-ant-…" : null,
      secretPrinted: false,
    },
    null,
    2,
  ),
);
