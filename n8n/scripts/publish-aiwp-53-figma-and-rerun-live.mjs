/**
 * Publish Figma export + WordPress-disabled path to live AIWP 53,
 * then rerun against the latest transcript for Claude + ChatGPT + Gemini.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LOCAL_WF = path.join(ROOT, "n8n/workflows/AIWP-53-transcript-to-website-design.json");
const FIGMA_SECRETS = path.join(ROOT, "n8n/secrets/figma.local.json");

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const WEBHOOK = `${BASE}/webhook/aiwp/transcript-to-website-design`;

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

function ensureAssignment(assigns, name, value) {
  const hit = assigns.find((a) => a.name === name);
  if (hit) {
    hit.value = value;
    hit.type = hit.type || "string";
    return;
  }
  assigns.push({
    id: `a-${name}`,
    name,
    value,
    type: "string",
  });
}

function mask(v) {
  const s = String(v || "");
  if (!s) return "";
  if (s.startsWith("figd_")) return "figd_…";
  if (s.length > 16) return s.slice(0, 6) + "…";
  return s;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const local = readEnv(path.join(ROOT, ".env"));
const figma = JSON.parse(fs.readFileSync(FIGMA_SECRETS, "utf8"));
const key = String(app.N8N_API_KEY || local.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing");

const figmaAccessToken = String(
  figma.figmaAccessToken || local.FIGMA_ACCESS_TOKEN || "",
).trim();
const figmaFileKey = String(
  figma.figmaFileKey || local.FIGMA_FILE_KEY || "",
).trim();
const toDesignApiKey = String(
  figma.toDesignApiKey || local.TO_DESIGN_API_KEY || "",
).trim();

if (!figmaAccessToken) throw new Error("figmaAccessToken missing");
if (!figmaFileKey) throw new Error("figmaFileKey missing");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
  Accept: "application/json",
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

const required = [
  "Send Design to Figma",
  "Load Runtime Config",
  "Generate WordPress Package",
  "Upload Package to WordPress",
  "Build WP Package Callback",
  "Build Dashboard Callback",
  "Design Approved Done",
  "Setup Note",
];
for (const name of required) {
  if (!localByName[name]) throw new Error(`Local missing node: ${name}`);
}

console.log("1) Fetching live AIWP 53…");
const w = await api("GET", `/api/v1/workflows/${ID53}`);
const liveByName = Object.fromEntries(w.nodes.map((n) => [n.name, n]));

const report = [];

// --- Add / replace Figma node ---
const localFigma = localByName["Send Design to Figma"];
if (!liveByName["Send Design to Figma"]) {
  w.nodes.push(JSON.parse(JSON.stringify(localFigma)));
  report.push({ node: "Send Design to Figma", action: "added" });
} else {
  const live = liveByName["Send Design to Figma"];
  const before = String(live.parameters?.jsCode || "");
  live.parameters = live.parameters || {};
  live.parameters.jsCode = String(localFigma.parameters.jsCode || "");
  live.notes = localFigma.notes;
  live.position = localFigma.position || live.position;
  report.push({
    node: "Send Design to Figma",
    action: "updated",
    changed: before !== live.parameters.jsCode,
  });
}

// --- Patch config ---
const cfg = liveByName["Load Runtime Config"] || w.nodes.find((n) => n.name === "Load Runtime Config");
const assigns = cfg.parameters.assignments.assignments;
ensureAssignment(assigns, "figmaExportEnabled", "true");
ensureAssignment(assigns, "figmaAccessToken", figmaAccessToken);
ensureAssignment(assigns, "figmaFileKey", figmaFileKey);
ensureAssignment(assigns, "figmaClipMode", String(figma.figmaClipMode || "true"));
ensureAssignment(assigns, "toDesignApiKey", toDesignApiKey);
ensureAssignment(assigns, "wordpressUploadEnabled", "false");
report.push({
  node: "Load Runtime Config",
  action: "figma+wp flags",
  figmaFileKey,
  figmaAccessToken: mask(figmaAccessToken),
  toDesignApiKey: toDesignApiKey ? "[set]" : "",
});

// --- Sync package / callback / WP disable ---
for (const name of [
  "Generate WordPress Package",
  "Upload Package to WordPress",
  "Build WP Package Callback",
  "Build Dashboard Callback",
  "Design Approved Done",
  "Setup Note",
]) {
  const live = liveByName[name] || w.nodes.find((n) => n.name === name);
  const loc = localByName[name];
  if (!live || !loc) continue;
  if (name === "Setup Note") {
    live.parameters = live.parameters || {};
    live.parameters.content = loc.parameters.content;
  } else if (name === "Design Approved Done") {
    live.parameters = JSON.parse(JSON.stringify(loc.parameters));
  } else {
    live.parameters = live.parameters || {};
    live.parameters.jsCode = loc.parameters.jsCode;
  }
  if (name === "Upload Package to WordPress") {
    live.disabled = true;
    live.notes = loc.notes;
  }
  report.push({ node: name, action: "synced", disabled: Boolean(live.disabled) });
}

// --- Connections ---
w.connections = w.connections || {};
w.connections["Save Design To Drive"] = {
  main: [[{ node: "Send Design to Figma", type: "main", index: 0 }]],
};
w.connections["Send Design to Figma"] = {
  main: [[{ node: "Prepare Resume URL", type: "main", index: 0 }]],
};
w.connections["Generate WordPress Package"] = {
  main: [[{ node: "Build WP Package Callback", type: "main", index: 0 }]],
};
w.connections["Upload Package to WordPress"] = {
  main: [[{ node: "Build WP Package Callback", type: "main", index: 0 }]],
};
report.push({ node: "connections", action: "figma path + wp bypass" });

console.log("2) Publishing…");
await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections,
  settings: { executionOrder: "v1" },
});
try {
  await api("POST", `/api/v1/workflows/${ID53}/activate`);
} catch (e) {
  if (!String(e.message || "").includes("405")) {
    console.warn("activate warning:", e.message || e);
  }
}

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vBy = Object.fromEntries(verify.nodes.map((n) => [n.name, n]));
const rawCfg = Object.fromEntries(
  (vBy["Load Runtime Config"]?.parameters?.assignments?.assignments || []).map((a) => [
    a.name,
    a.value,
  ]),
);
const vCfg = Object.fromEntries(
  Object.entries(rawCfg).map(([name, value]) => [
    name,
    /token|password|secret|apikey/i.test(name) || name === "toDesignApiKey"
      ? mask(value)
      : value,
  ]),
);
const checks = {
  hasFigmaNode: Boolean(vBy["Send Design to Figma"]),
  figmaConnected:
    JSON.stringify(verify.connections?.["Save Design To Drive"] || {}).includes("Send Design to Figma"),
  wpDisabled: Boolean(vBy["Upload Package to WordPress"]?.disabled),
  wpBypassed: JSON.stringify(verify.connections?.["Generate WordPress Package"] || {}).includes(
    "Build WP Package Callback",
  ),
  figmaFileKey: String(rawCfg.figmaFileKey || "") === figmaFileKey,
  figmaTokenSet: Boolean(String(rawCfg.figmaAccessToken || "").trim()),
  active: Boolean(verify.active),
};

console.log(
  JSON.stringify(
    {
      publishOk: Object.values(checks).every(Boolean),
      checks,
      report,
    },
    null,
    2,
  ),
);

if (!Object.values(checks).every(Boolean)) {
  throw new Error("Live publish verification failed");
}

// --- Latest transcript payload (same client/run as recent Gemini retest) ---
const appBaseUrl = (
  app.NEXT_PUBLIC_APP_URL ||
  app.APP_BASE_URL ||
  local.APP_BASE_URL ||
  "https://aiwebsite-five.vercel.app"
).replace(/\/$/, "");

const shared = {
  clientEmail: "muhammadtaha3626@gmail.com",
  clientFolderId: "1_CZhEh31DyenoM3NxnzPYdQ1JAutiLJn",
  transcriptFileId: "1ENWGN1hDlxdqNimx2W14k4SaV8uoL6EfAYtREAcvHm0",
  transcriptFileName: "Meeting_2026-12-08_1952",
  meetingId: null,
  projectId: null,
  clientId: "43860a46-fccf-4eb6-8ec2-b1523d2c6e38",
  generationsFolderId: "1aEF0HwGr4Rmp88pAZBkT2DWp5To-ngye",
  brandFolderId: "1y-k-fGdnBOBg3tpxHIM-hOLVL00gj9J2",
  logosFolderId: "199fafoC8Swea1iNOdNFZHAs15sf4xHtG",
  imagesFolderId: "1VqZngZYqwxe6iW914MBuUtKw5Kxc0wvK",
  contentFolderId: "1914gp4Jumm_hPUnoLyJKDJa5tqSDiJaL",
  testimonialsFolderId: "1PUAyAXULj3mtHlYZsnGQ7xpgyWpJib_M",
  appBaseUrl,
  regenerate: true,
  forceRegenerate: true,
  skipParallelFanout: true,
};

const providers = ["anthropic", "openai", "gemini"];
console.log("3) Triggering 3 provider regenerations for latest transcript…");

const triggers = [];
for (const designProvider of providers) {
  const payload = { ...shared, designProvider };
  const res = await fetch(WEBHOOK, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  triggers.push({
    designProvider,
    webhookStatus: res.status,
    accepted: body,
  });
  // small stagger so executions are easy to tell apart
  await new Promise((r) => setTimeout(r, 1500));
}

console.log(JSON.stringify({ triggers }, null, 2));

console.log("4) Polling executions…");
const started = Date.now();
const seen = new Map();
for (let round = 1; round <= 24; round++) {
  await new Promise((r) => setTimeout(r, 5000));
  const list = await api("GET", `/api/v1/executions?workflowId=${ID53}&limit=12`);
  const rows = list.data || [];
  for (const hit of rows) {
    if (seen.has(hit.id) && seen.get(hit.id) === hit.status) continue;
    const detail = await api("GET", `/api/v1/executions/${hit.id}?includeData=true`);
    const run = detail.data?.resultData?.runData || {};
    const prep =
      run["Prepare Client Context"]?.[0]?.data?.main?.[0]?.[0]?.json ||
      run["Validate Transcript Payload"]?.[0]?.data?.main?.[0]?.[0]?.json ||
      {};
    const figmaNode = run["Send Design to Figma"]?.[0];
    const figmaJson = figmaNode?.data?.main?.[0]?.[0]?.json?.figmaExport || null;
    const dash = run["Send Design to Dashboard"]?.[0];
    const wait = run["Wait for Approval"]?.[0];
    const err =
      detail.data?.resultData?.error?.message ||
      Object.values(run)
        .flatMap((a) => a || [])
        .map((x) => x.error?.message)
        .filter(Boolean)[0];
    const startedAt = hit.startedAt ? Date.parse(hit.startedAt) : 0;
    if (startedAt && startedAt + 5000 < started) continue; // older than this publish/rerun
    seen.set(hit.id, hit.status);
    console.log(
      JSON.stringify({
        round,
        id: hit.id,
        status: hit.status,
        provider: prep.designProvider || prep.provider || null,
        transcript: prep.transcriptFileName || null,
        figmaStatus: figmaJson?.status || (figmaNode ? "ran" : "not_reached"),
        figmaTitle: figmaJson?.title || null,
        figmaOk: figmaJson?.ok ?? null,
        figmaMsg: figmaJson?.message ? String(figmaJson.message).slice(0, 160) : null,
        dashboard: dash ? (dash.error ? "error" : "ok") : "pending",
        waiting: Boolean(wait),
        err: err ? String(err).slice(0, 180) : null,
      }),
    );
  }

  const recent = [...seen.entries()];
  const providersDone = providers.every((p) =>
    rows.some((r) => {
      // soft check via previously logged state; keep polling until waiting/success/error for 3 runs
      return true;
    }),
  );
  const finishedCount = [...seen.values()].filter((s) =>
    ["waiting", "success", "error"].includes(s),
  ).length;
  if (finishedCount >= 3) break;
}

console.log(
  JSON.stringify(
    {
      done: true,
      figmaFile: `https://www.figma.com/design/${figmaFileKey}`,
      note: "Check Figma comments for Claude / ChatGPT / Gemini titles. Design Review should show 3 new concepts.",
    },
    null,
    2,
  ),
);
