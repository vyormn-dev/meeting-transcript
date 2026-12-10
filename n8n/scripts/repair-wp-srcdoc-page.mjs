/**
 * Repair a WordPress page whose AIWP iframe srcdoc was broken by WP texturize
 * (closing " became &#8221; / curly quote, leaking loading/referrerpolicy text).
 *
 * Usage:
 *   node n8n/scripts/repair-wp-srcdoc-page.mjs [slugOrUrl]
 */
import fs from "node:fs";

const slugOrUrl =
  process.argv[2] || "design-v03-ope-5818-698263";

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

function slugFromInput(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const parts = u.pathname.split("/").filter(Boolean);
    return parts[parts.length - 1] || "";
  } catch {
    return raw.replace(/\/+$/, "").split("/").pop();
  }
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&quot;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/&#8220;/g, '"')
    .replace(/&#8217;/g, "'")
    .replace(/&#8216;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function extractPrototypeFromBrokenContent(content) {
  const html = String(content || "");
  const startMarker = 'srcdoc="';
  const start = html.indexOf(startMarker);
  if (start < 0) throw new Error("No srcdoc= found in page content");
  let body = html.slice(start + startMarker.length);
  // WP texturize turns the closing ASCII quote into &#8221; or ”
  const endCandidates = [
    body.indexOf("&#8221; loading="),
    body.indexOf("&#8221;loading="),
    body.indexOf('" loading="'),
    body.indexOf("” loading="),
    body.indexOf("&#8221; referrerpolicy"),
  ].filter((i) => i >= 0);
  if (!endCandidates.length) {
    // Fallback: cut at first </iframe>
    const iframeEnd = body.indexOf("</iframe>");
    if (iframeEnd < 0) throw new Error("Could not find srcdoc end");
    body = body.slice(0, iframeEnd);
    // strip trailing quote-ish
    body = body.replace(/(&#8221;|”|")\s*$/, "");
  } else {
    body = body.slice(0, Math.min(...endCandidates));
  }
  const prototype = decodeEntities(body).trim();
  if (!/<html[\s>]/i.test(prototype) && prototype.length < 200) {
    throw new Error("Extracted prototype looks invalid");
  }
  return prototype;
}

function wrapDataUri(prototypeHtml, pageTitle) {
  const full = /<html[\s>]/i.test(prototypeHtml)
    ? prototypeHtml
    : `<!doctype html><html lang="en"><head><meta charset="utf-8"/><title>${String(
        pageTitle,
      ).replace(/</g, "")}</title></head><body>${prototypeHtml}</body></html>`;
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

const slug = slugFromInput(slugOrUrl);
const list = await (
  await fetch(
    `${wpBase}/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}&context=edit`,
    {
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
    },
  )
).json();

if (!Array.isArray(list) || !list[0]?.id) {
  throw new Error("Page not found for slug " + slug + ": " + JSON.stringify(list).slice(0, 300));
}

const page = list[0];
const rawContent =
  typeof page.content === "object"
    ? page.content.raw || page.content.rendered || ""
    : String(page.content || "");
const title =
  (typeof page.title === "object"
    ? page.title.raw || page.title.rendered
    : page.title) || "AIWP Design";

const prototype = extractPrototypeFromBrokenContent(rawContent);
const fixed = wrapDataUri(prototype, title);

const updated = await (
  await fetch(`${wpBase}/wp-json/wp/v2/pages/${page.id}`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "content-type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      content: fixed,
      status: "publish",
    }),
  })
).json();

if (!updated?.id) {
  throw new Error("Update failed: " + JSON.stringify(updated).slice(0, 500));
}

const check = await (await fetch(updated.link || `${wpBase}/${slug}/`)).text();
const stillBroken =
  check.includes("&#8221; loading=") ||
  check.includes('" loading="eager" referrerpolicy') ||
  /loading="eager" referrerpolicy="no-referrer">/.test(
    check.replace(/&quot;/g, '"'),
  );
const hasDataUri = check.includes("data:text/html;charset=utf-8;base64,");

console.log(
  JSON.stringify(
    {
      ok: !stillBroken && hasDataUri,
      pageId: updated.id,
      link: updated.link,
      prototypeChars: prototype.length,
      fixedChars: fixed.length,
      hasDataUri,
      stillBroken,
    },
    null,
    2,
  ),
);
