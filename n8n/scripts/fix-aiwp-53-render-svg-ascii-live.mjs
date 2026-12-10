/**
 * Fix Render Website Design into PNG stub SVG encoding (em-dash broke base64).
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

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
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const renderJs = `const ctx = items[0].json;
const renderUrl = String(ctx.renderServiceUrl || $('Load Runtime Config').first().json.renderServiceUrl || '').replace(/\\/$/, '');
const secret = String($('Load Runtime Config').first().json.renderServiceSecret || '');
let desktop = null;
let mobile = null;
let renderMode = 'stub';

function svgDataUrl(label, w, h) {
  // ASCII-only text — Unicode breaks the simple btoa path used in n8n Code nodes.
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' +
    '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop stop-color="#0ea5e9"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs>' +
    '<rect width="100%" height="100%" fill="url(#g)"/>' +
    '<rect x="40" y="40" width="' + (w - 80) + '" height="' + (h - 80) + '" rx="24" fill="#0f172a" opacity="0.35"/>' +
    '<text x="50%" y="46%" text-anchor="middle" fill="#f8fafc" font-family="Georgia,serif" font-size="36">' + label + '</text>' +
    '<text x="50%" y="54%" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="18">Stub preview - configure RENDER_SERVICE_URL</text>' +
    '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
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

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const node = w.nodes.find((n) => n.name === "Render Website Design into PNG");
if (!node) throw new Error("Render node missing");
node.parameters.jsCode = renderJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(JSON.stringify({ ok: true, fixed: "Render Website Design into PNG" }, null, 2));
