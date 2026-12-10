/**
 * Rebuild WordPress page content from the approved prototype HTML
 * (iframe srcdoc embed) and update/create the published page.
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
const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const n8nKey = (app.N8N_API_KEY || "").trim();
const supabaseUrl = String(app.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = app.SUPABASE_SERVICE_ROLE_KEY;
const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const headers = { "X-N8N-API-KEY": n8nKey };

const wpBase = String(wp.wordpressBaseUrl || "http://localhost/aiwebsite").replace(
  /\/$/,
  "",
);
const wpUser = String(wp.wordpressUsername || "").trim();
const wpPass = String(wp.wordpressAppPassword || "").replace(/\s+/g, "");
const auth =
  "Basic " + Buffer.from(`${wpUser}:${wpPass}`, "utf8").toString("base64");

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || "").trim();
  if (!raw) throw new Error("prototype HTML empty");
  if (/<html[\s>]/i.test(raw)) return raw;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${pageTitle}</title></head><body>${raw}</body></html>`;
}

function escapeAttr(html) {
  return String(html).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function buildCustomHtml(prototypeHtml, title) {
  const srcdoc = escapeAttr(prototypeHtml);
  const safeTitle = String(title).replace(/"/g, "&quot;");
  return `<!-- wp:html -->
<style id="aiwp-wp-chrome-reset">
.wp-site-blocks > header.wp-block-template-part,
.wp-site-blocks > footer.wp-block-template-part,
.wp-block-template-part,
.wp-block-post-title { display: none !important; }
body { margin: 0 !important; background: #fff !important; }
.wp-site-blocks { padding: 0 !important; margin: 0 !important; }
.entry-content.wp-block-post-content,
.wp-block-post-content {
  max-width: none !important;
  width: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
}
.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }
.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) {
  max-width: none !important;
  margin-left: 0 !important;
  margin-right: 0 !important;
}
#aiwp-design-frame {
  display: block;
  width: 100%;
  min-height: 100vh;
  border: 0;
  background: #fff;
}
</style>
<iframe id="aiwp-design-frame" title="${safeTitle}" srcdoc="${srcdoc}" loading="eager" referrerpolicy="no-referrer"></iframe>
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
    } catch (e) {}
  }
  frame.addEventListener("load", function(){ fit(); setTimeout(fit, 250); setTimeout(fit, 1000); });
  window.addEventListener("resize", fit);
})();
</script>
<!-- /wp:html -->`;
}

const execList = await (
  await fetch(
    `${BASE}/api/v1/executions?workflowId=${ID53}&limit=8&includeData=false`,
    { headers },
  )
).json();

let prototypeHtml = null;
let title = "Approved website";
let conceptId = null;
let designVersionLabel = null;
let chosenExec = null;

for (const meta of execList.data || []) {
  const full = await (
    await fetch(`${BASE}/api/v1/executions/${meta.id}?includeData=true`, {
      headers,
    })
  ).json();
  const runData = full.data?.resultData?.runData || {};
  const candidates = [
    "Save Design To Drive",
    "Claude Website Design Generation",
    "Generate WordPress Package",
    "Upload Package to WordPress",
  ];
  for (const name of candidates) {
    const runs = runData[name];
    if (!runs?.length) continue;
    const item = runs[runs.length - 1]?.data?.main?.[0]?.[0]?.json;
    if (!item) continue;
    const html =
      item.prototypeHtml ||
      item.wordpressPackage?.html ||
      item.approvedPrototypeHtml ||
      null;
    if (html && String(html).length > 500) {
      prototypeHtml = html;
      title =
        item.requirements?.business_name ||
        item.wordpressPackage?.page_title ||
        item.title ||
        title;
      conceptId = item.approvedConceptId || item.previousConceptId || conceptId;
      designVersionLabel = item.designVersionLabel || designVersionLabel;
      chosenExec = meta.id;
      break;
    }
  }
  if (prototypeHtml) break;
}

if (!prototypeHtml) throw new Error("Could not find approved prototype HTML");

const fullDoc = ensureFullDocument(prototypeHtml, title);
const content = buildCustomHtml(fullDoc, title);

// Prefer updating the known published page; else create new.
let pageId = 7;
const getRes = await fetch(`${wpBase}/wp-json/wp/v2/pages/${pageId}`, {
  headers: { Authorization: auth, Accept: "application/json" },
});
if (!getRes.ok) pageId = null;

const body = {
  title,
  status: "publish",
  content,
};
const url = pageId
  ? `${wpBase}/wp-json/wp/v2/pages/${pageId}`
  : `${wpBase}/wp-json/wp/v2/pages`;
const method = pageId ? "POST" : "POST"; // WP REST uses POST for update with id in URL too; PUT also works
const res = await fetch(url, {
  method: pageId ? "POST" : "POST",
  headers: {
    Authorization: auth,
    "content-type": "application/json",
    Accept: "application/json",
  },
  body: JSON.stringify(
    pageId
      ? body
      : {
          ...body,
          slug:
            String(designVersionLabel || title)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-+|-+$/g, "")
              .slice(0, 80) +
            "-" +
            String(Date.now()).slice(-6),
        },
  ),
});
const text = await res.text();
let page;
try {
  page = JSON.parse(text);
} catch {
  page = { raw: text.slice(0, 500) };
}
if (!res.ok || !page.id) {
  throw new Error(`WP upsert failed ${res.status}: ${text.slice(0, 500)}`);
}

const link = page.link || `${wpBase}/?page_id=${page.id}`;
const editLink = `${wpBase}/wp-admin/post.php?post=${page.id}&action=edit`;

if (conceptId) {
  const existing = await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}&select=id,design_spec`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      },
    )
  ).json();
  const row = Array.isArray(existing) ? existing[0] : null;
  const designSpec =
    row?.design_spec && typeof row.design_spec === "object" ? row.design_spec : {};
  const phase1 =
    designSpec.phase1 && typeof designSpec.phase1 === "object"
      ? designSpec.phase1
      : {};

  await fetch(`${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}`, {
    method: "PATCH",
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "content-type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      summary: `Approved design uploaded to WordPress: ${link}`,
      design_spec: {
        ...designSpec,
        phase1: {
          ...phase1,
          workflow_status: "approved_uploaded_to_wordpress",
          wordpress_custom_html: content,
          wordpress_page_url: link,
          wordpress_edit_url: editLink,
          wordpress_page_id: page.id,
          wordpress_upload: {
            ok: true,
            status: "uploaded",
            pageId: page.id,
            link,
            editLink,
            mode: "faithful-prototype-iframe",
          },
        },
      },
      updated_at: new Date().toISOString(),
    }),
  });
}

console.log(
  JSON.stringify(
    {
      ok: true,
      executionId: chosenExec,
      conceptId,
      pageId: page.id,
      link,
      editLink,
      contentChars: content.length,
      prototypeChars: fullDoc.length,
      mode: "faithful-prototype-iframe",
    },
    null,
    2,
  ),
);
