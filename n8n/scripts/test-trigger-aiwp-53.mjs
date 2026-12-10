/**
 * Fire a real AIWP 53 webhook test using Supabase client/transcript rows.
 * Does not print secrets.
 */
import fs from "node:fs";

function readEnv(path) {
  const out = {};
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

const mt = readEnv("D:/Projects/meeting transcript/.env");
const app = readEnv("D:/Projects/AIwebsite/.env.local");
const n8nApiKey = app.N8N_API_KEY;
const supabaseUrl = mt.SUPABASE_URL.replace(/\/$/, "");
const supabaseKey = mt.SUPABASE_SERVICE_ROLE_KEY;
const appBaseUrl = (app.NEXT_PUBLIC_APP_URL || app.APP_BASE_URL || "").replace(
  /\/$/,
  "",
);

const sbHeaders = {
  apikey: supabaseKey,
  Authorization: `Bearer ${supabaseKey}`,
};

const clients = await (
  await fetch(
    `${supabaseUrl}/rest/v1/clients?email=eq.muhammadtaha3626@gmail.com&select=*&limit=1`,
    { headers: sbHeaders },
  )
).json();
const client = clients[0];
if (!client) throw new Error("Client not found");

const files = await (
  await fetch(
    `${supabaseUrl}/rest/v1/files?client_id=eq.${client.id}&order=created_at.desc&limit=1&select=*`,
    { headers: sbHeaders },
  )
).json();
const file = files[0];
if (!file) throw new Error("No transcript file found");

const payload = {
  clientEmail: client.email,
  clientFolderId: client.drive_folder_id,
  transcriptFileId: file.drive_file_id,
  transcriptFileName: file.file_name,
  meetingId: file.meeting_id,
  projectId: null,
  clientId: client.id,
  generationsFolderId: client.generations_folder_id,
  brandFolderId: client.brand_folder_id,
  logosFolderId: client.logos_folder_id,
  testimonialsFolderId: client.testimonials_folder_id,
  imagesFolderId: client.images_folder_id,
  contentFolderId: client.content_folder_id,
  appBaseUrl,
};

const webhookUrl =
  "https://n8n.bestechvision.com/webhook/aiwp/transcript-to-website-design";

const res = await fetch(webhookUrl, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(payload),
});
const text = await res.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  body = { raw: text.slice(0, 300) };
}

console.log(
  JSON.stringify(
    {
      webhookStatus: res.status,
      accepted: body,
      used: {
        clientEmail: payload.clientEmail,
        transcriptFileName: payload.transcriptFileName,
        transcriptFileId: payload.transcriptFileId,
        generationsFolderId: payload.generationsFolderId,
        appBaseUrl: payload.appBaseUrl || null,
      },
    },
    null,
    2,
  ),
);

// Poll latest AIWP 53 execution briefly
if (n8nApiKey) {
  const headers = { "X-N8N-API-KEY": n8nApiKey, Accept: "application/json" };
  const workflowId = "McrZ5MO59AboCcB2";
  let latest = null;
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const list = await (
      await fetch(
        `https://n8n.bestechvision.com/api/v1/executions?workflowId=${workflowId}&limit=1`,
        { headers },
      )
    ).json();
    latest = (list.data || list)[0] || null;
    if (!latest) continue;
    if (latest.status && latest.status !== "running" && latest.status !== "waiting") {
      break;
    }
    if (latest.status === "waiting") break;
  }
  console.log(
    JSON.stringify(
      {
        execution: latest
          ? {
              id: latest.id,
              status: latest.status,
              startedAt: latest.startedAt,
              stoppedAt: latest.stoppedAt,
              mode: latest.mode,
            }
          : null,
      },
      null,
      2,
    ),
  );
}
