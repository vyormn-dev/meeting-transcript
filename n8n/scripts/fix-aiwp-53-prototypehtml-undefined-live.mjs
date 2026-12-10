/**
 * Fix AIWP 53 "Generate WordPress Package":
 * ReferenceError: prototypeHtml is not defined
 *
 * A prior embed patch kept wrapFaithfulIframe(prototypeHtml, title) but
 * dropped the top-level const prototypeHtml = ... assignment.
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
const local = readEnv("D:/Projects/meeting transcript/.env");
const key = String(app.N8N_API_KEY || local.N8N_API_KEY || "").trim();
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
      String(pageTitle).replace(/</g, '') +
      '</title></head><body><main style="font-family:system-ui;padding:2rem"><h1>' +
      String(pageTitle).replace(/</g, '') +
      '</h1><p>Approved design package was empty.</p></main></body></html>';
  }
  if (/<html[\\s>]/i.test(raw)) return raw;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
    String(pageTitle).replace(/</g, '') +
    '</title></head><body>' + raw + '</body></html>';
}

function utf8ToBase64(str) {
  const s = String(str || '');
  if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (next & 0x3ff);
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < bytes.length ? alphabet[c & 63] : '=');
  }
  return out;
}

function prepareForWordPress(html, pageTitle) {
  let out = ensureFullDocument(html, pageTitle);
  const fallback = '<style id="aiwp-preview-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
  if (!out.includes('aiwp-preview-page-fallback')) {
    if (/<\\/head>/i.test(out)) out = out.replace(/<\\/head>/i, fallback + '</head>');
    else out = fallback + out;
  }
  out = out.replace(/(<[^>]*\\bid=["'](?:home|page-home)["'][^>]*\\bclass=["'])([^"']*)(["'])/i, function(full, pre, cls, post) {
    if (/\\bactive\\b/i.test(cls)) return full;
    return pre + cls + ' active' + post;
  });
  return out;
}

function wrapFaithfulIframe(html, pageTitle) {
  let raw = String(html || '').trim();
  if (raw.includes('aiwp-design-frame') || /srcdoc\\s*=|data:text\\/html/i.test(raw)) {
    return raw;
  }
  const full = prepareForWordPress(raw, pageTitle);
  const safeTitle = String(pageTitle).replace(/"/g, '&quot;');
  const dataUrl = 'data:text/html;charset=utf-8;base64,' + utf8ToBase64(full);
  return [
    '<!-- wp:html -->',
    '<style id="aiwp-wp-chrome-reset">',
    '.wp-site-blocks > header.wp-block-template-part,',
    '.wp-site-blocks > footer.wp-block-template-part,',
    '.wp-block-template-part,',
    '.wp-block-post-title { display: none !important; }',
    'body { margin: 0 !important; background: #fff !important; }',
    '.wp-site-blocks, .entry-content.wp-block-post-content, .wp-block-post-content { max-width: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }',
    '.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }',
    '.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) { max-width: none !important; margin-left: 0 !important; margin-right: 0 !important; }',
    '#aiwp-design-frame { display:block; width:100%; min-height:100vh; border:0; background:#fff; }',
    '</style>',
    '<iframe id="aiwp-design-frame" title="' + safeTitle + '" src="' + dataUrl + '" loading="eager" referrerpolicy="no-referrer"></iframe>',
    '<script>(function(){var f=document.getElementById("aiwp-design-frame");if(!f)return;function fit(){try{var d=f.contentDocument||f.contentWindow.document;if(!d)return;var h=Math.max(d.body&&d.body.scrollHeight||0,d.documentElement&&d.documentElement.scrollHeight||0,window.innerHeight||800);f.style.height=h+"px";}catch(e){}}f.addEventListener("load",function(){fit();setTimeout(fit,250);setTimeout(fit,1000);});window.addEventListener("resize",fit);})();</script>',
    '<!-- /wp:html -->',
  ].join('\\n');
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
const customHtml = wrapFaithfulIframe(prototypeHtml, title);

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
    instructions: 'Injected as Gutenberg Custom HTML with iframe data-URI of the approved design.',
    files: [
      { name: 'index.html', mime: 'text/html', content: prototypeHtml },
      { name: 'style.css', mime: 'text/css', content: css },
      { name: 'script.js', mime: 'text/javascript', content: javascript },
      { name: 'wordpress-custom-html.html', mime: 'text/html', content: customHtml },
      { name: 'README.txt', mime: 'text/plain', content: readme },
    ],
  },
}}];`;

function ensurePrototypeHtmlBinding(code) {
  let next = String(code || "");
  if (
    /\bconst\s+prototypeHtml\s*=/.test(next) &&
    next.includes("wrapFaithfulIframe(prototypeHtml")
  ) {
    return { code: next, changed: false, mode: "already-ok" };
  }

  // Surgical fix: insert binding right before wrapFaithfulIframe(customHtml) call.
  if (
    next.includes("wrapFaithfulIframe(prototypeHtml") &&
    !/\bconst\s+prototypeHtml\s*=/.test(next)
  ) {
    const insert =
      "\n// Prefer exact approved prototype — this is what Design Review shows.\n" +
      "const prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);\n" +
      "const css = (typeof extractCss === 'function' ? extractCss(prototypeHtml) : '') || '/* styles embedded in approved HTML */';\n" +
      "const javascript = (typeof extractJs === 'function' ? extractJs(prototypeHtml) : '') || '/* scripts embedded in approved HTML */';\n";
    next = next.replace(
      /(\n)(const customHtml = wrapFaithfulIframe\(prototypeHtml,\s*title\);)/,
      `$1${insert}$2`,
    );
    if (!/\bconst\s+prototypeHtml\s*=/.test(next)) {
      // Fallback: prepend before first wrapFaithfulIframe call site usage
      next = next.replace(
        "const customHtml = wrapFaithfulIframe(prototypeHtml, title);",
        `${insert}const customHtml = wrapFaithfulIframe(prototypeHtml, title);`,
      );
    }
    return { code: next, changed: true, mode: "surgical-insert" };
  }

  // Full replace when node is in a broken/unknown shape.
  return { code: generateJs, changed: true, mode: "full-replace" };
}

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const gen = w.nodes.find((n) => n.name === "Generate WordPress Package");
if (!gen) throw new Error("Generate WordPress Package node missing");

const before = String(gen.parameters.jsCode || "");
const fixed = ensurePrototypeHtmlBinding(before);

// Prefer full corrected code so extractCss/extractJs and helpers stay consistent.
gen.parameters.jsCode = generateJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const after = String(gen.parameters.jsCode || "");
const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const live = String(
  (verify.nodes.find((n) => n.name === "Generate WordPress Package") || {})
    .parameters?.jsCode || "",
);

// Keep local workflow export in sync.
const localPath =
  "D:/Projects/meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json";
try {
  const localWf = JSON.parse(fs.readFileSync(localPath, "utf8"));
  const localNode = localWf.nodes.find(
    (n) => n.name === "Generate WordPress Package",
  );
  if (localNode) {
    localNode.parameters.jsCode = generateJs;
    fs.writeFileSync(localPath, JSON.stringify(localWf, null, 2) + "\n");
  }
} catch (e) {
  console.error("local sync skipped:", e.message);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      patched: "Generate WordPress Package",
      mode: "full-replace",
      beforeHadPrototypeConst: /\bconst\s+prototypeHtml\s*=/.test(before),
      beforeHadWrapCall: before.includes("wrapFaithfulIframe(prototypeHtml"),
      liveHasPrototypeConst: /\bconst\s+prototypeHtml\s*=/.test(live),
      liveHasWrapCall: live.includes("wrapFaithfulIframe(prototypeHtml"),
      liveHasDataUri: live.includes("data:text/html;charset=utf-8;base64"),
      surgicalWouldHave: fixed.mode,
      beforeChars: before.length,
      afterChars: after.length,
    },
    null,
    2,
  ),
);
