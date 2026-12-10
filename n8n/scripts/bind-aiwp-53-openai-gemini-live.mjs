/**
 * Bind OPENAI_API_KEY + GEMINI_API_KEY into live AIWP 53 Load Runtime Config.
 * Does not print secrets.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(path) {
  const out = {};
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const mt = readEnv("D:/Projects/meeting transcript/.env");
const n8nApiKey = (app.N8N_API_KEY || "").trim();
const openaiKey = (app.OPENAI_API_KEY || mt.OPENAI_API_KEY || "").trim();
const geminiKey = (
  app.GEMINI_API_KEY ||
  mt.GEMINI_API_KEY ||
  app.GOOGLE_GENERATIVE_AI_API_KEY ||
  ""
).trim();
const openaiModel = (app.OPENAI_MODEL || mt.OPENAI_MODEL || "gpt-4.1").trim();
const geminiModel = (
  app.GEMINI_MODEL ||
  mt.GEMINI_MODEL ||
  "gemini-2.0-flash"
).trim();

if (!n8nApiKey) throw new Error("N8N_API_KEY missing");
if (!openaiKey) throw new Error("OPENAI_API_KEY missing");
if (!geminiKey) throw new Error("GEMINI_API_KEY missing");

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
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const load = w.nodes.find((n) => n.name === "Load Runtime Config");
if (!load) throw new Error("Load Runtime Config missing");
const assignments = load.parameters?.assignments?.assignments || [];
load.parameters.assignments = { assignments };

function upsert(name, value, id) {
  const row = assignments.find((a) => a.name === name);
  if (row) {
    row.value = value;
    row.type = "string";
  } else {
    assignments.push({ id, name, value, type: "string" });
  }
}

upsert("openaiApiKey", openaiKey, "a9");
upsert("geminiApiKey", geminiKey, "a10");
upsert("openaiModel", openaiModel, "a11");
upsert("geminiModel", geminiModel, "a12");

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      openaiBound: true,
      geminiBound: true,
      openaiModel,
      geminiModel,
      openaiKeyChars: openaiKey.length,
      geminiKeyChars: geminiKey.length,
    },
    null,
    2,
  ),
);
