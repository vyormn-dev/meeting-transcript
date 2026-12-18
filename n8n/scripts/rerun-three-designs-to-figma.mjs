/**
 * Trigger Claude + ChatGPT + Gemini regenerations and verify
 * each execution hits "Send Design to Figma".
 */
import fs from "node:fs";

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
const key = String(app.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing in AIwebsite/.env.local");

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const WEBHOOK = `${BASE}/webhook/aiwp/transcript-to-website-design`;
const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };

const wf = await (await fetch(`${BASE}/api/v1/workflows/${ID53}`, { headers })).json();
const by = Object.fromEntries((wf.nodes || []).map((n) => [n.name, n]));
const cfg = Object.fromEntries(
  (by["Load Runtime Config"]?.parameters?.assignments?.assignments || []).map((a) => [
    a.name,
    a.value,
  ]),
);
const saveConn = JSON.stringify(wf.connections?.["Save Design To Drive"] || {});
const checks = {
  active: Boolean(wf.active),
  hasFigmaNode: Boolean(by["Send Design to Figma"]),
  figmaConnected: saveConn.includes("Send Design to Figma"),
  figmaExportEnabled: String(cfg.figmaExportEnabled || ""),
  figmaFileKeySet: Boolean(String(cfg.figmaFileKey || "").trim()),
  figmaTokenSet: Boolean(String(cfg.figmaAccessToken || "").trim()),
  toDesignApiKeySet: Boolean(String(cfg.toDesignApiKey || "").trim()),
  wpDisabled: Boolean(by["Upload Package to WordPress"]?.disabled),
};
console.log(JSON.stringify({ preflight: checks }, null, 2));
if (!checks.active || !checks.hasFigmaNode || !checks.figmaConnected) {
  throw new Error("Live AIWP 53 is not wired for automatic Figma export");
}

const appBaseUrl = (
  app.NEXT_PUBLIC_APP_URL ||
  app.APP_BASE_URL ||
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
  brandFolderId: "1y-k-GdnBOBg3tpxHIM-hOLVL00gj9J2",
  logosFolderId: "199fafoC8Swea1iNOdNFZHAs15sf4xHtG",
  imagesFolderId: "1VqZngZYqwxe6iW914MBuUtKw5Kxc0wvK",
  contentFolderId: "1914gp4Jumm_hPUnoLyJKDJa5tqSDiJaL",
  testimonialsFolderId: "1PUAyAXULj3mtHlYZsnGQ7xpgyWpJib_M",
  appBaseUrl,
  regenerate: true,
  forceRegenerate: true,
  skipParallelFanout: true,
};

// fix typo if I mistyped brand folder — use known good from publish script
shared.brandFolderId = "1y-k-fGdnBOBg3tpxHIM-hOLVL00gj9J2";

const providers = ["anthropic", "openai", "gemini"];
const startedBefore = Date.now() - 15_000;
const triggers = [];

for (const designProvider of providers) {
  const res = await fetch(WEBHOOK, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify({ ...shared, designProvider }),
  });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 300) };
  }
  triggers.push({ designProvider, webhookStatus: res.status, body });
  await new Promise((r) => setTimeout(r, 1200));
}
console.log(JSON.stringify({ triggers }, null, 2));

const deadline = Date.now() + 8 * 60_000;
const found = [];

while (Date.now() < deadline && found.length < 3) {
  const list = await (
    await fetch(`${BASE}/api/v1/executions?workflowId=${ID53}&limit=20`, { headers })
  ).json();
  for (const e of list.data || []) {
    if (found.some((f) => f.id === e.id)) continue;
    const started = Date.parse(e.startedAt || e.createdAt || 0);
    if (started && started < startedBefore) continue;
    const detail = await (
      await fetch(`${BASE}/api/v1/executions/${e.id}?includeData=true`, { headers })
    ).json();
    const run = detail.data?.resultData?.runData || {};
    if (!run["Send Design to Figma"]) continue;
    const j = run["Send Design to Figma"]?.[0]?.data?.main?.[0]?.[0]?.json || {};
    const figma = j.figmaExport || null;
    found.push({
      id: e.id,
      status: e.status,
      provider: j.designProvider || j.provider || null,
      figmaStatus: figma?.status || null,
      figmaOk: Boolean(figma?.ok),
      figmaTitle: figma?.title || null,
      figmaMessage: String(figma?.message || "").slice(0, 220),
      hasHtml: Boolean(j.prototypeHtml || j.htmlContent),
    });
  }
  if (found.length >= 3) break;
  await new Promise((r) => setTimeout(r, 8000));
  console.log(JSON.stringify({ waiting: true, foundSoFar: found.length }, null, 2));
}

console.log(JSON.stringify({ found }, null, 2));
if (found.length < 3) {
  process.exitCode = 2;
}
