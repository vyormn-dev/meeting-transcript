/**
 * Trigger AIWP 53 (single Claude) to verify transcript resolve/export.
 */
import fs from "node:fs";
import crypto from "node:crypto";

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

const mt = readEnv("D:/Projects/meeting transcript/.env");
const app = readEnv("D:/Projects/AIwebsite/.env.local");
const n8nApiKey = (app.N8N_API_KEY || "").trim();
const hmacSecret = (
  app.N8N_WEBHOOK_HMAC_SECRET ||
  mt.N8N_WEBHOOK_HMAC_SECRET ||
  ""
).trim();
const headersApi = { "X-N8N-API-KEY": n8nApiKey, Accept: "application/json" };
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
  transcriptsFolderId: file.drive_folder_id || client.transcripts_folder_id,
  appBaseUrl: "https://aiwebsite-five.vercel.app",
  designProvider: "anthropic",
  skipParallelFanout: true,
};

const body = JSON.stringify(payload);
const headers = { "content-type": "application/json" };
if (hmacSecret) {
  const sig = crypto.createHmac("sha256", hmacSecret).update(body).digest("hex");
  headers["x-aiwp-signature"] = sig;
  headers["x-n8n-signature"] = sig;
}

const res = await fetch(
  "https://n8n.bestechvision.com/webhook/aiwp/transcript-to-website-design",
  { method: "POST", headers, body },
);
const parsed = await res.json();
console.log(
  JSON.stringify(
    {
      webhookStatus: res.status,
      accepted: parsed,
      used: {
        file: file.file_name,
        drive_file_id: file.drive_file_id,
        folder: file.drive_folder_id,
      },
    },
    null,
    2,
  ),
);

const id = String(parsed.executionId || "");
if (!id) process.exit(1);

for (let i = 0; i < 48; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const ex = await (
    await fetch(
      `https://n8n.bestechvision.com/api/v1/executions/${id}?includeData=true`,
      { headers: headersApi },
    )
  ).json();
  if (!ex.status || ex.status === "running") {
    console.log(JSON.stringify({ i, status: ex.status }));
    continue;
  }
  const run = ex.data?.resultData?.runData || {};
  const nodes = Object.keys(run).map((name) => {
    const last = run[name][run[name].length - 1];
    return {
      node: name,
      status: last?.error ? "error" : "ok",
      error: last?.error?.message || null,
    };
  });
  const lookup = run["Lookup Transcript File Row"]?.at(-1)?.data?.main?.[0]?.[0]
    ?.json;
  const list = run["List Transcript Folder Files"]?.at(-1)?.data?.main?.[0]?.[0]
    ?.json;
  const resolve = run["Resolve Transcript File"]?.at(-1)?.data?.main?.[0]?.[0]
    ?.json;
  const extract = run["Extract Transcript Content"]?.at(-1)?.data?.main?.[0]
    ?.[0]?.json;
  console.log(
    JSON.stringify(
      {
        status: ex.status,
        failed: nodes.find((n) => n.status === "error") || null,
        lookupOk: Array.isArray(lookup)
          ? lookup.length
          : lookup?.drive_folder_id || lookup?.message || lookup,
        listCount: Array.isArray(list?.files)
          ? list.files.length
          : list?.error || list,
        listNames: Array.isArray(list?.files)
          ? list.files.slice(0, 10).map((f) => ({ id: f.id, name: f.name }))
          : null,
        resolve: resolve
          ? {
              id: resolve.transcriptFileId,
              name: resolve.transcriptFileName,
              source: resolve.transcriptResolveSource,
              candidates: resolve.transcriptCandidates,
            }
          : null,
        extractChars: extract?.transcriptCharCount || null,
        snippet: String(extract?.transcriptText || "").slice(0, 240),
      },
      null,
      2,
    ),
  );
  break;
}
