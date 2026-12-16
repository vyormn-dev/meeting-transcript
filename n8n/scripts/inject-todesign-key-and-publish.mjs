/**
 * Store toDesignApiKey locally (gitignored), inject into AIWP-53,
 * publish to live n8n, smoke-test one HTML→Figma conversion.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const TO_DESIGN_KEY = String(process.env.TO_DESIGN_API_KEY || "").trim();
if (!TO_DESIGN_KEY) {
  console.error("Set TO_DESIGN_API_KEY in the environment before running this script.");
  process.exit(1);
}

const LOCAL_WF = path.join(ROOT, "n8n/workflows/AIWP-53-transcript-to-website-design.json");
const EXPORT_WF = path.join(
  ROOT,
  "n8n/exports/figma-downloadables/AIWP-53-transcript-to-website-design.json",
);
const SECRETS = path.join(ROOT, "n8n/secrets/figma.local.json");
const GITIGNORE = path.join(ROOT, ".gitignore");
const ENV = path.join(ROOT, ".env");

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
  assigns.push({ id: `a-${name}`, name, value, type: "string" });
}

function upsertEnv(filePath, key, value) {
  let text = "";
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch {
    text = "";
  }
  const lines = text.split(/\r?\n/);
  let found = false;
  const next = lines.map((line) => {
    if (line.startsWith(key + "=")) {
      found = true;
      return `${key}=${value}`;
    }
    return line;
  });
  if (!found) {
    if (next.length && next[next.length - 1] !== "") next.push("");
    next.push(`# Figma / code.to.design (AIWP 53)`);
    next.push(`${key}=${value}`);
  }
  fs.writeFileSync(filePath, next.join("\n").replace(/\n+$/, "\n"), "utf8");
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const n8nKey = String(app.N8N_API_KEY || "").trim();
if (!n8nKey) throw new Error("N8N_API_KEY missing");

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": n8nKey,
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
    json = { raw: text.slice(0, 400) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

// 1) Validate key
const balRes = await fetch("https://api.to.design/balance", {
  headers: { Authorization: `Bearer ${TO_DESIGN_KEY}`, Accept: "application/json" },
});
const balText = await balRes.text();
let bal;
try {
  bal = JSON.parse(balText);
} catch {
  bal = { raw: balText };
}
if (!balRes.ok) throw new Error(`to.design balance failed: ${balRes.status} ${balText}`);
console.log(JSON.stringify({ step: "balance", remaining: bal.remaining ?? bal }, null, 2));

// 2) Load live config for existing Figma PAT/file key
const live = await api("GET", `/api/v1/workflows/${ID53}`);
const liveCfgNode = live.nodes.find((n) => n.name === "Load Runtime Config");
const liveCfg = Object.fromEntries(
  (liveCfgNode.parameters.assignments.assignments || []).map((a) => [a.name, a.value]),
);
const figmaAccessToken = String(liveCfg.figmaAccessToken || "").trim();
const figmaFileKey = String(liveCfg.figmaFileKey || "jtTvtQxLXhUGxuBSdnOiy6").trim();

// 3) Secrets + gitignore + .env
fs.mkdirSync(path.dirname(SECRETS), { recursive: true });
fs.writeFileSync(
  SECRETS,
  JSON.stringify(
    {
      figmaExportEnabled: "true",
      toDesignApiKey: TO_DESIGN_KEY,
      figmaClipMode: "true",
      figmaFileKey,
      figmaAccessToken,
      note: "Local only — do not commit.",
    },
    null,
    2,
  ) + "\n",
  "utf8",
);

let gi = fs.readFileSync(GITIGNORE, "utf8");
if (!gi.includes("n8n/secrets/figma.local.json")) {
  gi = gi.replace(
    "n8n/secrets/wordpress.local.json",
    "n8n/secrets/wordpress.local.json\nn8n/secrets/figma.local.json",
  );
  fs.writeFileSync(GITIGNORE, gi, "utf8");
}
upsertEnv(ENV, "TO_DESIGN_API_KEY", TO_DESIGN_KEY);
upsertEnv(ENV, "FIGMA_FILE_KEY", figmaFileKey);
if (figmaAccessToken) upsertEnv(ENV, "FIGMA_ACCESS_TOKEN", figmaAccessToken);
upsertEnv(ENV, "FIGMA_CLIP_MODE", "true");

function patchWfFile(filePath, includeSecret) {
  if (!fs.existsSync(filePath)) return { path: filePath, skipped: true };
  const wf = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const cfg = wf.nodes.find((n) => n.name === "Load Runtime Config");
  if (!cfg) throw new Error(`No Load Runtime Config in ${filePath}`);
  const assigns = cfg.parameters.assignments.assignments;
  ensureAssignment(assigns, "figmaExportEnabled", "true");
  ensureAssignment(assigns, "toDesignApiKey", includeSecret ? TO_DESIGN_KEY : "");
  ensureAssignment(assigns, "figmaClipMode", "true");
  ensureAssignment(assigns, "figmaFileKey", figmaFileKey);
  if (figmaAccessToken) ensureAssignment(assigns, "figmaAccessToken", figmaAccessToken);
  ensureAssignment(assigns, "wordpressUploadEnabled", "false");
  fs.writeFileSync(filePath, JSON.stringify(wf, null, 2) + "\n", "utf8");
  return { path: filePath, skipped: false, secretInFile: includeSecret };
}

const localPatch = patchWfFile(LOCAL_WF, true);
const nested = path.join(
  ROOT,
  "meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json",
);
const nestedPatch = patchWfFile(nested, true);
// export bundle: do NOT embed the real key
const exportPatch = patchWfFile(EXPORT_WF, false);

console.log(JSON.stringify({ step: "localFiles", localPatch, nestedPatch, exportPatch }, null, 2));

// 4) Publish to live
const by = Object.fromEntries(live.nodes.map((n) => [n.name, n]));
const assigns = by["Load Runtime Config"].parameters.assignments.assignments;
ensureAssignment(assigns, "figmaExportEnabled", "true");
ensureAssignment(assigns, "toDesignApiKey", TO_DESIGN_KEY);
ensureAssignment(assigns, "figmaClipMode", "true");
ensureAssignment(assigns, "figmaFileKey", figmaFileKey);
if (figmaAccessToken) ensureAssignment(assigns, "figmaAccessToken", figmaAccessToken);
ensureAssignment(assigns, "wordpressUploadEnabled", "false");

// Ensure Figma node code from local (has toDesign + figma comment paths)
const localWf = JSON.parse(fs.readFileSync(LOCAL_WF, "utf8"));
const localFigma = localWf.nodes.find((n) => n.name === "Send Design to Figma");
if (localFigma) {
  if (!by["Send Design to Figma"]) {
    live.nodes.push(JSON.parse(JSON.stringify(localFigma)));
  } else {
    by["Send Design to Figma"].parameters = by["Send Design to Figma"].parameters || {};
    by["Send Design to Figma"].parameters.jsCode = localFigma.parameters.jsCode;
    by["Send Design to Figma"].notes = localFigma.notes;
  }
}
live.connections["Save Design To Drive"] = {
  main: [[{ node: "Send Design to Figma", type: "main", index: 0 }]],
};
live.connections["Send Design to Figma"] = {
  main: [[{ node: "Prepare Resume URL", type: "main", index: 0 }]],
};

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: live.name,
  nodes: live.nodes,
  connections: live.connections,
  settings: { executionOrder: "v1" },
});

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vCfg = Object.fromEntries(
  (
    verify.nodes.find((n) => n.name === "Load Runtime Config")?.parameters?.assignments
      ?.assignments || []
  ).map((a) => [a.name, a.value]),
);
const checks = {
  toDesignSet: String(vCfg.toDesignApiKey || "") === TO_DESIGN_KEY,
  figmaConnected: JSON.stringify(verify.connections?.["Save Design To Drive"] || {}).includes(
    "Send Design to Figma",
  ),
  clipMode: String(vCfg.figmaClipMode || ""),
  active: Boolean(verify.active),
};
console.log(JSON.stringify({ step: "published", checks }, null, 2));
if (!checks.toDesignSet || !checks.figmaConnected) {
  throw new Error("Live publish verification failed");
}

// 5) Smoke test: 1 credit — tiny titled HTML
const smokeHtml =
  '<div style="font-family:Inter,Arial,sans-serif;padding:32px;background:#111827;color:#fff">' +
  '<h1 style="margin:0;font-size:28px">Claude · smoke-test</h1>' +
  '<p style="opacity:.8">AIWP code.to.design wiring check</p></div>';
const smoke = await fetch("https://api.to.design/html", {
  method: "POST",
  headers: {
    "content-type": "application/json",
    Authorization: `Bearer ${TO_DESIGN_KEY}`,
    Accept: "application/json, text/plain, */*",
  },
  body: JSON.stringify({
    html: smokeHtml,
    clip: true,
    topLayerName: "Claude · smoke-test",
    width: 1440,
    height: 900,
    theme: "light",
  }),
});
const smokeBody = await smoke.text();
const smokeOk = smoke.status >= 200 && smoke.status < 300;
console.log(
  JSON.stringify(
    {
      step: "smokeTest",
      status: smoke.status,
      ok: smokeOk,
      bytes: smokeBody.length,
      preview: smokeBody.slice(0, 80),
    },
    null,
    2,
  ),
);
if (!smokeOk) throw new Error(`Smoke test failed HTTP ${smoke.status}: ${smokeBody.slice(0, 300)}`);

const bal2Res = await fetch("https://api.to.design/balance", {
  headers: { Authorization: `Bearer ${TO_DESIGN_KEY}`, Accept: "application/json" },
});
const bal2 = await bal2Res.json();
console.log(JSON.stringify({ step: "balanceAfterSmoke", remaining: bal2.remaining }, null, 2));
