#!/usr/bin/env node
/**
 * Generates importable n8n workflow:
 * AIWP 53 - Transcript to Website Design
 *
 * Triggered by AIWP 52 after a transcript is saved under 01_Meeting_Transcripts.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, "../workflows/AIWP-53-transcript-to-website-design.json");

const signCallbackJs = `function utf8Bytes(str) {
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
const secret = 'PASTE_SAME_SECRET_AS_N8N_WEBHOOK_HMAC_SECRET';
if (!secret || secret.indexOf('PASTE_SAME_SECRET') === 0) {
  throw new Error('HMAC secret missing. Paste N8N_WEBHOOK_HMAC_SECRET into this Code node.');
}
const rawBody = JSON.stringify(payload);
const signature = hmacSha256Hex(secret, \`\${payload.timestamp}.\${rawBody}\`);
return [{ json: { ...payload, rawBody, signature } }];`;

const validateJs = `const root = $input.first().json;
const body = root.body || root;
const clientEmail = String(body.clientEmail || body.client_email || '').trim().toLowerCase();
const clientFolderId = String(body.clientFolderId || body.drive_client_folder_id || body.driveFolderId || '').trim();
const transcriptFileId = String(body.transcriptFileId || body.savedDriveFileId || body.drive_transcript_file_id || '').trim();
const transcriptFileName = String(body.transcriptFileName || body.savedFileName || 'Meeting transcript').trim();
if (!clientEmail) throw new Error('clientEmail required');
if (!clientFolderId) throw new Error('clientFolderId required');
if (!transcriptFileId) throw new Error('transcriptFileId required');
return [{ json: {
  clientEmail,
  clientFolderId,
  transcriptFileId,
  transcriptFileName,
  meetingId: body.meetingId || body.meeting_id || null,
  projectId: body.projectId || body.project_id || null,
  clientId: body.clientId || body.client_id || null,
  generationsFolderId: body.generationsFolderId || body.generations_folder_id || null,
  brandFolderId: body.brandFolderId || body.brand_folder_id || null,
  logosFolderId: body.logosFolderId || body.logos_folder_id || null,
  imagesFolderId: body.imagesFolderId || body.images_folder_id || null,
  contentFolderId: body.contentFolderId || body.content_folder_id || null,
  testimonialsFolderId: body.testimonialsFolderId || body.testimonials_folder_id || null,
  supabaseUrl: body.supabaseUrl || null,
  appBaseUrl: String(body.appBaseUrl || $('Load Runtime Config').first().json.appBaseUrl || '').replace(/\\/$/, ''),
  renderServiceUrl: String($('Load Runtime Config').first().json.renderServiceUrl || '').replace(/\\/$/, ''),
  anthropicModel: $('Load Runtime Config').first().json.anthropicModel || 'claude-sonnet-4-5',
}}];`;

const loadClientJs = `const ctx = items[0].json;
const rows = Array.isArray(items[0].json._supabaseRows) ? items[0].json._supabaseRows : null;
// This node expects previous HTTP result merged in Prepare Client Context
return items;`;

const prepareClientJs = `const ctx = $('Validate Transcript Payload').first().json;
const lookup = $input.first().json;
const rows = Array.isArray(lookup) ? lookup : (lookup.id ? [lookup] : []);
const client = rows[0] || null;
const generationsFolderId = ctx.generationsFolderId || client?.generations_folder_id || null;
const brandFolderId = ctx.brandFolderId || client?.brand_folder_id || null;
const logosFolderId = ctx.logosFolderId || client?.logos_folder_id || null;
const imagesFolderId = ctx.imagesFolderId || client?.images_folder_id || null;
const contentFolderId = ctx.contentFolderId || client?.content_folder_id || null;
const testimonialsFolderId = ctx.testimonialsFolderId || client?.testimonials_folder_id || null;
if (!generationsFolderId) {
  throw new Error('generations_folder_id missing — cannot save to 08_Website_Generations without creating new client folders.');
}
return [{ json: {
  ...ctx,
  resolvedClientId: ctx.clientId || client?.id || null,
  generationsFolderId,
  brandFolderId,
  logosFolderId,
  imagesFolderId,
  contentFolderId,
  testimonialsFolderId,
  displayName: client?.display_name || null,
}}];`;

const dedupeJs = `const ctx = $('Prepare Client Context').first().json;
const rows = Array.isArray($input.first().json) ? $input.first().json : [];
const active = rows.find((r) => ['generating','rendering','awaiting_approval','approved','ready'].includes(r.status));
if (active) {
  return [{ json: { ...ctx, skip: true, reason: 'Transcript already processed as design ' + (active.design_version_label || active.id), existingDesignId: active.id } }];
}
return [{ json: { ...ctx, skip: false } }];`;

const retrieveTranscriptJs = `const ctx = $('Not Duplicate?').first().json;
const meta = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
  method: 'GET',
  url: 'https://www.googleapis.com/drive/v3/files/' + ctx.transcriptFileId,
  qs: { fields: 'id,name,mimeType,parents', supportsAllDrives: true },
  json: true,
});
const mime = String(meta.mimeType || meta.mime_type || '');
const parents = Array.isArray(meta.parents) ? meta.parents : [];
if (ctx.clientFolderId && parents.length && !parents.includes(ctx.clientFolderId)) {
  // Soft check: transcript should live under the client tree (01_Meeting_Transcripts parent is nested).
  // We only hard-fail if parents are known and clearly unrelated when transcriptsFolderId is provided.
}
let text = '';
if (mime === 'application/vnd.google-apps.document') {
  text = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
    method: 'GET',
    url: 'https://www.googleapis.com/drive/v3/files/' + ctx.transcriptFileId + '/export',
    qs: { mimeType: 'text/plain' },
    encoding: 'text',
    json: false,
  });
} else {
  text = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
    method: 'GET',
    url: 'https://www.googleapis.com/drive/v3/files/' + ctx.transcriptFileId,
    qs: { alt: 'media', supportsAllDrives: true },
    encoding: 'text',
    json: false,
  });
}
if (typeof text !== 'string') {
  if (text?.body) text = String(text.body);
  else text = JSON.stringify(text);
}
text = String(text || '').trim();
if (!text) throw new Error('Empty transcript content for file ' + ctx.transcriptFileId);
return [{ json: {
  ...ctx,
  transcriptText: text.slice(0, 120000),
  transcriptMimeType: mime,
  transcriptCharCount: text.length,
  transcriptParents: parents,
}}];`;

const collectAssetsJs = `const ctx = $('Retrieve Google Drive Transcript').first().json;
const folders = [
  { key: 'brand', id: ctx.brandFolderId },
  { key: 'logos', id: ctx.logosFolderId },
  { key: 'testimonials', id: ctx.testimonialsFolderId },
  { key: 'images', id: ctx.imagesFolderId },
  { key: 'content', id: ctx.contentFolderId },
].filter((f) => f.id);
const assets = { brand: [], logos: [], testimonials: [], images: [], content: [] };
for (const folder of folders) {
  try {
    const res = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
      method: 'GET',
      url: 'https://www.googleapis.com/drive/v3/files',
      qs: {
        q: "'" + folder.id + "' in parents and trashed = false",
        pageSize: 10,
        fields: 'files(id,name,mimeType,webViewLink)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      },
      json: true,
    });
    assets[folder.key] = (res.files || []).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, webViewLink: f.webViewLink || null }));
  } catch (e) {
    assets[folder.key] = [];
  }
}
return [{ json: { ...ctx, clientAssets: assets } }];`;

const claudeAnalyzeJs = `const ctx = items[0].json;
const apiKey = String($('Load Runtime Config').first().json.anthropicApiKey || '').trim();
const model = ctx.anthropicModel || 'claude-sonnet-4-5';
const system = 'You are a senior website strategist. Extract website requirements from meeting transcripts/notes. Use the meeting as the primary source. Do not invent factual business information. Where details are missing, mark them as assumptions. Return STRICT JSON only.';
const user = JSON.stringify({
  task: 'Analyze meeting transcript for website design requirements',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  fields: ['business_name','industry','website_purpose','target_audience','pages_and_sections','colours_and_typography','layout_and_style','services_and_products','cta_buttons','images_and_branding','additional_instructions','assumptions'],
  transcript: ctx.transcriptText.slice(0, 60000),
}, null, 2);

let requirements;
let liveAi = false;
if (!apiKey) {
  requirements = {
    business_name: null,
    industry: null,
    website_purpose: 'Marketing website based on meeting discussion',
    target_audience: null,
    pages_and_sections: ['Home','About','Services','Contact'],
    colours_and_typography: { note: 'Stub — Anthropic key not configured in n8n' },
    layout_and_style: 'Modern clean hero + services grid + footer',
    services_and_products: [],
    cta_buttons: ['Contact us'],
    images_and_branding: ctx.clientAssets,
    additional_instructions: [],
    assumptions: ['Stub analysis until ANTHROPIC_API_KEY is available in n8n'],
  };
} else {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: {
      model,
      max_tokens: 2500,
      temperature: 0.2,
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  const text = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
  const match = text.match(/\\{[\\s\\S]*\\}/);
  requirements = match ? JSON.parse(match[0]) : { raw: text };
  liveAi = true;
}
return [{ json: { ...ctx, requirements, liveAi, provider: 'anthropic', model } }];`;

const claudeDesignJs = `const ctx = items[0].json;
const apiKey = String($('Load Runtime Config').first().json.anthropicApiKey || '').trim();
const model = ctx.model || 'claude-sonnet-4-5';
const system = 'You are a professional website designer and UI/UX specialist. Generate a SINGLE self-contained HTML document with embedded CSS that visually prototypes the proposed website (header, nav, hero, sections, CTAs, footer). No external scripts or network assets. Do not invent factual business claims beyond the requirements JSON. Return ONLY the HTML document.';
const user = JSON.stringify({
  task: 'Create lightweight visual website prototype HTML/CSS for PNG screenshotting',
  requirements: ctx.requirements,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
}, null, 2);

let html;
let liveAi = ctx.liveAi;
if (!apiKey) {
  const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
  html = '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title><style>body{margin:0;font-family:Georgia,serif;background:#0b1220;color:#f8fafc}header{padding:56px 40px;background:linear-gradient(135deg,#0ea5e9,#0369a1)}h1{margin:0;font-size:48px}nav{display:flex;gap:16px;padding:16px 40px;background:#020617}nav span{opacity:.85}main{padding:40px;display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}section{background:#111827;border-radius:16px;padding:24px}.cta{display:inline-block;margin-top:16px;padding:12px 20px;background:#fbbf24;color:#111;border-radius:999px;text-decoration:none;font-weight:700}footer{padding:32px 40px;opacity:.7}</style></head><body><nav><span>Home</span><span>Services</span><span>About</span><span>Contact</span></nav><header><h1>' + title + '</h1><p>Concept generated from meeting transcript (stub AI until Anthropic is configured).</p><a class="cta" href="#">Contact us</a></header><main><section><h2>Services</h2><p>Derived from meeting discussion.</p></section><section><h2>About</h2><p>No invented business facts.</p></section><section><h2>Contact</h2><p>Form placeholder.</p></section></main><footer>Design preview only — not production code.</footer></body></html>';
  liveAi = false;
} else {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: {
      model,
      max_tokens: 4000,
      temperature: 0.4,
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  const text = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
  html = text.replace(/^\\\`\\\`\\\`html\\s*/i, '').replace(/\\\`\\\`\\\`\\s*$/i, '').trim();
  if (!/^<!doctype html>/i.test(html) && !/^<html/i.test(html)) {
    html = '<!doctype html><html><head><meta charset="utf-8"/></head><body>' + html + '</body></html>';
  }
  liveAi = true;
}
return [{ json: { ...ctx, prototypeHtml: html, liveAi } }];`;

const renderPngJs = `const ctx = items[0].json;
const renderUrl = String(ctx.renderServiceUrl || '').replace(/\\/$/, '');
const secret = String($('Load Runtime Config').first().json.renderServiceSecret || '');
let desktop = null;
let mobile = null;
let renderMode = 'stub';

function svgDataUrl(label, w, h) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0ea5e9"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><rect x="40" y="40" width="'+(w-80)+'" height="'+(h-80)+'" rx="24" fill="#0f172a" opacity="0.35"/><text x="50%" y="46%" text-anchor="middle" fill="#f8fafc" font-family="Georgia,serif" font-size="36">'+label+'</text><text x="50%" y="54%" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="18">Stub preview — configure RENDER_SERVICE_URL</text></svg>';
  const bytes = [];
  for (let i = 0; i < svg.length; i++) bytes.push(svg.charCodeAt(i) & 0xff);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'data:image/svg+xml;base64,' + btoa(bin);
}

if (renderUrl) {
  try {
    const headers = { 'content-type': 'application/json' };
    if (secret) headers['x-aiwp-qa-secret'] = secret;
    const resp = await this.helpers.httpRequest({
      method: 'POST',
      url: renderUrl + '/render-html',
      headers,
      body: { html: ctx.prototypeHtml },
      json: true,
    });
    const previews = resp.previews || [];
    desktop = (previews.find((p) => p.viewport === 'desktop') || {}).data_url || resp.desktop_preview_data_url || null;
    mobile = (previews.find((p) => p.viewport === 'mobile') || {}).data_url || resp.mobile_preview_data_url || null;
    renderMode = resp.render_mode || 'live';
  } catch (e) {
    renderMode = 'failed';
  }
}
if (!desktop) { desktop = svgDataUrl('Desktop concept', 1440, 900); if (renderMode === 'live') renderMode = 'stub'; }
if (!mobile) { mobile = svgDataUrl('Mobile concept', 390, 844); }

return [{ json: { ...ctx, desktopPreviewDataUrl: desktop, mobilePreviewDataUrl: mobile, renderMode } }];`;

const saveDriveJs = `const ctx = items[0].json;
const supabaseUrl = String($('Load Runtime Config').first().json.supabaseUrl || ctx.supabaseUrl || '').replace(/\\/$/, '');
const supabaseKey = String($('Load Runtime Config').first().json.supabaseKey || '');

// Determine next version label Design_V00N by listing existing folders
let versionNumber = 1;
try {
  const listed = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
    method: 'GET',
    url: 'https://www.googleapis.com/drive/v3/files',
    qs: {
      q: "'" + ctx.generationsFolderId + "' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
      pageSize: 100,
      fields: 'files(id,name)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    },
    json: true,
  });
  const nums = (listed.files || []).map((f) => {
    const m = String(f.name || '').match(/Design_V(\\d+)/i);
    return m ? parseInt(m[1], 10) : 0;
  });
  versionNumber = (nums.length ? Math.max(...nums) : 0) + 1;
} catch (e) {
  versionNumber = 1;
}
const label = 'Design_V' + String(versionNumber).padStart(3, '0');

const folder = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
  method: 'POST',
  url: 'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true',
  body: {
    name: label,
    mimeType: 'application/vnd.google-apps.folder',
    parents: [ctx.generationsFolderId],
  },
  json: true,
});

const designFolderId = folder.id;
const spec = {
  version: label,
  version_number: versionNumber,
  client_email: ctx.clientEmail,
  meeting_id: ctx.meetingId,
  project_id: ctx.projectId,
  transcript_file_id: ctx.transcriptFileId,
  transcript_file_name: ctx.transcriptFileName,
  requirements: ctx.requirements,
  render_mode: ctx.renderMode,
  live_ai: ctx.liveAi,
  generated_at: new Date().toISOString(),
};

async function uploadMultipart(name, mimeType, content) {
  const boundary = 'aiwp53_' + Date.now();
  const meta = JSON.stringify({ name, parents: [designFolderId] });
  const body =
    '--' + boundary + '\\r\\n' +
    'Content-Type: application/json; charset=UTF-8\\r\\n\\r\\n' +
    meta + '\\r\\n' +
    '--' + boundary + '\\r\\n' +
    'Content-Type: ' + mimeType + '\\r\\n\\r\\n' +
    content + '\\r\\n' +
    '--' + boundary + '--';
  return this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
    method: 'POST',
    url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
    headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
    body,
    json: true,
  });
}

const htmlFile = await uploadMultipart.call(this, 'prototype.html', 'text/html', ctx.prototypeHtml);
const specFile = await uploadMultipart.call(this, 'design-specification.json', 'application/json', JSON.stringify(spec, null, 2));

let pngFileId = null;
const dataUrl = ctx.desktopPreviewDataUrl || '';
const b64 = dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : null;
if (b64 && !dataUrl.startsWith('data:image/svg')) {
  const binary = Buffer.from(b64, 'base64');
  const boundary = 'aiwp53png_' + Date.now();
  const meta = JSON.stringify({ name: 'website-design.png', parents: [designFolderId] });
  // n8n may not support raw binary multipart easily in all runtimes; store PNG via media upload when Buffer exists
  try {
    const bodyBuf = Buffer.concat([
      Buffer.from('--' + boundary + '\\r\\nContent-Type: application/json; charset=UTF-8\\r\\n\\r\\n' + meta + '\\r\\n--' + boundary + '\\r\\nContent-Type: image/png\\r\\n\\r\\n', 'utf8'),
      binary,
      Buffer.from('\\r\\n--' + boundary + '--', 'utf8'),
    ]);
    const pngRes = await this.helpers.httpRequestWithAuthentication.call(this, 'googleDriveOAuth2Api', {
      method: 'POST',
      url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body: bodyBuf,
      json: true,
    });
    pngFileId = pngRes.id;
  } catch (e) {
    pngFileId = null;
  }
}

if (supabaseUrl && supabaseKey && ctx.resolvedClientId) {
  try {
    await this.helpers.httpRequest({
      method: 'POST',
      url: supabaseUrl + '/rest/v1/files',
      headers: {
        apikey: supabaseKey,
        Authorization: 'Bearer ' + supabaseKey,
        Prefer: 'resolution=merge-duplicates,return=minimal',
        'Content-Type': 'application/json',
      },
      qs: { on_conflict: 'drive_file_id' },
      body: {
        client_id: ctx.resolvedClientId,
        meeting_id: ctx.meetingId,
        drive_file_id: designFolderId,
        drive_folder_id: ctx.generationsFolderId,
        file_name: label,
        mime_type: 'application/vnd.google-apps.folder',
        category: 'website_generation',
      },
      json: true,
    });
  } catch (e) {}
}

return [{ json: {
  ...ctx,
  designVersionLabel: label,
  versionNumber,
  driveDesignFolderId: designFolderId,
  driveHtmlFileId: htmlFile.id,
  driveSpecFileId: specFile.id,
  drivePngFileId: pngFileId,
  designSpec: spec,
  title: (ctx.requirements && ctx.requirements.business_name) || 'Website design concept',
  summary: (ctx.requirements && ctx.requirements.website_purpose) || 'Design concept from meeting transcript',
}}];`;

const buildCallbackJs = `const ctx = items[0].json;
const resumeUrl = ctx.resumeUrl || null;
function uuidv4() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20);
}
const eventId = uuidv4();
const timestamp = new Date().toISOString();
const contentHash = [
  ctx.transcriptFileId,
  ctx.designVersionLabel,
  String((ctx.prototypeHtml || '').length),
].join(':');

return [{ json: {
  event_id: eventId,
  event_type: 'design.concept.from_client_drive_transcript',
  schema_version: '1.0.0',
  // Resolve client in the dashboard by email — AIWP 52 client IDs may be a different Supabase project.
  client_id: null,
  project_id: null,
  correlation_id: eventId,
  idempotency_key: 'aiwp53:' + ctx.transcriptFileId + ':' + ctx.designVersionLabel,
  timestamp,
  status: 'succeeded',
  n8n_execution_id: String($execution.id || ''),
  result: {
    design_concept_id: ctx.dashboardConceptId || null,
    create_if_missing: true,
    meeting_id: ctx.meetingId,
    project_id: ctx.projectId,
    client_email: ctx.clientEmail,
    drive_client_folder_id: ctx.clientFolderId,
    drive_transcript_file_id: ctx.transcriptFileId,
    drive_transcript_file_name: ctx.transcriptFileName,
    drive_generation_folder_id: ctx.generationsFolderId,
    drive_design_folder_id: ctx.driveDesignFolderId,
    drive_png_file_id: ctx.drivePngFileId,
    design_version_label: ctx.designVersionLabel,
    version_number: ctx.versionNumber,
    title: ctx.title,
    summary: ctx.summary,
    prototype_html: ctx.prototypeHtml,
    desktop_preview_data_url: ctx.desktopPreviewDataUrl,
    mobile_preview_data_url: ctx.mobilePreviewDataUrl,
    render_mode: ctx.renderMode,
    live_ai: ctx.liveAi,
    model: ctx.model,
    content_hash: contentHash,
    design_spec: ctx.designSpec,
    n8n_resume_url: resumeUrl,
    workflow_status: 'awaiting_approval',
    approval_status: 'pending',
  },
}}];`;

const sendCallbackJs = `const item = $input.first().json;
const rawBody = item.rawBody;
if (!rawBody || !item.signature || !item.timestamp) {
  throw new Error('Missing rawBody/signature/timestamp for callback');
}
const base = String($('Load Runtime Config').first().json.appBaseUrl || '').replace(/\\/$/, '');
if (!base) throw new Error('APP_BASE_URL / NEXT_PUBLIC_APP_URL missing');
const url = base + '/api/webhooks/n8n/callback';
const response = await this.helpers.httpRequest({
  method: 'POST',
  url,
  headers: {
    'content-type': 'application/json',
    'x-aiwp-timestamp': item.timestamp,
    'x-aiwp-correlation-id': item.correlation_id || '',
    'x-aiwp-signature': item.signature,
    'ngrok-skip-browser-warning': 'true',
  },
  body: rawBody,
  returnFullResponse: true,
  ignoreHttpStatusErrors: true,
});
const statusCode = response.statusCode || response.status || 0;
const body =
  typeof response.body === 'string'
    ? response.body
    : JSON.stringify(response.body ?? {});
if (statusCode < 200 || statusCode >= 300) {
  throw new Error('Callback failed HTTP ' + statusCode + ': ' + body.slice(0, 500));
}
return [{ json: { ...item, callbackStatusCode: statusCode, callbackOk: true } }];`;

const prepareWaitJs = `const ctx = $('Save Design To Drive').first().json;
// n8n Wait (webhook resume) exposes resume URL on the Wait node after it is reached.
// We store a placeholder here; the Wait node below is configured for webhook resume.
// Many n8n versions provide $execution.resumeUrl when Wait is webhook-based.
let resumeUrl = null;
try {
  resumeUrl = $execution.resumeUrl || null;
} catch (e) {
  resumeUrl = null;
}
if (!resumeUrl) {
  // Fallback pattern used by self-hosted n8n: webhook waiting URL for this execution
  const base = String($('Load Runtime Config').first().json.n8nBaseUrl || '').replace(/\\/$/, '');
  if (base) resumeUrl = base + '/webhook-waiting/' + $execution.id;
}
return [{ json: { ...ctx, resumeUrl, workflowStatus: 'Awaiting Approval' } }];`;

function node(partial) {
  return {
    typeVersion: partial.typeVersion ?? 2,
    position: partial.position,
    id: partial.id,
    name: partial.name,
    type: partial.type,
    parameters: partial.parameters || {},
    ...(partial.webhookId ? { webhookId: partial.webhookId } : {}),
    ...(partial.credentials ? { credentials: partial.credentials } : {}),
    ...(partial.notes ? { notes: partial.notes } : {}),
    ...(partial.continueOnFail ? { continueOnFail: true } : {}),
  };
}

const workflow = {
  name: "AIWP 53 - Transcript to Website Design",
  meta: {
    description:
      "Phase 1: After AIWP 52 saves a transcript, analyze with Claude, render PNG via qa-runner, save to 08_Website_Generations, send to dashboard, Wait for approval.",
  },
  settings: { executionOrder: "v1", timezone: "UTC" },
  nodes: [
    node({
      id: "w53-webhook",
      name: "Transcript Ready Trigger",
      type: "n8n-nodes-base.webhook",
      typeVersion: 2,
      webhookId: "aiwp53-transcript-to-website-design",
      position: [0, 300],
      parameters: {
        httpMethod: "POST",
        path: "aiwp/transcript-to-website-design",
        responseMode: "responseNode",
        options: {},
      },
    }),
    node({
      id: "w53-config",
      name: "Load Runtime Config",
      type: "n8n-nodes-base.set",
      typeVersion: 3.4,
      position: [240, 300],
      parameters: {
        assignments: {
          assignments: [
            {
              id: "a1",
              name: "supabaseUrl",
              value: "={{ $vars.SUPABASE_URL || $env.SUPABASE_URL || '' }}",
              type: "string",
            },
            {
              id: "a2",
              name: "supabaseKey",
              value: "={{ $vars.SUPABASE_SERVICE_ROLE_KEY || $env.SUPABASE_SERVICE_ROLE_KEY || '' }}",
              type: "string",
            },
            {
              id: "a3",
              name: "appBaseUrl",
              value: "={{ $vars.APP_BASE_URL || $env.APP_BASE_URL || $env.NEXT_PUBLIC_APP_URL || '' }}",
              type: "string",
            },
            {
              id: "a4",
              name: "renderServiceUrl",
              value: "={{ $vars.RENDER_SERVICE_URL || $env.RENDER_SERVICE_URL || '' }}",
              type: "string",
            },
            {
              id: "a5",
              name: "renderServiceSecret",
              value: "={{ $vars.RENDER_SERVICE_SECRET || $env.RENDER_SERVICE_SECRET || $env.AIWP_QA_RUNNER_SECRET || '' }}",
              type: "string",
            },
            {
              id: "a6",
              name: "anthropicApiKey",
              value: "={{ $vars.ANTHROPIC_API_KEY || $env.ANTHROPIC_API_KEY || '' }}",
              type: "string",
            },
            {
              id: "a7",
              name: "anthropicModel",
              value: "={{ $vars.ANTHROPIC_MODEL || $env.ANTHROPIC_MODEL || 'claude-sonnet-4-5' }}",
              type: "string",
            },
            {
              id: "a8",
              name: "n8nBaseUrl",
              value: "={{ $vars.WEBHOOK_URL || $env.WEBHOOK_URL || $env.N8N_BASE_URL || '' }}",
              type: "string",
            },
          ],
        },
        options: {},
      },
    }),
    node({
      id: "w53-validate",
      name: "Validate Transcript Payload",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [480, 300],
      parameters: { jsCode: validateJs },
    }),
    node({
      id: "w53-respond",
      name: "Respond Accepted",
      type: "n8n-nodes-base.respondToWebhook",
      typeVersion: 1.1,
      position: [720, 120],
      parameters: {
        respondWith: "json",
        responseBody:
          "={{ { accepted: true, transcriptFileId: $json.transcriptFileId, clientEmail: $json.clientEmail, executionId: $execution.id } }}",
        options: {},
      },
    }),
    node({
      id: "w53-lookup-client",
      name: "Identify Client",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4.2,
      position: [720, 300],
      parameters: {
        method: "GET",
        url: "={{ $('Load Runtime Config').item.json.supabaseUrl.replace(/\\/$/, '') + '/rest/v1/clients' }}",
        sendQuery: true,
        queryParameters: {
          parameters: [
            { name: "email_normalized", value: "=eq.{{ $json.clientEmail }}" },
            { name: "select", value: "*" },
            { name: "limit", value: "1" },
          ],
        },
        sendHeaders: true,
        headerParameters: {
          parameters: [
            {
              name: "apikey",
              value: "={{ $('Load Runtime Config').item.json.supabaseKey }}",
            },
            {
              name: "Authorization",
              value: "=Bearer {{ $('Load Runtime Config').item.json.supabaseKey }}",
            },
          ],
        },
        options: {},
      },
    }),
    node({
      id: "w53-prepare-client",
      name: "Prepare Client Context",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [960, 300],
      parameters: { jsCode: prepareClientJs },
    }),
    node({
      id: "w53-dedupe-lookup",
      name: "Check Existing Design",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4.2,
      position: [1200, 300],
      continueOnFail: true,
      parameters: {
        method: "GET",
        url: "={{ $('Load Runtime Config').item.json.supabaseUrl.replace(/\\/$/, '') + '/rest/v1/design_concepts' }}",
        sendQuery: true,
        queryParameters: {
          parameters: [
            { name: "drive_transcript_file_id", value: "=eq.{{ $json.transcriptFileId }}" },
            { name: "select", value: "id,status,design_version_label" },
            { name: "limit", value: "5" },
          ],
        },
        sendHeaders: true,
        headerParameters: {
          parameters: [
            {
              name: "apikey",
              value: "={{ $('Load Runtime Config').item.json.supabaseKey }}",
            },
            {
              name: "Authorization",
              value: "=Bearer {{ $('Load Runtime Config').item.json.supabaseKey }}",
            },
          ],
        },
        options: { response: { response: { neverError: true } } },
      },
    }),
    node({
      id: "w53-dedupe",
      name: "Merge Dedupe State",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [1440, 300],
      parameters: { jsCode: dedupeJs },
    }),
    node({
      id: "w53-if-dup",
      name: "Not Duplicate?",
      type: "n8n-nodes-base.if",
      typeVersion: 2.2,
      position: [1680, 300],
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "strict" },
          conditions: [
            {
              id: "not-skip",
              leftValue: "={{ $json.skip }}",
              rightValue: true,
              operator: { type: "boolean", operation: "notEquals" },
            },
          ],
          combinator: "and",
        },
        options: {},
      },
    }),
    node({
      id: "w53-retrieve",
      name: "Retrieve Google Drive Transcript",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [1920, 220],
      credentials: {
        googleDriveOAuth2Api: {
          id: "REPLACE_GOOGLE_DRIVE_CRED_ID",
          name: "Google Drive account",
        },
      },
      parameters: { jsCode: retrieveTranscriptJs },
      notes: "Exports Google Docs as text/plain; downloads notes/txt via alt=media.",
    }),
    node({
      id: "w53-assets",
      name: "Retrieve Relevant Client Assets",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [2160, 220],
      credentials: {
        googleDriveOAuth2Api: {
          id: "REPLACE_GOOGLE_DRIVE_CRED_ID",
          name: "Google Drive account",
        },
      },
      parameters: { jsCode: collectAssetsJs },
    }),
    node({
      id: "w53-analyze",
      name: "Claude Website Requirements Analysis",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [2880, 220],
      parameters: { jsCode: claudeAnalyzeJs },
      notes: "Uses Anthropic Messages API via n8n. Stub when ANTHROPIC_API_KEY missing.",
    }),
    node({
      id: "w53-design",
      name: "Claude Website Design Generation",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [3120, 220],
      parameters: { jsCode: claudeDesignJs },
    }),
    node({
      id: "w53-render",
      name: "Render Website Design into PNG",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [3360, 220],
      parameters: { jsCode: renderPngJs },
      notes: "Calls qa-runner /render-html when RENDER_SERVICE_URL is set; otherwise stub SVG.",
    }),
    node({
      id: "w53-save",
      name: "Save Design To Drive",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [3600, 220],
      credentials: {
        googleDriveOAuth2Api: {
          id: "REPLACE_GOOGLE_DRIVE_CRED_ID",
          name: "Google Drive account",
        },
      },
      parameters: { jsCode: saveDriveJs },
    }),
    node({
      id: "w53-prepare-wait",
      name: "Prepare Resume URL",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [3840, 220],
      parameters: { jsCode: prepareWaitJs },
    }),
    node({
      id: "w53-callback-build",
      name: "Build Dashboard Callback",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [4080, 220],
      parameters: { jsCode: buildCallbackJs },
    }),
    node({
      id: "w53-sign",
      name: "Sign Callback Next.js",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [4320, 220],
      parameters: { jsCode: signCallbackJs },
      notes: "Paste N8N_WEBHOOK_HMAC_SECRET. Do not commit the real secret.",
    }),
    node({
      id: "w53-callback",
      name: "Send Design to Dashboard",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [4560, 220],
      parameters: { jsCode: sendCallbackJs },
      notes: "Posts signed raw JSON body to Next.js /api/webhooks/n8n/callback.",
    }),
    node({
      id: "w53-status",
      name: "Update Status to Awaiting Approval",
      type: "n8n-nodes-base.code",
      typeVersion: 2,
      position: [4800, 220],
      parameters: {
        jsCode: `const prev = $('Prepare Resume URL').first().json;
return [{ json: {
  ok: true,
  workflowStatus: 'Awaiting Approval',
  clientEmail: prev.clientEmail,
  designVersionLabel: prev.designVersionLabel,
  transcriptFileId: prev.transcriptFileId,
  driveDesignFolderId: prev.driveDesignFolderId,
  resumeUrlStored: Boolean(prev.resumeUrl),
  message: 'Design sent to dashboard. Entering Wait for approval (Phase 2 resumes this execution).',
}}];`,
      },
    }),
    node({
      id: "w53-wait",
      name: "Wait for Approval",
      type: "n8n-nodes-base.wait",
      typeVersion: 1.1,
      webhookId: "aiwp53-wait-approval",
      position: [5040, 220],
      parameters: {
        resume: "webhook",
        options: {},
      },
      notes: "Phase 1 ends here. Phase 2 will POST to the resume URL after Yes/No.",
    }),
    node({
      id: "w53-sticky",
      name: "Setup Note",
      type: "n8n-nodes-base.stickyNote",
      typeVersion: 1,
      position: [-320, 80],
      parameters: {
        content:
          "## AIWP 53 — Transcript → Website Design (Phase 1)\\n\\n1. Import this workflow and activate it\\n2. Attach Google Drive OAuth on Drive nodes\\n3. Paste HMAC secret into Sign Callback\\n4. Set env/vars: SUPABASE_*, APP_BASE_URL, ANTHROPIC_API_KEY, RENDER_SERVICE_URL\\n5. Add HTTP Request at end of AIWP 52 → this webhook\\n6. Phase 1 stops at Wait for Approval",
        height: 420,
        width: 360,
      },
    }),
  ],
  connections: {
    "Transcript Ready Trigger": {
      main: [[{ node: "Load Runtime Config", type: "main", index: 0 }]],
    },
    "Load Runtime Config": {
      main: [[{ node: "Validate Transcript Payload", type: "main", index: 0 }]],
    },
    "Validate Transcript Payload": {
      main: [
        [
          { node: "Respond Accepted", type: "main", index: 0 },
          { node: "Identify Client", type: "main", index: 0 },
        ],
      ],
    },
    "Identify Client": {
      main: [[{ node: "Prepare Client Context", type: "main", index: 0 }]],
    },
    "Prepare Client Context": {
      main: [[{ node: "Check Existing Design", type: "main", index: 0 }]],
    },
    "Check Existing Design": {
      main: [[{ node: "Merge Dedupe State", type: "main", index: 0 }]],
    },
    "Merge Dedupe State": {
      main: [[{ node: "Not Duplicate?", type: "main", index: 0 }]],
    },
    "Not Duplicate?": {
      main: [[{ node: "Retrieve Google Drive Transcript", type: "main", index: 0 }], []],
    },
    "Retrieve Google Drive Transcript": {
      main: [[{ node: "Retrieve Relevant Client Assets", type: "main", index: 0 }]],
    },
    "Retrieve Relevant Client Assets": {
      main: [[{ node: "Claude Website Requirements Analysis", type: "main", index: 0 }]],
    },
    "Claude Website Requirements Analysis": {
      main: [[{ node: "Claude Website Design Generation", type: "main", index: 0 }]],
    },
    "Claude Website Design Generation": {
      main: [[{ node: "Render Website Design into PNG", type: "main", index: 0 }]],
    },
    "Render Website Design into PNG": {
      main: [[{ node: "Save Design To Drive", type: "main", index: 0 }]],
    },
    "Save Design To Drive": {
      main: [[{ node: "Prepare Resume URL", type: "main", index: 0 }]],
    },
    "Prepare Resume URL": {
      main: [[{ node: "Build Dashboard Callback", type: "main", index: 0 }]],
    },
    "Build Dashboard Callback": {
      main: [[{ node: "Sign Callback Next.js", type: "main", index: 0 }]],
    },
    "Sign Callback Next.js": {
      main: [[{ node: "Send Design to Dashboard", type: "main", index: 0 }]],
    },
    "Send Design to Dashboard": {
      main: [[{ node: "Update Status to Awaiting Approval", type: "main", index: 0 }]],
    },
    "Update Status to Awaiting Approval": {
      main: [[{ node: "Wait for Approval", type: "main", index: 0 }]],
    },
  },
};

writeFileSync(outPath, JSON.stringify(workflow, null, 2));
console.log("Wrote", outPath);
