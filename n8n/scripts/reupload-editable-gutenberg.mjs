/**
 * Rebuild page 7 as editable Gutenberg blocks from the approved prototype HTML.
 * Same AIWP flow target page — Edit Page can then change sections/text/buttons.
 */
import fs from "node:fs";
import { htmlToGutenberg } from "./lib/html-to-gutenberg.mjs";

function readEnv(p) {
  const out = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const n8nKey = (app.N8N_API_KEY || "").trim();
const headers = { "X-N8N-API-KEY": n8nKey };
const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const wpBase = String(wp.wordpressBaseUrl).replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");

const localHtmlPath =
  "C:/xampp/htdocs/aiwebsite/wp-content/uploads/aiwp-designs/design-v02-5751-1796232948661.html";

let prototypeHtml = fs.existsSync(localHtmlPath)
  ? fs.readFileSync(localHtmlPath, "utf8")
  : null;
let title = "Rana Restaurant";

if (!prototypeHtml) {
  const execList = await (
    await fetch(
      `${BASE}/api/v1/executions?workflowId=${ID53}&limit=5&includeData=false`,
      { headers },
    )
  ).json();
  for (const meta of execList.data || []) {
    const full = await (
      await fetch(`${BASE}/api/v1/executions/${meta.id}?includeData=true`, {
        headers,
      })
    ).json();
    const runData = full.data?.resultData?.runData || {};
    for (const name of [
      "Save Design To Drive",
      "Generate WordPress Package",
    ]) {
      const runs = runData[name];
      const item = runs?.[runs.length - 1]?.data?.main?.[0]?.[0]?.json;
      const html = item?.prototypeHtml || item?.wordpressPackage?.html;
      if (html && String(html).length > 500) {
        prototypeHtml = String(html);
        title =
          item.requirements?.business_name ||
          item.wordpressPackage?.page_title ||
          item.title ||
          title;
        break;
      }
    }
    if (prototypeHtml) break;
  }
}

if (!prototypeHtml) throw new Error("prototype HTML missing");

const converted = htmlToGutenberg(prototypeHtml, { title });
if (!converted.content || converted.content.length < 100) {
  throw new Error("Gutenberg conversion produced empty content");
}

const res = await fetch(`${wpBase}/wp-json/wp/v2/pages/7`, {
  method: "POST",
  headers: {
    Authorization: auth,
    "content-type": "application/json",
    Accept: "application/json",
  },
  body: JSON.stringify({
    title,
    status: "publish",
    template: "no-title",
    content: converted.content,
  }),
});
const text = await res.text();
const page = JSON.parse(text);
if (!res.ok || !page.id) throw new Error(text.slice(0, 500));

fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_gutenberg-preview.html",
  converted.content,
  "utf8",
);

console.log(
  JSON.stringify(
    {
      ok: true,
      pageId: page.id,
      link: page.link,
      editLink: `${wpBase}/wp-admin/post.php?post=${page.id}&action=edit`,
      blockCount: converted.blockCount,
      contentChars: converted.content.length,
      mode: "editable-gutenberg-blocks",
    },
    null,
    2,
  ),
);
