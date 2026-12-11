#!/usr/bin/env node
/**
 * Diagnose Meet API transcript readiness vs Drive Docs for recent Meets.
 */
import { loadRuntimeConfig } from "../lib/config.mjs";
import { getGoogleAuth, googleClients } from "../lib/google-auth.mjs";
import {
  listConferenceRecords,
  listTranscripts,
  driveSearch,
} from "../lib/google-apis.mjs";
import { listRecentCalendarEvents } from "../lib/google-apis.mjs";
import { extractMeetCode } from "../lib/client-helpers.mjs";

const cfg = loadRuntimeConfig();
const auth = await getGoogleAuth();
const { calendar, drive } = googleClients(auth);

const lookbackMs = (cfg.lookbackMinutes || 180) * 60_000;
const timeMin = new Date(Date.now() - lookbackMs).toISOString();
const timeMax = new Date().toISOString();

let events = [];
try {
  events = await listRecentCalendarEvents(calendar, { timeMin, timeMax });
} catch (e) {
  // fallback if helper name differs
  const res = await calendar.events.list({
    calendarId: "primary",
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 50,
  });
  events = res.data.items || [];
}

const ended = events.filter((ev) => {
  const end = ev.end?.dateTime || ev.end?.date;
  return end && new Date(end).getTime() < Date.now() && extractMeetCode(ev);
});

console.log(JSON.stringify({ lookbackMinutes: cfg.lookbackMinutes || 180, endedCount: ended.length }, null, 2));

for (const ev of ended.slice(-5)) {
  const meetCode = extractMeetCode(ev);
  const conferences = await listConferenceRecords(auth, meetCode);
  const conf = conferences[0];
  let transcripts = [];
  if (conf?.name) transcripts = await listTranscripts(auth, conf.name);

  const title = ev.summary || "(no title)";
  const docs = await driveSearch(
    drive,
    `mimeType='application/vnd.google-apps.document' and name contains 'Transcript' and trashed=false`,
    { pageSize: 10, fields: "files(id,name,createdTime,modifiedTime)" },
  );

  console.log(
    JSON.stringify(
      {
        calendarEventId: ev.id,
        title,
        meetCode,
        endedAt: ev.end?.dateTime || ev.end?.date,
        conferenceCount: conferences.length,
        conferenceName: conf?.name || null,
        transcripts: transcripts.map((t) => ({
          name: t.name,
          state: t.state,
          doc: t.docsDestination?.document || null,
        })),
        driveTranscriptDocs: docs.map((f) => ({
          id: f.id,
          name: f.name,
          modifiedTime: f.modifiedTime,
        })),
      },
      null,
      2,
    ),
  );
}
