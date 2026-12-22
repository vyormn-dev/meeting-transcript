#!/usr/bin/env node
/**
 * AIWP 53 replacement — Transcript → website design (Phase 1, no Wait).
 *
 * Usage:
 *   node grok/aiwp-design.mjs --payload path/to/body.json
 *   echo '{...}' | node grok/aiwp-design.mjs
 *   node grok/aiwp-design.mjs --dry-run --payload body.json
 *   node grok/aiwp-design.mjs --provider anthropic --payload body.json
 *   node grok/aiwp-design.mjs --claude-api --job path/to/job.json
 *   node grok/aiwp-design.mjs --personal-api --job path/to/job.json
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { REPO_ROOT } from "./lib/env.mjs";
import {
  hasPersonalApiKey,
  loadRuntimeConfig,
  personalApiKeyEnvName,
  personalApiProviders,
  shouldRunClaudeApiDesign,
  shouldRunPersonalApiDesign,
} from "./lib/config.mjs";
import { parseArgs } from "./lib/env.mjs";
import { normalizeProvider, PROVIDER_LABELS } from "./lib/client-helpers.mjs";
import { getGoogleAuth, googleClients } from "./lib/google-auth.mjs";
import {
  driveCreateFolder,
  driveExportText,
  driveSearch,
  driveUploadPng,
  driveUploadText,
} from "./lib/google-apis.mjs";
import { createSupabase } from "./lib/supabase.mjs";
import { signCallback, uuidv4 } from "./lib/hmac.mjs";
import { callProvider, classifyRevision, extractJson } from "./lib/ai-providers.mjs";
import {
  SYSTEM_FOLLOWUP_EXTRACT,
  SYSTEM_FULL,
  SYSTEM_REQUIREMENTS,
  SYSTEM_SURGICAL,
  finalizePrototypeHtml,
  stubHtml,
  svgDataUrl,
  wrapFigmaBanner,
} from "./lib/design-html.mjs";

/**
 * Claude Design uses the keys in this machine's .env. The Cloud Agent that
 * writes Grok Designs does not see that file, so start --personal-api here
 * and leave the queued Grok job untouched.
 */
function startLocalPersonalApi(jobPath) {
  const logFile = path.join(REPO_ROOT, "grok", "jobs", "personal-api.log");
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const logFd = fs.openSync(logFile, "a");
  const child = spawn(
    process.execPath,
    [path.join(REPO_ROOT, "grok", "aiwp-design.mjs"), "--personal-api", "--job", jobPath],
    {
      detached: true,
      stdio: ["ignore", logFd, logFd],
      cwd: REPO_ROOT,
      windowsHide: true,
      env: process.env,
    },
  );
  child.unref();
  fs.closeSync(logFd);
  return { started: true, pid: child.pid, logPath: logFile };
}

function validatePayload(body, cfg) {
  const clientEmail = String(body.clientEmail || body.client_email || "")
    .trim()
    .toLowerCase();
  const clientFolderId = String(
    body.clientFolderId || body.drive_client_folder_id || body.driveFolderId || "",
  ).trim();
  const transcriptFileId = String(
    body.transcriptFileId || body.savedDriveFileId || body.drive_transcript_file_id || "",
  ).trim();
  const transcriptFileName = String(
    body.transcriptFileName || body.savedFileName || "Meeting transcript",
  ).trim();
  if (!clientEmail) throw new Error("clientEmail required");
  if (!clientFolderId) throw new Error("clientFolderId required");
  if (!transcriptFileId) throw new Error("transcriptFileId required");

  return {
    clientEmail,
    clientFolderId,
    transcriptFileId,
    transcriptFileName,
    meetingId: body.meetingId || body.meeting_id || null,
    projectId: body.projectId || body.project_id || null,
    clientId: body.clientId || body.client_id || null,
    generationsFolderId: body.generationsFolderId || body.generations_folder_id || null,
    brandFolderId: body.brandFolderId || body.brand_folder_id || null,
    logosFolderId: body.logosFolderId || body.logos_folder_id || null,
    imagesFolderId: body.imagesFolderId || body.images_folder_id || null,
    contentFolderId: body.contentFolderId || body.content_folder_id || null,
    testimonialsFolderId: body.testimonialsFolderId || body.testimonials_folder_id || null,
    designProvider: normalizeProvider(body.designProvider || body.provider),
    skipParallelFanout: Boolean(body.skipParallelFanout),
    regenerate: Boolean(body.regenerate),
    approveExisting: Boolean(body.approveExisting || body.forceApprovePackage),
    rejectionFeedback: body.rejectionFeedback || body.feedback || null,
    revisionMode: body.revisionMode || null,
    revisionSource: body.revisionSource || null,
    previousPrototypeHtml: body.previousPrototypeHtml || body.prototype_html || null,
    previousRequirements: body.requirements || body.previousRequirements || null,
    approvedConceptId: body.approvedConceptId || body.previousConceptId || null,
    parentConceptId: body.parentConceptId || body.parent_concept_id || body.previousConceptId || null,
    designConceptId: body.design_concept_id || body.designConceptId || null,
    personalApiRevision: Boolean(body.personalApiRevision),
    versionNumber: body.versionNumber || null,
    designVersionLabel: body.designVersionLabel || null,
    appBaseUrl: String(body.appBaseUrl || cfg.appBaseUrl || "").replace(/\/$/, ""),
    rawTriggerBody: body,
  };
}

async function loadApprovedDesign(sb, clientEmail) {
  try {
    const rows = await sb.get(
      "design_concepts",
      `client_email=eq.${encodeURIComponent(clientEmail)}&select=${encodeURIComponent(
        "id,status,approval_status,provider,prototype_html,design_spec,version_number,design_version_label,updated_at,created_at",
      )}&order=updated_at.desc&limit=10`,
    );
    const list = Array.isArray(rows) ? rows : [];
    return (
      list.find(
        (r) =>
          r.prototype_html &&
          (["approved", "ready"].includes(r.status) || r.approval_status === "approved"),
      ) || null
    );
  } catch (e) {
    // Intake Supabase may not have design_concepts (lives on AIwebsite) — continue without surgical mode
    console.warn("[design] loadApprovedDesign skipped:", String(e?.message || e));
    return null;
  }
}

async function collectClientAssets(drive, ctx) {
  const folders = [
    { key: "brand", id: ctx.brandFolderId },
    { key: "logos", id: ctx.logosFolderId },
    { key: "testimonials", id: ctx.testimonialsFolderId },
    { key: "images", id: ctx.imagesFolderId },
    { key: "content", id: ctx.contentFolderId },
  ].filter((f) => f.id);
  const assets = { brand: [], logos: [], testimonials: [], images: [], content: [] };
  for (const folder of folders) {
    try {
      const files = await driveSearch(
        drive,
        `'${folder.id}' in parents and trashed = false`,
        { pageSize: 10, fields: "files(id,name,mimeType,webViewLink)" },
      );
      assets[folder.key] = files.map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        webViewLink: f.webViewLink || null,
      }));
    } catch {
      assets[folder.key] = [];
    }
  }
  return assets;
}

async function analyzeRequirements(cfg, ctx) {
  const provider = ctx.designProvider || "anthropic";
  const hasPrev = Boolean(ctx.previousPrototypeHtml);
  const revisionMode =
    ctx.revisionMode ||
    classifyRevision(ctx.rejectionFeedback, hasPrev, {
      revisionSource: ctx.revisionSource,
      transcriptText: ctx.transcriptText,
    });

  if (
    revisionMode === "surgical" &&
    ctx.revisionSource === "followup_transcript" &&
    ctx.previousPrototypeHtml
  ) {
    const user = JSON.stringify(
      {
        task: "Extract change directives from follow-up transcript",
        revisionMode,
        revisionSource: ctx.revisionSource,
        previous_requirements: ctx.previousRequirements || null,
        output_schema: {
          full_redo: false,
          change_directives: [],
          revision_summary: "",
          untouched_note: "",
        },
        transcript: String(ctx.transcriptText || "").slice(0, 60000),
      },
      null,
      2,
    );
    const result = await callProvider(cfg, provider, SYSTEM_FOLLOWUP_EXTRACT, user, {
      maxTokens: 4000,
    });
    const parsed = extractJson(result.text) || {};
    if (parsed.full_redo) {
      // fall through to full brief
    } else {
      const requirements = {
        ...(ctx.previousRequirements && typeof ctx.previousRequirements === "object"
          ? ctx.previousRequirements
          : {}),
        change_directives: parsed.change_directives || [],
        revision_summary: parsed.revision_summary || "",
        surgical: true,
        business_name:
          (ctx.previousRequirements && ctx.previousRequirements.business_name) || null,
      };
      return {
        requirements,
        liveAi: result.liveAi,
        model: result.model,
        provider,
        revisionMode: "surgical",
        changeDirectives: parsed.change_directives || [],
      };
    }
  }

  const user = JSON.stringify(
    {
      task: "Analyze meeting transcript for website design requirements",
      clientEmail: ctx.clientEmail,
      transcriptFileName: ctx.transcriptFileName,
      clientAssets: ctx.clientAssets,
      designProvider: provider,
      rejectionFeedback: ctx.rejectionFeedback,
      revisionMode,
      fields: [
        "business_name",
        "industry",
        "website_purpose",
        "target_audience",
        "pages_and_sections",
        "site_map",
        "colours_and_typography",
        "layout_and_style",
        "services_and_products",
        "cta_buttons",
        "images_and_branding",
        "must_implement_directives",
        "additional_instructions",
        "assumptions",
      ],
      transcript: String(ctx.transcriptText || "").slice(0, 60000),
    },
    null,
    2,
  );

  const result = await callProvider(cfg, provider, SYSTEM_REQUIREMENTS, user, {
    maxTokens: 4000,
  });

  let requirements;
  if (!result.liveAi) {
    requirements = {
      business_name: null,
      industry: null,
      website_purpose: "Marketing website based on meeting discussion",
      target_audience: null,
      pages_and_sections: ["Home", "About", "Services", "Contact"],
      colours_and_typography: { note: `Stub — ${result.missing} not configured` },
      layout_and_style: "Modern clean hero + services grid + footer",
      services_and_products: [],
      cta_buttons: ["Contact us"],
      images_and_branding: ctx.clientAssets,
      additional_instructions: [],
      assumptions: [`Stub analysis until ${result.missing} is available`],
    };
  } else {
    requirements = extractJson(result.text) || { raw: result.text };
  }

  return {
    requirements,
    liveAi: result.liveAi,
    model: result.model,
    provider,
    revisionMode: revisionMode === "surgical" && ctx.previousPrototypeHtml ? "surgical" : "full",
    changeDirectives: requirements.change_directives || [],
  };
}

/** Keep asking for the rest of the document when the model stops before </html>. */
async function completeHtmlDocument(cfg, provider, system, text) {
  let html = String(text || "");
  for (let attempt = 0; attempt < 2 && !/<\/html>/i.test(html); attempt++) {
    console.warn(`[design] ${provider} HTML truncated; continuing (${attempt + 1})`);
    const cont = await callProvider(
      cfg,
      provider,
      system,
      "The HTML document was cut off. Continue from the exact cutoff. Output only the remaining HTML, with no repetition and no markdown, through the closing </html> tag.\n\nEND OF OUTPUT SO FAR:\n" +
        html.slice(-6000),
      { maxTokens: 16000, temperature: 0.2 },
    );
    const more = String(cont.text || "").trim();
    if (!more) break;
    const restarted = more.match(/<!doctype html|<html[\s>]/i);
    if (restarted && /<\/html>/i.test(more) && more.length > html.length * 0.5) {
      html = more.slice(restarted.index);
      break;
    }
    html += more;
  }
  return html;
}

async function generateDesign(cfg, ctx, analysis) {
  const provider = analysis.provider;
  const isSurgical = analysis.revisionMode === "surgical" && ctx.previousPrototypeHtml;
  const system = isSurgical ? SYSTEM_SURGICAL : SYSTEM_FULL;
  const user = JSON.stringify(
    isSurgical
      ? {
          task: "Surgical revision of approved prototype HTML",
          revisionMode: "surgical",
          revisionSource: ctx.revisionSource,
          rejectionFeedback: ctx.rejectionFeedback,
          followup_change_directives: analysis.changeDirectives,
          previous_prototype_html: String(ctx.previousPrototypeHtml).slice(0, 90000),
          requirements: analysis.requirements,
          designProvider: provider,
          transcript_excerpt: String(ctx.transcriptText || "").slice(0, 25000),
        }
      : {
          task: "Create premium multi-page website prototype HTML/CSS",
          revisionMode: "full",
          requirements: analysis.requirements,
          site_map: analysis.requirements.site_map,
          pages_and_sections: analysis.requirements.pages_and_sections,
          must_implement_directives: analysis.requirements.must_implement_directives,
          clientEmail: ctx.clientEmail,
          assets: ctx.clientAssets,
          designProvider: provider,
          transcript_excerpt: String(ctx.transcriptText || "").slice(0, 25000),
        },
    null,
    2,
  );

  const result = await callProvider(cfg, provider, system, user, {
    maxTokens: 16000,
    temperature: isSurgical ? 0.1 : 0.3,
  });

  let html;
  let liveAi = analysis.liveAi;
  if (!result.liveAi) {
    html = stubHtml(
      (analysis.requirements && analysis.requirements.business_name) || "Website design concept",
    );
    liveAi = false;
  } else {
    const complete = await completeHtmlDocument(cfg, provider, system, result.text);
    html = finalizePrototypeHtml(complete);
    if (
      isSurgical &&
      html.length < String(ctx.previousPrototypeHtml).length * 0.35
    ) {
      html = finalizePrototypeHtml(ctx.previousPrototypeHtml);
    }
    liveAi = true;
  }

  return {
    prototypeHtml: html,
    liveAi,
    model: result.model || analysis.model,
    provider,
    aiBackend: "api",
  };
}

function isCursorGrokModelLabel(model) {
  const raw = String(model || "")
    .trim()
    .toLowerCase();
  return raw.startsWith("cursor-") || raw === "cursor-agent";
}

function designAiBackendOf(designOrRow) {
  const explicit = String(designOrRow?.aiBackend || designOrRow?.ai_backend || "")
    .trim()
    .toLowerCase();
  if (explicit === "api" || explicit === "cursor") return explicit;
  return isCursorGrokModelLabel(designOrRow?.model) ? "cursor" : "api";
}

async function renderPreviews(cfg, prototypeHtml) {
  let desktop = null;
  let mobile = null;
  let renderMode = "stub";
  if (cfg.renderServiceUrl) {
    try {
      const headers = { "content-type": "application/json" };
      if (cfg.renderServiceSecret) headers["x-aiwp-qa-secret"] = cfg.renderServiceSecret;
      const resp = await fetch(`${cfg.renderServiceUrl}/render-html`, {
        method: "POST",
        headers,
        body: JSON.stringify({ html: prototypeHtml }),
      });
      const json = await resp.json();
      const previews = json.previews || [];
      desktop =
        (previews.find((p) => p.viewport === "desktop") || {}).data_url ||
        json.desktop_preview_data_url ||
        null;
      mobile =
        (previews.find((p) => p.viewport === "mobile") || {}).data_url ||
        json.mobile_preview_data_url ||
        null;
      renderMode = json.render_mode || "live";
    } catch {
      renderMode = "failed";
    }
  }
  if (!desktop) {
    desktop = svgDataUrl("Desktop concept", 1440, 900);
    if (renderMode === "live") renderMode = "stub";
  }
  if (!mobile) mobile = svgDataUrl("Mobile concept", 390, 844);
  return { desktopPreviewDataUrl: desktop, mobilePreviewDataUrl: mobile, renderMode };
}

async function saveDesignToDrive(drive, sb, ctx, design) {
  let versionNumber = Number(ctx.versionNumber) || 1;
  try {
    const listed = await driveSearch(
      drive,
      `'${ctx.generationsFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      { pageSize: 100, fields: "files(id,name)" },
    );
    const nums = listed.map((f) => {
      const m = String(f.name || "").match(/Design_V(\d+)/i);
      return m ? parseInt(m[1], 10) : 0;
    });
    if (!ctx.designVersionLabel) {
      versionNumber = (nums.length ? Math.max(...nums) : 0) + 1;
    }
  } catch {
    versionNumber = Number(ctx.versionNumber) || 1;
  }

  const label =
    ctx.designVersionLabel || `Design_V${String(versionNumber).padStart(3, "0")}`;

  const folder = await driveCreateFolder(drive, label, ctx.generationsFolderId);
  const designFolderId = folder.id;
  const spec = {
    version: label,
    version_number: versionNumber,
    client_email: ctx.clientEmail,
    meeting_id: ctx.meetingId,
    project_id: ctx.projectId,
    transcript_file_id: ctx.transcriptFileId,
    transcript_file_name: ctx.transcriptFileName,
    provider: design.provider,
    model: design.model,
    ai_backend: designAiBackendOf(design),
    requirements: ctx.requirements,
    render_mode: design.renderMode,
    live_ai: design.liveAi,
    generated_at: new Date().toISOString(),
  };

  const htmlFile = await driveUploadText(drive, {
    name: "prototype.html",
    parents: [designFolderId],
    mimeType: "text/html",
    content: design.prototypeHtml,
  });
  const specFile = await driveUploadText(drive, {
    name: "design-specification.json",
    parents: [designFolderId],
    mimeType: "application/json",
    content: JSON.stringify(spec, null, 2),
  });

  let pngFileId = null;
  const dataUrl = design.desktopPreviewDataUrl || "";
  const b64 = dataUrl.includes("base64,") ? dataUrl.split("base64,")[1] : null;
  if (b64 && !dataUrl.startsWith("data:image/svg")) {
    try {
      const png = await driveUploadPng(drive, {
        name: "website-design.png",
        parents: [designFolderId],
        base64: b64,
      });
      pngFileId = png.id;
    } catch {
      pngFileId = null;
    }
  }

  if (ctx.resolvedClientId) {
    try {
      await sb.upsert(
        "files",
        {
          client_id: ctx.resolvedClientId,
          meeting_id: ctx.meetingId,
          drive_file_id: designFolderId,
          drive_folder_id: ctx.generationsFolderId,
          file_name: label,
          mime_type: "application/vnd.google-apps.folder",
          category: "website_generation",
        },
        "drive_file_id",
      );
    } catch {
      /* ignore */
    }
  }

  return {
    designVersionLabel: label,
    versionNumber,
    driveDesignFolderId: designFolderId,
    driveHtmlFileId: htmlFile.id,
    driveSpecFileId: specFile.id,
    drivePngFileId: pngFileId,
    designSpec: spec,
    title: (ctx.requirements && ctx.requirements.business_name) || "Website design concept",
    summary:
      (ctx.requirements && ctx.requirements.website_purpose) ||
      "Design concept from meeting transcript",
  };
}

async function sendToFigma(cfg, design) {
  const providerLabel = PROVIDER_LABELS[design.provider] || design.provider;
  const clientEmail = String(design.clientEmail || "").trim().toLowerCase();
  const title = clientEmail
    ? `${clientEmail} · ${providerLabel} · ${design.model}`
    : `${providerLabel} · ${design.model}`;
  const figmaExport = {
    enabled: cfg.figmaExportEnabled,
    title,
    toDesign: null,
    figmaComment: null,
    exportPath: null,
    note: null,
  };

  if (!cfg.figmaExportEnabled || !cfg.toDesignApiKey) {
    figmaExport.skipped = true;
    figmaExport.note =
      "Figma export skipped (disabled or TO_DESIGN_API_KEY missing). Designs still go to Design Review.";
    return figmaExport;
  }

  const html = wrapFigmaBanner(design.prototypeHtml, title);

  // Always keep a local HTML export so MCP / plugin can import editable layers.
  try {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const { REPO_ROOT } = await import("./lib/env.mjs");
    const dir = path.join(REPO_ROOT, "n8n/exports/figma-import");
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(title)
      .replace(/[^\w.-]+/g, "_")
      .replace(/_+/g, "_")
      .slice(0, 80);
    const exportPath = path.join(dir, `${safe || "design"}.html`);
    fs.writeFileSync(exportPath, html, "utf8");
    figmaExport.exportPath = exportPath;
  } catch (e) {
    figmaExport.exportPathError = String(e?.message || e);
  }

  // clip:true only returns paste data — it does NOT place layers in the Figma file.
  // Prefer plugin mode (clip:false). Layers still require html.to.design plugin / MCP Ready.
  const useClip = Boolean(cfg.figmaClipMode);
  try {
    const res = await fetch("https://api.to.design/html", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${cfg.toDesignApiKey}`,
        Accept: "application/json, text/plain, */*",
      },
      body: JSON.stringify({
        html,
        clip: useClip,
        topLayerName: title,
        width: 1440,
        height: 900,
        theme: "light",
      }),
    });
    const text = await res.text();
    figmaExport.toDesign = {
      ok: res.ok,
      status: res.status,
      bytes: text.length,
      mode: useClip ? "clipboard" : "plugin",
    };
    if (res.ok && useClip) {
      try {
        const fs = await import("node:fs");
        const path = await import("node:path");
        const { REPO_ROOT } = await import("./lib/env.mjs");
        const dir = path.join(REPO_ROOT, "n8n/exports/figma-clipboard");
        fs.mkdirSync(dir, { recursive: true });
        const safe = String(title)
          .replace(/[^\w.-]+/g, "_")
          .replace(/_+/g, "_")
          .slice(0, 80);
        fs.writeFileSync(
          path.join(dir, `${safe || "design"}.figclip.html`),
          text,
          "utf8",
        );
        figmaExport.note =
          "Clipboard payload saved. Paste into the open Figma file (Ctrl+V), or use html.to.design MCP import-html.";
      } catch {
        figmaExport.note =
          "Clipboard mode succeeded but nothing was pasted into Figma automatically.";
      }
    } else if (res.ok && !useClip) {
      figmaExport.note =
        "Plugin-mode payload ready. Keep html.to.design MCP tab Ready in Figma to paint layers.";
    }
  } catch (e) {
    figmaExport.toDesign = { ok: false, error: String(e?.message || e) };
  }

  if (cfg.figmaAccessToken && cfg.figmaFileKey) {
    try {
      await fetch(`https://api.figma.com/v1/files/${cfg.figmaFileKey}/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Figma-Token": cfg.figmaAccessToken,
        },
        body: JSON.stringify({
          message: `AIWP design ready: ${title} / ${design.designVersionLabel || ""}. Open html.to.design MCP (Ready) or paste clipboard export to place layers.`,
        }),
      });
      figmaExport.figmaComment = { ok: true };
    } catch (e) {
      figmaExport.figmaComment = { ok: false, error: String(e?.message || e) };
    }
  }

  return figmaExport;
}

function cursorModelForProvider(provider) {
  if (provider === "openai") return "cursor-gpt";
  if (provider === "gemini") return "cursor-gemini";
  return "cursor-claude";
}

function personalModelForProvider(cfg, provider) {
  if (provider === "openai") return cfg.openaiModel;
  if (provider === "gemini") return cfg.geminiModel;
  return cfg.anthropicModel;
}

async function postDashboardRunningCallback(cfg, ctx, slot) {
  if (!cfg.hmacSecret) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing");
  if (!cfg.appBaseUrl && !ctx.appBaseUrl) throw new Error("APP_BASE_URL missing");

  const eventId = uuidv4();
  const timestamp = new Date().toISOString();
  const provider = slot.provider;
  const aiBackend = slot.aiBackend;
  const envelope = {
    event_id: eventId,
    event_type: "design.concept.from_client_drive_transcript",
    schema_version: "1.0.0",
    client_id: null,
    project_id: null,
    correlation_id: eventId,
    idempotency_key: `aiwp53:${ctx.transcriptFileId}:queued:${provider}:${aiBackend}`,
    timestamp,
    status: "running",
    n8n_execution_id: `grok-${eventId}`,
    result: {
      design_concept_id: null,
      create_if_missing: true,
      force_new_version: false,
      meeting_id: ctx.meetingId,
      client_email: ctx.clientEmail,
      provider,
      provider_label: PROVIDER_LABELS[provider] || provider,
      model: slot.model,
      ai_backend: aiBackend,
      drive_client_folder_id: ctx.clientFolderId,
      drive_transcript_file_id: ctx.transcriptFileId,
      drive_transcript_file_name: ctx.transcriptFileName,
      title: "Website design concept",
      summary: "Design generation started for this client mail.",
    },
  };

  const signed = signCallback(cfg.hmacSecret, timestamp, envelope);
  const base = (ctx.appBaseUrl || cfg.appBaseUrl).replace(/\/$/, "");
  const res = await fetch(`${base}/api/webhooks/n8n/callback`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-aiwp-timestamp": signed.timestamp,
      "x-aiwp-correlation-id": envelope.correlation_id,
      "x-aiwp-signature": signed.signature,
      "ngrok-skip-browser-warning": "true",
    },
    body: signed.rawBody,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Dashboard start callback ${res.status}: ${text.slice(0, 500)}`);
  }
  return { ok: true, status: res.status, eventId };
}

async function notifyDashboardDesignStarted(cfg, ctx, slots) {
  const results = [];
  for (const slot of slots) {
    try {
      results.push({
        ...slot,
        ...(await postDashboardRunningCallback(cfg, ctx, slot)),
      });
    } catch (err) {
      console.warn(
        `[design] start callback skipped for ${slot.provider}/${slot.aiBackend}:`,
        String(err?.message || err).slice(0, 240),
      );
      results.push({
        ...slot,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return results;
}

async function postDashboardFailedCallback(cfg, ctx, slot, errorMessage) {
  if (!cfg.hmacSecret) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing");
  if (!cfg.appBaseUrl && !ctx.appBaseUrl) throw new Error("APP_BASE_URL missing");

  const eventId = uuidv4();
  const timestamp = new Date().toISOString();
  const provider = slot.provider;
  const aiBackend = slot.aiBackend;
  const envelope = {
    event_id: eventId,
    event_type: "design.concept.from_client_drive_transcript",
    schema_version: "1.0.0",
    client_id: null,
    project_id: null,
    correlation_id: eventId,
    idempotency_key: ctx.designConceptId
      ? `aiwp53:${ctx.transcriptFileId}:failed:${provider}:${aiBackend}:${ctx.designConceptId}`
      : `aiwp53:${ctx.transcriptFileId}:failed:${provider}:${aiBackend}`,
    timestamp,
    status: "failed",
    n8n_execution_id: `grok-${eventId}`,
    error: {
      message: String(errorMessage || "Design generation failed").slice(0, 500),
    },
    result: {
      design_concept_id: ctx.designConceptId || null,
      create_if_missing: true,
      force_new_version: false,
      meeting_id: ctx.meetingId,
      client_email: ctx.clientEmail,
      provider,
      provider_label: PROVIDER_LABELS[provider] || provider,
      model: slot.model,
      ai_backend: aiBackend,
      drive_client_folder_id: ctx.clientFolderId,
      drive_transcript_file_id: ctx.transcriptFileId,
      drive_transcript_file_name: ctx.transcriptFileName,
      parent_concept_id: ctx.designConceptId
        ? ctx.parentConceptId || ctx.approvedConceptId || null
        : null,
      rejection_feedback: ctx.designConceptId ? ctx.rejectionFeedback || null : null,
      title: "Website design concept",
      summary: "Design generation failed for this client mail.",
    },
  };

  const signed = signCallback(cfg.hmacSecret, timestamp, envelope);
  const base = (ctx.appBaseUrl || cfg.appBaseUrl).replace(/\/$/, "");
  const res = await fetch(`${base}/api/webhooks/n8n/callback`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-aiwp-timestamp": signed.timestamp,
      "x-aiwp-correlation-id": envelope.correlation_id,
      "x-aiwp-signature": signed.signature,
      "ngrok-skip-browser-warning": "true",
    },
    body: signed.rawBody,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Dashboard failed callback ${res.status}: ${text.slice(0, 500)}`);
  }
  return { ok: true, status: res.status, eventId };
}

async function postDashboardCallback(cfg, ctx, design) {
  if (!cfg.hmacSecret) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing");
  if (!cfg.appBaseUrl && !ctx.appBaseUrl) throw new Error("APP_BASE_URL missing");

  const eventId = uuidv4();
  const timestamp = new Date().toISOString();
  const provider = design.provider;
  const providerLabel = PROVIDER_LABELS[provider] || provider;
  const aiBackend = designAiBackendOf(design);
  const contentHash = [
    ctx.transcriptFileId,
    design.designVersionLabel,
    provider,
    aiBackend,
    String((design.prototypeHtml || "").length),
  ].join(":");

  const envelope = {
    event_id: eventId,
    event_type: "design.concept.from_client_drive_transcript",
    schema_version: "1.0.0",
    client_id: null,
    project_id: null,
    correlation_id: eventId,
    idempotency_key: ctx.designConceptId
      ? `aiwp53:${ctx.transcriptFileId}:${design.designVersionLabel}:${provider}:${aiBackend}:${ctx.designConceptId}`
      : `aiwp53:${ctx.transcriptFileId}:${design.designVersionLabel}:${provider}:${aiBackend}`,
    timestamp,
    status: "succeeded",
    n8n_execution_id: `grok-${eventId}`,
    result: {
      design_concept_id: ctx.designConceptId || null,
      create_if_missing: true,
      force_new_version: Boolean(ctx.regenerate),
      meeting_id: ctx.meetingId,
      client_email: ctx.clientEmail,
      provider,
      provider_label: providerLabel,
      model: design.model,
      ai_backend: aiBackend,
      design_version_label: design.designVersionLabel,
      version_number: design.versionNumber,
      drive_client_folder_id: ctx.clientFolderId,
      drive_transcript_file_id: ctx.transcriptFileId,
      drive_design_folder_id: design.driveDesignFolderId,
      drive_html_file_id: design.driveHtmlFileId,
      drive_spec_file_id: design.driveSpecFileId,
      drive_png_file_id: design.drivePngFileId,
      prototype_html: design.prototypeHtml,
      desktop_preview_data_url: design.desktopPreviewDataUrl,
      mobile_preview_data_url: design.mobilePreviewDataUrl,
      render_mode: design.renderMode,
      live_ai: design.liveAi,
      content_hash: contentHash,
      design_spec: design.designSpec,
      parent_concept_id: ctx.designConceptId
        ? ctx.parentConceptId || ctx.approvedConceptId || null
        : null,
      rejection_feedback: ctx.designConceptId ? ctx.rejectionFeedback || null : null,
      title: design.title,
      summary: design.summary,
      n8n_resume_url: null,
      workflow_status: "awaiting_approval",
      approval_status: "pending",
      figma_export: design.figmaExport,
      figma_title: design.figmaExport?.title || null,
    },
  };

  const signed = signCallback(cfg.hmacSecret, timestamp, envelope);
  const base = (ctx.appBaseUrl || cfg.appBaseUrl).replace(/\/$/, "");
  const res = await fetch(`${base}/api/webhooks/n8n/callback`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-aiwp-timestamp": signed.timestamp,
      "x-aiwp-correlation-id": envelope.correlation_id,
      "x-aiwp-signature": signed.signature,
      "ngrok-skip-browser-warning": "true",
    },
    body: signed.rawBody,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Dashboard callback ${res.status}: ${text.slice(0, 500)}`);
  }
  return { ok: true, status: res.status, eventId };
}

async function runSingleProvider(
  cfg,
  validated,
  { dryRun, agentHtml, modelLabel, forceApi = false } = {},
) {
  const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
  const wantAiBackend = forceApi
    ? "api"
    : agentHtml || isCursorGrokModelLabel(modelLabel)
      ? "cursor"
      : cfg.aiBackend === "cursor"
        ? "cursor"
        : "api";

  const clients = await sb.get(
    "clients",
    `email_normalized=eq.${encodeURIComponent(validated.clientEmail)}&select=*&limit=1`,
  );
  const client = Array.isArray(clients) ? clients[0] : null;
  const generationsFolderId =
    validated.generationsFolderId || client?.generations_folder_id || null;
  if (!generationsFolderId) {
    throw new Error(
      "generations_folder_id missing — cannot save to 08_Website_Generations",
    );
  }

  const ctx = {
    ...validated,
    resolvedClientId: validated.clientId || client?.id || null,
    generationsFolderId,
    brandFolderId: validated.brandFolderId || client?.brand_folder_id || null,
    logosFolderId: validated.logosFolderId || client?.logos_folder_id || null,
    imagesFolderId: validated.imagesFolderId || client?.images_folder_id || null,
    contentFolderId: validated.contentFolderId || client?.content_folder_id || null,
    testimonialsFolderId:
      validated.testimonialsFolderId || client?.testimonials_folder_id || null,
    displayName: client?.display_name || null,
    designProvider: validated.designProvider || "anthropic",
  };

  let rows = [];
  try {
    const existing = await sb.get(
      "design_concepts",
      `drive_transcript_file_id=eq.${encodeURIComponent(ctx.transcriptFileId)}&provider=eq.${encodeURIComponent(ctx.designProvider)}&select=id,status,provider,model,design_spec&limit=10`,
    );
    rows = Array.isArray(existing) ? existing : [];
  } catch (err) {
    // design_concepts lives on the AIwebsite project. Intake Supabase often
    // does not have it. Skip dedupe and still generate + callback.
    console.warn("[design] design_concepts lookup skipped:", String(err?.message || err).slice(0, 240));
  }
  const active = rows.find((r) => {
    if (
      !["generating", "rendering", "awaiting_approval", "approved", "ready"].includes(
        r.status,
      )
    ) {
      return false;
    }
    const rowBackend = designAiBackendOf({
      model: r.model,
      ai_backend:
        r.design_spec &&
        typeof r.design_spec === "object" &&
        r.design_spec.phase1 &&
        typeof r.design_spec.phase1 === "object"
          ? r.design_spec.phase1.ai_backend
          : r.design_spec?.ai_backend,
    });
    // Cursor-Claude and Anthropic-key Claude both use provider=anthropic — keep them distinct.
    return rowBackend === wantAiBackend;
  });
  const isSurgicalChatRevision =
    ctx.revisionMode === "surgical" &&
    Boolean(ctx.previousPrototypeHtml) &&
    Boolean(ctx.designConceptId);
  if (active && !ctx.regenerate && !ctx.approveExisting && !isSurgicalChatRevision) {
    return {
      ok: true,
      skip: true,
      reason: `Transcript already has ${ctx.designProvider} (${wantAiBackend}) design ${active.id}`,
      existingDesignId: active.id,
      aiBackend: wantAiBackend,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      wouldProcess: {
        clientEmail: ctx.clientEmail,
        provider: ctx.designProvider,
        aiBackend: wantAiBackend,
        generationsFolderId: ctx.generationsFolderId,
        transcriptFileId: ctx.transcriptFileId,
      },
    };
  }

  const auth = await getGoogleAuth();
  const { drive } = googleClients(auth);

  let generated;
  if (agentHtml) {
    // Cursor/Grok agent supplied HTML — no personal AI API keys
    generated = {
      prototypeHtml: finalizePrototypeHtml(agentHtml),
      liveAi: true,
      model: modelLabel || "cursor-agent",
      provider: ctx.designProvider || "anthropic",
      aiBackend: "cursor",
    };
    ctx.requirements = validated.previousRequirements || {
      business_name: null,
      website_purpose: "Website concept from meeting transcript (Cursor/Grok models)",
      assumptions: ["Requirements inferred by Cursor agent; finalize path only"],
    };
    ctx.transcriptText = "";
    ctx.clientAssets = { brand: [], logos: [], testimonials: [], images: [], content: [] };
  } else {
    if (cfg.aiBackend === "cursor" && !forceApi) {
      throw new Error(
        "AIWP_AI_BACKEND=cursor requires agent HTML. Queue a job (intake), pass --html for finalize, or use --claude-api / --personal-api for Claude Design tab keys.",
      );
    }
    if (forceApi) {
      const provider = ctx.designProvider || "anthropic";
      if (!hasPersonalApiKey(cfg, provider)) {
        throw new Error(
          `${personalApiKeyEnvName(provider)} is required for personal-api design (${provider}).`,
        );
      }
    }
    const transcriptText = (await driveExportText(drive, ctx.transcriptFileId)).slice(0, 120000);
    if (!String(transcriptText || "").trim()) {
      throw new Error("Empty transcript export from Drive");
    }
    ctx.transcriptText = transcriptText;
    ctx.clientAssets = await collectClientAssets(drive, ctx);

    const analysis = await analyzeRequirements(cfg, ctx);
    ctx.requirements = analysis.requirements;
    generated = await generateDesign(cfg, ctx, analysis);
    generated.aiBackend = "api";
  }

  const previews = await renderPreviews(cfg, generated.prototypeHtml);
  const saved = await saveDesignToDrive(drive, sb, ctx, {
    ...generated,
    ...previews,
  });

  const design = {
    ...generated,
    ...previews,
    ...saved,
    clientEmail: ctx.clientEmail,
  };
  design.figmaExport = await sendToFigma(cfg, design);

  const callback = await postDashboardCallback(cfg, ctx, design);

  return {
    ok: true,
    workflowStatus: "Awaiting Approval",
    clientEmail: ctx.clientEmail,
    designProvider: design.provider,
    designVersionLabel: design.designVersionLabel,
    transcriptFileId: ctx.transcriptFileId,
    driveDesignFolderId: design.driveDesignFolderId,
    figmaExport: design.figmaExport,
    aiBackend: generated.aiBackend || cfg.aiBackend || "api",
    callback,
  };
}

/**
 * Parent fan-out: 3 providers in parallel, or one surgical follow-up if approved design exists.
 * With AIWP_AI_BACKEND=cursor (no agentHtml): queue a job for Cursor Automations instead of API calls.
 */
export async function runDesign(body, options = {}) {
  const cfg = loadRuntimeConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
  }

  const validated = validatePayload(body || {}, cfg);
  const forceProvider = options.provider ? normalizeProvider(options.provider) : null;
  if (forceProvider) {
    validated.designProvider = forceProvider;
    validated.skipParallelFanout = true;
  }

  // Finalize path: Cursor agent already generated HTML
  if (options.agentHtml) {
    if (!validated.designProvider) validated.designProvider = "anthropic";
    validated.skipParallelFanout = true;
    return runSingleProvider(cfg, validated, {
      dryRun: options.dryRun,
      agentHtml: options.agentHtml,
      modelLabel: options.modelLabel,
    });
  }

  // Anthropic personal key only → Claude Design tab (legacy --claude-api)
  if (options.claudeApi && !options.personalApi) {
    if (!cfg.claudeApiDesignEnabled) {
      throw new Error(
        "AIWP_CLAUDE_API_DESIGN=false — enable it to run Claude Design tab via --claude-api.",
      );
    }
    if (!String(cfg.anthropicApiKey || "").trim()) {
      throw new Error(
        "ANTHROPIC_API_KEY is required for --claude-api (Claude Design tab).",
      );
    }
    validated.designProvider = "anthropic";
    validated.skipParallelFanout = true;
    return runSingleProvider(cfg, validated, {
      dryRun: options.dryRun,
      forceApi: true,
    });
  }

  // Claude Design tab: personal Anthropic + OpenAI + Gemini (skip missing keys)
  if (options.personalApi) {
    const surgicalRevision =
      validated.revisionMode === "surgical" &&
      Boolean(validated.previousPrototypeHtml) &&
      Boolean(validated.designProvider);
    const apiProviders = surgicalRevision
      ? personalApiProviders(cfg).includes(validated.designProvider)
        ? [validated.designProvider]
        : []
      : personalApiProviders(cfg);
    if (!apiProviders.length) {
      if (surgicalRevision) {
        const error = `No personal API key enabled for ${validated.designProvider}.`;
        try {
          await postDashboardFailedCallback(
            cfg,
            validated,
            {
              provider: validated.designProvider,
              aiBackend: "api",
              model: personalModelForProvider(cfg, validated.designProvider),
            },
            error,
          );
        } catch (callbackErr) {
          console.warn(
            `[design] failed callback skipped for ${validated.designProvider}/api:`,
            String(callbackErr?.message || callbackErr).slice(0, 240),
          );
        }
        return {
          ok: false,
          skipped: true,
          mode: "personal_api",
          reason: error,
          results: [],
        };
      }
      return {
        ok: true,
        skipped: true,
        mode: "personal_api",
        reason:
          "No personal API keys enabled (set ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY).",
        results: [],
      };
    }
    const results = [];
    const skipped = [];
    for (const provider of surgicalRevision
      ? apiProviders
      : ["anthropic", "openai", "gemini"]) {
      if (!apiProviders.includes(provider)) {
        skipped.push({
          provider,
          reason: `missing or disabled ${personalApiKeyEnvName(provider)}`,
        });
        continue;
      }
      const one = { ...validated, designProvider: provider, skipParallelFanout: true };
      try {
        const out = await runSingleProvider(cfg, one, {
          dryRun: options.dryRun,
          forceApi: true,
        });
        results.push({ provider, ...out });
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        try {
          await postDashboardFailedCallback(
            cfg,
            {
              ...validated,
              transcriptFileId: validated.transcriptFileId,
              clientEmail: validated.clientEmail,
            },
            {
              provider,
              aiBackend: "api",
              model: personalModelForProvider(cfg, provider),
            },
            error,
          );
        } catch (callbackErr) {
          console.warn(
            `[design] failed callback skipped for ${provider}/api:`,
            String(callbackErr?.message || callbackErr).slice(0, 240),
          );
        }
        results.push({
          provider,
          ok: false,
          error,
        });
      }
    }
    const anyOk = results.some((r) => r.ok);
    return {
      ok: anyOk || results.length === 0,
      mode: "personal_api",
      aiBackend: "api",
      providers: apiProviders,
      skipped,
      results,
    };
  }

  // Cursor/Grok models: queue job for Automation (Grok Designs + personal-key Claude Design)
  if (cfg.aiBackend === "cursor" || options.queueOnly) {
    const { writeDesignJob } = await import("./lib/jobs.mjs");
    const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
    const approved = await loadApprovedDesign(sb, validated.clientEmail);
    let providers = ["anthropic", "openai", "gemini"];
    let payload = { ...validated.rawTriggerBody, ...validated };
    const runClaudeApi = shouldRunClaudeApiDesign(cfg);
    const runPersonalApi = shouldRunPersonalApiDesign(cfg);
    const personalProviders = personalApiProviders(cfg);
    if (approved?.prototype_html) {
      providers = [normalizeProvider(approved.provider) || "anthropic"];
      payload = {
        ...payload,
        designProvider: providers[0],
        skipParallelFanout: true,
        previousPrototypeHtml: approved.prototype_html,
        previousRequirements: approved.design_spec?.requirements || null,
        approvedConceptId: approved.id,
        revisionMode: "surgical",
        revisionSource: "followup_transcript",
      };
    }
    if (options.dryRun) {
      return {
        ok: true,
        dryRun: true,
        mode: "cursor_queue",
        providers,
        runClaudeApi,
        runPersonalApi,
        personalApiProviders: personalProviders,
        payload,
      };
    }
    const queued = writeDesignJob(payload, {
      providers,
      runClaudeApi,
      runPersonalApi,
      personalApiProviders: personalProviders,
    });
    const startSlots = [
      ...providers.map((provider) => ({
        provider,
        aiBackend: "cursor",
        model: cursorModelForProvider(provider),
      })),
      ...(runPersonalApi
        ? personalProviders.map((provider) => ({
            provider,
            aiBackend: "api",
            model: personalModelForProvider(cfg, provider),
          }))
        : []),
    ];
    const startNotify = await notifyDashboardDesignStarted(
      cfg,
      validated,
      startSlots,
    );
    const { wakeDesignAutomation } = await import("./lib/wake-automation.mjs");
    const wakeBody = {
      event: "aiwp.design_job_queued",
      jobId: queued.id,
      providers,
      runClaudeApi,
      runPersonalApi,
      personalApiProviders: personalProviders,
      job: queued.job,
      payload,
    };
    const wake = await wakeDesignAutomation(cfg, wakeBody, {
      dryRun: options.dryRun,
    });
    let localPersonalApi = { started: false };
    if (runPersonalApi) {
      try {
        localPersonalApi = startLocalPersonalApi(queued.filePath);
      } catch (err) {
        localPersonalApi = {
          started: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    const personalNote = runPersonalApi
      ? ` + Claude Design personal API on this machine (${personalProviders.join(",")})`
      : "";
    return {
      ok: true,
      mode: "cursor_queue",
      aiBackend: "cursor",
      jobId: queued.id,
      jobPath: queued.filePath,
      providers,
      runClaudeApi,
      runPersonalApi,
      personalApiProviders: personalProviders,
      localPersonalApi,
      startNotify,
      wake,
      message: wake.ok
        ? `Design job queued and Cursor Automation woken (Grok Designs${personalNote}).`
        : wake.skipped
          ? `Design job queued. Set CURSOR_AUTOMATION_WEBHOOK_URL (+ KEY) to wake Cloud Agent only when work exists.${personalNote}`
          : `Design job queued but webhook wake failed: ${wake.error || "unknown"}${personalNote}`,
    };
  }

  const isChild =
    Boolean(validated.designProvider) ||
    validated.skipParallelFanout ||
    validated.regenerate ||
    validated.approveExisting;

  if (isChild) {
    return runSingleProvider(cfg, validated, { dryRun: options.dryRun });
  }

  // Parent: surgical vs 3-way fan-out (personal API keys)
  const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
  const approved = await loadApprovedDesign(sb, validated.clientEmail);

  if (approved?.prototype_html) {
    const provider = normalizeProvider(approved.provider) || "anthropic";
    const versionNumber = Number(approved.version_number || 0) + 1;
    const ts = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
    const childBody = {
      ...validated.rawTriggerBody,
      ...validated,
      designProvider: provider,
      skipParallelFanout: true,
      previousPrototypeHtml: approved.prototype_html,
      previousRequirements: approved.design_spec?.requirements || null,
      approvedConceptId: approved.id,
      revisionMode: "surgical",
      revisionSource: "followup_transcript",
      versionNumber,
      designVersionLabel: `Design_V${String(versionNumber).padStart(2, "0")}_rev_${ts}`,
    };
    const result = await runSingleProvider(cfg, validatePayload(childBody, cfg), {
      dryRun: options.dryRun,
    });
    return {
      ok: true,
      mode: "followup_surgical",
      provider,
      result,
    };
  }

  const providers = ["anthropic", "openai", "gemini"];
  if (options.dryRun) {
    return {
      ok: true,
      dryRun: true,
      mode: "parallel_fanout",
      providers,
      payload: validated,
    };
  }

  const settled = await Promise.allSettled(
    providers.map((provider) =>
      runSingleProvider(
        cfg,
        validatePayload(
          {
            ...validated.rawTriggerBody,
            ...validated,
            designProvider: provider,
            skipParallelFanout: true,
          },
          cfg,
        ),
        { dryRun: false },
      ),
    ),
  );

  return {
    ok: true,
    mode: "parallel_fanout",
    results: settled.map((s, i) => ({
      provider: providers[i],
      status: s.status,
      value: s.status === "fulfilled" ? s.value : null,
      error: s.status === "rejected" ? String(s.reason?.message || s.reason) : null,
    })),
  };
}

/** Export transcript text for Cursor agents (no AI API keys). */
export async function exportJobTranscript(payload) {
  const cfg = loadRuntimeConfig();
  const validated = validatePayload(payload || {}, cfg);
  const auth = await getGoogleAuth();
  const { drive } = googleClients(auth);
  const text = (await driveExportText(drive, validated.transcriptFileId)).slice(0, 120000);
  return { ok: true, clientEmail: validated.clientEmail, transcriptText: text, payload: validated };
}

async function readPayload(args) {
  if (args.jsonPath) {
    return JSON.parse(fs.readFileSync(args.jsonPath, "utf8"));
  }
  if (!process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (raw) return JSON.parse(raw);
  }
  if (args.positionals[0]) {
    return JSON.parse(fs.readFileSync(args.positionals[0], "utf8"));
  }
  throw new Error("Pass --payload file.json or pipe JSON on stdin");
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, "/").endsWith("aiwp-design.mjs");
if (isMain) {
  const args = parseArgs();
  if (args.flags.has("help")) {
    console.log(`Usage:
  node grok/aiwp-design.mjs --payload body.json
  node grok/aiwp-design.mjs --queue-only --payload body.json
  node grok/aiwp-design.mjs --finalize --provider anthropic --html design.html --payload body.json
  node grok/aiwp-design.mjs --finalize --job grok/jobs/pending/ID.json --html design.html --provider openai
  node grok/aiwp-design.mjs --claude-api --job grok/jobs/pending/ID.json
  node grok/aiwp-design.mjs --personal-api --job grok/jobs/pending/ID.json`);
    process.exit(0);
  }
  const providerFlag = [...args.flags].find((f) => f.startsWith("provider:"));
  const provider = providerFlag ? providerFlag.slice("provider:".length) : null;

  (async () => {
    let body;
    if (args.jobPath) {
      const job = JSON.parse(fs.readFileSync(args.jobPath, "utf8"));
      body = job.payload || job;
    } else {
      body = await readPayload(args);
    }
    const agentHtml = args.htmlPath ? fs.readFileSync(args.htmlPath, "utf8") : null;
    const out = await runDesign(body, {
      dryRun: args.dryRun,
      provider,
      queueOnly: args.flags.has("queue-only"),
      agentHtml: args.flags.has("finalize") || agentHtml ? agentHtml : null,
      modelLabel: args.modelLabel,
      claudeApi: args.flags.has("claude-api"),
      personalApi: args.flags.has("personal-api"),
    });
    if (args.jobPath && args.flags.has("finalize") && out.ok && !out.skip) {
      const { markJobDone } = await import("./lib/jobs.mjs");
      // Only mark done when all providers finished — agent may finalize one provider at a time
    }
    if (
      args.jobPath &&
      args.flags.has("personal-api") &&
      body?.revisionMode === "surgical" &&
      body?.design_concept_id
    ) {
      const { markJobDone } = await import("./lib/jobs.mjs");
      markJobDone(args.jobPath, out);
    }
    console.log(JSON.stringify(out, null, 2));
    process.exit(out.ok ? 0 : 1);
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
