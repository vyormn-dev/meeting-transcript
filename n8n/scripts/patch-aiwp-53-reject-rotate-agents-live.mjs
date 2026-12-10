/**
 * AIWP 53: after Wait reject → rotate Claude→GPT→Gemini → new design version → Wait again.
 * Also makes Requirements/Design nodes multi-provider.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(path) {
  const out = {};
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i)] = line.slice(i + 1);
  }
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

const openaiKey = (app.OPENAI_API_KEY || "").trim();
const geminiKey = (app.GEMINI_API_KEY || app.GOOGLE_GENERATIVE_AI_API_KEY || "").trim();
const openaiModel = (app.OPENAI_MODEL || "gpt-4.1").trim();
const geminiModel = (app.GEMINI_MODEL || "gemini-2.0-flash").trim();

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
if (ctx.regenerate) {
  return [{ json: { ...ctx, skip: false, forceNewVersion: true } }];
}
const active = rows.find((r) => ['generating','rendering','awaiting_approval','approved','ready'].includes(r.status));
if (active) {
  return [{ json: { ...ctx, skip: true, reason: 'Transcript already processed as design ' + (active.design_version_label || active.id), existingDesignId: active.id } }];
}
return [{ json: { ...ctx, skip: false } }];`;

const requirementsJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || 'anthropic').toLowerCase();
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

function stubRequirements(note) {
  return {
    business_name: null,
    industry: null,
    website_purpose: 'Marketing website based on meeting discussion',
    target_audience: null,
    pages_and_sections: ['Home','About','Services','Contact'],
    colours_and_typography: { note },
    layout_and_style: 'Modern clean hero + services grid + footer',
    services_and_products: [],
    cta_buttons: ['Contact us'],
    images_and_branding: ctx.clientAssets,
    additional_instructions: ctx.rejectionFeedback ? ['Address rejection feedback: ' + ctx.rejectionFeedback] : [],
    assumptions: [note],
  };
}

async function callAnthropic(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
    },
    body: {
      model,
      max_tokens: 4096,
      thinking: { type: 'between_tools' },
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  return (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
}

async function callOpenAI(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.openai.com/v1/chat/completions',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + apiKey,
    },
    body: {
      model,
      temperature: 0.2,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    },
    json: true,
  });
  return resp.choices?.[0]?.message?.content || '';
}

async function callGemini(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(apiKey),
    headers: { 'content-type': 'application/json' },
    body: {
      contents: [{ role: 'user', parts: [{ text: system + '\\n\\n' + user }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
    },
    json: true,
  });
  const parts = resp.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('\\n');
}

let requirements;
let liveAi = false;
let model = provider;
try {
  if (provider === 'openai') {
    const apiKey = String(cfg.openaiApiKey || '').trim();
    model = String(cfg.openaiModel || ctx.openaiModel || 'gpt-4.1').trim();
    if (!apiKey) requirements = stubRequirements('Stub — OPENAI_API_KEY not configured in n8n');
    else {
      const text = await callOpenAI.call(this, apiKey, model);
      const match = text.match(/\\{[\\s\\S]*\\}/);
      requirements = match ? JSON.parse(match[0]) : { raw: text };
      liveAi = true;
    }
  } else if (provider === 'gemini') {
    const apiKey = String(cfg.geminiApiKey || '').trim();
    model = String(cfg.geminiModel || ctx.geminiModel || 'gemini-2.0-flash').trim();
    if (!apiKey) requirements = stubRequirements('Stub — GEMINI_API_KEY not configured in n8n');
    else {
      const text = await callGemini.call(this, apiKey, model);
      const match = text.match(/\\{[\\s\\S]*\\}/);
      requirements = match ? JSON.parse(match[0]) : { raw: text };
      liveAi = true;
    }
  } else {
    const apiKey = String(cfg.anthropicApiKey || '').trim();
    model = String(cfg.anthropicModel || ctx.anthropicModel || 'claude-sonnet-5-5').trim();
    if (!apiKey) requirements = stubRequirements('Stub — ANTHROPIC_API_KEY not configured in n8n');
    else {
      const text = await callAnthropic.call(this, apiKey, model);
      const match = text.match(/\\{[\\s\\S]*\\}/);
      requirements = match ? JSON.parse(match[0]) : { raw: text };
      liveAi = true;
    }
  }
} catch (e) {
  requirements = stubRequirements('Provider call failed: ' + (e.message || String(e)));
  liveAi = false;
}

return [{ json: { ...ctx, requirements, liveAi, provider, designProvider: provider, model } }];`;

const designJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
const system = 'You are a professional website designer and UI/UX specialist. Generate a SINGLE self-contained HTML document with embedded CSS that visually prototypes the proposed website (header, nav, hero, sections, CTAs, footer). No external scripts or network assets. Do not invent factual business claims beyond the requirements JSON. Return ONLY the HTML document. Make the visual style clearly distinct for provider=' + provider + '.';
const user = JSON.stringify({
  task: 'Create lightweight visual website prototype HTML/CSS for review',
  requirements: ctx.requirements,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
}, null, 2);

function stubHtml(title, providerName) {
  return '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title><style>body{margin:0;font-family:Georgia,serif;background:#0f172a;color:#f8fafc}header,footer{padding:24px 40px;background:#020617}main{padding:48px 40px}h1{font-size:48px;margin:0 0 12px}.hero{min-height:60vh;display:flex;flex-direction:column;justify-content:center}.cta{display:inline-block;margin-top:24px;padding:14px 22px;background:#38bdf8;color:#0f172a;text-decoration:none;border-radius:999px;font-weight:700}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:40px}.card{background:#1e293b;padding:20px;border-radius:16px}.badge{display:inline-block;margin-top:12px;padding:6px 10px;border:1px solid #64748b;border-radius:999px;font-size:12px}</style></head><body><header>Design concept</header><main><section class="hero"><h1>' + title + '</h1><p>Stub prototype for ' + providerName + ' until API key is configured.</p><span class="badge">agent: ' + providerName + '</span><a class="cta" href="#">Get started</a></section><section class="grid"><div class="card">About</div><div class="card">Services</div><div class="card">Contact</div></section></main><footer>AIWP 53 stub</footer></body></html>';
}

async function callAnthropic(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2026-10-21',
    },
    body: {
      model,
      max_tokens: 8192,
      thinking: { type: 'between_tools' },
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  return (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
}

async function callOpenAI(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.openai.com/v1/chat/completions',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer ' + apiKey,
    },
    body: {
      model,
      temperature: 0.4,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    },
    json: true,
  });
  return resp.choices?.[0]?.message?.content || '';
}

async function callGemini(apiKey, model) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(apiKey),
    headers: { 'content-type': 'application/json' },
    body: {
      contents: [{ role: 'user', parts: [{ text: system + '\\n\\n' + user }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: 8192 },
    },
    json: true,
  });
  const parts = resp.candidates?.[0]?.content?.parts || [];
  return parts.map((p) => p.text || '').join('\\n');
}

function normalizeHtml(html) {
  let out = String(html || '').trim();
  const fence = out.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) out = fence[1].trim();
  if (!out.toLowerCase().includes('<html')) {
    out = '<!doctype html><html><head><meta charset="utf-8"/><title>Prototype</title></head><body>' + out + '</body></html>';
  }
  return out;
}

const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
let html;
let liveAi = false;
let model = ctx.model || provider;
try {
  if (provider === 'openai') {
    const apiKey = String(cfg.openaiApiKey || '').trim();
    model = String(cfg.openaiModel || ctx.openaiModel || 'gpt-4.1').trim();
    if (!apiKey) html = stubHtml(title, 'GPT');
    else {
      html = normalizeHtml(await callOpenAI.call(this, apiKey, model));
      liveAi = true;
    }
  } else if (provider === 'gemini') {
    const apiKey = String(cfg.geminiApiKey || '').trim();
    model = String(cfg.geminiModel || ctx.geminiModel || 'gemini-2.0-flash').trim();
    if (!apiKey) html = stubHtml(title, 'Gemini');
    else {
      html = normalizeHtml(await callGemini.call(this, apiKey, model));
      liveAi = true;
    }
  } else {
    const apiKey = String(cfg.anthropicApiKey || '').trim();
    model = String(cfg.anthropicModel || ctx.anthropicModel || 'claude-sonnet-5-5').trim();
    if (!apiKey) html = stubHtml(title, 'Claude');
    else {
      html = normalizeHtml(await callAnthropic.call(this, apiKey, model));
      liveAi = true;
    }
  }
} catch (e) {
  html = stubHtml(title, provider);
  liveAi = false;
}

return [{ json: { ...ctx, prototypeHtml: html, liveAi, provider, designProvider: provider, model } }];`;

const prepareSaveJs = `const ctx = items[0].json;
const versionNumber = Number(ctx.versionNumber || 1) || 1;
const label = ctx.designVersionLabel || ('Design_V' + String(versionNumber).padStart(2, '0') + '_' + String(Date.now()).slice(-4));
const provider = String(ctx.designProvider || ctx.provider || 'anthropic');
const spec = {
  source: 'client_drive_transcript',
  clientEmail: ctx.clientEmail,
  transcriptFileId: ctx.transcriptFileId,
  transcriptFileName: ctx.transcriptFileName,
  meetingId: ctx.meetingId,
  requirements: ctx.requirements,
  designVersionLabel: label,
  designProvider: provider,
  provider,
  model: ctx.model,
  parentConceptId: ctx.previousConceptId || ctx.parentConceptId || null,
  rejectionFeedback: ctx.rejectionFeedback || null,
  generatedAt: new Date().toISOString(),
};
return [{ json: {
  ...ctx,
  designVersionLabel: label,
  versionNumber,
  designSpec: spec,
  provider,
  designProvider: provider,
  title: (ctx.requirements && ctx.requirements.business_name) || 'Website design concept',
  summary: (ctx.requirements && ctx.requirements.website_purpose) || ('Design concept via ' + provider),
  uploadHtmlName: 'prototype.html',
  uploadSpecName: 'design-specification.json',
  uploadPngName: 'website-design.png',
  htmlContent: ctx.prototypeHtml || '',
  specContent: JSON.stringify(spec, null, 2),
  pngDataUrl: ctx.desktopPreviewDataUrl || '',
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
const provider = String(ctx.designProvider || ctx.provider || 'anthropic');
const contentHash = [
  ctx.transcriptFileId,
  ctx.designVersionLabel,
  provider,
  String(ctx.versionNumber || 1),
  String((ctx.prototypeHtml || '').length),
].join(':');

return [{ json: {
  event_id: eventId,
  event_type: 'design.concept.from_client_drive_transcript',
  schema_version: '1.0.0',
  client_id: null,
  project_id: null,
  correlation_id: eventId,
  idempotency_key: 'aiwp53:' + ctx.transcriptFileId + ':' + ctx.designVersionLabel + ':' + provider,
  timestamp,
  status: 'succeeded',
  n8n_execution_id: String($execution.id || ''),
  result: {
    design_concept_id: null,
    create_if_missing: true,
    force_new_version: true,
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
    version_number: ctx.versionNumber || 1,
    parent_concept_id: ctx.previousConceptId || ctx.parentConceptId || null,
    provider,
    design_provider: provider,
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
    rejection_feedback: ctx.rejectionFeedback || null,
    n8n_resume_url: resumeUrl,
    workflow_status: 'awaiting_approval',
    approval_status: 'pending',
  },
}}];`;

const parseDecisionJs = `const resume = $input.first().json || {};
const prev = $('Save Design To Drive').first().json;
const decision = String(resume.decision || resume.approval || '').toLowerCase();
const approved = decision === 'approved' || decision === 'yes' || decision === 'approve';
const rejected = decision === 'rejected' || decision === 'no' || decision === 'reject';
if (!approved && !rejected) {
  throw new Error('Wait resume missing decision (approved|rejected)');
}
return [{ json: {
  ...prev,
  decision: approved ? 'approved' : 'rejected',
  rejectionFeedback: resume.feedback || resume.rejectionFeedback || prev.rejectionFeedback || null,
  previousConceptId: resume.conceptId || resume.parentConceptId || prev.previousConceptId || null,
  previousProvider: resume.previousProvider || prev.designProvider || prev.provider || 'anthropic',
  nextProvider: resume.nextProvider || null,
  versionNumber: Number(resume.versionNumber || ((prev.versionNumber || 1) + 1)) || 2,
  parentConceptId: resume.conceptId || resume.parentConceptId || prev.previousConceptId || null,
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
return [{ json: {
  ...ctx,
  regenerate: true,
  forceNewVersion: true,
  designProvider: next,
  provider: next,
  previousProvider: previous,
  versionNumber,
  designVersionLabel,
  previousConceptId: ctx.previousConceptId || ctx.parentConceptId || null,
  parentConceptId: ctx.previousConceptId || ctx.parentConceptId || null,
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

// Runtime config keys
const load = w.nodes.find((n) => n.name === "Load Runtime Config");
const assignments = load.parameters.assignments.assignments;
function upsertAssign(name, value, id) {
  const existing = assignments.find((a) => a.name === name);
  if (existing) existing.value = value;
  else assignments.push({ id, name, value, type: "string" });
}
upsertAssign("openaiApiKey", openaiKey, "a9");
upsertAssign("geminiApiKey", geminiKey, "a10");
upsertAssign("openaiModel", openaiModel, "a11");
upsertAssign("geminiModel", geminiModel, "a12");

w.nodes.find((n) => n.name === "Validate Transcript Payload").parameters.jsCode = validateJs;
w.nodes.find((n) => n.name === "Merge Dedupe State").parameters.jsCode = mergeJs;
w.nodes.find((n) => n.name === "Claude Website Requirements Analysis").parameters.jsCode = requirementsJs;
w.nodes.find((n) => n.name === "Claude Website Design Generation").parameters.jsCode = designJs;
w.nodes.find((n) => n.name === "Save Design To Drive").parameters.jsCode = prepareSaveJs;
w.nodes.find((n) => n.name === "Build Dashboard Callback").parameters.jsCode = buildCallbackJs;

function ensureNode(name, partial) {
  let node = w.nodes.find((n) => n.name === name);
  if (!node) {
    node = { id: partial.id, name, type: partial.type, typeVersion: partial.typeVersion || 2, position: partial.position, parameters: {} };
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
      options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 1 },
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

ensureNode("Design Approved Done", {
  id: "w53-approved-done",
  type: "n8n-nodes-base.set",
  typeVersion: 3.4,
  position: [6080, 48],
  parameters: {
    assignments: {
      assignments: [
        { id: "d1", name: "workflowStatus", value: "Approved", type: "string" },
        { id: "d2", name: "ok", value: true, type: "boolean" },
      ],
    },
    options: {},
  },
});

ensureNode("Rotate Design Agent", {
  id: "w53-rotate-agent",
  type: "n8n-nodes-base.code",
  position: [6080, 240],
  parameters: { jsCode: rotateJs },
});

// Wire Wait loop
w.connections["Wait for Approval"] = {
  main: [[{ node: "Parse Approval Decision", type: "main", index: 0 }]],
};
w.connections["Parse Approval Decision"] = {
  main: [[{ node: "Approved?", type: "main", index: 0 }]],
};
w.connections["Approved?"] = {
  main: [
    [{ node: "Design Approved Done", type: "main", index: 0 }],
    [{ node: "Rotate Design Agent", type: "main", index: 0 }],
  ],
};
w.connections["Rotate Design Agent"] = {
  main: [[{ node: "Claude Website Requirements Analysis", type: "main", index: 0 }]],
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
      openaiConfigured: Boolean(openaiKey),
      geminiConfigured: Boolean(geminiKey),
      patched: [
        "Validate Transcript Payload",
        "Merge Dedupe State",
        "Claude Website Requirements Analysis",
        "Claude Website Design Generation",
        "Save Design To Drive",
        "Build Dashboard Callback",
        "Parse Approval Decision",
        "Approved?",
        "Rotate Design Agent",
        "Design Approved Done",
      ],
    },
    null,
    2,
  ),
);
