/**
 * Trigger AIWP-53 approve-existing packaging/upload for a concept
 * (bypasses spent Wait). Uses AIwebsite Supabase + n8n webhook.
 *
 * Usage: node n8n/scripts/trigger-approve-existing-package.mjs [conceptId]
 */
import fs from "node:fs";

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
const supabaseUrl = String(app.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = String(app.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const n8nBase = String(app.N8N_BASE_URL || "https://n8n.bestechvision.com").replace(
  /\/$/,
  "",
);

const conceptId =
  process.argv[2] || "11b42036-5a5d-45c9-9088-4a8a58c7e2bb";

const headers = {
  apikey: supabaseKey,
  Authorization: `Bearer ${supabaseKey}`,
};

const rows = await (
  await fetch(
    `${supabaseUrl}/rest/v1/design_concepts?id=eq.${encodeURIComponent(conceptId)}&select=id,status,title,client_id,project_id,meeting_id,provider,version_number,content_hash,prototype_html,design_spec`,
    { headers },
  )
).json();
const concept = Array.isArray(rows) ? rows[0] : null;
if (!concept) throw new Error(`Concept not found: ${conceptId}`);

const phase1 =
  concept.design_spec?.phase1 && typeof concept.design_spec.phase1 === "object"
    ? concept.design_spec.phase1
    : {};

const payload = {
  decision: "approved",
  approveExisting: true,
  forceApprovePackage: true,
  approvedConceptId: concept.id,
  previousConceptId: concept.id,
  parentConceptId: concept.id,
  clientId: concept.client_id,
  projectId: concept.project_id,
  meetingId: concept.meeting_id,
  clientEmail:
    phase1.client_email || phase1.clientEmail || null,
  clientFolderId:
    phase1.drive_client_folder_id || phase1.clientFolderId || null,
  transcriptFileId:
    phase1.drive_transcript_file_id || phase1.transcriptFileId || null,
  transcriptFileName:
    phase1.drive_transcript_file_name || phase1.transcriptFileName || null,
  generationsFolderId:
    phase1.drive_generation_folder_id || phase1.generationsFolderId || null,
  designVersionLabel: phase1.design_version_label || null,
  designProvider: concept.provider || phase1.design_provider || "anthropic",
  prototypeHtml: concept.prototype_html || phase1.prototype_html || null,
  title: concept.title || null,
  requirements: phase1.requirements || null,
  contentHash: concept.content_hash || null,
  versionNumber: concept.version_number || 1,
};

const res = await fetch(
  `${n8nBase}/webhook/aiwp/transcript-to-website-design`,
  {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "ngrok-skip-browser-warning": "true",
    },
    body: JSON.stringify(payload),
  },
);
const text = await res.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  body = { raw: text.slice(0, 500) };
}

console.log(
  JSON.stringify(
    {
      ok: res.ok,
      status: res.status,
      conceptId: concept.id,
      previousStatus: concept.status,
      hasPrototype: Boolean(payload.prototypeHtml),
      clientEmail: payload.clientEmail,
      designVersionLabel: payload.designVersionLabel,
      response: body,
    },
    null,
    2,
  ),
);
if (!res.ok) process.exit(1);
