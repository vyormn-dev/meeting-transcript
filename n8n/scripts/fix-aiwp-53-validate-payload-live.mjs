/**
 * Fix AIWP 53 Validate Transcript Payload to read from webhook trigger,
 * because Load Runtime Config Set node drops the original webhook body on this host.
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
    json = { raw: text.slice(0, 200) };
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
  anthropicModel: cfg.anthropicModel || 'claude-sonnet-4-5',
}}];`;

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
const node = w53.nodes.find((n) => n.name === "Validate Transcript Payload");
if (!node) throw new Error("Validate Transcript Payload missing");
node.parameters.jsCode = validateJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      active: true,
      validateReadsFrom: "Transcript Ready Trigger",
    },
    null,
    2,
  ),
);
