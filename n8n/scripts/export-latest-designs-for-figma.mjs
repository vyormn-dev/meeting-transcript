/**
 * Export latest Claude/ChatGPT/Gemini prototypes from n8n AIWP-53
 * into n8n/exports/figma-import/ with AI model title banners.
 *
 * Usage:
 *   node n8n/scripts/export-latest-designs-for-figma.mjs
 *   node n8n/scripts/export-latest-designs-for-figma.mjs 4242 4243 4244
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "n8n/exports/figma-import");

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
const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };

fs.mkdirSync(OUT, { recursive: true });

function wrapWithTitle(html, title) {
  const safe = String(title).replace(/</g, "");
  const banner = `
<style id="aiwp-figma-banner">
  .aiwp-figma-banner{position:sticky;top:0;z-index:99999;padding:18px 24px;background:#111827;color:#f8fafc;font-family:Inter,Arial,sans-serif;border-bottom:4px solid #38bdf8}
  .aiwp-figma-banner small{display:block;opacity:.7;letter-spacing:.12em;text-transform:uppercase;font-size:11px}
  .aiwp-figma-banner strong{display:block;margin-top:6px;font-size:26px}
</style>
<div class="aiwp-figma-banner"><small>AIWP design concept</small><strong>${safe}</strong></div>
`;
  if (/aiwp-figma-banner/i.test(html)) return html;
  if (/<body[^>]*>/i.test(html)) {
    return html.replace(/<body([^>]*)>/i, `<body$1>${banner}`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"/><title>${safe}</title></head><body>${banner}${html}</body></html>`;
}

function extractDesign(run) {
  return (
    run["Save Design To Drive"]?.[0]?.data?.main?.[0]?.[0]?.json ||
    run["Send Design to Figma"]?.[0]?.data?.main?.[0]?.[0]?.json ||
    run["Prepare Resume URL"]?.[0]?.data?.main?.[0]?.[0]?.json ||
    null
  );
}

async function loadExecution(id) {
  const detail = await (
    await fetch(`${BASE}/api/v1/executions/${id}?includeData=true`, { headers })
  ).json();
  const run = detail.data?.resultData?.runData || {};
  const save = extractDesign(run);
  if (!save) return null;
  const html = String(save.prototypeHtml || save.htmlContent || "").trim();
  if (!html) return null;
  const provider = String(save.designProvider || save.provider || "").toLowerCase();
  if (!["anthropic", "openai", "gemini"].includes(provider)) return null;
  return {
    id: String(id),
    provider,
    model: String(save.model || provider),
    html,
    preview: String(save.desktopPreviewDataUrl || "").trim(),
    startedAt: detail.startedAt || detail.createdAt || null,
  };
}

async function discoverLatestByProvider() {
  const list = await (
    await fetch(`${BASE}/api/v1/executions?workflowId=${ID53}&limit=40`, { headers })
  ).json();
  const found = { anthropic: null, openai: null, gemini: null };
  for (const e of list.data || []) {
    if (e.status === "error") continue;
    const row = await loadExecution(e.id);
    if (!row) continue;
    if (!found[row.provider]) found[row.provider] = row;
    if (found.anthropic && found.openai && found.gemini) break;
  }
  return found;
}

const labels = { anthropic: "Claude", openai: "ChatGPT", gemini: "Gemini" };
const argIds = process.argv.slice(2).filter(Boolean);

let designs = [];
if (argIds.length) {
  for (const id of argIds) {
    const row = await loadExecution(id);
    if (row) designs.push(row);
  }
} else {
  const found = await discoverLatestByProvider();
  designs = ["anthropic", "openai", "gemini"].map((p) => found[p]).filter(Boolean);
}

const results = [];
for (const row of designs) {
  const label = labels[row.provider] || row.provider;
  const title = `${label} · ${row.model}`;
  const fileName = `${label.replace(/\s+/g, "_")}_${String(row.model).replace(/[^A-Za-z0-9._-]+/g, "_")}.html`;
  const full = path.join(OUT, fileName);
  fs.writeFileSync(full, wrapWithTitle(row.html, title), "utf8");

  let pngFile = null;
  const pngDataUrl = row.preview;
  if (pngDataUrl.startsWith("data:image") && pngDataUrl.includes("base64,")) {
    const b64 = pngDataUrl.split("base64,")[1];
    const ext = pngDataUrl.includes("image/jpeg")
      ? "jpg"
      : pngDataUrl.includes("image/svg")
        ? "svg"
        : "png";
    pngFile = fileName.replace(/\.html$/, `.${ext}`);
    if (ext !== "svg") {
      fs.writeFileSync(path.join(OUT, pngFile), Buffer.from(b64, "base64"));
    } else {
      fs.writeFileSync(
        path.join(OUT, pngFile),
        Buffer.from(b64, "base64").toString("utf8"),
        "utf8",
      );
    }
  }

  results.push({
    id: row.id,
    provider: row.provider,
    title,
    ok: true,
    html: full,
    fileName,
    png: pngFile ? path.join(OUT, pngFile) : null,
    bytes: row.html.length,
  });
}

const manifest = {
  generatedAt: new Date().toISOString(),
  figmaFile: "https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6",
  pushPrompt: "Push latest AIWP designs to Figma",
  designs: results.map((r) => ({
    title: r.title,
    file: path.basename(r.html),
    executionId: r.id,
    provider: r.provider,
  })),
};
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(JSON.stringify({ outDir: OUT, results, manifest }, null, 2));
if (results.length < 3) process.exitCode = 2;
