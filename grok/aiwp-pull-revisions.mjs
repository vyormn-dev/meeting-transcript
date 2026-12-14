#!/usr/bin/env node
/**
 * Pull Design Review chat revisions flagged for Cursor/Grok (no n8n).
 * Writes surgical jobs into grok/jobs/pending/.
 */
import { loadRuntimeConfig } from "./lib/config.mjs";
import { createSupabase } from "./lib/supabase.mjs";
import { writeDesignJob, listPendingJobs, readJob } from "./lib/jobs.mjs";
import { wakeDesignAutomation } from "./lib/wake-automation.mjs";

function phase1(row) {
  const spec = row?.design_spec && typeof row.design_spec === "object" ? row.design_spec : {};
  return spec.phase1 && typeof spec.phase1 === "object" ? spec.phase1 : {};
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
  const pending = listPendingJobs().map((p) => {
    try {
      return readJob(p);
    } catch {
      return null;
    }
  });

  const created = [];
  for (const row of rows) {
    const p1 = phase1(row);
    if (!p1.cursor_revision_pending) continue;
    const conceptId = row.id;
    const already = pending.some(
      (job) => job && job.payload?.design_concept_id === conceptId,
    );
    if (already) continue;

    const stored =
      p1.cursor_revision_payload && typeof p1.cursor_revision_payload === "object"
        ? p1.cursor_revision_payload
        : null;
    const provider = String(
      stored?.designProvider || p1.design_provider || row.provider || "openai",
    ).toLowerCase();
    const payload = {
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
      design_concept_id: conceptId,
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
      aiBackend: "cursor",
      designMode: "cursor-agent",
    };

    if (!payload.clientEmail || !payload.transcriptFileId) continue;

    const job = writeDesignJob(payload, { providers: [provider] });
    const wake = await wakeDesignAutomation(cfg, {
      event: "aiwp.design_job_queued",
      jobId: job.id,
      providers: [provider],
      job: job.job,
      payload,
    });
    created.push({
      conceptId,
      jobId: job.id,
      provider,
      filePath: job.filePath,
      wake,
    });
  }

  console.log(
    JSON.stringify(
      { ok: true, scanned: rows.length, created: created.length, jobs: created },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
