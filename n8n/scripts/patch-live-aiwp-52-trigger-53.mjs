/**
 * Patch live AIWP 52 on n8n.bestechvision.com:
 * - Expand Success Summary payload for AIWP 53
 * - Add HTTP Request node Trigger AIWP 53 Design Workflow
 * - Wire Success Summary → Trigger AIWP 53
 * - Re-activate workflow
 *
 * Requires N8N_API_KEY (env or AIwebsite .env.local).
 */
import fs from "node:fs";
import path from "node:path";

const BASE = "https://n8n.bestechvision.com";
const WORKFLOW_ID = "SqWrfp1Sn3FpdW0X";

function loadApiKey() {
  if (process.env.N8N_API_KEY) return process.env.N8N_API_KEY.trim();
  const envPath = "D:/Projects/AIwebsite/.env.local";
  const text = fs.readFileSync(envPath, "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith("N8N_API_KEY="));
  if (!line) throw new Error("N8N_API_KEY missing");
  return line.slice("N8N_API_KEY=".length).trim();
}

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": loadApiKey(),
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
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

function sanitize(w) {
  // Public API rejects extra settings keys (e.g. binaryMode) on this host.
  return {
    name: w.name,
    nodes: w.nodes,
    connections: w.connections || {},
    settings: { executionOrder: "v1" },
  };
}

const successJs = `const ctx = $('Merge Meeting Record').item.json;
const existing = ctx.existingClient || {};
const folderIds = ctx.folderIds || {};
return [{
  json: {
    ok: true,
    clientEmail: ctx.clientEmail,
    clientId: ctx.clientId,
    meetingId: ctx.meetingId,
    projectId: ctx.projectId || null,
    driveFolderId: ctx.driveFolderId,
    transcriptsFolderId: ctx.transcriptsFolderId,
    generationsFolderId: ctx.generationsFolderId || existing.generations_folder_id || folderIds.generations_folder_id || null,
    brandFolderId: ctx.brandFolderId || existing.brand_folder_id || folderIds.brand_folder_id || null,
    logosFolderId: ctx.logosFolderId || existing.logos_folder_id || folderIds.logos_folder_id || null,
    testimonialsFolderId: ctx.testimonialsFolderId || existing.testimonials_folder_id || folderIds.testimonials_folder_id || null,
    imagesFolderId: ctx.imagesFolderId || existing.images_folder_id || folderIds.images_folder_id || null,
    contentFolderId: ctx.contentFolderId || existing.content_folder_id || folderIds.content_folder_id || null,
    savedDriveFileId: ctx.savedDriveFileId,
    savedFileName: ctx.savedFileName,
    status: ctx.meetingStatus,
    ambiguity: ctx.ambiguity,
    appBaseUrl: ($vars.APP_BASE_URL || $env.APP_BASE_URL || $env.NEXT_PUBLIC_APP_URL || ''),
    message: 'Transcript saved to client Drive folder and registered in Supabase.',
  },
}];`;

const triggerNode = {
  parameters: {
    method: "POST",
    url: "={{ ($vars.N8N_BASE_URL || $env.N8N_BASE_URL || $env.WEBHOOK_URL || 'https://n8n.bestechvision.com/').replace(/\\/$/, '') + '/webhook/aiwp/transcript-to-website-design' }}",
    sendHeaders: true,
    headerParameters: {
      parameters: [{ name: "Content-Type", value: "application/json" }],
    },
    sendBody: true,
    specifyBody: "json",
    jsonBody:
      "={{ JSON.stringify({ clientEmail: $json.clientEmail, clientFolderId: $json.driveFolderId, transcriptFileId: $json.savedDriveFileId, transcriptFileName: $json.savedFileName, meetingId: $json.meetingId, projectId: $json.projectId || null, clientId: $json.clientId, generationsFolderId: $json.generationsFolderId, brandFolderId: $json.brandFolderId, logosFolderId: $json.logosFolderId, testimonialsFolderId: $json.testimonialsFolderId, imagesFolderId: $json.imagesFolderId, contentFolderId: $json.contentFolderId, appBaseUrl: $json.appBaseUrl || null }) }}",
    options: {
      response: { response: { neverError: true } },
      timeout: 15000,
    },
  },
  id: "trigger-aiwp-53",
  name: "Trigger AIWP 53 Design Workflow",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [3440, 0],
  continueOnFail: true,
  notes:
    "Phase 1 handoff: start Transcript to Website Design after transcript is saved.",
};

const live = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);

const success = live.nodes.find((n) => n.name === "Success Summary");
if (!success) throw new Error("Success Summary node missing on live AIWP 52");
success.parameters = success.parameters || {};
success.parameters.jsCode = successJs;

live.nodes = live.nodes.filter(
  (n) =>
    n.id !== "trigger-aiwp-53" &&
    n.name !== "Trigger AIWP 53 Design Workflow",
);
live.nodes.push(triggerNode);

live.connections = live.connections || {};
live.connections["Success Summary"] = {
  main: [
    [
      {
        node: "Trigger AIWP 53 Design Workflow",
        type: "main",
        index: 0,
      },
    ],
  ],
};

const updated = await api(
  "PUT",
  `/api/v1/workflows/${WORKFLOW_ID}`,
  sanitize(live),
);
await api("POST", `/api/v1/workflows/${WORKFLOW_ID}/activate`);

const check = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);
const names = (check.nodes || []).map((n) => n.name);
const hasTrigger = names.includes("Trigger AIWP 53 Design Workflow");
const conn = check.connections?.["Success Summary"];

console.log(
  JSON.stringify(
    {
      ok: true,
      id: WORKFLOW_ID,
      active: check.active,
      hasTrigger,
      successConnectsTo: conn?.main?.[0]?.[0]?.node || null,
      putName: updated.name,
    },
    null,
    2,
  ),
);

// Also confirm AIWP 53 exists + active
const listed = await api("GET", "/api/v1/workflows?limit=250");
const aiwp53 = (listed.data || []).find(
  (w) => w.name === "AIWP 53 - Transcript to Website Design",
);
console.log(
  JSON.stringify(
    {
      aiwp53: aiwp53
        ? { id: aiwp53.id, active: aiwp53.active, name: aiwp53.name }
        : null,
    },
    null,
    2,
  ),
);
