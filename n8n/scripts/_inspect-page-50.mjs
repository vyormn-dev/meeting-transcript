import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wp = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../secrets/wordpress.local.json"), "utf8"),
);
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");

const headers = {
  Authorization: auth,
  Accept: "application/json",
};

async function get(url) {
  const res = await fetch(url, { headers });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  return { status: res.status, body };
}

const pageId = Number(process.argv[2] || 50);
const edit = await get(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`);
const page = edit.body || {};
const meta = page.meta || {};
const raw = meta._elementor_data;
let parsed = null;
let parseErr = null;
try {
  parsed = typeof raw === "string" ? JSON.parse(raw || "[]") : raw;
} catch (e) {
  parseErr = e.message;
}

function summarize(nodes, depth = 0, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (const n of nodes) {
    out.push({
      depth,
      elType: n.elType,
      widgetType: n.widgetType || null,
      title: n.settings?._title || n.settings?.title || null,
      htmlBytes: n.widgetType === "html" ? String(n.settings?.html || "").length : 0,
      htmlPreview:
        n.widgetType === "html"
          ? String(n.settings?.html || "").slice(0, 120).replace(/\s+/g, " ")
          : null,
      children: Array.isArray(n.elements) ? n.elements.length : 0,
    });
    if (n.elements) summarize(n.elements, depth + 1, out);
  }
  return out;
}

const publicHtml = await fetch(`${base}/?page_id=${pageId}`, {
  headers: { Accept: "text/html" },
});
const publicText = await publicHtml.text();

console.log(
  JSON.stringify(
    {
      restStatus: edit.status,
      id: page.id,
      title: page.title?.raw || page.title?.rendered,
      status: page.status,
      link: page.link,
      template: page.template,
      editMode: meta._elementor_edit_mode,
      elementorVersion: meta._elementor_version,
      templateType: meta._elementor_template_type,
      dataType: typeof raw,
      dataBytes: String(raw || "").length,
      parseErr,
      topCount: Array.isArray(parsed) ? parsed.length : null,
      tree: summarize(parsed || []).slice(0, 40),
      public: {
        status: publicHtml.status,
        bytes: publicText.length,
        hasElementor: /elementor/i.test(publicText),
        hasFaithful: /aiwp-faithful-root|aiwp-prototype-css/i.test(publicText),
        hasPrestige: /Prestige|Meant to Live/i.test(publicText),
        blankish: !/Prestige|Meant|Browse Properties|elementor-element/i.test(publicText),
        snippet: publicText
          .replace(/<script[\s\S]*?<\/script>/gi, "")
          .replace(/<style[\s\S]*?<\/style>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 300),
      },
    },
    null,
    2,
  ),
);
