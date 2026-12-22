#!/usr/bin/env node
/**
 * Pull Design Review chat revisions.
 * Grok Designs stay on the Cursor/Grok path.
 * Dedicated Design revisions run the same personal-key agent that created them.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRuntimeConfig } from "./lib/config.mjs";
import { createSupabase } from "./lib/supabase.mjs";
import { writeDesignJob, listPendingJobs, readJob } from "./lib/jobs.mjs";
import { wakeDesignAutomation } from "./lib/wake-automation.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function phase1(row) {
  const spec = row?.design_spec && typeof row.design_spec === "object" ? row.design_spec : {};
  return spec.phase1 && typeof spec.phase1 === "object" ? spec.phase1 : {};
}

function pendingJobs() {
  return listPendingJobs().map((p) => {
    try {
      return { filePath: p, job: readJob(p) };
    } catch {
      return null;
    }
  });
}

function jobForConcept(pending, conceptId) {
  return pending.find(
    (entry) => entry?.job && entry.job.payload?.design_concept_id === conceptId,
  );
}

function runPersonalApiJob(jobPath) {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [path.join(__dirname, "aiwp-design.mjs"), "--personal-api", "--job", jobPath],
      {
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      err += d;
    });
    child.on("close", (code) => {
      resolve({ code, out: out.trim(), err: err.trim() });
    });
  });
}

function revisionPayload(row, stored, extras) {
  const p1 = phase1(row);
  const provider = String(
    stored?.designProvider || p1.design_provider || row.provider || "openai",
  ).toLowerCase();
  return {
    ...(stored || {}),
    clientEmail: stored?.clientEmail || p1.client_email || null,
    clientFolderId: stored?.clientFolderId || p1.drive_client_folder_id || null,
    transcriptFileId:
      stored?.transcriptFileId || p1.drive_transcript_file_id || null,
    transcriptFileName:
      stored?.transcriptFileName || p1.drive_transcript_file_name || null,
    generationsFolderId:
      stored?.generationsFolderId || p1.drive_generation_folder_id || null,
    meetingId: stored?.meetingId || row.meeting_id || null,
    projectId: stored?.projectId || row.project_id || null,
    clientId: stored?.clientId || row.client_id || null,
    design_concept_id: row.id,
    designProvider: provider,
    skipParallelFanout: true,
    revisionMode: "surgical",
    rejectionFeedback:
      stored?.rejectionFeedback || p1.rejection_feedback || null,
    previousPrototypeHtml:
      stored?.previousPrototypeHtml || row.prototype_html || null,
    prototypeHtml: stored?.prototypeHtml || row.prototype_html || null,
    versionNumber: stored?.versionNumber || row.version_number || null,
    designVersionLabel:
      stored?.designVersionLabel || p1.design_version_label || null,
    title: stored?.title || row.title || null,
    model: stored?.model || row.model || null,
    ...extras,
  };
}

async function pullCursorRevisions(cfg, rows, pending) {
  const created = [];
  for (const row of rows) {
    const p1 = phase1(row);
    if (!p1.cursor_revision_pending) continue;
    const conceptId = row.id;
    if (jobForConcept(pending, conceptId)) continue;

    const stored =
      p1.cursor_revision_payload && typeof p1.cursor_revision_payload === "object"
        ? p1.cursor_revision_payload
        : null;
    const payload = revisionPayload(row, stored, {
      aiBackend: "cursor",
      designMode: "cursor-agent",
    });

    if (!payload.clientEmail || !payload.transcriptFileId) continue;

    const job = writeDesignJob(payload, { providers: [payload.designProvider] });
    const wake = await wakeDesignAutomation(cfg, {
      event: "aiwp.design_job_queued",
      jobId: job.id,
      providers: [payload.designProvider],
      job: job.job,
      payload,
    });
    created.push({
      conceptId,
      jobId: job.id,
      provider: payload.designProvider,
      filePath: job.filePath,
      wake,
    });
  }
  return created;
}

async function pullPersonalApiRevisions(rows, pending) {
  const created = [];
  for (const row of rows) {
    const p1 = phase1(row);
    if (!p1.personal_api_revision_pending) continue;
    const conceptId = row.id;
    const existing = jobForConcept(pending, conceptId);
    const stored =
      p1.personal_api_revision_payload &&
      typeof p1.personal_api_revision_payload === "object"
        ? p1.personal_api_revision_payload
        : null;
    const payload = revisionPayload(row, stored, {
      aiBackend: "api",
      designMode: "personal-api",
      personalApiRevision: true,
    });

    if (!payload.clientEmail || !payload.transcriptFileId) continue;

    const job =
      existing ||
      writeDesignJob(payload, {
        providers: [payload.designProvider],
        runPersonalApi: true,
        personalApiProviders: [payload.designProvider],
      });
    const jobPath = existing?.filePath || job.filePath;
    const jobId = existing?.job?.id || job.id;
    const run = await runPersonalApiJob(jobPath);
    created.push({
      conceptId,
      jobId,
      provider: payload.designProvider,
      filePath: jobPath,
      aiBackend: "api",
      run,
    });
  }
  return created;
}

async function main() {
  const cfg = loadRuntimeConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) {
    console.log(JSON.stringify({ ok: false, error: "supabase_not_configured" }, null, 2));
    process.exit(1);
  }

  const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
  const list = await sb.get(
    "design_concepts",
    "status=eq.generating&select=id,client_id,meeting_id,project_id,provider,model,title,prototype_html,design_spec,version_number,created_at,updated_at&order=updated_at.desc&limit=20",
  );
  const rows = Array.isArray(list) ? list : [];
  const pending = pendingJobs();

  const cursorJobs = await pullCursorRevisions(cfg, rows, pending);
  const personalJobs = await pullPersonalApiRevisions(rows, pendingJobs());

  console.log(
    JSON.stringify(
      {
        ok: true,
        scanned: rows.length,
        created: cursorJobs.length + personalJobs.length,
        jobs: [...cursorJobs, ...personalJobs],
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
