/**
 * AIWP 53: dashboard approve when n8n Wait is spent → webhook fallback
 * routes to Generate WordPress Package → Upload (existing concept, no new version).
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
const decision = String(body.decision || '').toLowerCase();
const forceApprovePackage = Boolean(body.forceApprovePackage);
const approveExisting = Boolean(body.approveExisting || (forceApprovePackage && decision === 'approved'));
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
  regenerate: approveExisting || forceApprovePackage ? false : Boolean(body.regenerate || body.forceRegenerate),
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
  prototypeHtml: body.prototypeHtml || body.prototype_html || null,
  designVersionLabel: body.designVersionLabel || body.design_version_label || null,
  requirements: body.requirements || null,
  contentHash: body.contentHash || body.content_hash || null,
  title: body.title || null,
}}];`;

const mergeJs = `const ctx = $('Prepare Client Context').first().json;
const rows = Array.isArray($input.first().json) ? $input.first().json : [];
if (ctx.forceApprovePackage || ctx.approveExisting) {
  return [{ json: { ...ctx, skip: false, approvePackageOnly: true, forceNewVersion: false, regenerate: false } }];
}
if (ctx.regenerate) return [{ json: { ...ctx, skip: false, forceNewVersion: true } }];
const active = rows.find((r) => ['generating','rendering','awaiting_approval','approved','ready'].includes(r.status));
if (active) return [{ json: { ...ctx, skip: true, reason: 'Transcript already processed as design ' + (active.design_version_label || active.id), existingDesignId: active.id } }];
return [{ json: { ...ctx, skip: false } }];`;

const prepareApproveExistingJs = `const validated = $('Validate Transcript Payload').first().json;
const prep = $('Prepare Client Context').first().json;
const merged = items[0].json;
const conceptId =
  validated.approvedConceptId ||
  validated.previousConceptId ||
  validated.parentConceptId ||
  merged.approvedConceptId ||
  null;
const proto = String(validated.prototypeHtml || validated.prototype_html || '').trim();
let requirements = validated.requirements || merged.requirements || null;
if (typeof requirements === 'string') {
  try { requirements = JSON.parse(requirements); } catch { requirements = null; }
}
const label =
  validated.designVersionLabel ||
  validated.design_version_label ||
  merged.designVersionLabel ||
  'Design_approved';
const provider = String(validated.designProvider || 'anthropic').toLowerCase();
const title = validated.title || (requirements && requirements.business_name) || label;
return [{ json: {
  ...prep,
  ...merged,
  decision: 'approved',
  approveExisting: true,
  forceApprovePackage: true,
  approvePackageOnly: true,
  prototypeHtml: proto,
  approvedPrototypeHtml: proto,
  approvedConceptId: conceptId,
  previousConceptId: conceptId || validated.previousConceptId,
  parentConceptId: conceptId || validated.parentConceptId,
  designVersionLabel: label,
  title,
  requirements: requirements || { business_name: title, website_purpose: 'Approved design repackage (Wait fallback)' },
  provider,
  designProvider: provider,
  regenerate: false,
  forceNewVersion: false,
  skip: false,
  contentHash: validated.contentHash || null,
  workflowPath: 'approve_existing_webhook_fallback',
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

const validateNode = w.nodes.find((n) => n.name === "Validate Transcript Payload");
if (validateNode) validateNode.parameters.jsCode = validateJs;

const mergeNode = w.nodes.find((n) => n.name === "Merge Dedupe State");
if (mergeNode) mergeNode.parameters.jsCode = mergeJs;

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

ensureNode("Approve Package Only?", {
  id: "w53-approve-package-only-if",
  type: "n8n-nodes-base.if",
  typeVersion: 2,
  position: [1904, 48],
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
          id: "approve-package-only",
          leftValue: "={{ Boolean($json.approvePackageOnly || $json.forceApprovePackage) }}",
          rightValue: true,
          operator: { type: "boolean", operation: "equals" },
        },
      ],
      combinator: "and",
    },
    options: {},
  },
});

ensureNode("Prepare Approve Existing Context", {
  id: "w53-prepare-approve-existing",
  type: "n8n-nodes-base.code",
  position: [2064, 48],
  parameters: { jsCode: prepareApproveExistingJs },
});

w.connections["Merge Dedupe State"] = {
  main: [[{ node: "Approve Package Only?", type: "main", index: 0 }]],
};
w.connections["Approve Package Only?"] = {
  main: [
    [
      {
        node: "Prepare Approve Existing Context",
        type: "main",
        index: 0,
      },
    ],
    [{ node: "Not Duplicate?", type: "main", index: 0 }],
  ],
};
w.connections["Prepare Approve Existing Context"] = {
  main: [[{ node: "Generate WordPress Package", type: "main", index: 0 }]],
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
      patched: [
        "Validate Transcript Payload (approveExisting / forceApprovePackage)",
        "Merge Dedupe State (approve package bypass dedupe skip)",
        "Approve Package Only? → Prepare Approve Existing Context → Generate WordPress Package",
      ],
      approveExistingPath: [
        "Transcript Ready Trigger",
        "Validate Transcript Payload",
        "Identify Client → Prepare Client Context → Check Existing Design",
        "Merge Dedupe State",
        "Approve Package Only? (true)",
        "Prepare Approve Existing Context",
        "Generate WordPress Package",
        "Upload Package to WordPress",
        "Build WP Package Callback → Sign → Send WP Package to Dashboard",
      ],
    },
    null,
    2,
  ),
);