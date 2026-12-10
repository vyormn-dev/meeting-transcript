/**
 * Re-upload one design_concepts prototype to WordPress as a faithful
 * iframe embed (matches Design Review), using template no-title.
 *
 * Usage: node n8n/scripts/reupload-concept-faithful-wp.mjs [conceptId] [pageId]
 */
import fs from "node:fs";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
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
const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);

const supabaseUrl = String(app.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = String(app.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const conceptId =
  process.argv[2] || "11b42036-5a5d-45c9-9088-4a8a58c7e2bb";
const pageIdArg = process.argv[3] ? Number(process.argv[3]) : 5;

const wpBase = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const wpUser = String(wp.wordpressUsername || "").trim();
const wpPass = String(wp.wordpressAppPassword || "").replace(/\s+/g, "");
const template = String(wp.wordpressPageTemplate || "no-title").trim() || "no-title";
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

const concept = (
  await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?id=eq.${encodeURIComponent(conceptId)}&select=id,status,title,prototype_html,design_spec`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      },
    )
  ).json()
)[0];
if (!concept) throw new Error(`Concept not found: ${conceptId}`);

const phase1 =
  concept.design_spec?.phase1 && typeof concept.design_spec.phase1 === "object"
    ? concept.design_spec.phase1
    : {};
const title =
  phase1.wordpress_package?.page_title ||
  concept.title ||
  "Website design concept";
const prototype =
  concept.prototype_html ||
  phase1.prototype_html ||
  phase1.wordpress_package?.html ||
  "";
if (!String(prototype).trim()) throw new Error("No prototype HTML on concept");

const fullDoc = ensureFullDocument(prototype, title);
const content = buildCustomHtml(fullDoc, title);
const pageId =
  pageIdArg ||
  Number(phase1.wordpress_page_id || phase1.wordpress_upload?.pageId || 0) ||
  null;

const body = {
  title,
  status: "publish",
  template,
  content,
};

const url = pageId
  ? `${wpBase}/wp-json/wp/v2/pages/${pageId}`
  : `${wpBase}/wp-json/wp/v2/pages`;

const res = await fetch(url, {
  method: "POST",
  headers: {
    Authorization: auth,
    "content-type": "application/json",
    Accept: "application/json",
  },
  body: JSON.stringify(body),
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

await fetch(`${supabaseUrl}/rest/v1/design_concepts?id=eq.${encodeURIComponent(conceptId)}`, {
  method: "PATCH",
  headers: {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    "content-type": "application/json",
    Prefer: "return=minimal",
  },
  body: JSON.stringify({
    status: "approved",
    summary: `Approved design uploaded to WordPress: ${link}`,
    design_spec: {
      ...(concept.design_spec || {}),
      phase1: {
        ...phase1,
        approval_status: "approved",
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
          template,
        },
      },
    },
    updated_at: new Date().toISOString(),
  }),
});

console.log(
  JSON.stringify(
    {
      ok: true,
      conceptId,
      pageId: page.id,
      link,
      editLink,
      template,
      mode: "faithful-prototype-iframe",
      prototypeChars: fullDoc.length,
      contentChars: content.length,
    },
    null,
    2,
  ),
);
