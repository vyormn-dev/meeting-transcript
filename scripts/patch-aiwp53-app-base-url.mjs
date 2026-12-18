/**
 * Patch live AIWP 53 Load Runtime Config.appBaseUrl on n8n.bestechvision.com
 * Uses N8N_API_KEY from AIwebsite/.env.local
 */
import fs from "node:fs";

const envPath = "d:/Projects/AIwebsite/.env.local";
const envText = fs.readFileSync(envPath, "utf8");
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .filter(Boolean)
    .filter((l) => !l.trim().startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);

const baseUrl = (env.N8N_BASE_URL || "https://n8n.bestechvision.com").replace(
  /\/$/,
  "",
);
const apiKey = env.N8N_API_KEY || "";
if (!apiKey) {
  console.error("Missing N8N_API_KEY");
  process.exit(1);
}

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": apiKey,
};
const id = "McrZ5MO59AboCcB2";
const target = "https://aiwebsite-five.vercel.app";

async function api(method, pathname, body) {
  const res = await fetch(`${baseUrl}${pathname}`, {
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
    console.error(
      JSON.stringify(
        { method, pathname, status: res.status, body: json },
        null,
        2,
      ),
    );
    const err = new Error(`${method} ${pathname} -> ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const wf = await api("GET", `/api/v1/workflows/${id}`);
const node = (wf.nodes || []).find((n) => n.name === "Load Runtime Config");
if (!node) {
  console.error("Load Runtime Config node not found");
  process.exit(1);
}
const assignments = node.parameters?.assignments?.assignments || [];
const app = assignments.find((a) => a.name === "appBaseUrl");
const before = app?.value ?? null;
if (!app) {
  console.error(
    "appBaseUrl assignment missing",
    assignments.map((a) => a.name),
  );
  process.exit(1);
}
app.value = target;

// Public API is strict about settings — keep only known-safe keys.
const allowedSettings = new Set([
  "executionOrder",
  "saveManualExecutions",
  "saveExecutionProgress",
  "saveDataErrorExecution",
  "saveDataSuccessExecution",
  "executionTimeout",
  "timezone",
]);
const rawSettings =
  wf.settings && typeof wf.settings === "object" ? wf.settings : {};
const settings = {};
for (const [k, v] of Object.entries(rawSettings)) {
  if (allowedSettings.has(k)) settings[k] = v;
}
if (!settings.executionOrder) settings.executionOrder = "v1";

const payload = {
  name: wf.name,
  nodes: wf.nodes,
  connections: wf.connections || {},
  settings,
  ...(wf.staticData != null ? { staticData: wf.staticData } : {}),
};

const updated = await api("PUT", `/api/v1/workflows/${id}`, payload);

let activated = false;
try {
  await api("POST", `/api/v1/workflows/${id}/activate`);
  activated = true;
} catch {
  activated = false;
}

const verify = await api("GET", `/api/v1/workflows/${id}`);
const vNode = (verify.nodes || []).find((n) => n.name === "Load Runtime Config");
const vApp = (vNode?.parameters?.assignments?.assignments || []).find(
  (a) => a.name === "appBaseUrl",
);

console.log(
  JSON.stringify(
    {
      ok: true,
      workflow: wf.name,
      id,
      before,
      after: vApp?.value ?? null,
      activated,
      active: verify.active ?? updated.active ?? null,
    },
    null,
    2,
  ),
);
