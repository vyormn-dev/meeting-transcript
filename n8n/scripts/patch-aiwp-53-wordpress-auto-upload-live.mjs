/**
 * Same AIWP 53 workflow: after Generate WordPress Package, auto-upload
 * the Custom HTML page to WordPress via REST (wp/v2/pages), then callback.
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
const mt = readEnv("D:/Projects/meeting transcript/.env");
const key = (app.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing");

const hmacSecret = (
  app.N8N_WEBHOOK_HMAC_SECRET ||
  mt.N8N_WEBHOOK_HMAC_SECRET ||
  ""
).trim();
if (!hmacSecret) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing");

function readWordpressLocal() {
  const path =
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json";
  try {
    return JSON.parse(fs.readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}
const wpLocal = readWordpressLocal();

const wordpressBaseUrl = (
  wpLocal.wordpressBaseUrl ||
  app.WORDPRESS_BASE_URL ||
  app.WP_BASE_URL ||
  mt.WORDPRESS_BASE_URL ||
  mt.WP_BASE_URL ||
  ""
)
  .trim()
  .replace(/\/$/, "");
const wordpressUsername = (
  wpLocal.wordpressUsername ||
  app.WORDPRESS_USERNAME ||
  app.WP_USERNAME ||
  mt.WORDPRESS_USERNAME ||
  mt.WP_USERNAME ||
  ""
).trim();
const wordpressAppPassword = (
  wpLocal.wordpressAppPassword ||
  app.WORDPRESS_APPLICATION_PASSWORD ||
  app.WORDPRESS_APP_PASSWORD ||
  app.WP_APPLICATION_PASSWORD ||
  app.WP_APP_PASSWORD ||
  mt.WORDPRESS_APPLICATION_PASSWORD ||
  mt.WORDPRESS_APP_PASSWORD ||
  mt.WP_APPLICATION_PASSWORD ||
  mt.WP_APP_PASSWORD ||
  ""
).trim();
const wordpressPageStatus = (
  wpLocal.wordpressPageStatus ||
  app.WORDPRESS_PAGE_STATUS ||
  mt.WORDPRESS_PAGE_STATUS ||
  "publish"
).trim() || "publish";
// Theme page templates vary by site. This WP theme only allows:
// archive-product, cart, no-title, checkout, order-confirmation.
// Prefer no-title (blank/canvas-like). Override via wordpress.local.json.
const wordpressPageTemplate = (
  wpLocal.wordpressPageTemplate ||
  app.WORDPRESS_PAGE_TEMPLATE ||
  mt.WORDPRESS_PAGE_TEMPLATE ||
  "no-title"
).trim() || "no-title";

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

const uploadJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const pack = ctx.wordpressPackage || {};
const titleRaw = pack.page_title || ctx.title || 'AIWP Design';
const title = String(
  typeof titleRaw === 'object' && titleRaw
    ? (titleRaw.rendered || titleRaw.raw || titleRaw.text || 'AIWP Design')
    : titleRaw
).trim() || 'AIWP Design';

function ensureFullDocument(html, pageTitle) {
  const raw = String(html || '').trim();
  if (!raw) return '';
  if (/<html[\\s>]/i.test(raw)) return raw;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
    String(pageTitle).replace(/</g, '') +
    '</title></head><body>' + raw + '</body></html>';
}
function escapeAttr(html) {
  return String(html).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
function wrapFaithfulIframe(prototypeHtml, pageTitle) {
  const full = ensureFullDocument(prototypeHtml, pageTitle);
  if (!full) return '';
  // Already a Gutenberg iframe embed — keep as-is.
  if (full.includes('aiwp-design-frame') || /srcdoc\\s*=/.test(full)) return full;
  const srcdoc = escapeAttr(full);
  const safeTitle = String(pageTitle).replace(/"/g, '&quot;');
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
    '<iframe id="aiwp-design-frame" title="' + safeTitle + '" srcdoc="' + srcdoc + '" loading="eager" referrerpolicy="no-referrer"></iframe>',
    '<script>(function(){var f=document.getElementById("aiwp-design-frame");if(!f)return;function fit(){try{var d=f.contentDocument||f.contentWindow.document;if(!d)return;var h=Math.max(d.body&&d.body.scrollHeight||0,d.documentElement&&d.documentElement.scrollHeight||0,window.innerHeight||800);f.style.height=h+"px";}catch(e){}}f.addEventListener("load",function(){fit();setTimeout(fit,250);setTimeout(fit,1000);});window.addEventListener("resize",fit);})();</script>',
    '<!-- /wp:html -->',
  ].join('\\n');
}

// Prefer packaged faithful custom_html (iframe). Never dump raw <html> into the
// theme content slot — WP/theme CSS strips/breaks the Design Review look.
const packagedCustom = String(pack.custom_html || '').trim();
const prototype = String(
  ctx.prototypeHtml ||
  ctx.approvedPrototypeHtml ||
  pack.html ||
  ''
).trim();
const content = (() => {
  if (packagedCustom.includes('aiwp-design-frame') || /srcdoc\\s*=/.test(packagedCustom)) {
    return packagedCustom;
  }
  if (prototype) return wrapFaithfulIframe(prototype, title);
  if (packagedCustom) return wrapFaithfulIframe(packagedCustom, title);
  return '';
})();
const hmacSecret = ${JSON.stringify(hmacSecret)};

function basicAuthHeader(user, pass) {
  const raw = String(user) + ':' + String(pass);
  if (typeof Buffer !== 'undefined') return 'Basic ' + Buffer.from(raw, 'utf8').toString('base64');
  if (typeof btoa === 'function') return 'Basic ' + btoa(unescape(encodeURIComponent(raw)));
  throw new Error('No base64 encoder available');
}
function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (next & 0x3ff);
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(bytes);
}
function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
function sha256(data) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const bitLen = data.length * 8;
  const withPad = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  withPad.set(data); withPad[data.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(withPad.length - 4, bitLen >>> 0);
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const w = new Uint32Array(64);
  for (let i = 0; i < withPad.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t-15],7)^rotr(w[t-15],18)^(w[t-15]>>>3);
      const s1 = rotr(w[t-2],17)^rotr(w[t-2],19)^(w[t-2]>>>10);
      w[t] = (w[t-16] + s0 + w[t-7] + s1) >>> 0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for (let t = 0; t < 64; t++) {
      const s1 = rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch = (e&f)^(~e&g);
      const temp1 = (h + s1 + ch + K[t] + w[t]) >>> 0;
      const s0 = rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj = (a&b)^(a&c)^(b&c);
      const temp2 = (s0 + maj) >>> 0;
      h=g;g=f;f=e;e=(d+temp1)>>>0;d=c;c=b;b=a;a=(temp1+temp2)>>>0;
    }
    h0=(h0+a)>>>0;h1=(h1+b)>>>0;h2=(h2+c)>>>0;h3=(h3+d)>>>0;h4=(h4+e)>>>0;h5=(h5+f)>>>0;h6=(h6+g)>>>0;h7=(h7+h)>>>0;
  }
  const out = new Uint8Array(32); const ov = new DataView(out.buffer);
  ov.setUint32(0,h0);ov.setUint32(4,h1);ov.setUint32(8,h2);ov.setUint32(12,h3);ov.setUint32(16,h4);ov.setUint32(20,h5);ov.setUint32(24,h6);ov.setUint32(28,h7);
  return out;
}
function hmacSha256Hex(secret, message) {
  let key = utf8Bytes(secret);
  if (key.length > 64) key = sha256(key);
  const block = new Uint8Array(64); block.set(key);
  const oPad = new Uint8Array(64); const iPad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { oPad[i] = block[i] ^ 0x5c; iPad[i] = block[i] ^ 0x36; }
  const msg = utf8Bytes(message);
  const inner = new Uint8Array(64 + msg.length); inner.set(iPad); inner.set(msg, 64);
  const innerHash = sha256(inner);
  const outer = new Uint8Array(96); outer.set(oPad); outer.set(innerHash, 64);
  const mac = sha256(outer);
  let hex = '';
  for (let i = 0; i < mac.length; i++) hex += mac[i].toString(16).padStart(2, '0');
  return hex;
}

let baseUrl = String(cfg.wordpressBaseUrl || ctx.wordpressBaseUrl || '').trim().replace(/\\/$/, '');
let username = String(cfg.wordpressUsername || ctx.wordpressUsername || '').trim();
let appPassword = String(cfg.wordpressAppPassword || ctx.wordpressAppPassword || '').replace(/\\s+/g, '');
const pageStatus = String(cfg.wordpressPageStatus || ctx.wordpressPageStatus || 'publish').trim() || 'publish';
// Must match a template registered on the target WP theme (REST rejects unknown names).
const pageTemplate = String(
  cfg.wordpressPageTemplate ||
  ctx.wordpressPageTemplate ||
  ${JSON.stringify(wordpressPageTemplate)}
).trim() || 'no-title';
const appBaseUrl = String(cfg.appBaseUrl || ctx.appBaseUrl || '').trim().replace(/\\/$/, '');

async function resolveFromSupabase() {
  const supabaseUrl = String(cfg.supabaseUrl || '').replace(/\\/$/, '');
  const supabaseKey = String(cfg.supabaseKey || '').trim();
  if (!supabaseUrl || !supabaseKey) return null;
  const projectId = String(ctx.projectId || '').trim();
  const clientId = String(ctx.clientId || '').trim();
  let url = supabaseUrl + '/rest/v1/websites?select=id,wp_base_url,staging_url,wp_connection_status&order=updated_at.desc&limit=1';
  if (projectId) url += '&project_id=eq.' + encodeURIComponent(projectId);
  else if (clientId) url += '&client_id=eq.' + encodeURIComponent(clientId);
  else return null;
  try {
    const rows = await this.helpers.httpRequest({
      method: 'GET', url,
      headers: { apikey: supabaseKey, Authorization: 'Bearer ' + supabaseKey },
      json: true, ignoreHttpStatusErrors: true,
    });
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return null;
    return {
      websiteId: row.id || null,
      baseUrl: String(row.wp_base_url || row.staging_url || '').replace(/\\/$/, ''),
    };
  } catch {
    return null;
  }
}

let websiteId = ctx.websiteId || null;
if (!baseUrl) {
  const resolved = await resolveFromSupabase.call(this);
  if (resolved?.baseUrl) {
    baseUrl = resolved.baseUrl;
    websiteId = websiteId || resolved.websiteId;
  }
}

if (!content) {
  return [{ json: { ...ctx, wordpressUpload: { ok: false, status: 'missing_package', message: 'No HTML package to upload' } } }];
}

if (!baseUrl || !username || !appPassword) {
  return [{ json: {
    ...ctx,
    websiteId,
    wordpressUpload: {
      ok: false,
      status: 'not_configured',
      message: 'WordPress auto-upload needs wordpressBaseUrl, wordpressUsername, and wordpressAppPassword in Load Runtime Config (or WORDPRESS_* env bind).',
      baseUrl: baseUrl || null,
      websiteId,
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
const isLocalWp = /^(https?:\\/\\/)?(localhost|127\\.0\\.0\\.1)(:\\d+)?(\\/|$)/i.test(baseUrl);

let response;
let viaProxy = false;
try {
  if (isLocalWp && appBaseUrl) {
    viaProxy = true;
    const payload = {
      title,
      prototypeHtml: content,
      content,
      slug: slugBase,
      status: desiredStatus,
      template: pageTemplate,
      // Omit pageId so WP creates/updates by slug (no-title / canvas-like theme template).
      wordpressBaseUrl: baseUrl,
      wordpressUsername: username,
      wordpressAppPassword: appPassword,
    };
    // Same proven pattern as Sign Callback Next.js / Send Design to Dashboard:
    // sign the exact JSON string, send that string as body (never json:true).
    // Do not use require('crypto') — task runners can stub it and break HMAC.
    const rawBody = JSON.stringify(payload);
    const timestamp = new Date().toISOString();
    const signature = hmacSha256Hex(hmacSecret, timestamp + '.' + rawBody);
    response = await this.helpers.httpRequest({
      method: 'POST',
      url: appBaseUrl + '/api/v1/wordpress/inject-page',
      headers: {
        'content-type': 'application/json',
        Accept: 'application/json',
        'x-aiwp-signature': signature,
        'x-aiwp-timestamp': timestamp,
        'ngrok-skip-browser-warning': 'true',
      },
      body: rawBody,
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    });
  } else {
    response = await this.helpers.httpRequest({
      method: 'POST',
      url: baseUrl + '/wp-json/wp/v2/pages',
      headers: {
        Authorization: basicAuthHeader(username, appPassword),
        'content-type': 'application/json',
        Accept: 'application/json',
      },
      body: {
        title,
        slug,
        status: desiredStatus,
        template: pageTemplate,
        content,
      },
      json: true,
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    });
  }
} catch (e) {
  return [{ json: {
    ...ctx,
    websiteId,
    wordpressUpload: {
      ok: false,
      status: 'request_failed',
      message: e.message || String(e),
      baseUrl,
      viaProxy,
    },
  }}];
}

const statusCode = response.statusCode || response.status || 0;
const body = response.body;
const parsed = typeof body === 'string' ? (() => { try { return JSON.parse(body); } catch { return { raw: body.slice(0, 500) }; } })() : (body || {});
const page = viaProxy ? (parsed || {}) : parsed;
const ok = viaProxy
  ? (statusCode >= 200 && statusCode < 300 && Boolean(page.ok || page.pageId || page.id))
  : (statusCode >= 200 && statusCode < 300 && page && page.id);
const pageId = page.pageId || page.id || null;
const link = page.link || page.guid?.rendered || (ok && pageId ? (baseUrl + '/?page_id=' + pageId) : null);
const editLink = page.editLink || (pageId ? (baseUrl + '/wp-admin/post.php?post=' + pageId + '&action=edit') : null);

return [{ json: {
  ...ctx,
  websiteId,
  workflowStatus: ok ? 'ApprovedUploadedToWordPress' : 'ApprovedUploadFailed',
  wordpressUpload: {
    ok: Boolean(ok),
    status: ok ? 'uploaded' : 'upload_failed',
    statusCode,
    pageId,
    slug: page.slug || slug,
    link,
    editLink,
    baseUrl,
    websiteId,
    viaProxy,
    message: ok
      ? ('Uploaded WordPress page #' + pageId + (viaProxy ? ' via local proxy' : ''))
      : ('WordPress upload HTTP ' + statusCode + ': ' + JSON.stringify(page).slice(0, 400)),
  },
}}];`;

const buildWpCallbackJs = `const ctx = items[0].json;
const pack = ctx.wordpressPackage || {};
const upload = ctx.wordpressUpload || null;
function uuidv4() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}
const eventId = uuidv4();
const timestamp = new Date().toISOString();
const provider = String(ctx.designProvider || ctx.provider || 'anthropic');
const uploaded = Boolean(upload && upload.ok);
return [{ json: {
  event_id: eventId,
  event_type: 'design.concept.from_client_drive_transcript',
  schema_version: '1.0.0',
  client_id: null, project_id: null, correlation_id: eventId,
  idempotency_key: 'aiwp53:wp:' + (ctx.approvedConceptId || ctx.previousConceptId || ctx.designVersionLabel || eventId),
  timestamp, status: 'succeeded', n8n_execution_id: String($execution.id || ''),
  result: {
    design_concept_id: ctx.approvedConceptId || ctx.previousConceptId || null,
    create_if_missing: false,
    client_email: ctx.clientEmail,
    drive_transcript_file_id: ctx.transcriptFileId,
    design_version_label: ctx.designVersionLabel,
    provider, design_provider: provider, model: ctx.model, live_ai: ctx.liveAi,
    workflow_status: uploaded ? 'approved_uploaded_to_wordpress' : 'approved_production_ready',
    approval_status: 'approved',
    wordpress_package: pack,
    production_html: pack.html || null,
    production_css: pack.css || null,
    production_javascript: pack.javascript || null,
    wordpress_custom_html: pack.custom_html || null,
    wordpress_readme: pack.readme || null,
    wordpress_upload: upload,
    wordpress_page_id: upload && upload.pageId ? upload.pageId : null,
    wordpress_page_url: upload && upload.link ? upload.link : null,
    wordpress_edit_url: upload && upload.editLink ? upload.editLink : null,
    title: pack.page_title || ctx.title,
    summary: uploaded
      ? ('Approved design uploaded to WordPress' + (upload.link ? (': ' + upload.link) : ''))
      : 'Approved design packaged as WordPress-ready HTML/CSS/JS',
  },
}}];`;

const signHead = `function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (next & 0x3ff);
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return Uint8Array.from(bytes);
}
function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
function sha256(data) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const bitLen = data.length * 8;
  const withPad = new Uint8Array(((data.length + 9 + 63) >> 6) << 6);
  withPad.set(data); withPad[data.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000));
  view.setUint32(withPad.length - 4, bitLen >>> 0);
  let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a,h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
  const w = new Uint32Array(64);
  for (let i = 0; i < withPad.length; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t-15],7)^rotr(w[t-15],18)^(w[t-15]>>>3);
      const s1 = rotr(w[t-2],17)^rotr(w[t-2],19)^(w[t-2]>>>10);
      w[t] = (w[t-16] + s0 + w[t-7] + s1) >>> 0;
    }
    let a=h0,b=h1,c=h2,d=h3,e=h4,f=h5,g=h6,h=h7;
    for (let t = 0; t < 64; t++) {
      const s1 = rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch = (e&f)^(~e&g);
      const temp1 = (h + s1 + ch + K[t] + w[t]) >>> 0;
      const s0 = rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj = (a&b)^(a&c)^(b&c);
      const temp2 = (s0 + maj) >>> 0;
      h=g;g=f;f=e;e=(d+temp1)>>>0;d=c;c=b;b=a;a=(temp1+temp2)>>>0;
    }
    h0=(h0+a)>>>0;h1=(h1+b)>>>0;h2=(h2+c)>>>0;h3=(h3+d)>>>0;h4=(h4+e)>>>0;h5=(h5+f)>>>0;h6=(h6+g)>>>0;h7=(h7+h)>>>0;
  }
  const out = new Uint8Array(32); const ov = new DataView(out.buffer);
  ov.setUint32(0,h0);ov.setUint32(4,h1);ov.setUint32(8,h2);ov.setUint32(12,h3);ov.setUint32(16,h4);ov.setUint32(20,h5);ov.setUint32(24,h6);ov.setUint32(28,h7);
  return out;
}
function hmacSha256Hex(secret, message) {
  let key = utf8Bytes(secret);
  if (key.length > 64) key = sha256(key);
  const block = new Uint8Array(64); block.set(key);
  const oPad = new Uint8Array(64); const iPad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) { oPad[i] = block[i] ^ 0x5c; iPad[i] = block[i] ^ 0x36; }
  const msg = utf8Bytes(message);
  const inner = new Uint8Array(64 + msg.length); inner.set(iPad); inner.set(msg, 64);
  const innerHash = sha256(inner);
  const outer = new Uint8Array(96); outer.set(oPad); outer.set(innerHash, 64);
  const mac = sha256(outer);
  let hex = '';
  for (let i = 0; i < mac.length; i++) hex += mac[i].toString(16).padStart(2, '0');
  return hex;
}
const input = $input.first().json;
const { rawBody: _a, signature: _b, ...payload } = input;
if (!payload.timestamp) payload.timestamp = new Date().toISOString();
const secret = ${JSON.stringify(hmacSecret)};
if (!secret || secret.indexOf('PASTE_SAME_SECRET') === 0) {
  throw new Error('HMAC secret missing. Paste N8N_WEBHOOK_HMAC_SECRET into this Code node.');
}
const rawBody = JSON.stringify(payload);
const signature = hmacSha256Hex(secret, \`\${payload.timestamp}.\${rawBody}\`);
return [{ json: { ...payload, rawBody, signature } }];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

const load = w.nodes.find((n) => n.name === "Load Runtime Config");
if (!load) throw new Error("Load Runtime Config missing");
const assignments = load.parameters.assignments.assignments;
function upsert(name, value, id) {
  const row = assignments.find((a) => a.name === name);
  if (row) {
    row.value = value;
    row.type = "string";
  } else {
    assignments.push({ id, name, value, type: "string" });
  }
}
upsert("wordpressBaseUrl", wordpressBaseUrl, "a13");
upsert("wordpressUsername", wordpressUsername, "a14");
upsert("wordpressAppPassword", wordpressAppPassword, "a15");
upsert("wordpressPageStatus", wordpressPageStatus || "publish", "a16");
upsert("wordpressPageTemplate", wordpressPageTemplate || "no-title", "a17");

function ensureNode(name, partial) {
  let node = w.nodes.find((n) => n.name === name);
  if (!node) {
    node = {
      id: partial.id,
      name,
      type: partial.type,
      typeVersion: partial.typeVersion || 2,
      position: partial.position,
      parameters: {},
    };
    w.nodes.push(node);
  }
  Object.assign(node, {
    type: partial.type,
    typeVersion: partial.typeVersion || node.typeVersion || 2,
    position: partial.position || node.position,
    parameters: partial.parameters,
  });
  return node;
}

ensureNode("Upload Package to WordPress", {
  id: "w53-wp-upload",
  type: "n8n-nodes-base.code",
  position: [6200, 40],
  parameters: { jsCode: uploadJs },
});

const buildCb = w.nodes.find((n) => n.name === "Build WP Package Callback");
if (!buildCb) throw new Error("Build WP Package Callback missing");
buildCb.parameters.jsCode = buildWpCallbackJs;
buildCb.position = [6440, 40];

const signCb = w.nodes.find((n) => n.name === "Sign WP Package Callback");
if (signCb) {
  signCb.parameters.jsCode = signHead;
  signCb.position = [6680, 40];
}
const sendCb = w.nodes.find((n) => n.name === "Send WP Package to Dashboard");
if (sendCb) sendCb.position = [6920, 40];
const done = w.nodes.find((n) => n.name === "Design Approved Done");
if (done) {
  done.position = [7160, 40];
  done.parameters = {
    assignments: {
      assignments: [
        {
          id: "d1",
          name: "workflowStatus",
          value:
            "={{ $json.callbackOk ? ($json.result?.wordpress_upload?.ok ? 'ApprovedUploadedToWordPress' : 'ApprovedProductionReady') : 'CallbackFailed' }}",
          type: "string",
        },
        { id: "d2", name: "ok", value: true, type: "boolean" },
        {
          id: "d3",
          name: "wordpressUploadOk",
          value: "={{ Boolean($json.result?.wordpress_upload?.ok) }}",
          type: "boolean",
        },
        {
          id: "d4",
          name: "wordpressPageUrl",
          value: "={{ $json.result?.wordpress_page_url || $json.result?.wordpress_upload?.link || '' }}",
          type: "string",
        },
      ],
    },
    options: {},
  };
}

w.connections["Generate WordPress Package"] = {
  main: [[{ node: "Upload Package to WordPress", type: "main", index: 0 }]],
};
w.connections["Upload Package to WordPress"] = {
  main: [[{ node: "Build WP Package Callback", type: "main", index: 0 }]],
};
w.connections["Build WP Package Callback"] = {
  main: [[{ node: "Sign WP Package Callback", type: "main", index: 0 }]],
};
w.connections["Sign WP Package Callback"] = {
  main: [[{ node: "Send WP Package to Dashboard", type: "main", index: 0 }]],
};
w.connections["Send WP Package to Dashboard"] = {
  main: [[{ node: "Design Approved Done", type: "main", index: 0 }]],
};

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
      wordpressBound: {
        baseUrl: Boolean(wordpressBaseUrl),
        username: Boolean(wordpressUsername),
        appPassword: Boolean(wordpressAppPassword),
        pageStatus: wordpressPageStatus || "draft",
      },
      approvalBranch: [
        "Generate WordPress Package",
        "Upload Package to WordPress",
        "Build WP Package Callback",
        "Sign WP Package Callback",
        "Send WP Package to Dashboard",
        "Design Approved Done",
      ],
    },
    null,
    2,
  ),
);
