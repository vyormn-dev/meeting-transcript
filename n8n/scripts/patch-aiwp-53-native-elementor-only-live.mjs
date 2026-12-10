/**
 * Patch AIWP 53 so Approve → WordPress uses native Elementor widgets only.
 * - Generate WordPress Package: raw approved HTML (no iframe package)
 * - Upload Package to WordPress: Elementor _elementor_data only (no iframe fallback)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(filePath) {
  const out = {};
  try {
    for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const key = String(
  readEnv("D:/Projects/AIwebsite/.env.local").N8N_API_KEY || "",
).trim();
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

const liteLib = fs
  .readFileSync(path.join(__dirname, "lib/html-to-elementor-native-lite.mjs"), "utf8")
  .replace(/^\/\*[\s\S]*?\*\//, "")
  .replace(/\nexport function /g, "\nfunction ")
  .replace(/\nexport async function /g, "\nasync function ")
  .trim();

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

function extractCss(html) {
  return [...String(html).matchAll(/<style[^>]*>([\\s\\S]*?)<\\/style>/gi)].map((m) => m[1].trim()).join('\\n\\n');
}
function extractJs(html) {
  return [...String(html).matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)].map((m) => m[1].trim()).join('\\n\\n');
}

// Approved prototype only — WordPress upload converts this to native Elementor widgets.
const prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);
const css = extractCss(prototypeHtml) || '/* styles embedded in approved HTML */';
const javascript = extractJs(prototypeHtml) || '/* scripts embedded in approved HTML */';

const readme =
  'WordPress upload package (native Elementor)\\n' +
  '==========================================\\n' +
  'Approved prototype HTML is converted to Elementor containers + native widgets\\n' +
  '(heading, button, image, text-editor). No iframe / Custom HTML page embed.\\n' +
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
    custom_html: '',
    publishMode: 'elementor-native-widgets',
    readme,
    instructions: 'Upload path writes Elementor _elementor_data with native widgets (Edit with Elementor).',
    files: [
      { name: 'index.html', mime: 'text/html', content: prototypeHtml },
      { name: 'style.css', mime: 'text/css', content: css },
      { name: 'script.js', mime: 'text/javascript', content: javascript },
      { name: 'README.txt', mime: 'text/plain', content: readme },
    ],
  },
}}];`;

const uploadJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const pack = ctx.wordpressPackage || {};
const titleRaw = pack.page_title || ctx.title || 'AIWP Design';
const title = String(
  typeof titleRaw === 'object' && titleRaw
    ? (titleRaw.rendered || titleRaw.raw || titleRaw.text || 'AIWP Design')
    : titleRaw
).trim() || 'AIWP Design';

${liteLib}

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || '').trim();
  if (!raw) return '';
  if (/<html[\\s>]/i.test(raw)) return raw;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
    String(pageTitle).replace(/</g, '') +
    '</title></head><body>' + raw + '</body></html>';
}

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
  const srcdoc = raw.match(/srcdoc=["']([\\s\\S]*?)["']/i);
  if (srcdoc) {
    try {
      const decoded = String(srcdoc[1] || '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>');
      return ensureFullDocument(decoded, title);
    } catch (e) { /* fall through */ }
  }
  return '';
}

function basicAuthHeader(user, pass) {
  const raw = String(user) + ':' + String(pass);
  if (typeof Buffer !== 'undefined') return 'Basic ' + Buffer.from(raw, 'utf8').toString('base64');
  if (typeof btoa === 'function') return 'Basic ' + btoa(unescape(encodeURIComponent(raw)));
  throw new Error('No base64 encoder available');
}

const prototypeHtml = unwrapPrototype(
  ctx.prototypeHtml ||
  ctx.approvedPrototypeHtml ||
  pack.html ||
  pack.custom_html ||
  ''
);

let baseUrl = String(cfg.wordpressBaseUrl || ctx.wordpressBaseUrl || '').trim().replace(/\\/$/, '');
let username = String(cfg.wordpressUsername || ctx.wordpressUsername || '').trim();
let appPassword = String(cfg.wordpressAppPassword || ctx.wordpressAppPassword || '').replace(/\\s+/g, '');
const pageStatus = String(cfg.wordpressPageStatus || ctx.wordpressPageStatus || 'publish').trim() || 'publish';
const pageTemplate = String(cfg.wordpressPageTemplate || ctx.wordpressPageTemplate || 'no-title').trim() || 'no-title';

if (!prototypeHtml) {
  return [{ json: { ...ctx, wordpressUpload: { ok: false, status: 'missing_package', message: 'No approved prototype HTML to convert to Elementor' } } }];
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

let response;
let mode = 'elementor-native-widgets';
let sections = null;
let nativeWidgets = 0;
let htmlFallbacks = 0;

try {
  const probe = await probeElementorRest(
    baseUrl,
    authHeader,
    this.helpers.httpRequest.bind(this.helpers),
  );
  if (!probe.ok) {
    return [{ json: {
      ...ctx,
      workflowStatus: 'ApprovedUploadFailed',
      wordpressUpload: {
        ok: false,
        status: 'elementor_unavailable',
        message: 'Elementor meta is not writable on this WordPress site (' + probe.reason + '). Install/activate Elementor Free and expose _elementor_* REST meta. Iframe/HTML embed fallback is disabled.',
        baseUrl,
        mode: 'elementor-required',
      },
    }}];
  }

  const built = buildNativeLiteElementorPayload({
    title,
    html: prototypeHtml,
    status: desiredStatus,
    slug,
    template: pageTemplate,
  });
  mode = built.converted.mode;
  sections = built.converted.sections;
  nativeWidgets = built.converted.nativeWidgets || 0;
  htmlFallbacks = built.converted.htmlFallbacks || 0;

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
} catch (e) {
  return [{ json: {
    ...ctx,
    wordpressUpload: {
      ok: false,
      status: 'request_failed',
      message: e.message || String(e),
      baseUrl,
      mode,
    },
  }}];
}

const statusCode = response.statusCode || response.status || 0;
const body = response.body;
const page = typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return { raw: String(body).slice(0, 500) }; } })() : (body || {});
const ok = statusCode >= 200 && statusCode < 300 && page && page.id;
const pageId = page.id || null;
const link = page.link || (ok && pageId ? (baseUrl + '/?page_id=' + pageId) : null);
const editLink = pageId ? (baseUrl + '/wp-admin/post.php?post=' + pageId + '&action=edit') : null;
const elementorEdit = pageId
  ? (baseUrl + '/wp-admin/post.php?post=' + pageId + '&action=elementor')
  : null;

// Best-effort Elementor CSS rebuild / cache clear (ignore failures).
if (ok && pageId) {
  try {
    await this.helpers.httpRequest({
      method: 'DELETE',
      url: baseUrl + '/wp-json/elementor/v1/cache',
      headers: { Authorization: authHeader, Accept: 'application/json' },
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    });
  } catch (e) { /* optional */ }
}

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
    viaProxy: false,
    mode,
    nativeWidgets,
    htmlFallbacks,
    sections,
    message: ok
      ? ('Uploaded Elementor-native page #' + pageId + ' (' + nativeWidgets + ' native widgets)')
      : ('WordPress upload HTTP ' + statusCode + ': ' + JSON.stringify(page).slice(0, 400)),
  },
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const gen = w.nodes.find((n) => n.name === "Generate WordPress Package");
const upload = w.nodes.find((n) => /upload.*wordpress/i.test(String(n.name || "")));
if (!gen || !upload) throw new Error("Generate/Upload nodes missing");

gen.parameters.jsCode = generateJs;
upload.parameters.jsCode = uploadJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

// Sync local workflow export
const localPath = path.join(__dirname, "../workflows/AIWP-53-transcript-to-website-design.json");
try {
  const localWf = JSON.parse(fs.readFileSync(localPath, "utf8"));
  const lg = localWf.nodes.find((n) => n.name === "Generate WordPress Package");
  const lu = localWf.nodes.find((n) => /upload.*wordpress/i.test(String(n.name || "")));
  if (lg) lg.parameters.jsCode = generateJs;
  if (lu) lu.parameters.jsCode = uploadJs;
  fs.writeFileSync(localPath, JSON.stringify(localWf, null, 2) + "\n");
} catch (e) {
  console.error("local sync skipped:", e.message);
}

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vg = verify.nodes.find((n) => n.name === "Generate WordPress Package");
const vu = verify.nodes.find((n) => /upload.*wordpress/i.test(String(n.name || "")));
const g = String(vg?.parameters?.jsCode || "");
const u = String(vu?.parameters?.jsCode || "");

console.log(
  JSON.stringify(
    {
      ok: true,
      mode: "elementor-native-widgets-only",
      generate: {
        hasIframe: /iframe|wrapFaithful/.test(g),
        hasPublishMode: /elementor-native-widgets/.test(g),
      },
      upload: {
        hasIframeFallback: /faithful-prototype-iframe|wrapFaithfulIframe/.test(u),
        hasNativeLite: /buildNativeLiteElementorPayload|htmlToElementorNativeLite/.test(u),
        hasElementorMeta: /_elementor_data/.test(u),
      },
    },
    null,
    2,
  ),
);
