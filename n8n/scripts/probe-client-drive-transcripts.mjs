/**
 * Probe Drive for any remaining transcript docs under the client folder tree
 * by temporarily patching a one-shot list against client root, via AIWP 53 search.
 * Uses the live Search node pattern through a direct workflow-less approach:
 * we inspect the latest failed search output isn't enough — trigger with a
 * broad name and dump candidates from a dedicated debug execution.
 */
import fs from "node:fs";
import crypto from "node:crypto";

function readEnv(path) {
  const out = {};
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

const mt = readEnv("D:/Projects/meeting transcript/.env");
const app = readEnv("D:/Projects/AIwebsite/.env.local");
const n8nApiKey = app.N8N_API_KEY.trim();
const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": n8nApiKey,
};

const ID = "McrZ5MO59AboCcB2";
const w = await (
  await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}`, {
    headers,
  })
).json();

const search = w.nodes.find((n) => n.name === "Search Transcript By Name");
const originalQ = search.parameters.queryParameters.parameters.find(
  (p) => p.name === "q",
).value;

// Temporarily broaden search to client meeting docs.
search.parameters.queryParameters.parameters.find((p) => p.name === "q").value =
  "name contains 'Meeting_' and trashed = false and mimeType = 'application/vnd.google-apps.document'";

await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}`, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    name: w.name,
    nodes: w.nodes,
    connections: w.connections,
    settings: { executionOrder: "v1" },
  }),
});
await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}/activate`, {
  method: "POST",
  headers,
});

const sbUrl = mt.SUPABASE_URL.replace(/\/$/, "");
const sbKey = mt.SUPABASE_SERVICE_ROLE_KEY;
const sbh = { apikey: sbKey, Authorization: `Bearer ${sbKey}` };
const client = (
  await (
    await fetch(
      `${sbUrl}/rest/v1/clients?email=eq.muhammadtaha3626@gmail.com&select=*&limit=1`,
      { headers: sbh },
    )
  ).json()
)[0];
const file = (
  await (
    await fetch(
      `${sbUrl}/rest/v1/files?client_id=eq.${client.id}&order=created_at.desc&limit=1&select=*`,
      { headers: sbh },
    )
  ).json()
)[0];

const hmacSecret = (
  app.N8N_WEBHOOK_HMAC_SECRET ||
  mt.N8N_WEBHOOK_HMAC_SECRET ||
  ""
).trim();
const payload = {
  clientEmail: client.email,
  clientFolderId: client.drive_folder_id,
  transcriptFileId: file.drive_file_id,
  transcriptFileName: file.file_name,
  meetingId: file.meeting_id,
  clientId: client.id,
  generationsFolderId: client.generations_folder_id,
  brandFolderId: client.brand_folder_id,
  logosFolderId: client.logos_folder_id,
  testimonialsFolderId: client.testimonials_folder_id,
  imagesFolderId: client.images_folder_id,
  contentFolderId: client.content_folder_id,
  appBaseUrl: "https://aiwebsite-five.vercel.app",
  designProvider: "anthropic",
  skipParallelFanout: true,
};
const body = JSON.stringify(payload);
const wh = { "content-type": "application/json" };
if (hmacSecret) {
  const sig = crypto.createHmac("sha256", hmacSecret).update(body).digest("hex");
  wh["x-aiwp-signature"] = sig;
}
const accepted = await (
  await fetch(
    "https://n8n.bestechvision.com/webhook/aiwp/transcript-to-website-design",
    { method: "POST", headers: wh, body },
  )
).json();

const id = accepted.executionId;
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  const ex = await (
    await fetch(
      `https://n8n.bestechvision.com/api/v1/executions/${id}?includeData=true`,
      { headers: { "X-N8N-API-KEY": n8nApiKey, Accept: "application/json" } },
    )
  ).json();
  if (ex.status && ex.status !== "running") {
    const run = ex.data?.resultData?.runData || {};
    const searched =
      run["Search Transcript By Name"]?.at(-1)?.data?.main?.[0]?.[0]?.json;
    console.log(
      JSON.stringify(
        {
          status: ex.status,
          files: (searched?.files || []).map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            parents: f.parents,
          })),
        },
        null,
        2,
      ),
    );
    break;
  }
}

// restore original query
const w2 = await (
  await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}`, {
    headers,
  })
).json();
const search2 = w2.nodes.find((n) => n.name === "Search Transcript By Name");
search2.parameters.queryParameters.parameters.find((p) => p.name === "q").value =
  originalQ;
await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}`, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    name: w2.name,
    nodes: w2.nodes,
    connections: w2.connections,
    settings: { executionOrder: "v1" },
  }),
});
await fetch(`https://n8n.bestechvision.com/api/v1/workflows/${ID}/activate`, {
  method: "POST",
  headers,
});
console.log(JSON.stringify({ restoredSearch: true }, null, 2));
