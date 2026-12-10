/**
 * Publish approved prototype as a standalone HTML file under wp-content/uploads,
 * then set the WP page to a full-bleed iframe pointing at that file.
 * This matches Design Review fidelity better than srcdoc-in-content.
 */
import fs from "node:fs";
import path from "node:path";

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

const uploadsDir = "C:/xampp/htdocs/aiwebsite/wp-content/uploads/aiwp-designs";
fs.mkdirSync(uploadsDir, { recursive: true });

const execList = await (
  await fetch(
    `${BASE}/api/v1/executions?workflowId=${ID53}&limit=8&includeData=false`,
    { headers },
  )
).json();

let prototypeHtml = null;
let title = "Approved website";
let designVersionLabel = "design";
let conceptId = null;

for (const meta of execList.data || []) {
  const full = await (
    await fetch(`${BASE}/api/v1/executions/${meta.id}?includeData=true`, {
      headers,
    })
  ).json();
  const runData = full.data?.resultData?.runData || {};
  for (const name of [
    "Save Design To Drive",
    "Claude Website Design Generation",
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
      designVersionLabel = item.designVersionLabel || designVersionLabel;
      conceptId = item.approvedConceptId || item.previousConceptId || conceptId;
      break;
    }
  }
  if (prototypeHtml) break;
}
if (!prototypeHtml) throw new Error("prototype missing");

const safeName =
  String(designVersionLabel || "design")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "design";
const fileName = `${safeName}-${Date.now()}.html`;
const filePath = path.join(uploadsDir, fileName);
fs.writeFileSync(filePath, prototypeHtml, "utf8");
const fileUrl = `${wpBase}/wp-content/uploads/aiwp-designs/${fileName}`;

const content = `<!-- wp:html -->
<style id="aiwp-wp-chrome-reset">
body { margin: 0 !important; background: #fff !important; }
.wp-site-blocks, .aiwp-canvas { padding: 0 !important; margin: 0 !important; }
.wp-block-post-content, .entry-content {
  max-width: none !important;
  width: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
}
.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }
#wpadminbar { display: none !important; }
html { margin-top: 0 !important; }
#aiwp-design-frame {
  display: block;
  width: 100vw;
  max-width: 100%;
  min-height: 100vh;
  height: 100vh;
  border: 0;
  background: #fff;
}
</style>
<iframe id="aiwp-design-frame" title="${String(title).replace(/"/g, "&quot;")}" src="${fileUrl}" loading="eager" referrerpolicy="no-referrer"></iframe>
<script>
(function(){
  var frame = document.getElementById("aiwp-design-frame");
  if (!frame) return;
  function fit(){
    try {
      var doc = frame.contentDocument || frame.contentWindow.document;
      if (!doc) return;
      var h = Math.max(
        doc.body ? doc.body.scrollHeight : 0,
        doc.documentElement ? doc.documentElement.scrollHeight : 0,
        window.innerHeight || 800
      );
      frame.style.height = h + "px";
    } catch (e) {
      frame.style.height = "100vh";
    }
  }
  frame.addEventListener("load", function(){ fit(); setTimeout(fit, 300); setTimeout(fit, 1200); });
  window.addEventListener("resize", fit);
})();
</script>
<!-- /wp:html -->`;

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
    content,
  }),
});
const text = await res.text();
const page = JSON.parse(text);
if (!res.ok || !page.id) throw new Error(text.slice(0, 400));

// Also patch Generate WordPress Package to emit file-iframe style custom_html using prototype
// (kept in faithful embed patch; this script fixes current page now)

console.log(
  JSON.stringify(
    {
      ok: true,
      pageId: page.id,
      link: page.link,
      fileUrl,
      filePath,
      conceptId,
      prototypeChars: prototypeHtml.length,
    },
    null,
    2,
  ),
);
