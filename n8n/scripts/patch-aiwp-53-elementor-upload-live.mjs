/**
 * Patch live AIWP 53 Upload to WordPress node:
 * 1) Prefer Elementor canvas via _elementor_* meta (Edit with Elementor)
 * 2) Fall back to existing faithful iframe embed if Elementor meta unavailable
 *
 * Does not change Design Review, approve/reject, PNG/PDF, or parallel agents.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    out[m[1]] = m[2].trim();
  }
  return out;
}

const env =
  readEnvLocal("D:/Projects/AIwebsite/.env.local") ||
  readEnvLocal(path.join(root, ".env"));
const key = env.N8N_API_KEY;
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

// Prefer native widget converter (jsdom via AIwebsite). Fall back to HTML-widget
// converter if native module cannot load inside the n8n Code node.
let converterInlined = "";
try {
  const nativeLib = fs.readFileSync(
    path.join(__dirname, "lib/html-to-elementor-native.mjs"),
    "utf8",
  );
  // Native converter imports jsdom — cannot run inside n8n Code node.
  // Keep HTML-widget converter inlined; native path is used by republish scripts
  // and AIwebsite inject-page.
  void nativeLib;
} catch {
  /* optional */
}
const converterLib = fs.readFileSync(
  path.join(__dirname, "lib/html-to-elementor.mjs"),
  "utf8",
);
converterInlined = converterLib
  .replace(/^\/\*[\s\S]*?\*\//, "")
  .replace(/\nexport function /g, "\nfunction ")
  .replace(/\nexport async function /g, "\nasync function ")
  .trim();

const uploadJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const pack = ctx.wordpressPackage || {};
const titleRaw = pack.page_title || ctx.title || 'AIWP Design';
const title = String(
  typeof titleRaw === 'object' && titleRaw
    ? (titleRaw.rendered || titleRaw.raw || titleRaw.text || 'AIWP Design')
    : titleRaw
).trim() || 'AIWP Design';

${converterInlined}

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || '').trim();
  if (!raw) return '';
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
function wrapFaithfulIframe(prototypeHtml, pageTitle) {
  let raw = String(prototypeHtml || '').trim();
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
    '.wp-site-blocks, .entry-content.wp-block-post-content, .wp-block-post-content {',
    '  max-width: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important;',
    '}',
    '.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }',
    '.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) {',
    '  max-width: none !important; margin-left: 0 !important; margin-right: 0 !important;',
    '}',
    '#aiwp-design-frame { display:block; width:100%; min-height:100vh; border:0; background:#fff; }',
    '</style>',
    '<iframe id="aiwp-design-frame" title="' + safeTitle + '" src="' + dataUrl + '" loading="eager" referrerpolicy="no-referrer"></iframe>',
    '<!-- /wp:html -->',
  ].join('\\n');
}

function basicAuthHeader(user, pass) {
  const raw = String(user) + ':' + String(pass);
  if (typeof Buffer !== 'undefined') return 'Basic ' + Buffer.from(raw, 'utf8').toString('base64');
  if (typeof btoa === 'function') return 'Basic ' + btoa(unescape(encodeURIComponent(raw)));
  throw new Error('No base64 encoder available');
}

const packagedCustom = String(pack.custom_html || '').trim();
const prototypeRaw = String(
  ctx.prototypeHtml ||
  ctx.approvedPrototypeHtml ||
  pack.html ||
  ''
).trim();
// Prefer raw prototype HTML for Elementor; unwrap iframe packages when needed.
function unwrapPrototype(html) {
  const raw = String(html || '').trim();
  if (!raw) return '';
  if (!raw.includes('aiwp-design-frame') && !/srcdoc\\s*=|data:text\\/html/i.test(raw)) {
    return ensureFullDocument(raw, title);
  }
  const dataUri = raw.match(/src=["']data:text\\/html;charset=utf-8;base64,([^"']+)["']/i);
  if (dataUri) {
    try {
      const decoded = (typeof Buffer !== 'undefined')
        ? Buffer.from(dataUri[1], 'base64').toString('utf8')
        : decodeURIComponent(escape(atob(dataUri[1])));
      return ensureFullDocument(decoded, title);
    } catch (e) { /* fall through */ }
  }
  return ensureFullDocument(prototypeRaw || raw, title);
}

const prototypeHtml = unwrapPrototype(prototypeRaw || packagedCustom);
const iframeContent = (() => {
  if (packagedCustom.includes('aiwp-design-frame') || /srcdoc\\s*=|data:text\\/html/i.test(packagedCustom)) {
    return packagedCustom;
  }
  if (prototypeRaw) return wrapFaithfulIframe(prototypeRaw, title);
  if (packagedCustom) return wrapFaithfulIframe(packagedCustom, title);
  return '';
})();

let baseUrl = String(cfg.wordpressBaseUrl || ctx.wordpressBaseUrl || '').trim().replace(/\\/$/, '');
let username = String(cfg.wordpressUsername || ctx.wordpressUsername || '').trim();
let appPassword = String(cfg.wordpressAppPassword || ctx.wordpressAppPassword || '').replace(/\\s+/g, '');
const pageStatus = String(cfg.wordpressPageStatus || ctx.wordpressPageStatus || 'publish').trim() || 'publish';
const pageTemplate = String(cfg.wordpressPageTemplate || ctx.wordpressPageTemplate || 'no-title').trim() || 'no-title';
const appBaseUrl = String(cfg.appBaseUrl || ctx.appBaseUrl || '').trim().replace(/\\/$/, '');

if (!prototypeHtml && !iframeContent) {
  return [{ json: { ...ctx, wordpressUpload: { ok: false, status: 'missing_package', message: 'No HTML package to upload' } } }];
}
if (!baseUrl || !username || !appPassword) {
  return [{ json: {
    ...ctx,
    wordpressUpload: {
      ok: false,
      status: 'not_configured',
      message: 'WordPress auto-upload needs wordpressBaseUrl, wordpressUsername, and wordpressAppPassword in Load Runtime Config.',
      baseUrl: baseUrl || null,
    },
  }}];
}

const slugBase = String(ctx.designVersionLabel || title)
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 80) || 'aiwp-design';
const slug = slugBase + '-' + String(Date.now()).slice(-6);
const desiredStatus = ['publish', 'draft', 'private', 'pending'].includes(pageStatus) ? pageStatus : 'publish';
const authHeader = basicAuthHeader(username, appPassword);
const isLocalWp = /^(https?:\\/\\/)?(localhost|127\\.0\\.0\\.1)(:\\d+)?(\\/|$)/i.test(baseUrl);

let response;
let viaProxy = false;
let mode = 'faithful-prototype-iframe';
let sections = null;

try {
  // Local WP: keep existing inject-page proxy (Elementor endpoint when available).
  if (isLocalWp && appBaseUrl) {
    viaProxy = true;
    mode = 'inject-page-proxy';
    const payload = {
      title,
      prototypeHtml: prototypeHtml || iframeContent,
      content: prototypeHtml || iframeContent,
      slug: slugBase,
      status: desiredStatus,
      template: pageTemplate,
      wordpressBaseUrl: baseUrl,
      wordpressUsername: username,
      wordpressAppPassword: appPassword,
    };
    response = await this.helpers.httpRequest({
      method: 'POST',
      url: appBaseUrl + '/api/v1/wordpress/inject-page',
      headers: { 'content-type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    });
  } else {
    // Remote: try Elementor meta first (no custom plugin required when Elementor exposes meta).
    const probe = await probeElementorRest(
      baseUrl,
      authHeader,
      this.helpers.httpRequest.bind(this.helpers),
    );
    if (probe.ok && prototypeHtml) {
      const built = buildElementorPagePayload({
        title,
        html: prepareForWordPress(prototypeHtml, title),
        status: desiredStatus,
        slug,
        template: pageTemplate,
      });
      response = await this.helpers.httpRequest({
        method: 'POST',
        url: baseUrl + '/wp-json/wp/v2/pages',
        headers: {
          Authorization: authHeader,
          'content-type': 'application/json',
          Accept: 'application/json',
        },
        body: built.payload,
        json: true,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
      });
      const sc = response.statusCode || response.status || 0;
      const body = typeof response.body === 'string' ? (() => { try { return JSON.parse(response.body); } catch { return {}; } })() : (response.body || {});
      if (sc >= 200 && sc < 300 && body.id && body.meta && body.meta._elementor_edit_mode === 'builder') {
        mode = built.converted.mode;
        sections = built.converted.sections;
      } else {
        // Fall back to iframe embed — preserves prior publish behavior.
        response = await this.helpers.httpRequest({
          method: 'POST',
          url: baseUrl + '/wp-json/wp/v2/pages',
          headers: {
            Authorization: authHeader,
            'content-type': 'application/json',
            Accept: 'application/json',
          },
          body: {
            title,
            slug,
            status: desiredStatus,
            template: pageTemplate,
            content: iframeContent,
          },
          json: true,
          returnFullResponse: true,
          ignoreHttpStatusErrors: true,
        });
        mode = 'faithful-prototype-iframe';
      }
    } else {
      response = await this.helpers.httpRequest({
        method: 'POST',
        url: baseUrl + '/wp-json/wp/v2/pages',
        headers: {
          Authorization: authHeader,
          'content-type': 'application/json',
          Accept: 'application/json',
        },
        body: {
          title,
          slug,
          status: desiredStatus,
          template: pageTemplate,
          content: iframeContent,
        },
        json: true,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
      });
      mode = 'faithful-prototype-iframe';
    }
  }
} catch (e) {
  return [{ json: {
    ...ctx,
    wordpressUpload: {
      ok: false,
      status: 'request_failed',
      message: e.message || String(e),
      baseUrl,
      viaProxy,
      mode,
    },
  }}];
}

const statusCode = response.statusCode || response.status || 0;
const body = response.body;
const parsed = typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return { raw: String(body).slice(0, 500) }; } })() : (body || {});
const page = viaProxy ? (parsed || {}) : parsed;
const ok = viaProxy
  ? (statusCode >= 200 && statusCode < 300 && Boolean(page.ok || page.pageId || page.id))
  : (statusCode >= 200 && statusCode < 300 && page && page.id);
const pageId = page.pageId || page.id || null;
const link = page.link || page.guid?.rendered || (ok && pageId ? (baseUrl + '/?page_id=' + pageId) : null);
const editLink = page.editLink || (pageId ? (baseUrl + '/wp-admin/post.php?post=' + pageId + '&action=edit') : null);
const elementorEdit = page.elementorEdit || (pageId && mode === 'elementor-section-html-widgets'
  ? (baseUrl + '/wp-admin/post.php?post=' + pageId + '&action=elementor')
  : null);

return [{ json: {
  ...ctx,
  workflowStatus: ok ? 'ApprovedUploadedToWordPress' : 'ApprovedUploadFailed',
  wordpressUpload: {
    ok: Boolean(ok),
    status: ok ? 'uploaded' : 'upload_failed',
    statusCode,
    pageId,
    slug: page.slug || slug,
    link,
    editLink,
    elementorEdit,
    baseUrl,
    viaProxy,
    mode,
    sections: sections || page.sections || null,
    message: ok
      ? ('Uploaded WordPress page #' + pageId + ' (' + mode + ')')
      : ('WordPress upload HTTP ' + statusCode + ': ' + JSON.stringify(page).slice(0, 400)),
  },
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const upload = w.nodes.find((n) =>
  /upload.*wordpress|wordpress.*upload/i.test(String(n.name || "")),
);
if (!upload) {
  const names = w.nodes.map((n) => n.name);
  throw new Error(`Upload node not found. Nodes: ${names.join(", ")}`);
}

upload.parameters = upload.parameters || {};
upload.parameters.jsCode = uploadJs;

const put = await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});

await fetch(`${BASE}/api/v1/workflows/${ID53}/activate`, {
  method: "POST",
  headers,
});

console.log(
  JSON.stringify(
    {
      ok: true,
      node: upload.name,
      jsBytes: uploadJs.length,
      hasElementorHelper: /buildElementorPagePayload/.test(uploadJs),
      hasIframeFallback: /faithful-prototype-iframe/.test(uploadJs),
      updatedAt: put.updatedAt || null,
    },
    null,
    2,
  ),
);
