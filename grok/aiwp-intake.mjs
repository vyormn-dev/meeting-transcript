#!/usr/bin/env node
/**
 * AIWP 52 replacement — Meet transcript intake (no n8n).
 *
 * Polls Calendar for ended Meets → Meet transcripts → Drive client tree →
 * Supabase upserts → POST design webhook.
 *
 * Usage:
 *   node grok/aiwp-intake.mjs
 *   node grok/aiwp-intake.mjs --dry-run
 *   node grok/aiwp-intake.mjs --skip-design-trigger
 */
import {
  loadRuntimeConfig,
  resolveDesignWebhookUrl,
  useInlineDesign,
  useCursorAgentDesign,
} from "./lib/config.mjs";
import { parseArgs } from "./lib/env.mjs";
import {
  CLIENT_SUBFOLDERS,
  extractMeetCode,
  meetingFileName,
  resolveClientEmail,
} from "./lib/client-helpers.mjs";
import { getGoogleAuth, googleClients } from "./lib/google-auth.mjs";
import {
  driveCopy,
  driveCreateFolder,
  driveGet,
  driveListChildren,
  driveSearch,
  listConferenceRecords,
  listRecentCalendarEvents,
  listTranscripts,
} from "./lib/google-apis.mjs";
import { createSupabase } from "./lib/supabase.mjs";
import { runDesign } from "./aiwp-design.mjs";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Google Meet names transcript Docs "Title - YYYY/MM/DD HH:MM TZ - Transcript". */
export function parseMeetTranscriptTitle(name) {
  const raw = String(name || "").trim();
  if (!/transcript/i.test(raw)) return null;
  const withoutSuffix = raw.replace(/\s*[-–—]\s*Transcript\s*$/i, "").trim();
  const dated = withoutSuffix.match(/^(.*?)\s+[-–—]\s+\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/);
  const title = (dated ? dated[1] : withoutSuffix).trim();
  return title || null;
}

export function isRecentDriveFile(file, lookbackMinutes, now = Date.now()) {
  const stamp = file?.createdTime || file?.modifiedTime;
  const createdAt = stamp ? new Date(stamp).getTime() : NaN;
  if (!Number.isFinite(createdAt)) return false;
  const windowMs = lookbackMinutes * 60_000;
  return createdAt <= now + 60_000 && now - createdAt <= windowMs;
}

/**
 * A new Drive transcript should create the client folder even when the Calendar
 * event ended earlier (reused Meet link). Skip docs already copied, and skip
 * events this tick already saved.
 */
export function driveWatchCalendarEventId({
  calendarEventId,
  sourceDocumentId,
  alreadySaved,
  meetingReady,
  savedThisTick,
}) {
  if (!sourceDocumentId || alreadySaved) {
    return { ingest: false, reason: alreadySaved ? "already_saved" : "no_doc" };
  }
  if (savedThisTick) {
    return { ingest: false, reason: "saved_this_tick" };
  }
  if (meetingReady) {
    return {
      ingest: true,
      calendarEventId: `${calendarEventId}:${sourceDocumentId}`,
      reason: "rejoin",
    };
  }
  return { ingest: true, calendarEventId, reason: "new" };
}

function filterEndedMeetEvents(events, { lookbackMinutes, agencyDomains, cfg }) {
  const lookbackMs = lookbackMinutes * 60_000;
  const now = Date.now();
  const out = [];
  for (const event of events) {
    const meetCode = extractMeetCode(event);
    const endRaw = event.end?.dateTime || event.end?.date;
    const endedAt = endRaw ? new Date(endRaw).getTime() : NaN;
    if (!meetCode || !Number.isFinite(endedAt)) continue;
    if (endedAt > now) continue;
    if (now - endedAt > lookbackMs) continue;
    out.push({
      calendarEventId: event.id,
      title: event.summary || "Meeting",
      startedAt: event.start?.dateTime || event.start?.date || null,
      endedAt: endRaw,
      meetCode,
      hangoutLink: event.hangoutLink || null,
      attendees: event.attendees || [],
      agencyDomains,
      supabaseUrl: cfg.supabaseUrl,
      supabaseKey: cfg.supabaseKey,
      driveRootFolderId: cfg.driveRootFolderId,
    });
  }
  return out;
}

async function ensureDriveTree(drive, { existingClient, clientEmail, rootFolderId }) {
  const hasReuse =
    existingClient?.drive_folder_id && existingClient?.transcripts_folder_id;

  if (hasReuse) {
    const check = await driveGet(drive, existingClient.drive_folder_id);
    if (check.ok && check.file && !check.file.trashed) {
      return {
        driveFolderId: existingClient.drive_folder_id,
        folderIds: {
          transcripts_folder_id: existingClient.transcripts_folder_id,
          brand_folder_id: existingClient.brand_folder_id,
          logos_folder_id: existingClient.logos_folder_id,
          testimonials_folder_id: existingClient.testimonials_folder_id,
          images_folder_id: existingClient.images_folder_id,
          content_folder_id: existingClient.content_folder_id,
          requirements_folder_id: existingClient.requirements_folder_id,
          generations_folder_id: existingClient.generations_folder_id,
          revisions_folder_id: existingClient.revisions_folder_id,
        },
        reused: true,
      };
    }
  }

  let driveFolderId = existingClient?.drive_folder_id || null;
  if (driveFolderId) {
    const check = await driveGet(drive, driveFolderId);
    if (!check.ok || !check.file || check.file.trashed) driveFolderId = null;
  }

  if (!driveFolderId) {
    const escaped = clientEmail.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    let q = `mimeType='application/vnd.google-apps.folder' and name='${escaped}' and trashed=false`;
    if (rootFolderId) q += ` and '${rootFolderId}' in parents`;
    const found = await driveSearch(drive, q, { pageSize: 1, fields: "files(id,name)" });
    driveFolderId = found[0]?.id || null;
  }

  if (!driveFolderId) {
    const created = await driveCreateFolder(drive, clientEmail, rootFolderId || undefined);
    driveFolderId = created.id;
  }

  const children = await driveListChildren(drive, driveFolderId);
  const byName = Object.fromEntries(children.map((f) => [f.name, f.id]));
  const folderIds = {};
  for (const sub of CLIENT_SUBFOLDERS) {
    if (byName[sub.name]) {
      folderIds[sub.key] = byName[sub.name];
    } else {
      const created = await driveCreateFolder(drive, sub.name, driveFolderId);
      folderIds[sub.key] = created.id;
    }
  }

  if (!folderIds.transcripts_folder_id) {
    throw new Error("Failed to ensure 01_Meeting_Transcripts folder");
  }

  return { driveFolderId, folderIds, reused: false };
}

function pickReadyTranscript(transcripts) {
  return transcripts.find(
    (t) => t.state === "FILE_GENERATED" && t.docsDestination?.document,
  );
}

function readyPayload(conference, ready) {
  return {
    transcriptReady: true,
    conference,
    transcriptResourceName: ready.name,
    sourceDocumentId: ready.docsDestination.document,
    exportUri: ready.docsDestination?.exportUri || null,
  };
}

/**
 * Prefer any conference record that already has FILE_GENERATED.
 * Meet codes often get short rejoin records with no transcript; the newest
 * conference is not always the one that owns the Doc.
 */
async function findDriveTranscriptDoc(drive, meetingTitle) {
  const title = String(meetingTitle || "").trim();
  if (!title || !drive) return null;
  const escaped = title.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const files = await driveSearch(
    drive,
    `mimeType='application/vnd.google-apps.document' and name contains '${escaped}' and name contains 'Transcript' and trashed=false`,
    { pageSize: 10, fields: "files(id,name,modifiedTime)" },
  );
  if (!files.length) return null;
  files.sort((a, b) =>
    String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")),
  );
  return files[0];
}

async function findReadyTranscriptAcrossConferences(
  auth,
  conferences,
  { waitMs, maxAttempts, drive = null, meetingTitle = "" },
) {
  const ordered = [...conferences].sort((a, b) => {
    const ta = new Date(a.endTime || a.startTime || 0).getTime();
    const tb = new Date(b.endTime || b.startTime || 0).getTime();
    return tb - ta;
  });

  console.log(
    `[intake] conference-pick-v2: checking ${ordered.length} conference record(s) for FILE_GENERATED`,
  );

  // Immediate pass — no wait (covers Drive Doc already published).
  for (const conference of ordered) {
    const transcripts = await listTranscripts(auth, conference.name);
    const ready = pickReadyTranscript(transcripts);
    if (ready) {
      console.log(
        `[intake] conference-pick-v2: ready on ${conference.name} (doc ${ready.docsDestination.document})`,
      );
      return readyPayload(conference, ready);
    }
  }

  // Drive fallback — Meet API sometimes lags or attaches the Doc to an older
  // conference while My Drive already has "<title> - … - Transcript".
  const driveDoc = await findDriveTranscriptDoc(drive, meetingTitle);
  if (driveDoc?.id) {
    console.log(
      `[intake] conference-pick-v2: Drive fallback doc ${driveDoc.id} (${driveDoc.name})`,
    );
    return {
      transcriptReady: true,
      conference: ordered[0] || null,
      transcriptResourceName: null,
      sourceDocumentId: driveDoc.id,
      exportUri: null,
      viaDriveFallback: true,
    };
  }

  // Short poll only (2 attempts) — do not burn ~5 minutes every cron.
  const attempts = Math.min(Number(maxAttempts) || 2, 2);
  const wait = Math.min(Number(waitMs) || 20000, 20000);
  let retryCount = 0;
  while (retryCount < attempts) {
    await sleep(wait);
    for (const conference of ordered) {
      const transcripts = await listTranscripts(auth, conference.name);
      const ready = pickReadyTranscript(transcripts);
      if (ready) return { ...readyPayload(conference, ready), retryCount: retryCount + 1 };
    }
    const again = await findDriveTranscriptDoc(drive, meetingTitle);
    if (again?.id) {
      return {
        transcriptReady: true,
        conference: ordered[0] || null,
        transcriptResourceName: null,
        sourceDocumentId: again.id,
        exportUri: null,
        viaDriveFallback: true,
        retryCount: retryCount + 1,
      };
    }
    retryCount += 1;
  }
  return { transcriptReady: false, retryCount, conference: ordered[0] || null };
}

async function processCandidate({
  candidate,
  cfg,
  drive,
  auth,
  sb,
  dryRun,
  skipDesignTrigger,
}) {
  const existing = await sb.get(
    "meetings",
    `calendar_event_id=eq.${encodeURIComponent(candidate.calendarEventId)}&select=id,status&limit=1`,
  );
  const row = Array.isArray(existing) ? existing[0] : null;
  if (row && ["transcript_saved", "ready_for_brief"].includes(row.status)) {
    // Already saved. Only re-queue if there is no local pending/done job yet
    // (avoids waking Cloud Agent every 5-minute poll).
    if (!dryRun && !skipDesignTrigger && useCursorAgentDesign(cfg) && row.id) {
      try {
        const { findJobsForMeeting } = await import("./lib/jobs.mjs");
        const existingJobs = findJobsForMeeting(row.id);
        if (existingJobs.pending.length || existingJobs.done.length) {
          return {
            skipped: true,
            reason: "already_processed_job_exists",
            calendarEventId: candidate.calendarEventId,
            pendingJobs: existingJobs.pending.length,
            doneJobs: existingJobs.done.length,
          };
        }
        const meetingFull = await sb.get(
          "meetings",
          `id=eq.${encodeURIComponent(row.id)}&select=*&limit=1`,
        );
        const m = Array.isArray(meetingFull) ? meetingFull[0] : null;
        const clientId = m?.client_id;
        if (clientId) {
          const clients = await sb.get(
            "clients",
            `id=eq.${encodeURIComponent(clientId)}&select=*&limit=1`,
          );
          const client = Array.isArray(clients) ? clients[0] : null;
          const docs = client?.transcripts_folder_id
            ? await driveSearch(
                drive,
                `'${client.transcripts_folder_id}' in parents and trashed=false`,
                { pageSize: 10, fields: "files(id,name,modifiedTime)" },
              )
            : [];
          docs.sort((a, b) =>
            String(b.modifiedTime || "").localeCompare(String(a.modifiedTime || "")),
          );
          const transcriptFile = docs[0];
          if (client && transcriptFile) {
            const payload = {
              clientEmail: client.email || client.email_normalized,
              clientFolderId: client.drive_folder_id,
              transcriptFileId: transcriptFile.id,
              transcriptFileName: transcriptFile.name,
              meetingId: row.id,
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
            const designResult = await runDesign(payload, { queueOnly: true });
            console.log(
              `[intake] re-queued design for already_processed meeting ${candidate.calendarEventId} → ${designResult.jobPath || designResult.jobId}`,
            );
            return {
              skipped: true,
              reason: "already_processed_design_requeued",
              calendarEventId: candidate.calendarEventId,
              designTrigger: { skipped: false, mode: "cursor-agent", ok: true, designResult },
            };
          }
        }
      } catch (e) {
        console.warn(
          `[intake] already_processed re-queue failed: ${String(e?.message || e)}`,
        );
      }
    }
    return { skipped: true, reason: "already_processed", calendarEventId: candidate.calendarEventId };
  }

  const conferences = candidate.meetCode
    ? await listConferenceRecords(auth, candidate.meetCode)
    : [];
  if (!conferences.length && !candidate.forcedSourceDocumentId) {
    // Soft wait — Meet conference records can lag a few minutes after hangup.
    if (!dryRun) {
      await sb.upsert(
        "meetings",
        {
          calendar_event_id: candidate.calendarEventId,
          meet_code: candidate.meetCode,
          title: candidate.title,
          started_at: candidate.startedAt,
          ended_at: candidate.endedAt,
          source: "google_meet",
          status: "waiting_conference",
          error_message: "No conference record yet; will retry on next intake",
        },
        "calendar_event_id",
      );
    }
    return { skipped: false, failed: false, waiting: true, reason: "no_conference" };
  }

  const transcript = candidate.forcedSourceDocumentId
    ? {
        transcriptReady: !dryRun,
        dryRun,
        conference: {
          ...(conferences[0] || {}),
          endTime: candidate.endedAt,
          name: conferences[0]?.name || null,
        },
        transcriptResourceName: null,
        sourceDocumentId: candidate.forcedSourceDocumentId,
        exportUri: null,
        viaDriveWatch: true,
      }
    : dryRun
      ? { transcriptReady: false, dryRun: true, conference: conferences[0] || null }
      : await findReadyTranscriptAcrossConferences(auth, conferences, {
          waitMs: cfg.transcriptWaitMs,
          maxAttempts: cfg.transcriptMaxAttempts,
          drive,
          meetingTitle: candidate.title,
        });

  const conference = transcript.conference || conferences[0] || null;

  if (!transcript.transcriptReady) {
    // Soft wait — Google often publishes the Doc a few minutes after the Meet ends.
    if (!dryRun) {
      await sb.upsert(
        "meetings",
        {
          calendar_event_id: candidate.calendarEventId,
          meet_code: candidate.meetCode,
          conference_record_name: conference?.name || null,
          title: candidate.title,
          started_at: candidate.startedAt,
          ended_at: candidate.endedAt,
          source: "google_meet",
          status: "waiting_transcript",
          error_message: "Transcript not ready yet; will retry on next intake",
        },
        "calendar_event_id",
      );
    }
    return { skipped: false, failed: false, waiting: true, reason: "transcript_not_ready", dryRun };
  }

  const resolved = resolveClientEmail(candidate.attendees, candidate.agencyDomains);
  if (!resolved.clientEmail) {
    if (!dryRun) {
      await sb.upsert(
        "meetings",
        {
          calendar_event_id: candidate.calendarEventId,
          meet_code: candidate.meetCode,
          conference_record_name: conference.name,
          title: candidate.title,
          started_at: candidate.startedAt,
          ended_at: candidate.endedAt,
          source: "google_meet",
          status: "failed",
          error_message: resolved.ambiguityNote || "No client email",
          ambiguity_note: resolved.ambiguityNote,
        },
        "calendar_event_id",
      );
    }
    return { skipped: false, failed: true, reason: "no_client_email" };
  }

  const clients = await sb.get(
    "clients",
    `email_normalized=eq.${encodeURIComponent(resolved.clientEmail)}&select=*&limit=1`,
  );
  const existingClient = Array.isArray(clients) ? clients[0] : null;

  const tree = await ensureDriveTree(drive, {
    existingClient,
    clientEmail: resolved.clientEmail,
    rootFolderId: cfg.driveRootFolderId,
  });

  const fileName = meetingFileName(conference?.endTime || candidate.endedAt);
  let copied;
  if (dryRun) {
    copied = { id: "dry-run", name: fileName, mimeType: "application/vnd.google-apps.document" };
  } else {
    let sourceId = transcript.sourceDocumentId;
    try {
      copied = await driveCopy(
        drive,
        sourceId,
        fileName,
        tree.folderIds.transcripts_folder_id,
      );
    } catch (e) {
      const msg = String(e?.message || e);
      const fallback = await findDriveTranscriptDoc(drive, candidate.title);
      if (!fallback?.id) throw e;
      console.warn(
        `[intake] driveCopy failed (${msg}); retrying with Drive doc ${fallback.id}`,
      );
      sourceId = fallback.id;
      copied = await driveCopy(
        drive,
        sourceId,
        fileName,
        tree.folderIds.transcripts_folder_id,
      );
      transcript.sourceDocumentId = sourceId;
    }
  }

  let clientId = existingClient?.id || null;
  if (!dryRun) {
    const upserted = await sb.upsert(
      "clients",
      {
        email: resolved.clientEmail,
        display_name: resolved.displayName || null,
        drive_folder_id: tree.driveFolderId,
        drive_folder_name: resolved.clientEmail,
        transcripts_folder_id: tree.folderIds.transcripts_folder_id,
        brand_folder_id: tree.folderIds.brand_folder_id,
        logos_folder_id: tree.folderIds.logos_folder_id,
        testimonials_folder_id: tree.folderIds.testimonials_folder_id,
        images_folder_id: tree.folderIds.images_folder_id,
        content_folder_id: tree.folderIds.content_folder_id,
        requirements_folder_id: tree.folderIds.requirements_folder_id,
        generations_folder_id: tree.folderIds.generations_folder_id,
        revisions_folder_id: tree.folderIds.revisions_folder_id,
      },
      "email_normalized",
    );
    clientId = Array.isArray(upserted) ? upserted[0]?.id : upserted?.id;
  }

  const meetingStatus = resolved.ambiguity ? "needs_review" : "ready_for_brief";
  let meetingId = null;
  if (!dryRun) {
    const meetingRows = await sb.upsert(
      "meetings",
      {
        client_id: clientId,
        calendar_event_id: candidate.calendarEventId,
        meet_code: candidate.meetCode,
        conference_record_name: conference.name,
        transcript_resource_name: transcript.transcriptResourceName,
        title: candidate.title,
        started_at: candidate.startedAt,
        ended_at: candidate.endedAt,
        source: "google_meet",
        status: meetingStatus,
        ambiguity_note: resolved.ambiguityNote,
      },
      "calendar_event_id",
    );
    meetingId = Array.isArray(meetingRows) ? meetingRows[0]?.id : meetingRows?.id;

    await sb.upsert(
      "files",
      {
        client_id: clientId,
        meeting_id: meetingId,
        drive_file_id: copied.id,
        drive_folder_id: tree.folderIds.transcripts_folder_id,
        file_name: copied.name || fileName,
        mime_type: copied.mimeType || "application/vnd.google-apps.document",
        category: "meeting_transcript",
        source_document_id: transcript.sourceDocumentId,
        web_view_link: copied.webViewLink || null,
      },
      "drive_file_id",
    );
  }

  const payload = {
    clientEmail: resolved.clientEmail,
    clientFolderId: tree.driveFolderId,
    transcriptFileId: copied.id,
    transcriptFileName: copied.name || fileName,
    meetingId,
    projectId: null,
    clientId,
    generationsFolderId: tree.folderIds.generations_folder_id,
    brandFolderId: tree.folderIds.brand_folder_id,
    logosFolderId: tree.folderIds.logos_folder_id,
    testimonialsFolderId: tree.folderIds.testimonials_folder_id,
    imagesFolderId: tree.folderIds.images_folder_id,
    contentFolderId: tree.folderIds.content_folder_id,
    appBaseUrl: cfg.appBaseUrl || "",
  };

  const webhookUrl = resolveDesignWebhookUrl(cfg);
  const inline = useInlineDesign(cfg);
  const cursorAgent = useCursorAgentDesign(cfg);
  let designTrigger = { skipped: true, reason: "no_webhook_url" };
  if (skipDesignTrigger) {
    designTrigger = { skipped: true, reason: "skip-design-trigger", payload };
  } else if (dryRun) {
    designTrigger = {
      skipped: true,
      reason: "dry-run",
      mode: cursorAgent ? "cursor-agent" : inline ? "inline" : "webhook",
      wouldPostTo: webhookUrl || null,
      payload,
    };
  } else if (cursorAgent) {
    try {
      const designResult = await runDesign(payload, { queueOnly: true });
      designTrigger = {
        skipped: false,
        mode: "cursor-agent",
        ok: true,
        designResult,
        message:
          "Queued for Grok Automation: 3 Cursor designs (Grok Designs) + Claude personal API when ANTHROPIC_API_KEY is set",
      };
    } catch (e) {
      designTrigger = {
        skipped: false,
        mode: "cursor-agent",
        ok: false,
        error: String(e?.message || e),
      };
    }
  } else if (inline) {
    try {
      const designResult = await runDesign(payload);
      designTrigger = { skipped: false, mode: "inline", ok: true, designResult };
    } catch (e) {
      designTrigger = {
        skipped: false,
        mode: "inline",
        ok: false,
        error: String(e?.message || e),
      };
    }
  } else if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    }).catch((e) => ({ ok: false, status: 0, error: String(e) }));
    designTrigger = {
      skipped: false,
      mode: "webhook",
      status: res.status || 0,
      ok: Boolean(res.ok),
      url: webhookUrl,
      error: res.error || null,
    };
  }

  return {
    ok: true,
    clientEmail: resolved.clientEmail,
    meetingId,
    clientId,
    driveFolderId: tree.driveFolderId,
    transcriptFileId: copied.id,
    status: meetingStatus,
    ambiguity: resolved.ambiguity,
    designTrigger,
  };
}

async function savedSourceDocument(sb, sourceDocumentId) {
  const rows = await sb.get(
    "files",
    `source_document_id=eq.${encodeURIComponent(sourceDocumentId)}&select=id&limit=1`,
  );
  return Array.isArray(rows) && rows.length > 0;
}

async function meetingReadyForCalendarEvent(sb, calendarEventId) {
  const rows = await sb.get(
    "meetings",
    `calendar_event_id=eq.${encodeURIComponent(calendarEventId)}&select=id,status&limit=1`,
  );
  const row = Array.isArray(rows) ? rows[0] : null;
  return Boolean(row && ["transcript_saved", "ready_for_brief"].includes(row.status));
}

async function findCalendarEventByTitle(calendar, title, lookbackDays) {
  const now = new Date();
  const timeMin = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000).toISOString();
  const timeMax = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const res = await calendar.events.list({
    calendarId: "primary",
    q: title,
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 20,
  });
  const want = title.trim().toLowerCase();
  const matches = (res.data.items || []).filter((event) => {
    const summary = String(event.summary || "").trim().toLowerCase();
    return summary === want && extractMeetCode(event);
  });
  matches.sort((a, b) => {
    const ta = new Date(a.start?.dateTime || a.start?.date || 0).getTime();
    const tb = new Date(b.start?.dateTime || b.start?.date || 0).getTime();
    return tb - ta;
  });
  return matches[0] || null;
}

/**
 * New transcript Docs in Drive start the client folder even when Calendar
 * still shows an older end time for the same Meet link.
 */
async function ingestRecentDriveTranscripts({
  calendar,
  drive,
  sb,
  cfg,
  auth,
  dryRun,
  skipDesignTrigger,
  savedEventIds,
}) {
  const lookbackMinutes = cfg.lookbackMinutes;
  const since = new Date(Date.now() - lookbackMinutes * 60_000).toISOString();
  const files = await driveSearch(
    drive,
    `mimeType='application/vnd.google-apps.document' and name contains 'Transcript' and trashed=false and createdTime > '${since}'`,
    {
      pageSize: 20,
      fields: "files(id,name,createdTime,modifiedTime)",
    },
  );
  const recent = files.filter((file) => isRecentDriveFile(file, lookbackMinutes));
  console.log(`[intake] drive-watch: ${recent.length} new transcript doc(s)`);

  const lookbackDays = Number(cfg.driveEventLookbackDays) || 30;
  const results = [];
  for (const file of recent) {
    const title = parseMeetTranscriptTitle(file.name);
    if (!title || !file.id) {
      results.push({ skipped: true, reason: "unparsed_title", name: file.name || null });
      continue;
    }
    const alreadySaved = await savedSourceDocument(sb, file.id);
    const event = await findCalendarEventByTitle(calendar, title, lookbackDays);
    if (!event) {
      results.push({
        skipped: true,
        reason: "no_calendar_invite",
        sourceDocumentId: file.id,
        title,
      });
      continue;
    }
    const baseEventId = event.id;
    const decision = driveWatchCalendarEventId({
      calendarEventId: baseEventId,
      sourceDocumentId: file.id,
      alreadySaved,
      meetingReady: await meetingReadyForCalendarEvent(sb, baseEventId),
      savedThisTick: savedEventIds.has(baseEventId),
    });
    if (!decision.ingest) {
      results.push({
        skipped: true,
        reason: decision.reason,
        sourceDocumentId: file.id,
        calendarEventId: baseEventId,
      });
      continue;
    }

    const endedAt = file.createdTime || file.modifiedTime || event.end?.dateTime || event.end?.date;
    const candidate = {
      calendarEventId: decision.calendarEventId,
      title: event.summary || title,
      startedAt: event.start?.dateTime || event.start?.date || endedAt,
      endedAt,
      meetCode: extractMeetCode(event),
      hangoutLink: event.hangoutLink || null,
      attendees: event.attendees || [],
      agencyDomains: cfg.agencyEmailDomains,
      supabaseUrl: cfg.supabaseUrl,
      supabaseKey: cfg.supabaseKey,
      driveRootFolderId: cfg.driveRootFolderId,
      forcedSourceDocumentId: file.id,
    };
    console.log(
      `[intake] drive-watch: ingest ${file.name} → ${decision.calendarEventId} (${decision.reason})`,
    );
    try {
      const result = await processCandidate({
        candidate,
        cfg,
        drive,
        auth,
        sb,
        dryRun,
        skipDesignTrigger,
      });
      results.push({
        calendarEventId: decision.calendarEventId,
        sourceDocumentId: file.id,
        via: "drive-watch",
        ...result,
      });
    } catch (e) {
      results.push({
        calendarEventId: decision.calendarEventId,
        sourceDocumentId: file.id,
        via: "drive-watch",
        failed: true,
        error: String(e?.message || e),
      });
    }
  }
  return results;
}

export async function runIntake(options = {}) {
  const cfg = loadRuntimeConfig();
  const dryRun = Boolean(options.dryRun);
  const skipDesignTrigger = Boolean(options.skipDesignTrigger);

  if (!cfg.supabaseUrl || !cfg.supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }

  const auth = await getGoogleAuth();
  const { calendar, drive } = googleClients(auth);
  const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);

  const events = await listRecentCalendarEvents(calendar, { hours: cfg.calendarHours });
  const candidates = filterEndedMeetEvents(events, {
    lookbackMinutes: cfg.lookbackMinutes,
    agencyDomains: cfg.agencyEmailDomains,
    cfg,
  });

  const results = [];
  if (!candidates.length) {
    console.log("[intake] no ended Meet candidates in lookback window");
  }
  for (const candidate of candidates) {
    try {
      const result = await processCandidate({
        candidate,
        cfg,
        drive,
        auth,
        sb,
        dryRun,
        skipDesignTrigger,
      });
      results.push({ calendarEventId: candidate.calendarEventId, ...result });
    } catch (e) {
      results.push({
        calendarEventId: candidate.calendarEventId,
        failed: true,
        error: String(e?.message || e),
      });
    }
  }

  const savedEventIds = new Set(results.filter((row) => row.ok).map((row) => row.calendarEventId));
  const driveResults = await ingestRecentDriveTranscripts({
    calendar,
    drive,
    sb,
    cfg,
    auth,
    dryRun,
    skipDesignTrigger,
    savedEventIds,
  });
  results.push(...driveResults);

  return {
    ok: true,
    processed: results.filter((r) => r.ok).length,
    candidates: candidates.length,
    driveTranscripts: driveResults.length,
    dryRun,
    results,
    message:
      !candidates.length && !driveResults.some((row) => row.ok)
        ? "No ended Meet candidates in lookback window"
        : undefined,
  };
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("aiwp-intake.mjs");
if (isMain) {
  const { flags, dryRun } = parseArgs();
  if (flags.has("help")) {
    console.log(`Usage: node grok/aiwp-intake.mjs [--dry-run] [--skip-design-trigger]`);
    process.exit(0);
  }
  runIntake({
    dryRun,
    skipDesignTrigger: flags.has("skip-design-trigger"),
  })
    .then((out) => {
      console.log(JSON.stringify(out, null, 2));
      process.exit(out.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
