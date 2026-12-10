/**
 * Keep the same AIWP 53 approval → WordPress flow.
 * Fix packaging so WordPress shows the approved design faithfully:
 * - use approved prototype HTML (not a rewritten AI package)
 * - wrap as Gutenberg Custom HTML + iframe srcdoc (theme can't break layout)
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

async function api(method, pathname, body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const generateJs = `const ctx = items[0].json;
const title = String(
  (ctx.requirements && ctx.requirements.business_name) ||
  ctx.title ||
  ctx.designVersionLabel ||
  'Approved website'
).trim() || 'Approved website';

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || '').trim();
  if (!raw) {
    return '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
      pageTitle.replace(/</g, '') +
      '</title></head><body><main style="font-family:system-ui;padding:2rem"><h1>' +
      pageTitle.replace(/</g, '') +
      '</h1><p>Approved design package was empty.</p></main></body></html>';
  }
  if (/<html[\\s>]/i.test(raw)) return raw;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
    pageTitle.replace(/</g, '') +
    '</title></head><body>' + raw + '</body></html>';
}

function extractCss(html) {
  return [...String(html).matchAll(/<style[^>]*>([\\s\\S]*?)<\\/style>/gi)].map((m) => m[1].trim()).join('\\n\\n');
}
function extractJs(html) {
  return [...String(html).matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)].map((m) => m[1].trim()).join('\\n\\n');
}

// Prefer exact approved prototype — this is what Design Review shows.
const prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);
const css = extractCss(prototypeHtml) || '/* styles embedded in approved HTML */';
const javascript = extractJs(prototypeHtml) || '/* scripts embedded in approved HTML */';

// Escape ONLY attribute-sensitive chars for srcdoc. Do NOT HTML-escape tags.
function escapeAttr(html) {
  return String(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

const srcdoc = escapeAttr(prototypeHtml);
const customHtml = [
  '<!-- wp:html -->',
  '<style id="aiwp-wp-chrome-reset">',
  '/* Hide theme chrome so the approved design fills the page */',
  '.wp-site-blocks > header.wp-block-template-part,',
  '.wp-site-blocks > footer.wp-block-template-part,',
  '.wp-block-template-part,',
  '.wp-block-post-title,',
  '#wpadminbar + * .wp-block-post-title { display: none !important; }',
  'body { margin: 0 !important; background: #fff !important; }',
  '.wp-site-blocks { padding: 0 !important; margin: 0 !important; }',
  '.entry-content.wp-block-post-content,',
  '.wp-block-post-content {',
  '  max-width: none !important;',
  '  width: 100% !important;',
  '  margin: 0 !important;',
  '  padding: 0 !important;',
  '}',
  '.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }',
  '.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) {',
  '  max-width: none !important;',
  '  margin-left: 0 !important;',
  '  margin-right: 0 !important;',
  '}',
  '#aiwp-design-frame {',
  '  display: block;',
  '  width: 100%;',
  '  min-height: 100vh;',
  '  border: 0;',
  '  background: #fff;',
  '}',
  '</style>',
  '<iframe id="aiwp-design-frame" title="' + title.replace(/"/g, '&quot;') + '" srcdoc="' + srcdoc + '" loading="eager" referrerpolicy="no-referrer"></iframe>',
  '<script>',
  '(function(){',
  '  var frame = document.getElementById("aiwp-design-frame");',
  '  if (!frame) return;',
  '  function fit(){',
  '    try {',
  '      var doc = frame.contentDocument || frame.contentWindow.document;',
  '      if (!doc) return;',
  '      var h = Math.max(',
  '        doc.body ? doc.body.scrollHeight : 0,',
  '        doc.documentElement ? doc.documentElement.scrollHeight : 0,',
  '        window.innerHeight || 800',
  '      );',
  '      frame.style.height = h + "px";',
  '    } catch (e) {}',
  '  }',
  '  frame.addEventListener("load", function(){ fit(); setTimeout(fit, 250); setTimeout(fit, 1000); });',
  '  window.addEventListener("resize", fit);',
  '})();',
  '</script>',
  '<!-- /wp:html -->',
].join('\\n');

const readme =
  'WordPress upload package (faithful approved design)\\n' +
  '================================================\\n' +
  'Uses the approved prototype HTML inside an iframe so theme CSS cannot break the design.\\n' +
  'Version: ' + (ctx.designVersionLabel || '') + '\\n';

return [{ json: {
  ...ctx,
  provider: ctx.previousProvider || ctx.designProvider || ctx.provider || 'anthropic',
  designProvider: ctx.previousProvider || ctx.designProvider || ctx.provider || 'anthropic',
  model: ctx.model || null,
  liveAi: false,
  workflowStatus: 'ApprovedProductionReady',
  wordpressPackage: {
    page_title: title,
    html: prototypeHtml,
    css,
    javascript,
    custom_html: customHtml,
    readme,
    instructions: 'Injected as Gutenberg Custom HTML with iframe srcdoc of the approved design.',
    files: [
      { name: 'index.html', mime: 'text/html', content: prototypeHtml },
      { name: 'style.css', mime: 'text/css', content: css },
      { name: 'script.js', mime: 'text/javascript', content: javascript },
      { name: 'wordpress-custom-html.html', mime: 'text/html', content: customHtml },
      { name: 'README.txt', mime: 'text/plain', content: readme },
    ],
  },
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const node = w.nodes.find((n) => n.name === "Generate WordPress Package");
if (!node) throw new Error("Generate WordPress Package node missing");
node.parameters.jsCode = generateJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      patched: "Generate WordPress Package",
      mode: "faithful-prototype-iframe-embed",
      flowUnchanged: true,
    },
    null,
    2,
  ),
);
