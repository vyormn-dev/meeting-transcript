/**
 * Replace Load Runtime Config expressions with literals.
 * bestevision n8n denies $env access in expressions.
 * Never prints secret values.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const mt = readEnv("D:/Projects/meeting transcript/.env");
const n8nApiKey = app.N8N_API_KEY;
if (!n8nApiKey) throw new Error("N8N_API_KEY missing");

const configValues = {
  supabaseUrl: app.NEXT_PUBLIC_SUPABASE_URL || app.SUPABASE_URL || "",
  supabaseKey: app.SUPABASE_SERVICE_ROLE_KEY || "",
  appBaseUrl: (app.NEXT_PUBLIC_APP_URL || app.APP_BASE_URL || "").replace(
    /\/$/,
    "",
  ),
  renderServiceUrl: (app.RENDER_SERVICE_URL || "").replace(/\/$/, ""),
  renderServiceSecret:
    app.RENDER_SERVICE_SECRET || app.AIWP_QA_RUNNER_SECRET || "",
  anthropicApiKey: mt.ANTHROPIC_API_KEY || app.ANTHROPIC_API_KEY || "",
  anthropicModel: app.ANTHROPIC_MODEL || "claude-sonnet-4-5",
  n8nBaseUrl: (app.N8N_BASE_URL || BASE).replace(/\/$/, ""),
};

if (!configValues.supabaseUrl || !configValues.supabaseKey) {
  throw new Error("AIwebsite Supabase URL/key missing");
}
if (!configValues.anthropicApiKey.startsWith("sk-ant-")) {
  throw new Error("Anthropic key missing");
}
if (!configValues.appBaseUrl) throw new Error("APP URL missing");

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
const node = w53.nodes.find((n) => n.name === "Load Runtime Config");
if (!node) throw new Error("Load Runtime Config missing");

node.parameters = {
  assignments: {
    assignments: [
      { id: "a1", name: "supabaseUrl", value: configValues.supabaseUrl, type: "string" },
      { id: "a2", name: "supabaseKey", value: configValues.supabaseKey, type: "string" },
      { id: "a3", name: "appBaseUrl", value: configValues.appBaseUrl, type: "string" },
      { id: "a4", name: "renderServiceUrl", value: configValues.renderServiceUrl, type: "string" },
      { id: "a5", name: "renderServiceSecret", value: configValues.renderServiceSecret, type: "string" },
      { id: "a6", name: "anthropicApiKey", value: configValues.anthropicApiKey, type: "string" },
      { id: "a7", name: "anthropicModel", value: configValues.anthropicModel, type: "string" },
      { id: "a8", name: "n8nBaseUrl", value: configValues.n8nBaseUrl, type: "string" },
    ],
  },
  options: {},
};

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const check = await api("GET", `/api/v1/workflows/${ID53}`);
const cfg = check.nodes.find((n) => n.name === "Load Runtime Config");
const vals = Object.fromEntries(
  (cfg?.parameters?.assignments?.assignments || []).map((a) => [
    a.name,
    typeof a.value === "string" && a.value.startsWith("sk-ant-")
      ? "sk-ant-…"
      : typeof a.value === "string" && a.value.length > 40 && /service_role|eyJ/.test(a.value)
        ? "[set]"
        : a.value,
  ]),
);
const usesEnv = JSON.stringify(cfg?.parameters || {}).includes("$env");

console.log(
  JSON.stringify(
    {
      ok: true,
      active: check.active,
      usesEnvExpressions: usesEnv,
      config: vals,
    },
    null,
    2,
  ),
);
