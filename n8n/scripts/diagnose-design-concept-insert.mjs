/**
 * Diagnose design_concepts insert for AIWP 53 push path (no secrets printed).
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

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const url = (app.NEXT_PUBLIC_SUPABASE_URL || app.SUPABASE_URL || "").replace(
  /\/$/,
  "",
);
const key =
  app.SUPABASE_SERVICE_ROLE_KEY ||
  app.SUPABASE_SECRET_KEY ||
  app.SUPABASE_SERVICE_KEY;

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "content-type": "application/json",
  Prefer: "return=representation",
};

const clients = await (
  await fetch(
    `${url}/rest/v1/clients?or=(email_normalized.eq.muhammadtaha3626@gmail.com,email.eq.muhammadtaha3626@gmail.com)&select=id,email,email_normalized&limit=3`,
    { headers },
  )
).json();

const cols = await (
  await fetch(
    `${url}/rest/v1/design_concepts?select=*&limit=1`,
    { headers },
  )
).json();

const probeClientId = clients?.[0]?.id;
const insertBody = {
  client_id: probeClientId,
  source: "client_drive_transcript",
  status: "generating",
  title: "AIWP53 diagnose",
  summary: "probe",
  content_hash: `diagnose-${Date.now()}`,
  provider: "anthropic",
  prompt_version: "diagnose",
  live_ai: false,
  render_mode: "stub",
  design_spec: { source: "diagnose" },
  client_email: "muhammadtaha3626@gmail.com",
  drive_transcript_file_id: `diagnose-${Date.now()}`,
  drive_transcript_file_name: "diagnose.txt",
  design_version_label: "Design_Vdiagnose",
  approval_status: "pending",
};

const insertRes = await fetch(`${url}/rest/v1/design_concepts`, {
  method: "POST",
  headers,
  body: JSON.stringify(insertBody),
});
const insertText = await insertRes.text();

console.log(
  JSON.stringify(
    {
      clientsFound: Array.isArray(clients) ? clients.length : clients,
      clientIdPresent: Boolean(probeClientId),
      sampleKeys:
        Array.isArray(cols) && cols[0] ? Object.keys(cols[0]).sort() : cols,
      insertStatus: insertRes.status,
      insertBody: insertText.slice(0, 800),
    },
    null,
    2,
  ),
);
