/**
 * Restore AIWP 53 post-Wait branches and add Approved → production HTML/CSS/JS
 * (WordPress-uploadable package) in the SAME workflow.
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

const openaiKey = (app.OPENAI_API_KEY || mt.OPENAI_API_KEY || "").trim();
const geminiKey = (
  app.GEMINI_API_KEY ||
  mt.GEMINI_API_KEY ||
  ""
).trim();
const anthropicKey = (app.ANTHROPIC_API_KEY || mt.ANTHROPIC_API_KEY || "").trim();
const openaiModel = (app.OPENAI_MODEL || "gpt-4.1").trim();
const geminiModel = (app.GEMINI_MODEL || "gemini-2.0-flash").trim();
const anthropicModel = (app.ANTHROPIC_MODEL || "claude-sonnet-5-5").trim();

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

const hmacSecret = (app.N8N_WEBHOOK_HMAC_SECRET || "").trim();
if (!hmacSecret) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing");

const validateJs = `const trigger = $('Transcript Ready Trigger').first().json;
const body = trigger.body || trigger;
const clientEmail = String(body.clientEmail || body.client_email || '').trim().toLowerCase();
const clientFolderId = String(body.clientFolderId || body.drive_client_folder_id || body.driveFolderId || '').trim();
const transcriptFileId = String(body.transcriptFileId || body.savedDriveFileId || body.drive_transcript_file_id || '').trim();
const transcriptFileName = String(body.transcriptFileName || body.savedFileName || 'Meeting transcript').trim();
if (!clientEmail) throw new Error('clientEmail required');
if (!clientFolderId) throw new Error('clientFolderId required');
if (!transcriptFileId) throw new Error('transcriptFileId required');
const cfg = $('Load Runtime Config').first().json;
const designProvider = String(body.designProvider || body.nextProvider || body.provider || 'anthropic').toLowerCase();
return [{ json: {
  clientEmail, clientFolderId, transcriptFileId, transcriptFileName,
  meetingId: body.meetingId || body.meeting_id || null,
  projectId: body.projectId || body.project_id || null,
  clientId: body.clientId || body.client_id || null,
  generationsFolderId: body.generationsFolderId || body.generations_folder_id || null,
  brandFolderId: body.brandFolderId || body.brand_folder_id || null,
  logosFolderId: body.logosFolderId || body.logos_folder_id || null,
  imagesFolderId: body.imagesFolderId || body.images_folder_id || null,
  contentFolderId: body.contentFolderId || body.content_folder_id || null,
  testimonialsFolderId: body.testimonialsFolderId || body.testimonials_folder_id || null,
  appBaseUrl: String(body.appBaseUrl || cfg.appBaseUrl || '').replace(/\\/$/, ''),
  renderServiceUrl: String(cfg.renderServiceUrl || '').replace(/\\/$/, ''),
  anthropicModel: cfg.anthropicModel || 'claude-sonnet-5-5',
  openaiModel: cfg.openaiModel || 'gpt-4.1',
  geminiModel: cfg.geminiModel || 'gemini-2.0-flash',
  designProvider: ['anthropic','openai','gemini'].includes(designProvider) ? designProvider : 'anthropic',
  regenerate: Boolean(body.regenerate || body.forceRegenerate),
  previousProvider: body.previousProvider || null,
  previousConceptId: body.previousConceptId || body.parentConceptId || null,
  rejectionFeedback: body.rejectionFeedback || body.feedback || null,
  versionNumber: Number(body.versionNumber || body.version_number || 1) || 1,
}}];`;

const mergeJs = `const ctx = $('Prepare Client Context').first().json;
const rows = Array.isArray($input.first().json) ? $input.first().json : [];
if (ctx.regenerate) return [{ json: { ...ctx, skip: false, forceNewVersion: true } }];
const active = rows.find((r) => ['generating','rendering','awaiting_approval','approved','ready'].includes(r.status));
if (active) return [{ json: { ...ctx, skip: true, reason: 'Transcript already processed as design ' + (active.design_version_label || active.id), existingDesignId: active.id } }];
return [{ json: { ...ctx, skip: false } }];`;

const providerHelpers = `
async function callAnthropic(apiKey, model, system, user, maxTokens) {
  const resp = await this.helpers.httpRequest({
    method: 'POST', url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' },
    body: { model, max_tokens: maxTokens, thinking: { type: 'between_tools' }, output_config: { effort: 'medium' }, system, messages: [{ role: 'user', content: user }] },
    json: true,
  });
  return (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
}
async function callOpenAI(apiKey, model, system, user) {
  const resp = await this.helpers.httpRequest({
    method: 'POST', url: 'https://api.openai.com/v1/chat/completions',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
    body: { model, temperature: 0.3, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] },
    json: true,
  });
  return resp.choices?.[0]?.message?.content || '';
}
async function callGemini(apiKey, model, system, user) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(apiKey),
    headers: { 'content-type': 'application/json' },
    body: { contents: [{ role: 'user', parts: [{ text: system + '\\n\\n' + user }] }], generationConfig: { temperature: 0.3, maxOutputTokens: 8192 } },
    json: true,
  });
  return (resp.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\\n');
}
async function callProvider(cfg, provider, system, user, maxTokens) {
  if (provider === 'openai') {
    const apiKey = String(cfg.openaiApiKey || '').trim();
    const model = String(cfg.openaiModel || 'gpt-4.1').trim();
    if (!apiKey) return { text: '', model, liveAi: false, missing: 'OPENAI_API_KEY' };
    return { text: await callOpenAI.call(this, apiKey, model, system, user), model, liveAi: true };
  }
  if (provider === 'gemini') {
    const apiKey = String(cfg.geminiApiKey || '').trim();
    const model = String(cfg.geminiModel || 'gemini-2.0-flash').trim();
    if (!apiKey) return { text: '', model, liveAi: false, missing: 'GEMINI_API_KEY' };
    return { text: await callGemini.call(this, apiKey, model, system, user), model, liveAi: true };
  }
  const apiKey = String(cfg.anthropicApiKey || '').trim();
  const model = String(cfg.anthropicModel || 'claude-sonnet-5-5').trim();
  if (!apiKey) return { text: '', model, liveAi: false, missing: 'ANTHROPIC_API_KEY' };
  return { text: await callAnthropic.call(this, apiKey, model, system, user, maxTokens || 4096), model, liveAi: true };
}
function extractJson(text) {
  const match = String(text || '').match(/\\{[\\s\\S]*\\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}
`;

const requirementsJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || 'anthropic').toLowerCase();
${providerHelpers}
const system = 'You are a senior website strategist. Extract website requirements from meeting transcripts/notes. Use the meeting as the primary source. Do not invent factual business information. Where details are missing, mark them as assumptions. Return STRICT JSON only.';
const user = JSON.stringify({
  task: 'Analyze meeting transcript for website design requirements',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  fields: ['business_name','industry','website_purpose','target_audience','pages_and_sections','colours_and_typography','layout_and_style','services_and_products','cta_buttons','images_and_branding','additional_instructions','assumptions'],
  transcript: String(ctx.transcriptText || '').slice(0, 60000),
}, null, 2);
let requirements;
let liveAi = false;
let model = provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 4096);
  model = out.model;
  liveAi = out.liveAi;
  requirements = extractJson(out.text) || {
    business_name: null, website_purpose: 'Marketing website based on meeting discussion',
    pages_and_sections: ['Home','About','Services','Contact'],
    assumptions: [out.missing ? ('Stub — ' + out.missing + ' missing') : 'No JSON from provider'],
  };
} catch (e) {
  requirements = { business_name: null, website_purpose: 'Marketing website', pages_and_sections: ['Home','About','Services','Contact'], assumptions: ['Provider failed: ' + (e.message || String(e))] };
}
return [{ json: { ...ctx, requirements, liveAi, provider, designProvider: provider, model } }];`;

const designJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
${providerHelpers}
const system = 'You are a professional website designer. Generate a SINGLE self-contained HTML document with embedded CSS that prototypes the website. No external scripts/network assets. Return ONLY the HTML. Visual style should feel distinct for provider=' + provider + '.';
const user = JSON.stringify({ task: 'Create visual website prototype HTML/CSS', requirements: ctx.requirements, clientEmail: ctx.clientEmail, assets: ctx.clientAssets, designProvider: provider, rejectionFeedback: ctx.rejectionFeedback || null }, null, 2);
function stubHtml(title, name) {
  return '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title></head><body style="font-family:Georgia,serif;background:#0f172a;color:#fff;padding:40px"><h1>' + title + '</h1><p>Stub for ' + name + '</p></body></html>';
}
function normalizeHtml(html) {
  let out = String(html || '').trim();
  const fence = out.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) out = fence[1].trim();
  if (!out.toLowerCase().includes('<html')) out = '<!doctype html><html><head><meta charset="utf-8"/><title>Prototype</title></head><body>' + out + '</body></html>';
  return out;
}
const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
let html; let liveAi = false; let model = ctx.model || provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 8192);
  model = out.model; liveAi = out.liveAi;
  html = out.liveAi ? normalizeHtml(out.text) : stubHtml(title, provider);
} catch (e) {
  html = stubHtml(title, provider); liveAi = false;
}
return [{ json: { ...ctx, prototypeHtml: html, liveAi, provider, designProvider: provider, model } }];`;

const prepareSaveJs = `const ctx = items[0].json;
const versionNumber = Number(ctx.versionNumber || 1) || 1;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic');
const label = ctx.designVersionLabel || ('Design_V' + String(versionNumber).padStart(2, '0') + '_' + String(Date.now()).slice(-4));
const spec = { source: 'client_drive_transcript', clientEmail: ctx.clientEmail, transcriptFileId: ctx.transcriptFileId, transcriptFileName: ctx.transcriptFileName, meetingId: ctx.meetingId, requirements: ctx.requirements, designVersionLabel: label, designProvider: provider, provider, model: ctx.model, parentConceptId: ctx.previousConceptId || ctx.parentConceptId || null, rejectionFeedback: ctx.rejectionFeedback || null, generatedAt: new Date().toISOString() };
return [{ json: { ...ctx, designVersionLabel: label, versionNumber, designSpec: spec, provider, designProvider: provider, title: (ctx.requirements && ctx.requirements.business_name) || 'Website design concept', summary: (ctx.requirements && ctx.requirements.website_purpose) || ('Design concept via ' + provider), htmlContent: ctx.prototypeHtml || '', specContent: JSON.stringify(spec, null, 2), pngDataUrl: ctx.desktopPreviewDataUrl || '' } }];`;

const buildCallbackJs = `const ctx = items[0].json;
const resumeUrl = ctx.resumeUrl || null;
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
const contentHash = [ctx.transcriptFileId, ctx.designVersionLabel, provider, String(ctx.versionNumber || 1), String((ctx.prototypeHtml || '').length)].join(':');
return [{ json: {
  event_id: eventId, event_type: 'design.concept.from_client_drive_transcript', schema_version: '1.0.0',
  client_id: null, project_id: null, correlation_id: eventId,
  idempotency_key: 'aiwp53:' + ctx.transcriptFileId + ':' + ctx.designVersionLabel + ':' + provider,
  timestamp, status: 'succeeded', n8n_execution_id: String($execution.id || ''),
  result: {
    design_concept_id: null, create_if_missing: true, force_new_version: true,
    meeting_id: ctx.meetingId, project_id: ctx.projectId, client_email: ctx.clientEmail,
    drive_client_folder_id: ctx.clientFolderId, drive_transcript_file_id: ctx.transcriptFileId,
    drive_transcript_file_name: ctx.transcriptFileName, drive_generation_folder_id: ctx.generationsFolderId,
    design_version_label: ctx.designVersionLabel, version_number: ctx.versionNumber || 1,
    parent_concept_id: ctx.previousConceptId || ctx.parentConceptId || null,
    provider, design_provider: provider, title: ctx.title, summary: ctx.summary,
    prototype_html: ctx.prototypeHtml, desktop_preview_data_url: ctx.desktopPreviewDataUrl,
    mobile_preview_data_url: ctx.mobilePreviewDataUrl, render_mode: ctx.renderMode,
    live_ai: ctx.liveAi, model: ctx.model, content_hash: contentHash, design_spec: ctx.designSpec,
    rejection_feedback: ctx.rejectionFeedback || null, n8n_resume_url: resumeUrl,
    workflow_status: 'awaiting_approval', approval_status: 'pending',
  },
}}];`;

const parseDecisionJs = `const resume = $input.first().json || {};
const prev = $('Save Design To Drive').first().json;
const decision = String(resume.decision || resume.approval || '').toLowerCase();
const approved = decision === 'approved' || decision === 'yes' || decision === 'approve';
const rejected = decision === 'rejected' || decision === 'no' || decision === 'reject';
if (!approved && !rejected) throw new Error('Wait resume missing decision (approved|rejected)');
return [{ json: {
  ...prev,
  decision: approved ? 'approved' : 'rejected',
  rejectionFeedback: resume.feedback || resume.rejectionFeedback || prev.rejectionFeedback || null,
  previousConceptId: resume.conceptId || resume.parentConceptId || prev.previousConceptId || null,
  previousProvider: resume.previousProvider || prev.designProvider || prev.provider || 'anthropic',
  nextProvider: resume.nextProvider || null,
  versionNumber: Number(resume.versionNumber || ((prev.versionNumber || 1) + 1)) || 2,
  parentConceptId: resume.conceptId || resume.parentConceptId || prev.previousConceptId || null,
  approvedConceptId: resume.conceptId || null,
}}];`;

const rotateJs = `const ctx = items[0].json;
const order = ['anthropic', 'openai', 'gemini'];
const previous = String(ctx.previousProvider || ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
let next = String(ctx.nextProvider || '').toLowerCase();
if (!order.includes(next)) {
  const i = order.indexOf(previous);
  next = order[(i >= 0 ? i + 1 : 1) % order.length];
}
const versionNumber = Number(ctx.versionNumber || 2) || 2;
const designVersionLabel = 'Design_V' + String(versionNumber).padStart(2, '0') + '_' + next.slice(0, 3) + '_' + String(Date.now()).slice(-4);
return [{ json: { ...ctx, regenerate: true, forceNewVersion: true, designProvider: next, provider: next, previousProvider: previous, versionNumber, designVersionLabel, previousConceptId: ctx.previousConceptId || ctx.parentConceptId || null, parentConceptId: ctx.previousConceptId || ctx.parentConceptId || null } }];`;

const productionJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.previousProvider || ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
${providerHelpers}
const system = 'You are a senior frontend engineer preparing a WordPress-ready website package. Return STRICT JSON only with keys: html, css, javascript, wordpress_instructions, page_title. html must be a full HTML document body-friendly page (can include full document). css and javascript must be complete standalone files (no markdown). javascript must be vanilla JS. Do not invent business facts beyond the approved requirements/prototype. Make production-quality, responsive markup suitable for uploading to WordPress (Custom HTML block or static theme files).';
const user = JSON.stringify({
  task: 'Generate production HTML/CSS/JS package for WordPress upload after design approval',
  provider,
  requirements: ctx.requirements,
  approvedPrototypeHtml: String(ctx.prototypeHtml || '').slice(0, 80000),
  designVersionLabel: ctx.designVersionLabel,
  clientEmail: ctx.clientEmail,
}, null, 2);

function fallbackPackage() {
  // Prefer the approved interactive prototype when AI packaging fails — that
  // HTML is already self-contained with embedded CSS (not the rushed stub).
  const approved = String(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '').trim();
  if (approved && /<html[\\s>]/i.test(approved)) {
    return {
      html: approved,
      css: '/* styles embedded in approved prototype */',
      javascript: '/* scripts embedded in approved prototype */',
      wordpress_instructions: 'Approved prototype HTML preserved for WordPress upload (Custom HTML / Elementor).',
      page_title: (ctx.requirements && ctx.requirements.business_name) || ctx.title || 'Approved website',
    };
  }
  const title = (ctx.requirements && ctx.requirements.business_name) || ctx.title || 'Approved website';
  const css = 'body{margin:0;font-family:Georgia,serif;background:#0b1220;color:#f8fafc}header,footer{padding:28px 40px;background:#020617}main{padding:48px 40px}h1{font-size:48px;margin:0 0 12px}.cta{display:inline-block;margin-top:20px;padding:12px 20px;background:#38bdf8;color:#082f49;text-decoration:none;border-radius:999px;font-weight:700}.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));margin-top:36px}.card{background:#111827;border-radius:16px;padding:20px}';
  const javascript = 'document.addEventListener("DOMContentLoaded",function(){var y=document.getElementById("year"); if(y) y.textContent=String(new Date().getFullYear());});';
  // Inline CSS/JS so iframe srcDoc and WordPress Custom HTML stay styled.
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' + title + '</title><style>' + css + '</style></head><body><header><strong>' + title + '</strong></header><main><h1>' + title + '</h1><p>Approved design packaged for WordPress upload.</p><a class="cta" href="#contact">Contact</a><section class="grid"><article class="card"><h2>About</h2><p>Replace with client-approved copy.</p></article><article class="card"><h2>Services</h2><p>Replace with services from the meeting.</p></article><article class="card" id="contact"><h2>Contact</h2><p>Add form or contact details.</p></article></section></main><footer>&copy; <span id="year"></span> ' + title + '</footer><script>' + javascript + '</script></body></html>';
  return { html, css, javascript, wordpress_instructions: 'Upload index.html, style.css, and script.js together, or paste wordpress-custom-html.html into a WordPress Custom HTML block.', page_title: title };
}

let pack = null; let liveAi = false; let model = provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 8192);
  model = out.model; liveAi = out.liveAi;
  pack = extractJson(out.text);
  if (!pack || !pack.html) pack = fallbackPackage();
} catch (e) {
  pack = fallbackPackage(); liveAi = false;
}

const html = String(pack.html || '');
const css = String(pack.css || '');
const javascript = String(pack.javascript || '');
const pageTitle = String(pack.page_title || ctx.title || 'Website');
const instructions = String(pack.wordpress_instructions || 'Use index.html + style.css + script.js, or wordpress-custom-html.html in a Custom HTML block.');

// Single-file WordPress Custom HTML (inline assets)
const customHtml =
  '<!-- WordPress Custom HTML / HTML block upload -->\\n' +
  '<style>\\n' + css + '\\n</style>\\n' +
  html.replace(/<link[^>]*href=["\\']style\\.css["\\'][^>]*>/gi, '').replace(/<script[^>]*src=["\\']script\\.js["\\'][^>]*><\\/script>/gi, '') +
  '\\n<script>\\n' + javascript + '\\n</script>\\n';

const readme =
  'WordPress upload package\\n' +
  '=======================\\n' +
  'Generated by AIWP 53 after design approval.\\n' +
  'Agent: ' + provider + ' (' + model + ')\\n' +
  'Version: ' + (ctx.designVersionLabel || '') + '\\n\\n' +
  instructions + '\\n\\n' +
  'Files:\\n' +
  '- index.html\\n- style.css\\n- script.js\\n- wordpress-custom-html.html (paste into WP Custom HTML block)\\n';

return [{ json: {
  ...ctx,
  provider, designProvider: provider, model, liveAi,
  workflowStatus: 'ApprovedProductionReady',
  wordpressPackage: {
    page_title: pageTitle,
    html, css, javascript,
    custom_html: customHtml,
    readme,
    instructions,
    files: [
      { name: 'index.html', mime: 'text/html', content: html },
      { name: 'style.css', mime: 'text/css', content: css },
      { name: 'script.js', mime: 'text/javascript', content: javascript },
      { name: 'wordpress-custom-html.html', mime: 'text/html', content: customHtml },
      { name: 'README.txt', mime: 'text/plain', content: readme },
    ],
  },
}}];`;

const buildWpCallbackJs = `const ctx = items[0].json;
const pack = ctx.wordpressPackage || {};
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
    workflow_status: 'approved_production_ready',
    approval_status: 'approved',
    wordpress_package: pack,
    production_html: pack.html || null,
    production_css: pack.css || null,
    production_javascript: pack.javascript || null,
    wordpress_custom_html: pack.custom_html || null,
    wordpress_readme: pack.readme || null,
    title: pack.page_title || ctx.title,
    summary: 'Approved design packaged as WordPress-ready HTML/CSS/JS',
  },
}}];`;

// Sign node keeps existing HMAC code if present; ensure secret stays.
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

const sendJs = `const item = $input.first().json;
const rawBody = item.rawBody;
if (!rawBody || !item.signature || !item.timestamp) throw new Error('Missing rawBody/signature/timestamp for callback');
const base = String($('Load Runtime Config').first().json.appBaseUrl || '').replace(/\\/$/, '');
if (!base) throw new Error('APP_BASE_URL / NEXT_PUBLIC_APP_URL missing');
const url = base + '/api/webhooks/n8n/callback';
const response = await this.helpers.httpRequest({
  method: 'POST', url,
  headers: {
    'content-type': 'application/json',
    'x-aiwp-timestamp': item.timestamp,
    'x-aiwp-correlation-id': item.correlation_id || '',
    'x-aiwp-signature': item.signature,
    'ngrok-skip-browser-warning': 'true',
  },
  body: rawBody, returnFullResponse: true, ignoreHttpStatusErrors: true,
});
const statusCode = response.statusCode || response.status || 0;
const body = typeof response.body === 'string' ? response.body : JSON.stringify(response.body ?? {});
if (statusCode < 200 || statusCode >= 300) throw new Error('Callback failed HTTP ' + statusCode + ': ' + body.slice(0, 500));
return [{ json: { ...item, callbackStatusCode: statusCode, callbackOk: true } }];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

const load = w.nodes.find((n) => n.name === "Load Runtime Config");
const assignments = load.parameters.assignments.assignments;
function upsert(name, value, id) {
  const row = assignments.find((a) => a.name === name);
  if (row) {
    row.value = value;
    row.type = "string";
  } else assignments.push({ id, name, value, type: "string" });
}
if (anthropicKey) upsert("anthropicApiKey", anthropicKey, "a6");
upsert("anthropicModel", anthropicModel, "a7");
upsert("openaiApiKey", openaiKey, "a9");
upsert("geminiApiKey", geminiKey, "a10");
upsert("openaiModel", openaiModel, "a11");
upsert("geminiModel", geminiModel, "a12");

for (const [name, code] of [
  ["Validate Transcript Payload", validateJs],
  ["Merge Dedupe State", mergeJs],
  ["Claude Website Requirements Analysis", requirementsJs],
  ["Claude Website Design Generation", designJs],
  ["Save Design To Drive", prepareSaveJs],
  ["Build Dashboard Callback", buildCallbackJs],
  ["Sign Callback Next.js", signHead],
  ["Send Design to Dashboard", sendJs],
]) {
  const node = w.nodes.find((n) => n.name === name);
  if (node) node.parameters.jsCode = code;
}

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

ensureNode("Parse Approval Decision", {
  id: "w53-parse-decision",
  type: "n8n-nodes-base.code",
  position: [5600, 144],
  parameters: { jsCode: parseDecisionJs },
});
ensureNode("Approved?", {
  id: "w53-approved-if",
  type: "n8n-nodes-base.if",
  typeVersion: 2,
  position: [5840, 144],
  parameters: {
    conditions: {
      options: {
        caseSensitive: true,
        leftValue: "",
        typeValidation: "strict",
        version: 1,
      },
      conditions: [
        {
          id: "is-approved",
          leftValue: "={{ $json.decision }}",
          rightValue: "approved",
          operator: { type: "string", operation: "equals" },
        },
      ],
      combinator: "and",
    },
    options: {},
  },
});
ensureNode("Rotate Design Agent", {
  id: "w53-rotate-agent",
  type: "n8n-nodes-base.code",
  position: [6080, 280],
  parameters: { jsCode: rotateJs },
});
ensureNode("Generate WordPress Package", {
  id: "w53-wp-package",
  type: "n8n-nodes-base.code",
  position: [6080, 40],
  parameters: { jsCode: productionJs },
});
ensureNode("Build WP Package Callback", {
  id: "w53-wp-callback",
  type: "n8n-nodes-base.code",
  position: [6320, 40],
  parameters: { jsCode: buildWpCallbackJs },
});
ensureNode("Sign WP Package Callback", {
  id: "w53-wp-sign",
  type: "n8n-nodes-base.code",
  position: [6560, 40],
  parameters: { jsCode: signHead },
});
ensureNode("Send WP Package to Dashboard", {
  id: "w53-wp-send",
  type: "n8n-nodes-base.code",
  position: [6800, 40],
  parameters: { jsCode: sendJs },
});
ensureNode("Design Approved Done", {
  id: "w53-approved-done",
  type: "n8n-nodes-base.set",
  typeVersion: 3.4,
  position: [7040, 40],
  parameters: {
    assignments: {
      assignments: [
        { id: "d1", name: "workflowStatus", value: "ApprovedProductionReady", type: "string" },
        { id: "d2", name: "ok", value: true, type: "boolean" },
      ],
    },
    options: {},
  },
});

w.connections["Wait for Approval"] = {
  main: [[{ node: "Parse Approval Decision", type: "main", index: 0 }]],
};
w.connections["Parse Approval Decision"] = {
  main: [[{ node: "Approved?", type: "main", index: 0 }]],
};
w.connections["Approved?"] = {
  main: [
    [{ node: "Generate WordPress Package", type: "main", index: 0 }],
    [{ node: "Rotate Design Agent", type: "main", index: 0 }],
  ],
};
w.connections["Rotate Design Agent"] = {
  main: [
    [
      {
        node: "Claude Website Requirements Analysis",
        type: "main",
        index: 0,
      },
    ],
  ],
};
w.connections["Generate WordPress Package"] = {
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
      openaiBound: Boolean(openaiKey),
      geminiBound: Boolean(geminiKey),
      anthropicBound: Boolean(anthropicKey),
      approvalBranch: [
        "Wait for Approval",
        "Parse Approval Decision",
        "Approved?",
        "Generate WordPress Package",
        "Build WP Package Callback",
        "Sign WP Package Callback",
        "Send WP Package to Dashboard",
        "Design Approved Done",
      ],
      rejectBranch: ["Rotate Design Agent", "Claude Website Requirements Analysis"],
    },
    null,
    2,
  ),
);
