/**
 * Recover WordPress package for an approved concept when Wait resume failed.
 * Prefer splitting/wrapping the approved prototype HTML (reliable) over fragile JSON parse.
 */
import fs from "node:fs";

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
const conceptId = process.argv[2] || "21efb020-3de1-45ae-86f5-2d07c49603eb";
const supabaseUrl = app.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const supabaseKey = app.SUPABASE_SERVICE_ROLE_KEY;

const headers = {
  apikey: supabaseKey,
  Authorization: `Bearer ${supabaseKey}`,
  "content-type": "application/json",
  Prefer: "return=representation",
};

const rows = await (
  await fetch(
    `${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}&select=*`,
    { headers },
  )
).json();
const concept = rows[0];
if (!concept) throw new Error("Concept not found");

const phase1 =
  concept.design_spec?.phase1 && typeof concept.design_spec.phase1 === "object"
    ? concept.design_spec.phase1
    : {};

const title = concept.title || "Approved website";
const html = String(concept.prototype_html || "").trim();
if (!html) throw new Error("prototype_html missing on concept");

// Extract embedded <style> / <script> when present; keep full document as custom HTML.
const cssMatches = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(
  (m) => m[1].trim(),
);
const jsMatches = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(
  (m) => m[1].trim(),
);
const css =
  cssMatches.join("\n\n") ||
  "/* Styles are embedded in wordpress-custom-html.html / index.html */\nbody{margin:0;font-family:Georgia,serif}";
const javascript =
  jsMatches.join("\n\n") ||
  'document.addEventListener("DOMContentLoaded",function(){/* scripts embedded in HTML */});';

const indexHtml = html.includes("<html")
  ? html
  : `<!doctype html><html><head><meta charset="utf-8"/><title>${title}</title><link rel="stylesheet" href="style.css"/></head><body>${html}<script src="script.js"></script></body></html>`;

const customHtml =
  "<!-- Paste into WordPress Custom HTML block -->\n" + indexHtml;

const wordpressPackage = {
  page_title: title,
  html: indexHtml,
  css,
  javascript,
  custom_html: customHtml,
  readme:
    "WordPress upload package (recovered after Wait resume fix)\n" +
    `- Concept: ${conceptId}\n` +
    `- Version: ${phase1.design_version_label || ""}\n` +
    "- Use wordpress-custom-html.html in a Custom HTML block, or upload index.html + style.css + script.js\n",
  instructions:
    "Preferred: paste wordpress-custom-html.html into a WordPress Custom HTML / HTML block. Alternative: host index.html with style.css and script.js.",
  files: [
    { name: "index.html", mime: "text/html", content: indexHtml },
    { name: "style.css", mime: "text/css", content: css },
    { name: "script.js", mime: "text/javascript", content: javascript },
    {
      name: "wordpress-custom-html.html",
      mime: "text/html",
      content: customHtml,
    },
    {
      name: "README.txt",
      mime: "text/plain",
      content:
        "WordPress upload package\nUse wordpress-custom-html.html or index.html + style.css + script.js\n",
    },
  ],
};

const designSpec = {
  ...(concept.design_spec || {}),
  phase1: {
    ...phase1,
    approval_status: "approved",
    workflow_status: "approved_production_ready",
    wordpress_package: wordpressPackage,
    production_html: indexHtml,
    production_css: css,
    production_javascript: javascript,
    wordpress_custom_html: customHtml,
  },
};

const updated = await (
  await fetch(`${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      status: "approved",
      summary: "Approved design packaged as WordPress-ready HTML/CSS/JS",
      design_spec: designSpec,
      updated_at: new Date().toISOString(),
    }),
  })
).json();

console.log(
  JSON.stringify(
    {
      ok: true,
      conceptId,
      htmlChars: indexHtml.length,
      cssChars: css.length,
      jsChars: javascript.length,
      customHtmlChars: customHtml.length,
      updatedCount: Array.isArray(updated) ? updated.length : null,
    },
    null,
    2,
  ),
);
