/**
 * Repair WP AIWP pages: inject Design Review page-fallback CSS so .page
 * sections are visible (home shows by default). Also convert srcdoc→data-URI
 * if needed.
 *
 * Usage: node n8n/scripts/fix-wp-prestige-pages-visible.mjs [slug]
 */
import fs from "node:fs";

const slug = (process.argv[2] || "design-v03-ope-5818-698263")
  .replace(/\/+$/, "")
  .split("/")
  .pop();

const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const wpBase = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");

const FALLBACK_CSS = `<style id="aiwp-preview-page-fallback">
.page{display:none!important}
.page.active,.page.is-active{display:block!important}
html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}
</style>`;

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || "").trim();
  if (!raw) throw new Error("empty html");
  if (/<html[\s>]/i.test(raw)) return raw;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${String(
    pageTitle,
  ).replace(/</g, "")}</title></head><body>${raw}</body></html>`;
}

function prepareForWordPress(html, pageTitle) {
  let out = ensureFullDocument(html, pageTitle);
  if (!out.includes("aiwp-preview-page-fallback")) {
    if (/<\/head>/i.test(out)) {
      out = out.replace(/<\/head>/i, `${FALLBACK_CSS}</head>`);
    } else {
      out = FALLBACK_CSS + out;
    }
  }
  // Ensure a home page is marked active as a belt-and-suspenders default.
  out = out.replace(
    /(<[^>]*\bid=["'](?:home|page-home)["'][^>]*\bclass=["'])([^"']*)(["'])/i,
    (full, pre, cls, post) => {
      if (/\bactive\b/i.test(cls)) return full;
      return `${pre}${cls} active${post}`;
    },
  );
  // If home has id but class attribute missing, add class="page active"
  out = out.replace(
    /(<[^>]*\bid=["'](?:home|page-home)["'])((?![^>]*\bclass=)[^>]*>)/i,
    `$1 class="page active"$2`,
  );
  return out;
}

function wrapDataUri(prototypeHtml, pageTitle) {
  const full = prepareForWordPress(prototypeHtml, pageTitle);
  const dataUrl =
    "data:text/html;charset=utf-8;base64," +
    Buffer.from(full, "utf8").toString("base64");
  const safeTitle = String(pageTitle).replace(/"/g, "&quot;");
  return `<!-- wp:html -->
<style id="aiwp-wp-chrome-reset">
.wp-site-blocks > header.wp-block-template-part,
.wp-site-blocks > footer.wp-block-template-part,
.wp-block-template-part,
.wp-block-post-title { display: none !important; }
body { margin: 0 !important; background: #fff !important; }
.wp-site-blocks, .entry-content.wp-block-post-content, .wp-block-post-content {
  max-width: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important;
}
.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }
.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) {
  max-width: none !important; margin-left: 0 !important; margin-right: 0 !important;
}
#aiwp-design-frame { display:block; width:100%; min-height:100vh; border:0; background:#fff; }
</style>
<iframe id="aiwp-design-frame" title="${safeTitle}" src="${dataUrl}" loading="eager" referrerpolicy="no-referrer"></iframe>
<script>(function(){var f=document.getElementById("aiwp-design-frame");if(!f)return;function fit(){try{var d=f.contentDocument||f.contentWindow.document;if(!d)return;var h=Math.max(d.body&&d.body.scrollHeight||0,d.documentElement&&d.documentElement.scrollHeight||0,window.innerHeight||800);f.style.height=h+"px";}catch(e){}}f.addEventListener("load",function(){fit();setTimeout(fit,250);setTimeout(fit,1000);});window.addEventListener("resize",fit);})();</script>
<!-- /wp:html -->`;
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&quot;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&#8220;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractPrototype(content) {
  const html = String(content || "");
  const data = html.match(/src="(data:text\/html;charset=utf-8;base64,[^"]+)"/i);
  if (data?.[1]) {
    const b64 = data[1].split("base64,")[1] || "";
    return Buffer.from(b64, "base64").toString("utf8");
  }
  const startMarker = 'srcdoc="';
  const start = html.indexOf(startMarker);
  if (start < 0) throw new Error("No prototype src/srcdoc found");
  let body = html.slice(start + startMarker.length);
  const endCandidates = [
    body.indexOf("&#8221; loading="),
    body.indexOf('" loading="'),
    body.indexOf("” loading="),
  ].filter((i) => i >= 0);
  if (!endCandidates.length) throw new Error("Could not find srcdoc end");
  body = body.slice(0, Math.min(...endCandidates));
  return decodeEntities(body).trim();
}

const pages = await (
  await fetch(
    `${wpBase}/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}&context=edit`,
    { headers: { Authorization: auth, Accept: "application/json" } },
  )
).json();
if (!pages?.[0]?.id) throw new Error("page not found: " + slug);
const page = pages[0];
const raw =
  typeof page.content === "object"
    ? page.content.raw || page.content.rendered || ""
    : String(page.content || "");
const title =
  (typeof page.title === "object"
    ? page.title.raw || page.title.rendered
    : page.title) || "AIWP Design";

const prototype = extractPrototype(raw);
const fixed = wrapDataUri(prototype, title);

const updated = await (
  await fetch(`${wpBase}/wp-json/wp/v2/pages/${page.id}`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "content-type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ content: fixed, status: "publish" }),
  })
).json();

const checkHtml = Buffer.from(
  ((updated.content?.raw || fixed).match(/base64,([^"]+)/) || [])[1] || "",
  "base64",
).toString("utf8");

console.log(
  JSON.stringify(
    {
      ok: true,
      pageId: updated.id,
      link: updated.link,
      hasFallback: checkHtml.includes("aiwp-preview-page-fallback"),
      hasPageDisplayNone: /\.page\s*\{[^}]*display\s*:\s*none/i.test(checkHtml),
      prototypeChars: prototype.length,
    },
    null,
    2,
  ),
);
