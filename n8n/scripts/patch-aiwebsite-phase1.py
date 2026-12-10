from pathlib import Path
import re

ROOT = Path(r"D:\Projects\AIwebsite")

# 1) n8n config webhook path
config = ROOT / "src/lib/n8n/config.ts"
text = config.read_text(encoding="utf-8")
if "transcriptToWebsiteDesign" not in text:
    text = text.replace(
        'meetNotesDesignConcept: "aiwp/meet-notes-design-concept",',
        'meetNotesDesignConcept: "aiwp/meet-notes-design-concept",\n'
        '  transcriptToWebsiteDesign: "aiwp/transcript-to-website-design",',
    )
    config.write_text(text, encoding="utf-8")
    print("updated", config)
else:
    print("skip", config)

# 2) n8nIntegrationService event type
integ = ROOT / "src/services/n8n/n8nIntegrationService.ts"
text = integ.read_text(encoding="utf-8")
needle = 'callback.event_type === "design.concept.from_meet_notes"'
insert = (
    'callback.event_type === "design.concept.from_meet_notes" ||\n'
    '    callback.event_type === "design.concept.from_client_drive_transcript"'
)
if "from_client_drive_transcript" not in text:
    if needle not in text:
        raise SystemExit("needle not found in n8nIntegrationService")
    text = text.replace(needle, insert)
    integ.write_text(text, encoding="utf-8")
    print("updated", integ)
else:
    print("skip", integ)

# 3) database.ts
db = ROOT / "src/types/database.ts"
text = db.read_text(encoding="utf-8")
if "client_drive_transcript" not in text:
    text = text.replace(
        'source: "google_meet" | "google_meet_notes";',
        'source: "google_meet" | "google_meet_notes" | "client_drive_transcript";',
    )
    text = text.replace(
        'source?: "google_meet" | "google_meet_notes";',
        'source?: "google_meet" | "google_meet_notes" | "client_drive_transcript";',
    )
    text = text.replace(
        '| "ready"\n            | "approved"',
        '| "ready"\n            | "awaiting_approval"\n            | "approved"',
    )
    text2, n = re.subn(
        r"(design_concepts: \{\n        Row: \{[\s\S]*?decided_at: string \| null;\n)          created_at: string;",
        r"\1"
        "          approval_status: \"pending\" | \"approved\" | \"rejected\" | null;\n"
        "          client_email: string | null;\n"
        "          drive_client_folder_id: string | null;\n"
        "          drive_transcript_file_id: string | null;\n"
        "          drive_transcript_file_name: string | null;\n"
        "          drive_generation_folder_id: string | null;\n"
        "          drive_design_folder_id: string | null;\n"
        "          drive_png_file_id: string | null;\n"
        "          design_version_label: string | null;\n"
        "          n8n_execution_id: string | null;\n"
        "          n8n_resume_url: string | null;\n"
        "          created_at: string;",
        text,
        count=1,
    )
    if n != 1:
        raise SystemExit(f"Row field inject failed count={n}")
    text = text2
    text2, n = re.subn(
        r"(design_concepts: \{\n        Row: \{[\s\S]*?Insert: \{[\s\S]*?)          decided_at\?: string \| null;\n        \};",
        r"\1"
        "          decided_at?: string | null;\n"
        "          approval_status?: \"pending\" | \"approved\" | \"rejected\" | null;\n"
        "          client_email?: string | null;\n"
        "          drive_client_folder_id?: string | null;\n"
        "          drive_transcript_file_id?: string | null;\n"
        "          drive_transcript_file_name?: string | null;\n"
        "          drive_generation_folder_id?: string | null;\n"
        "          drive_design_folder_id?: string | null;\n"
        "          drive_png_file_id?: string | null;\n"
        "          design_version_label?: string | null;\n"
        "          n8n_execution_id?: string | null;\n"
        "          n8n_resume_url?: string | null;\n"
        "        };",
        text,
        count=1,
    )
    if n != 1:
        raise SystemExit(f"Insert field inject failed count={n}")
    db.write_text(text2, encoding="utf-8")
    print("updated", db)
else:
    print("skip", db)

# 4) Rewrite applyDesignConceptWorkflowCallback + helpers/decide/list in service
svc = ROOT / "src/services/design/designConceptService.ts"
text = svc.read_text(encoding="utf-8")

if "sanitizeDesignConceptForClient" not in text:
    text = text.replace(
        'export type DesignConceptRow =\n  Database["public"]["Tables"]["design_concepts"]["Row"];\n',
        'export type DesignConceptRow =\n  Database["public"]["Tables"]["design_concepts"]["Row"];\n\n'
        "function sanitizeDesignConceptForClient(row: DesignConceptRow): DesignConceptRow {\n"
        "  return { ...row, n8n_resume_url: null } as DesignConceptRow;\n"
        "}\n",
    )

if "map(sanitizeDesignConceptForClient)" not in text:
    text = text.replace(
        "  return (data ?? []) as DesignConceptRow[];\n}",
        "  return ((data ?? []) as DesignConceptRow[]).map(sanitizeDesignConceptForClient);\n}",
        1,
    )

text = text.replace(
    """  if (concept.status !== "ready") {
    throw new AppError(
      "CONFLICT",
      `Design concept is ${concept.status}; only ready concepts can be decided.`,
    );
  }""",
    """  if (concept.status !== "ready" && concept.status !== "awaiting_approval") {
    throw new AppError(
      "CONFLICT",
      `Design concept is ${concept.status}; only ready/awaiting_approval concepts can be decided.`,
    );
  }
  // Phase 2 TODO: resume n8n Wait via concept.n8n_resume_url after Yes/No.
""",
)

text = text.replace(
    """    .update({
      status: nextStatus,
      decision_feedback: input.feedback?.trim() || null,
      decided_by: input.actorUserId,
      decided_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.conceptId)
    .eq("status", "ready")
    .eq("content_hash", input.expectedContentHash)""",
    """    .update({
      status: nextStatus,
      approval_status: input.decision === "approved" ? "approved" : "rejected",
      decision_feedback: input.feedback?.trim() || null,
      decided_by: input.actorUserId,
      decided_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.conceptId)
    .in("status", ["ready", "awaiting_approval"])
    .eq("content_hash", input.expectedContentHash)""",
)

callback_fn = '''export async function applyDesignConceptWorkflowCallback(input: {
  eventType: string;
  clientId?: string | null;
  projectId?: string | null;
  status: "succeeded" | "failed" | "running";
  result?: Record<string, unknown>;
  error?: { message: string; code?: string } | null;
}) {
  if (
    input.eventType !== "design.concept.generate" &&
    input.eventType !== "design.concept.ready" &&
    input.eventType !== "design.concept.from_meet_notes" &&
    input.eventType !== "design.concept.from_client_drive_transcript"
  ) {
    return;
  }

  let conceptId = input.result?.design_concept_id as string | undefined;
  const createIfMissing = Boolean(input.result?.create_if_missing);
  if (
    !conceptId &&
    !(createIfMissing && input.eventType === "design.concept.from_client_drive_transcript")
  ) {
    return;
  }

  const supabase = getSupabaseServiceClient();

  if (input.status === "running") {
    if (!conceptId) return;
    await supabase
      .from("design_concepts")
      .update({
        status: "generating",
        updated_at: new Date().toISOString(),
      })
      .eq("id", conceptId);
    return;
  }

  if (input.status === "failed") {
    if (!conceptId) return;
    await supabase
      .from("design_concepts")
      .update({
        status: "failed",
        error_message: input.error?.message ?? "Design concept failed",
        updated_at: new Date().toISOString(),
      })
      .eq("id", conceptId);

    const failedMeetingId = input.result?.meeting_id as string | undefined;
    if (failedMeetingId) {
      const code = input.error?.code;
      await supabase
        .from("meetings")
        .update({
          auto_fetch_status:
            code === "NOT_AVAILABLE" ? "unavailable" : "failed",
        })
        .eq("id", failedMeetingId);
    }
    return;
  }

  const prototypeHtml =
    (input.result?.prototype_html as string | undefined) ?? null;
  const desktop =
    (input.result?.desktop_preview_data_url as string | undefined) ?? null;
  const mobile =
    (input.result?.mobile_preview_data_url as string | undefined) ?? null;
  const renderMode =
    (input.result?.render_mode as "live" | "stub" | "failed" | undefined) ??
    "stub";
  const liveAi = Boolean(input.result?.live_ai);
  const title =
    (input.result?.title as string | undefined) || "Website design concept";
  const summary =
    (input.result?.summary as string | undefined) ||
    "Design concept ready for review";
  const designSpec =
    (input.result?.design_spec as Record<string, unknown> | undefined) ?? {};
  const model = (input.result?.model as string | undefined) ?? null;
  const contentHash =
    (input.result?.content_hash as string | undefined) ??
    hashContent([conceptId || "new", prototypeHtml ?? "", desktop ?? ""]);
  const awaiting =
    input.eventType === "design.concept.from_client_drive_transcript" ||
    input.result?.workflow_status === "awaiting_approval";
  const nextStatus = awaiting ? "awaiting_approval" : "ready";

  const driveFields = {
    client_email: (input.result?.client_email as string | undefined) ?? null,
    drive_client_folder_id:
      (input.result?.drive_client_folder_id as string | undefined) ?? null,
    drive_transcript_file_id:
      (input.result?.drive_transcript_file_id as string | undefined) ?? null,
    drive_transcript_file_name:
      (input.result?.drive_transcript_file_name as string | undefined) ?? null,
    drive_generation_folder_id:
      (input.result?.drive_generation_folder_id as string | undefined) ?? null,
    drive_design_folder_id:
      (input.result?.drive_design_folder_id as string | undefined) ?? null,
    drive_png_file_id:
      (input.result?.drive_png_file_id as string | undefined) ?? null,
    design_version_label:
      (input.result?.design_version_label as string | undefined) ?? null,
    n8n_execution_id: input.result?.n8n_execution_id
      ? String(input.result.n8n_execution_id)
      : null,
    n8n_resume_url: (input.result?.n8n_resume_url as string | undefined) ?? null,
    approval_status: "pending" as const,
  };

  if (
    input.eventType === "design.concept.from_client_drive_transcript" &&
    (!conceptId || createIfMissing)
  ) {
    const transcriptFileId = driveFields.drive_transcript_file_id;
    if (!conceptId && transcriptFileId) {
      const { data: existing } = await supabase
        .from("design_concepts")
        .select("id")
        .eq("drive_transcript_file_id", transcriptFileId)
        .in("status", [
          "queued",
          "generating",
          "rendering",
          "ready",
          "awaiting_approval",
          "approved",
        ])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing?.id) conceptId = existing.id;
    }

    if (!conceptId) {
      let clientId = input.clientId ?? null;
      if (!clientId && driveFields.client_email) {
        const { data: client } = await supabase
          .from("clients")
          .select("id")
          .eq("email_normalized", driveFields.client_email.toLowerCase())
          .maybeSingle();
        clientId = client?.id ?? null;
      }
      if (!clientId) {
        throw new AppError(
          "NOT_FOUND",
          "Cannot create design concept: client not found for Drive transcript callback.",
        );
      }
      const versionNumber = Number(input.result?.version_number ?? 1) || 1;
      const { data: created, error: createError } = await supabase
        .from("design_concepts")
        .insert({
          client_id: clientId,
          project_id: input.projectId ?? null,
          meeting_id: (input.result?.meeting_id as string | undefined) ?? null,
          version_number: versionNumber,
          source: "client_drive_transcript",
          status: nextStatus,
          title,
          summary,
          prototype_html: prototypeHtml,
          desktop_preview_data_url: desktop,
          mobile_preview_data_url: mobile,
          render_mode: renderMode,
          live_ai: liveAi,
          model,
          design_spec: designSpec,
          content_hash: contentHash,
          prompt_version: "design-concept-drive-transcript-v1",
          provider: "anthropic",
          ...driveFields,
        })
        .select("id")
        .single();
      if (createError || !created) {
        throw new AppError(
          "INTERNAL",
          "Failed to create design concept from Drive transcript.",
          { cause: createError },
        );
      }
      conceptId = created.id;
    }
  }

  if (!conceptId) return;

  await supabase
    .from("design_concepts")
    .update({
      status: nextStatus,
      title,
      summary,
      prototype_html: prototypeHtml,
      desktop_preview_data_url: desktop,
      mobile_preview_data_url: mobile,
      render_mode: renderMode,
      live_ai: liveAi,
      model,
      design_spec: designSpec,
      content_hash: contentHash,
      error_message: null,
      updated_at: new Date().toISOString(),
      ...driveFields,
    })
    .eq("id", conceptId)
    .in("status", [
      "queued",
      "generating",
      "rendering",
      "failed",
      "ready",
      "awaiting_approval",
    ]);

  const meetingId = input.result?.meeting_id as string | undefined;
  if (meetingId) {
    const { data: meetingRow } = await supabase
      .from("meetings")
      .select("provider_meta")
      .eq("id", meetingId)
      .maybeSingle();
    const existingMeta =
      meetingRow &&
      typeof (meetingRow as { provider_meta?: unknown }).provider_meta ===
        "object" &&
      (meetingRow as { provider_meta: Record<string, unknown> }).provider_meta
        ? (meetingRow as { provider_meta: Record<string, unknown> }).provider_meta
        : {};
    await supabase
      .from("meetings")
      .update({
        auto_fetch_status: "succeeded",
        provider_meta: {
          ...existingMeta,
          notes_design_concept_id: conceptId,
          notes_file_id: input.result?.notes_drive_file_id ?? null,
          notes_file_name: input.result?.notes_file_name ?? null,
          notes_fetched_at: new Date().toISOString(),
          drive_transcript_file_id: driveFields.drive_transcript_file_id,
          design_version_label: driveFields.design_version_label,
        },
      })
      .eq("id", meetingId);
  }
}
'''

text2, n = re.subn(
    r"export async function applyDesignConceptWorkflowCallback\([\s\S]*$",
    callback_fn,
    text,
    count=1,
)
if n != 1:
    raise SystemExit(f"callback replace failed count={n}")
svc.write_text(text2, encoding="utf-8")
print("updated", svc)

# 5) DesignReviewView
view = ROOT / "src/features/design/DesignReviewView.tsx"
text = view.read_text(encoding="utf-8")
if "Yes — Approve Design" not in text:
    text = text.replace(
        """type DesignConcept = {
  id: string;
  title: string | null;
  summary: string | null;
  status: string;
  version_number: number;
  content_hash: string | null;
  desktop_preview_data_url: string | null;
  mobile_preview_data_url: string | null;
  render_mode: string;
  live_ai: boolean;
  created_at: string;
  decision_feedback: string | null;
  source: string;
};""",
        """type DesignConcept = {
  id: string;
  title: string | null;
  summary: string | null;
  status: string;
  version_number: number;
  content_hash: string | null;
  desktop_preview_data_url: string | null;
  mobile_preview_data_url: string | null;
  render_mode: string;
  live_ai: boolean;
  created_at: string;
  decision_feedback: string | null;
  source: string;
  client_email?: string | null;
  design_version_label?: string | null;
  approval_status?: string | null;
  meeting_id?: string | null;
};""",
    )
    text = text.replace(
        'const ready = list.find((i) => i.status === "ready");',
        'const ready = list.find((i) => i.status === "ready" || i.status === "awaiting_approval");',
    )
    text = text.replace(
        """                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <StatusChip status={selected.status} />
                      <StatusChip status={selected.render_mode} />
                      <StatusChip
                        status={selected.live_ai ? "live_ai" : "stub_ai"}
                      />
                      <StatusChip status={selected.source} />
                    </Stack>""",
        """                    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                      <StatusChip status={selected.status} />
                      {selected.approval_status ? (
                        <StatusChip status={selected.approval_status} />
                      ) : null}
                      <StatusChip status={selected.render_mode} />
                      <StatusChip
                        status={selected.live_ai ? "live_ai" : "stub_ai"}
                      />
                      <StatusChip status={selected.source} />
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      {[
                        selected.client_email
                          ? `Client: ${selected.client_email}`
                          : null,
                        selected.meeting_id
                          ? `Meeting: ${selected.meeting_id}`
                          : null,
                        selected.design_version_label ||
                          `Version v${selected.version_number}`,
                        `Generated: ${new Date(selected.created_at).toLocaleString()}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Typography>
                    <Alert severity="info">
                      Yes/No records the decision for Phase 1. n8n Wait resume and
                      regeneration are Phase 2 — this does not publish a website.
                    </Alert>""",
    )
    text = text.replace(
        '{selected.status === "ready" ? (',
        '{selected.status === "ready" || selected.status === "awaiting_approval" ? (',
    )
    text = text.replace(
        """                        <Button
                          variant="contained"
                          color="success"
                          disabled={busy}
                          onClick={() => setApproveOpen(true)}
                        >
                          Yes
                        </Button>
                        <Button
                          variant="outlined"
                          color="error"
                          disabled={busy}
                          onClick={() => setRejectOpen(true)}
                        >
                          No
                        </Button>""",
        """                        <Button
                          variant="contained"
                          color="success"
                          disabled={busy}
                          onClick={() => setApproveOpen(true)}
                        >
                          Yes — Approve Design
                        </Button>
                        <Button
                          variant="outlined"
                          color="error"
                          disabled={busy}
                          onClick={() => setRejectOpen(true)}
                        >
                          No — Reject Design
                        </Button>""",
    )
    view.write_text(text, encoding="utf-8")
    print("updated", view)
else:
    print("skip", view)

# env.example note
env = ROOT / ".env.example"
etext = env.read_text(encoding="utf-8")
if "AIWP 53" not in etext:
    etext = etext.replace(
        "# Design-concept Playwright renderer (qa-runner /render-html). Used by n8n 52 when live.",
        "# Design-concept Playwright renderer (qa-runner /render-html). Used by n8n 52/53/54 when live.",
    )
    env.write_text(etext, encoding="utf-8")
    print("updated", env)

print("done")
