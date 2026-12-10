/**
 * AIWP 53 live — parallel Claude + ChatGPT + Gemini design concepts.
 *
 * - First webhook (no designProvider) fans out three child executions
 * - Each child creates its own Design Review concept
 * - Reject ends the Wait (no provider rotation / second design)
 * - Approve still packages the selected concept
 *
 * Run: node n8n/scripts/patch-aiwp-53-parallel-fanout-live.mjs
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
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing in AIwebsite/.env.local");

const headers = {
  "X-N8N-API-KEY": key,
  Accept: "application/json",
  "Content-Type": "application/json",
};

const validateCode = `const trigger = $('Transcript Ready Trigger').first().json;
const body = trigger.body || trigger;
const clientEmail = String(body.clientEmail || body.client_email || '').trim().toLowerCase();
const clientFolderId = String(body.clientFolderId || body.drive_client_folder_id || body.driveFolderId || '').trim();
const transcriptFileId = String(body.transcriptFileId || body.savedDriveFileId || body.drive_transcript_file_id || '').trim();
const transcriptFileName = String(body.transcriptFileName || body.savedFileName || 'Meeting transcript').trim();
if (!clientEmail) throw new Error('clientEmail required');
if (!clientFolderId) throw new Error('clientFolderId required');
if (!transcriptFileId) throw new Error('transcriptFileId required');
const cfg = $('Load Runtime Config').first().json;

function normalizeProvider(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return null;
  if (raw === 'anthropic' || raw === 'claude') return 'anthropic';
  if (raw === 'openai' || raw === 'gpt' || raw === 'chatgpt') return 'openai';
  if (raw === 'gemini' || raw === 'google' || raw === 'google_gemini') return 'gemini';
  return null;
}

const designProvider = normalizeProvider(body.designProvider || body.design_provider || body.nextProvider || body.provider);
const skipParallelFanout = body.skipParallelFanout === true || body.skip_parallel_fanout === true;
const decision = String(body.decision || '').toLowerCase();
const forceApprovePackage = Boolean(body.forceApprovePackage);
const approveExisting = Boolean(body.approveExisting || (forceApprovePackage && decision === 'approved'));
const regenerate = approveExisting || forceApprovePackage ? false : Boolean(body.regenerate || body.forceRegenerate);
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };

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
  designProvider,
  providerLabel: designProvider ? (providerLabels[designProvider] || designProvider) : null,
  skipParallelFanout,
  regenerate,
  previousProvider: body.previousProvider || null,
  previousConceptId: body.previousConceptId || body.parentConceptId || body.approvedConceptId || null,
  rejectionFeedback: body.rejectionFeedback || body.feedback || null,
  versionNumber: Number(body.versionNumber || body.version_number || 1) || 1,
  websiteId: body.websiteId || body.website_id || null,
  wordpressBaseUrl: String(body.wordpressBaseUrl || body.wordpress_base_url || cfg.wordpressBaseUrl || '').replace(/\\/$/, '') || null,
  wordpressUsername: String(body.wordpressUsername || body.wordpress_username || cfg.wordpressUsername || '').trim() || null,
  wordpressAppPassword: String(body.wordpressAppPassword || body.wordpress_app_password || cfg.wordpressAppPassword || '').trim() || null,
  wordpressPageStatus: String(body.wordpressPageStatus || body.wordpress_page_status || cfg.wordpressPageStatus || 'draft').trim() || 'draft',
  decision: decision || null,
  approveExisting,
  forceApprovePackage,
  approvedConceptId: body.approvedConceptId || body.previousConceptId || body.parentConceptId || null,
  parentConceptId: body.parentConceptId || body.previousConceptId || body.approvedConceptId || null,
  prototypeHtml: body.prototypeHtml || body.prototype_html || body.previousPrototypeHtml || body.previous_prototype_html || null,
  previousPrototypeHtml: body.previousPrototypeHtml || body.previous_prototype_html || body.prototypeHtml || body.prototype_html || null,
  designVersionLabel: body.designVersionLabel || body.design_version_label || null,
  requirements: body.requirements || null,
  contentHash: body.contentHash || body.content_hash || null,
  title: body.title || null,
  rawTriggerBody: body,
}}];`;

const fanOutCode = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const providers = ['anthropic', 'openai', 'gemini'];
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };

// Single-provider child runs, explicit regenerate, or approve/package.
if (ctx.designProvider || ctx.skipParallelFanout || ctx.approveExisting || ctx.forceApprovePackage || ctx.regenerate) {
  const designProvider = ctx.designProvider || 'anthropic';
  return [{ json: {
    ...ctx,
    designProvider,
    provider: designProvider,
    providerLabel: providerLabels[designProvider] || designProvider,
    skip: false,
    parallelFanoutParent: false,
  }}];
}

const base = String(cfg.n8nBaseUrl || '').replace(/\\/$/, '');
if (!base) {
  throw new Error('n8nBaseUrl missing — cannot fan out Claude/ChatGPT/Gemini design runs');
}

const body = ctx.rawTriggerBody && typeof ctx.rawTriggerBody === 'object' ? ctx.rawTriggerBody : {};
const shared = {
  ...body,
  clientEmail: ctx.clientEmail,
  clientFolderId: ctx.clientFolderId,
  transcriptFileId: ctx.transcriptFileId,
  transcriptFileName: ctx.transcriptFileName,
  meetingId: ctx.meetingId,
  projectId: ctx.projectId,
  clientId: ctx.clientId,
  generationsFolderId: ctx.generationsFolderId,
  brandFolderId: ctx.brandFolderId,
  logosFolderId: ctx.logosFolderId,
  imagesFolderId: ctx.imagesFolderId,
  contentFolderId: ctx.contentFolderId,
  testimonialsFolderId: ctx.testimonialsFolderId,
  skipParallelFanout: true,
};

const results = [];
for (const designProvider of providers) {
  try {
    const res = await this.helpers.httpRequest({
      method: 'POST',
      url: base + '/webhook/aiwp/transcript-to-website-design',
      headers: {
        'content-type': 'application/json',
        'ngrok-skip-browser-warning': 'true',
      },
      body: { ...shared, designProvider },
      json: true,
    });
    results.push({ designProvider, providerLabel: providerLabels[designProvider], ok: true, response: res });
  } catch (error) {
    results.push({
      designProvider,
      providerLabel: providerLabels[designProvider],
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

return [{ json: {
  ...ctx,
  skip: true,
  parallelFanoutParent: true,
  fanoutResults: results,
  reason: 'Fanned out to Claude, ChatGPT, and Gemini',
}}];`;

const mergeCode = `const ctx = $('Prepare Client Context').first().json;
const rows = Array.isArray($input.first().json) ? $input.first().json : [];
const provider = ctx.designProvider || 'anthropic';
if (ctx.forceApprovePackage || ctx.approveExisting) {
  return [{ json: { ...ctx, skip: false, approvePackageOnly: true, forceNewVersion: false, regenerate: false } }];
}
if (ctx.regenerate) return [{ json: { ...ctx, skip: false, forceNewVersion: true } }];
const active = rows.find((r) =>
  ['generating','rendering','awaiting_approval','approved','ready'].includes(r.status) &&
  (!r.provider || r.provider === provider)
);
if (active) {
  return [{ json: {
    ...ctx,
    skip: true,
    reason: 'Transcript already has ' + provider + ' design ' + (active.id),
    existingDesignId: active.id,
  }}];
}
return [{ json: { ...ctx, skip: false } }];`;

const rejectDoneCode = `const ctx = items[0].json;
return [{ json: {
  ...ctx,
  rejectionRecorded: true,
  regenerate: false,
  reason: 'Rejection recorded — other Claude/ChatGPT/Gemini concepts remain available. No auto-rotate.',
}}];`;

const callbackCode = `const ctx = items[0].json;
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
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
const providerLabel = ctx.providerLabel || providerLabels[provider] || provider;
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
    provider, design_provider: provider, design_provider_label: providerLabel,
    title: ctx.title || ('Website design concept · ' + providerLabel),
    summary: ctx.summary || ('Design concept from ' + providerLabel),
    prototype_html: ctx.prototypeHtml, desktop_preview_data_url: ctx.desktopPreviewDataUrl,
    mobile_preview_data_url: ctx.mobilePreviewDataUrl, render_mode: ctx.renderMode,
    live_ai: ctx.liveAi, model: ctx.model, content_hash: contentHash, design_spec: ctx.designSpec,
    rejection_feedback: ctx.rejectionFeedback || null, n8n_resume_url: resumeUrl,
    workflow_status: 'awaiting_approval', approval_status: 'pending',
  },
}}];`;

const res = await fetch(`${BASE}/api/v1/workflows/${ID53}`, { headers });
if (!res.ok) throw new Error(`GET workflow failed: ${res.status} ${await res.text()}`);
const wf = await res.json();

function node(name) {
  const n = (wf.nodes || []).find((x) => x.name === name);
  if (!n) throw new Error(`Missing node: ${name}`);
  return n;
}

node("Validate Transcript Payload").parameters.jsCode = validateCode;
node("Merge Dedupe State").parameters.jsCode = mergeCode;
node("Build Dashboard Callback").parameters.jsCode = callbackCode;

const check = node("Check Existing Design");
check.parameters.queryParameters = {
  parameters: [
    {
      name: "drive_transcript_file_id",
      value: "=eq.{{ $json.transcriptFileId }}",
    },
    {
      name: "provider",
      value: "=eq.{{ $json.designProvider }}",
    },
    {
      name: "select",
      value: "id,status,provider",
    },
    {
      name: "limit",
      value: "5",
    },
  ],
};

let fanOut = (wf.nodes || []).find((x) => x.name === "Fan Out Three Providers");
if (!fanOut) {
  fanOut = {
    typeVersion: 2,
    position: [920, 224],
    id: "w53-fanout-providers",
    name: "Fan Out Three Providers",
    type: "n8n-nodes-base.code",
    parameters: { jsCode: fanOutCode },
  };
  wf.nodes.push(fanOut);
} else {
  fanOut.parameters.jsCode = fanOutCode;
}

let shouldContinue = (wf.nodes || []).find(
  (x) => x.name === "Should Continue After Fanout?",
);
if (!shouldContinue) {
  shouldContinue = {
    typeVersion: 2,
    position: [1140, 224],
    id: "w53-fanout-if",
    name: "Should Continue After Fanout?",
    type: "n8n-nodes-base.if",
    parameters: {
      conditions: {
        options: {
          caseSensitive: true,
          leftValue: "",
          typeValidation: "strict",
        },
        conditions: [
          {
            id: "continue-child",
            leftValue: "={{ $json.skip }}",
            rightValue: true,
            operator: { type: "boolean", operation: "notEquals" },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
  };
  wf.nodes.push(shouldContinue);
}

let rejectDone = (wf.nodes || []).find((x) => x.name === "Rejection Recorded Done");
if (!rejectDone) {
  rejectDone = {
    typeVersion: 2,
    position: [3200, 420],
    id: "w53-reject-done",
    name: "Rejection Recorded Done",
    type: "n8n-nodes-base.code",
    parameters: { jsCode: rejectDoneCode },
  };
  wf.nodes.push(rejectDone);
} else {
  rejectDone.parameters.jsCode = rejectDoneCode;
}

// Rewire: Validate → Respond + Fan Out → IF → Identify Client
wf.connections["Validate Transcript Payload"] = {
  main: [
    [
      { node: "Respond Accepted", type: "main", index: 0 },
      { node: "Fan Out Three Providers", type: "main", index: 0 },
    ],
  ],
};
wf.connections["Fan Out Three Providers"] = {
  main: [[{ node: "Should Continue After Fanout?", type: "main", index: 0 }]],
};
wf.connections["Should Continue After Fanout?"] = {
  main: [[{ node: "Identify Client", type: "main", index: 0 }], []],
};

// Reject path: stop rotation
const approved = node("Approved?");
const approvedConn = wf.connections["Approved?"];
if (!approvedConn?.main?.[0]) throw new Error("Approved? connections missing");
// Keep true branch; replace false branch
wf.connections["Approved?"] = {
  main: [
    approvedConn.main[0],
    [{ node: "Rejection Recorded Done", type: "main", index: 0 }],
  ],
};

const respond = node("Respond Accepted");
respond.parameters.responseBody =
  "={{ { accepted: true, transcriptFileId: $json.transcriptFileId, clientEmail: $json.clientEmail, designProvider: $json.designProvider || null, executionId: $execution.id } }}";

const setup = (wf.nodes || []).find((x) => x.name === "Setup Note");
if (setup?.parameters) {
  setup.parameters.content =
    "## AIWP 53 — Transcript → Website Design (parallel agents)\\n\\n1. First webhook (no designProvider) fans out Claude + ChatGPT + Gemini\\n2. Design Review: expand / download PNG-PDF / approve the selected concept\\n3. Approving one supersedes siblings; rejecting one does NOT auto-create the next provider\\n4. Needs ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, n8nBaseUrl";
}

wf.meta = {
  ...(wf.meta || {}),
  description:
    "Transcript → requirements → parallel Claude/ChatGPT/Gemini design concepts → PNG → Design Review. Approve one; siblings superseded. Reject does not rotate providers.",
};

// Keep workflow active
const putBody = {
  name: wf.name,
  nodes: wf.nodes,
  connections: wf.connections,
  // Public API rejects extra settings keys on this host.
  settings: { executionOrder: "v1" },
  staticData: wf.staticData,
};

const put = await fetch(`${BASE}/api/v1/workflows/${ID53}`, {
  method: "PUT",
  headers,
  body: JSON.stringify(putBody),
});
if (!put.ok) throw new Error(`PUT workflow failed: ${put.status} ${await put.text()}`);
const saved = await put.json();

const names = (saved.nodes || []).map((n) => n.name);
console.log(
  JSON.stringify(
    {
      ok: true,
      active: saved.active,
      hasFanout: names.includes("Fan Out Three Providers"),
      hasFanoutIf: names.includes("Should Continue After Fanout?"),
      hasRejectDone: names.includes("Rejection Recorded Done"),
      approvedFalse:
        saved.connections?.["Approved?"]?.main?.[1]?.[0]?.node || null,
      validateTargets:
        saved.connections?.["Validate Transcript Payload"]?.main?.[0]?.map(
          (c) => c.node,
        ) || [],
    },
    null,
    2,
  ),
);

// Mirror into local meeting-transcript workflow JSON if present
const localPath =
  "D:/Projects/meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json";
try {
  if (fs.existsSync(localPath)) {
    const local = JSON.parse(fs.readFileSync(localPath, "utf8"));
    local.nodes = saved.nodes;
    local.connections = saved.connections;
    local.meta = saved.meta || local.meta;
    fs.writeFileSync(localPath, JSON.stringify(local, null, 2) + "\n");
    console.log("Synced local", localPath);
  }
} catch (e) {
  console.warn("Local sync skipped:", e instanceof Error ? e.message : e);
}
