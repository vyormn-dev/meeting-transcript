import fs from "node:fs";

function readEnv(p) {
  const o = {};
  try {
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      o[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return o;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };
const res = await fetch(
  "https://n8n.bestechvision.com/api/v1/executions/3803?includeData=true",
  { headers },
);
const ex = await res.json();
const run = ex.data?.resultData?.runData || {};
const nodes = Object.keys(run);
console.log("status", ex.status, "nodes", nodes.length);

function findHtml(obj, path = "") {
  if (!obj || typeof obj !== "object") return null;
  for (const key of ["prototype_html", "prototypeHtml", "html", "finalHtml"]) {
    const v = obj[key];
    if (typeof v === "string" && v.includes("<html") && v.length > 2000) {
      return { path: `${path}.${key}`, len: v.length, html: v };
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" && v.includes("page-home") && v.includes("<html") && v.length > 2000) {
      return { path: `${path}.${k}`, len: v.length, html: v };
    }
    if (v && typeof v === "object") {
      const hit = findHtml(v, `${path}.${k}`);
      if (hit) return hit;
    }
  }
  return null;
}

const prefer = [
  "Claude Website Design Generation",
  "GPT Website Design Generation",
  "Gemini Website Design Generation",
  "Normalize Design Output",
  "Save Design Concept",
  "Wait for Design Approval",
];

let hit = null;
for (const name of [...prefer, ...nodes]) {
  const arr = run[name];
  if (!arr) continue;
  const last = arr[arr.length - 1];
  const json = last?.data?.main?.[0]?.[0]?.json;
  if (!json) continue;
  hit = findHtml(json, name);
  if (hit) {
    console.log("found in", hit.path, "len", hit.len);
    break;
  }
}

if (!hit) {
  console.log("no html found; last nodes:");
  for (const name of nodes.slice(-10)) {
    const last = run[name][run[name].length - 1];
    const json = last?.data?.main?.[0]?.[0]?.json;
    console.log(name, json ? Object.keys(json).slice(0, 25) : null, last?.error?.message || null);
  }
  process.exit(1);
}

const html = hit.html;
fs.writeFileSync("D:/Projects/meeting transcript/n8n/scripts/_tmp-3803.html", html);

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => m[1]);
const pages = ids.filter((id) => /^(home|about|contact|properties|page-)/i.test(id));
const navHrefs = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>/gi)]
  .map((m) => m[1])
  .filter((h) => !/^https?:/i.test(h) && !/^mailto:/i.test(h) && !/^tel:/i.test(h))
  .slice(0, 50);
const hasAbout = /id=["'](?:about|page-about)["']/i.test(html);
const hasContact = /id=["'](?:contact|page-contact)["']/i.test(html);
const hasProps = /id=["'](?:properties|page-properties)["']/i.test(html);
const hasRouter = /showPage\(|hashchange/i.test(html);
const fallback = /aiwp-page-fallback|aiwp-preview-page-fallback/i.test(html);
const aboutSnippet = (html.match(/id=["'](?:about|page-about)["'][^>]{0,120}/i) || [null])[0];
const contactSnippet = (html.match(/id=["'](?:contact|page-contact)["'][^>]{0,120}/i) || [null])[0];
const homeSnippet = (html.match(/id=["'](?:home|page-home)["'][^>]{0,120}/i) || [null])[0];
const headerNav = (html.match(/<nav[\s\S]{0,1200}/i) || ["(no nav)"])[0].slice(0, 800);

console.log(
  JSON.stringify(
    {
      pages,
      hasAbout,
      hasContact,
      hasProps,
      hasRouter,
      fallback,
      navHrefs,
      endsWithHtml: /<\/html>/i.test(html),
      length: html.length,
      homeSnippet,
      aboutSnippet,
      contactSnippet,
    },
    null,
    2,
  ),
);
console.log("\n--- header/nav sample ---\n", headerNav);
