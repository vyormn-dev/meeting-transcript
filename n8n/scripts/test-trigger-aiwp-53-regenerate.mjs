/**
 * Retest AIWP 53 with the same transcript, forcing a new design version.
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

const concepts = await (
  await fetch(
    `https://obvvfahvonletxqedlle.supabase.co/rest/v1/design_concepts?order=created_at.desc&limit=1&select=id,status,provider,version_number`,
    {
      headers: {
        apikey: app.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${app.SUPABASE_SERVICE_ROLE_KEY}`,
      },
    },
  )
).json();
const latest = concepts[0] || null;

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
  regenerate: true,
  forceRegenerate: true,
  designProvider: "anthropic",
  previousProvider: latest?.provider || "openai",
  previousConceptId: latest?.id || null,
  parentConceptId: latest?.id || null,
  versionNumber: (latest?.version_number || 1) + 1,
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
        designProvider: payload.designProvider,
        versionNumber: payload.versionNumber,
        regenerate: true,
      },
    },
    null,
    2,
  ),
);

const executionId = String(body.executionId || body.accepted?.executionId || "");
if (!n8nApiKey || !executionId) {
  console.log(JSON.stringify({ poll: "skipped", reason: "missing executionId or api key" }));
  process.exit(0);
}

const headers = { "X-N8N-API-KEY": n8nApiKey, Accept: "application/json" };
let latestEx = null;
for (let i = 0; i < 48; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  latestEx = await (
    await fetch(`https://n8n.bestechvision.com/api/v1/executions/${executionId}`, {
      headers,
    })
  ).json();
  console.log(
    JSON.stringify({
      i,
      id: latestEx.id,
      status: latestEx.status,
      stoppedAt: latestEx.stoppedAt || null,
    }),
  );
  if (
    latestEx.status &&
    latestEx.status !== "running"
  ) {
    break;
  }
}

const detailed = await (
  await fetch(
    `https://n8n.bestechvision.com/api/v1/executions/${executionId}?includeData=true`,
    { headers },
  )
).json();
const run = detailed.data?.resultData?.runData || {};
const nodes = Object.keys(run).map((name) => {
  const last = run[name][run[name].length - 1];
  return {
    node: name,
    status: last?.error ? "error" : "ok",
    error: last?.error?.message || null,
  };
});
console.log(
  JSON.stringify(
    {
      execution: {
        id: detailed.id,
        status: detailed.status,
        startedAt: detailed.startedAt,
        stoppedAt: detailed.stoppedAt,
      },
      nodes,
      failedNode: nodes.find((n) => n.status === "error")?.node || null,
    },
    null,
    2,
  ),
);
