#!/usr/bin/env node
/**
 * Manual transcript upload fallback (replaces manual-transcript-upload n8n webhook).
 *
 * Accepts JSON:
 *   { clientEmail, title?, transcript, meetingId? }
 * Creates/reuses Drive tree, writes a Docs-compatible text file into
 * 01_Meeting_Transcripts, upserts Supabase, optionally triggers design webhook.
 *
 * Usage:
 *   node grok/aiwp-manual-upload.mjs --payload body.json
 *   node grok/aiwp-manual-upload.mjs --dry-run --payload body.json
 */
import fs from "node:fs";
import { loadRuntimeConfig, resolveDesignWebhookUrl, useInlineDesign } from "./lib/config.mjs";
import { parseArgs } from "./lib/env.mjs";
import { CLIENT_SUBFOLDERS, meetingFileName, normalizeEmail } from "./lib/client-helpers.mjs";
import { getGoogleAuth, googleClients } from "./lib/google-auth.mjs";
import {
  driveCreateFolder,
  driveGet,
  driveListChildren,
  driveSearch,
  driveUploadText,
} from "./lib/google-apis.mjs";
import { createSupabase } from "./lib/supabase.mjs";
import { runDesign } from "./aiwp-design.mjs";

async function ensureDriveTree(drive, { existingClient, clientEmail, rootFolderId }) {
  if (existingClient?.drive_folder_id && existingClient?.transcripts_folder_id) {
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
    const found = await driveSearch(drive, q, { pageSize: 1 });
    driveFolderId = found[0]?.id || null;
  }
  if (!driveFolderId) {
    driveFolderId = (await driveCreateFolder(drive, clientEmail, rootFolderId || undefined)).id;
  }

  const children = await driveListChildren(drive, driveFolderId);
  const byName = Object.fromEntries(children.map((f) => [f.name, f.id]));
  const folderIds = {};
  for (const sub of CLIENT_SUBFOLDERS) {
    folderIds[sub.key] = byName[sub.name]
      ? byName[sub.name]
      : (await driveCreateFolder(drive, sub.name, driveFolderId)).id;
  }
  return { driveFolderId, folderIds };
}

export async function runManualUpload(body, { dryRun = false, skipDesignTrigger = false } = {}) {
  const cfg = loadRuntimeConfig();
  const clientEmail = normalizeEmail(body.clientEmail || body.client_email);
  const transcript = String(body.transcript || body.text || "").trim();
  const title = String(body.title || "Manual transcript").trim();
  if (!clientEmail) throw new Error("clientEmail required");
  if (!transcript) throw new Error("transcript required");
  if (!cfg.supabaseUrl || !cfg.supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }

  const auth = await getGoogleAuth();
  const { drive } = googleClients(auth);
  const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);

  const clients = await sb.get(
    "clients",
    `email_normalized=eq.${encodeURIComponent(clientEmail)}&select=*&limit=1`,
  );
  const existingClient = Array.isArray(clients) ? clients[0] : null;
  const tree = await ensureDriveTree(drive, {
    existingClient,
    clientEmail,
    rootFolderId: cfg.driveRootFolderId,
  });

  const fileName = `${meetingFileName(new Date())}_manual.txt`;
  let uploaded = { id: "dry-run", name: fileName, webViewLink: null };
  if (!dryRun) {
    uploaded = await driveUploadText(drive, {
      name: fileName,
      parents: [tree.folderIds.transcripts_folder_id],
      mimeType: "text/plain",
      content: transcript,
    });
  }

  let clientId = existingClient?.id || null;
  let meetingId = body.meetingId || null;
  if (!dryRun) {
    const upserted = await sb.upsert(
      "clients",
      {
        email: clientEmail,
        display_name: body.displayName || existingClient?.display_name || null,
        drive_folder_id: tree.driveFolderId,
        drive_folder_name: clientEmail,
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

    const meetingRows = await sb.insert("meetings", {
      client_id: clientId,
      calendar_event_id: body.calendarEventId || `manual_${Date.now()}`,
      title,
      ended_at: new Date().toISOString(),
      source: "manual_upload",
      status: "ready_for_brief",
    });
    meetingId = Array.isArray(meetingRows) ? meetingRows[0]?.id : meetingRows?.id;

    await sb.upsert(
      "files",
      {
        client_id: clientId,
        meeting_id: meetingId,
        drive_file_id: uploaded.id,
        drive_folder_id: tree.folderIds.transcripts_folder_id,
        file_name: uploaded.name || fileName,
        mime_type: "text/plain",
        category: "meeting_transcript",
        web_view_link: uploaded.webViewLink || null,
      },
      "drive_file_id",
    );
  }

  const payload = {
    clientEmail,
    clientFolderId: tree.driveFolderId,
    transcriptFileId: uploaded.id,
    transcriptFileName: uploaded.name || fileName,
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
  let designTrigger = { skipped: true };
  if (dryRun || skipDesignTrigger) {
    designTrigger = { skipped: true, reason: dryRun ? "dry-run" : "skip-design-trigger" };
  } else if (inline) {
    try {
      designTrigger = {
        skipped: false,
        mode: "inline",
        ok: true,
        designResult: await runDesign(payload),
      };
    } catch (e) {
      designTrigger = { skipped: false, mode: "inline", ok: false, error: String(e?.message || e) };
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
    };
  }

  return { ok: true, dryRun, payload, designTrigger };
}

const isMain =
  process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("aiwp-manual-upload.mjs");
if (isMain) {
  const args = parseArgs();
  if (args.flags.has("help")) {
    console.log(`Usage: node grok/aiwp-manual-upload.mjs [--dry-run] --payload body.json`);
    process.exit(0);
  }
  const path = args.jsonPath || args.positionals[0];
  if (!path) {
    console.error("Missing --payload");
    process.exit(1);
  }
  const body = JSON.parse(fs.readFileSync(path, "utf8"));
  runManualUpload(body, {
    dryRun: args.dryRun,
    skipDesignTrigger: args.flags.has("skip-design-trigger"),
  })
    .then((out) => {
      console.log(JSON.stringify(out, null, 2));
      process.exit(0);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
