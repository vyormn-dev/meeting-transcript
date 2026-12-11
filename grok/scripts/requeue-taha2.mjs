#!/usr/bin/env node
import { loadRuntimeConfig } from "../lib/config.mjs";
import { createSupabase } from "../lib/supabase.mjs";
import { getGoogleAuth, googleClients } from "../lib/google-auth.mjs";
import { driveSearch } from "../lib/google-apis.mjs";
import { runDesign } from "../aiwp-design.mjs";

const cfg = loadRuntimeConfig();
const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
const auth = await getGoogleAuth();
const { drive } = googleClients(auth);

const clientRows = await sb.get(
  "clients",
  "email_normalized=eq.muhammadtaha3626%40gmail.com&select=*&limit=1",
);
const client = clientRows?.[0];
if (!client) throw new Error("client missing");

const meetingRows = await sb.get(
  "meetings",
  "calendar_event_id=eq.791dl4cm7fik79pre5dc3g3m5i&select=*&limit=1",
);
const meeting = meetingRows?.[0];
if (!meeting) throw new Error("meeting missing");

const files = await driveSearch(
  drive,
  `'${client.transcripts_folder_id}' in parents and trashed=false`,
  { pageSize: 20, fields: "files(id,name,mimeType,modifiedTime)" },
);
files.sort((a, b) => String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")));
const transcript = files[0];
if (!transcript) throw new Error("no transcript file in 01_Meeting_Transcripts");

const payload = {
  clientEmail: client.email,
  clientFolderId: client.drive_folder_id,
  transcriptFileId: transcript.id,
  transcriptFileName: transcript.name,
  meetingId: meeting.id,
  projectId: null,
  clientId: client.id,
  generationsFolderId: client.generations_folder_id,
  brandFolderId: client.brand_folder_id,
  logosFolderId: client.logos_folder_id,
  testimonialsFolderId: client.testimonials_folder_id,
  imagesFolderId: client.images_folder_id,
  contentFolderId: client.content_folder_id,
  appBaseUrl: cfg.appBaseUrl || "",
};

// Allow cloud intake to re-copy + queue if needed
await sb.upsert(
  "meetings",
  {
    calendar_event_id: meeting.calendar_event_id,
    status: "failed",
    error_message: "Re-queue designs for taha2 (intake ok, designs never finalized)",
  },
  "calendar_event_id",
);

const queued = await runDesign(payload, { queueOnly: true });
console.log(
  JSON.stringify(
    {
      transcript: { id: transcript.id, name: transcript.name },
      meetingReset: true,
      queued,
    },
    null,
    2,
  ),
);
