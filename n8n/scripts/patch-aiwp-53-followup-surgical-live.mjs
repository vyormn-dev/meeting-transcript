/**
 * Deploy follow-up surgical revision behavior to live AIWP 53.
 *
 * Same client + approved design + new transcript
 * → revise ONLY transcript-requested changes (not a full redesign).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LOCAL_WF = path.join(ROOT, "n8n/workflows/AIWP-53-transcript-to-website-design.json");

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

const NODE_NAMES = [
  "Fan Out Three Providers",
  "Validate Transcript Payload",
  "Claude Website Requirements Analysis",
  "Claude Website Design Generation",
  "Setup Note",
];

function readEnv(filePath) {
  const out = {};
  try {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      let v = line.slice(i + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      out[line.slice(0, i).trim()] = v.trim();
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const local = readEnv(path.join(ROOT, ".env"));
const key = String(app.N8N_API_KEY || local.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing (AIwebsite/.env.local or project .env)");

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
    json = { raw: text.slice(0, 500) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const localWf = JSON.parse(fs.readFileSync(LOCAL_WF, "utf8"));
const localByName = Object.fromEntries(localWf.nodes.map((n) => [n.name, n]));

for (const name of NODE_NAMES) {
  if (!localByName[name]) throw new Error(`Local workflow missing node: ${name}`);
}

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const liveByName = Object.fromEntries(w.nodes.map((n) => [n.name, n]));

const report = [];
for (const name of NODE_NAMES) {
  const live = liveByName[name];
  if (!live) throw new Error(`Live workflow missing node: ${name}`);
  const localNode = localByName[name];

  if (name === "Setup Note") {
    const before = String(live.parameters?.content || "");
    live.parameters = live.parameters || {};
    live.parameters.content = String(localNode.parameters?.content || before);
    report.push({
      node: name,
      field: "content",
      changed: before !== live.parameters.content,
      beforeLen: before.length,
      afterLen: live.parameters.content.length,
    });
    continue;
  }

  const before = String(live.parameters?.jsCode || "");
  const after = String(localNode.parameters?.jsCode || "");
  if (!after) throw new Error(`Local node has empty jsCode: ${name}`);
  live.parameters = live.parameters || {};
  live.parameters.jsCode = after;
  report.push({
    node: name,
    field: "jsCode",
    changed: before !== after,
    beforeLen: before.length,
    afterLen: after.length,
    hasFollowup: after.includes("followup_transcript") || after.includes("loadApprovedDesign") || after.includes("revisionSource"),
  });
}

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});

try {
  await api("POST", `/api/v1/workflows/${ID53}/activate`);
} catch (e) {
  // Already active is fine
  if (!(e && String(e.message || "").includes("405"))) {
    console.warn("activate warning:", e.message || e);
  }
}

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vBy = Object.fromEntries(verify.nodes.map((n) => [n.name, n]));
const checks = {
  fanoutLoadsApproved: String(vBy["Fan Out Three Providers"]?.parameters?.jsCode || "").includes("loadApprovedDesign"),
  fanoutFollowup: String(vBy["Fan Out Three Providers"]?.parameters?.jsCode || "").includes("followup_transcript"),
  validateRevisionMode: String(vBy["Validate Transcript Payload"]?.parameters?.jsCode || "").includes("revisionMode:"),
  validateRevisionSource: String(vBy["Validate Transcript Payload"]?.parameters?.jsCode || "").includes("revisionSource:"),
  requirementsFollowup: String(vBy["Claude Website Requirements Analysis"]?.parameters?.jsCode || "").includes("SURGICAL FOLLOW-UP REVISION"),
  designFollowup: String(vBy["Claude Website Design Generation"]?.parameters?.jsCode || "").includes("follow-up meeting change list"),
  active: Boolean(verify.active),
};

console.log(JSON.stringify({
  ok: Object.values(checks).every(Boolean),
  workflowId: ID53,
  name: verify.name,
  active: verify.active,
  updatedAt: verify.updatedAt,
  report,
  checks,
}, null, 2));

if (!Object.values(checks).every(Boolean)) {
  process.exitCode = 1;
}
