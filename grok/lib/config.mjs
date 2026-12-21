import path from "node:path";
import { REPO_ROOT, env, loadProjectEnv, readJsonIfExists } from "./env.mjs";

loadProjectEnv();

function loadLocalSecrets() {
  const figma = readJsonIfExists(path.join(REPO_ROOT, "n8n/secrets/figma.local.json")) || {};
  const wp = readJsonIfExists(path.join(REPO_ROOT, "n8n/secrets/wordpress.local.json")) || {};
  const google = readJsonIfExists(path.join(REPO_ROOT, "n8n/secrets/google.local.json")) || {};
  return { figma, wp, google };
}

/**
 * Runtime config for AIWP intake + design (replaces n8n Load Config / Load Runtime Config).
 */
export function loadRuntimeConfig() {
  const secrets = loadLocalSecrets();
  const figma = secrets.figma;

  return {
    agencyEmailDomains: env("AGENCY_EMAIL_DOMAINS", "bestechvision.com"),
    lookbackMinutes: Number(env("AIWP_LOOKBACK_MINUTES", "180")) || 180,
    /** How far back a reused Meet link's Calendar invite can be and still match a new Drive transcript. */
    driveEventLookbackDays: Number(env("AIWP_DRIVE_EVENT_LOOKBACK_DAYS", "30")) || 30,
    calendarHours: Number(env("AIWP_CALENDAR_HOURS", "6")) || 6,
    transcriptWaitMs: Number(env("AIWP_TRANSCRIPT_WAIT_MS", "45000")) || 45000,
    transcriptMaxAttempts: Number(env("AIWP_TRANSCRIPT_MAX_ATTEMPTS", "6")) || 6,

    supabaseUrl: env("SUPABASE_URL").replace(/\/$/, ""),
    supabaseKey: env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SECRET_KEY"),
    driveRootFolderId: env("GOOGLE_DRIVE_ROOT_FOLDER_ID", ""),

    appBaseUrl: (env("APP_BASE_URL") || env("NEXT_PUBLIC_APP_URL") || "").replace(/\/$/, ""),
    /**
     * How intake starts design after saving a transcript:
     * - inline: call design in-process
     * - webhook: POST AIWP_DESIGN_WEBHOOK_URL
     * - cursor-agent: queue grok/jobs/pending/*.json for Cursor Automation (Grok models)
     */
    designMode: String(env("AIWP_DESIGN_MODE", "cursor-agent")).trim().toLowerCase() || "cursor-agent",
    /**
     * Who generates HTML:
     * - cursor: Cursor/Grok subscription models via Automation (Grok Designs tab)
     * - api: personal ANTHROPIC/OPENAI/GEMINI keys in .env
     *
     * Hybrid: keep AIWP_AI_BACKEND=cursor for the 3 Grok Designs, and set
     * personal keys so --personal-api / --claude-api fill the Claude Design tab.
     */
    aiBackend: String(env("AIWP_AI_BACKEND", "cursor")).trim().toLowerCase() || "cursor",
    /** When true (default if key present), automation may run Anthropic-key Claude design. */
    claudeApiDesignEnabled:
      String(env("AIWP_CLAUDE_API_DESIGN", "true")).trim().toLowerCase() !== "false",
    /** When true (default), --personal-api may also run OpenAI/Gemini if keys are set. */
    openaiApiDesignEnabled:
      String(env("AIWP_OPENAI_API_DESIGN", "true")).trim().toLowerCase() !== "false",
    geminiApiDesignEnabled:
      String(env("AIWP_GEMINI_API_DESIGN", "true")).trim().toLowerCase() !== "false",
    designWebhookUrl: (
      env("AIWP_DESIGN_WEBHOOK_URL") ||
      env("GROK_DESIGN_WEBHOOK_URL") ||
      ""
    ).replace(/\/$/, ""),
    /**
     * Cursor Automation webhook (preferred). Intake polls cheaply locally;
     * when a transcript/job is queued, POST here to wake Cloud Agent design.
     * URL + Bearer key from Automations → Webhook trigger after save.
     */
    cursorAutomationWebhookUrl: (
      env("CURSOR_AUTOMATION_WEBHOOK_URL") ||
      env("AIWP_DESIGN_WEBHOOK_URL") ||
      env("GROK_DESIGN_WEBHOOK_URL") ||
      ""
    ).replace(/\/$/, ""),
    cursorAutomationWebhookKey:
      env("CURSOR_AUTOMATION_WEBHOOK_KEY") ||
      env("AIWP_DESIGN_WEBHOOK_KEY") ||
      "",
    /**
     * Legacy n8n Cloud base URL — intentionally unused.
     * Kept for verify reporting only; never call n8n webhooks from Grok scripts.
     */
    n8nBaseUrl: "",
    // n8nBaseUrl: (env("N8N_BASE_URL") || "").replace(/\/$/, ""),
    serverPort: Number(env("AIWP_SERVER_PORT", "8787")) || 8787,
    serverHost: env("AIWP_SERVER_HOST", "0.0.0.0"),
    intakeCronMs: Number(env("AIWP_INTAKE_INTERVAL_MS", "300000")) || 300000,

    renderServiceUrl: env("RENDER_SERVICE_URL", "").replace(/\/$/, ""),
    renderServiceSecret: env("RENDER_SERVICE_SECRET", ""),

    anthropicApiKey: env("ANTHROPIC_API_KEY", ""),
    openaiApiKey: env("OPENAI_API_KEY", ""),
    geminiApiKey: env("GEMINI_API_KEY", ""),
    anthropicModel: env("ANTHROPIC_MODEL", "claude-sonnet-4-5"),
    openaiModel: env("OPENAI_MODEL", "gpt-4.1"),
    geminiModel: env("GEMINI_MODEL", "gemini-2.0-flash"),

    hmacSecret: env("N8N_WEBHOOK_HMAC_SECRET", ""),

    figmaExportEnabled:
      String(env("FIGMA_EXPORT_ENABLED", figma.figmaExportEnabled ?? "true")).toLowerCase() !==
      "false",
    // false = plugin mode (needs html.to.design open). true = clipboard only (no auto canvas).
    figmaClipMode:
      String(env("FIGMA_CLIP_MODE", figma.figmaClipMode ?? "false")).toLowerCase() ===
      "true",
    toDesignApiKey: env("TO_DESIGN_API_KEY", "") || figma.toDesignApiKey || "",
    figmaAccessToken: env("FIGMA_ACCESS_TOKEN", "") || figma.figmaAccessToken || "",
    figmaFileKey: env("FIGMA_FILE_KEY", "") || figma.figmaFileKey || "",

    wordpressUploadEnabled: false,
  };
}

/** True when a URL still points at legacy n8n Cloud (must never be used). */
export function isLegacyN8nWebhookUrl(url) {
  const raw = String(url || "").trim().toLowerCase();
  if (!raw) return false;
  return (
    raw.includes("n8n.bestechvision.com") ||
    raw.includes("n8n.cloud") ||
    /https?:\/\/[^/]*n8n[^/]*\/webhook\//.test(raw)
  );
}

export function resolveDesignWebhookUrl(cfg) {
  if (cfg.designMode === "inline") return "";
  if (cfg.designWebhookUrl) {
    if (isLegacyN8nWebhookUrl(cfg.designWebhookUrl)) {
      throw new Error(
        `Refusing legacy n8n design webhook (${cfg.designWebhookUrl}). Use CURSOR_AUTOMATION_WEBHOOK_URL (Grok Automation) instead.`,
      );
    }
    return cfg.designWebhookUrl;
  }
  // Legacy n8n webhook (disabled):
  // if (cfg.n8nBaseUrl) {
  //   return `${cfg.n8nBaseUrl}/webhook/aiwp/transcript-to-website-design`;
  // }
  return "";
}

/** Claude Design tab — Anthropic personal key (legacy --claude-api). */
export function shouldRunClaudeApiDesign(cfg) {
  return (
    Boolean(cfg.claudeApiDesignEnabled) &&
    Boolean(String(cfg.anthropicApiKey || "").trim())
  );
}

/** Personal API key present + enabled for a provider (Claude Design tab). */
export function hasPersonalApiKey(cfg, provider) {
  const p = String(provider || "")
    .trim()
    .toLowerCase();
  if (p === "anthropic" || p === "claude") {
    return shouldRunClaudeApiDesign(cfg);
  }
  if (p === "openai" || p === "chatgpt" || p === "gpt") {
    return (
      Boolean(cfg.openaiApiDesignEnabled) &&
      Boolean(String(cfg.openaiApiKey || "").trim())
    );
  }
  if (p === "gemini" || p === "google" || p === "google_gemini") {
    return (
      Boolean(cfg.geminiApiDesignEnabled) &&
      Boolean(String(cfg.geminiApiKey || "").trim())
    );
  }
  return false;
}

/**
 * Providers to run for Claude Design tab via --personal-api.
 * Order matches Design Review boxes: ChatGPT, Claude, Gemini → openai, anthropic, gemini
 * (script order: anthropic, openai, gemini to keep Anthropic first for legacy).
 */
export function personalApiProviders(cfg) {
  const out = [];
  if (hasPersonalApiKey(cfg, "anthropic")) out.push("anthropic");
  if (hasPersonalApiKey(cfg, "openai")) out.push("openai");
  if (hasPersonalApiKey(cfg, "gemini")) out.push("gemini");
  return out;
}

/** True when any personal-key Claude Design provider can run. */
export function shouldRunPersonalApiDesign(cfg) {
  return personalApiProviders(cfg).length > 0;
}

export function personalApiKeyEnvName(provider) {
  const p = String(provider || "")
    .trim()
    .toLowerCase();
  if (p === "openai" || p === "chatgpt" || p === "gpt") return "OPENAI_API_KEY";
  if (p === "gemini" || p === "google" || p === "google_gemini") return "GEMINI_API_KEY";
  return "ANTHROPIC_API_KEY";
}

export function useInlineDesign(cfg) {
  if (cfg.designMode === "webhook" || cfg.designMode === "cursor-agent") return false;
  if (cfg.designMode === "inline") return true;
  // Default to inline Grok design when no webhook is configured
  return !cfg.designWebhookUrl && cfg.aiBackend !== "cursor";
}

export function useCursorAgentDesign(cfg) {
  return (
    cfg.designMode === "cursor-agent" ||
    (cfg.aiBackend === "cursor" && cfg.designMode !== "webhook" && cfg.designMode !== "inline")
  );
}
