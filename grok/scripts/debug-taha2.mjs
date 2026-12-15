#!/usr/bin/env node
import { loadRuntimeConfig } from "../lib/config.mjs";
import { getGoogleAuth, googleClients } from "../lib/google-auth.mjs";
import { listConferenceRecords, listTranscripts, driveSearch } from "../lib/google-apis.mjs";

loadRuntimeConfig();
const auth = await getGoogleAuth();
const { drive } = googleClients(auth);

const meetCode = "uzw-aouj-esx";
const confs = await listConferenceRecords(auth, meetCode);
const out = [];
for (const c of confs) {
  const ts = await listTranscripts(auth, c.name);
  out.push({
    name: c.name,
    start: c.startTime,
    end: c.endTime,
    transcripts: ts.map((t) => ({
      state: t.state,
      doc: t.docsDestination?.document || null,
    })),
  });
}

const docs = await driveSearch(
  drive,
  "mimeType='application/vnd.google-apps.document' and name contains 'taha2' and trashed=false",
  { pageSize: 10, fields: "files(id,name,modifiedTime)" },
);

console.log(JSON.stringify({ meetCode, confs: out, driveDocs: docs }, null, 2));
