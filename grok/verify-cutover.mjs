#!/usr/bin/env node
/**
 * Pre-cutover checks for Grok AIWP pipelines (read-only where possible).
 *
 * Verifies env, Google auth, Supabase reachability, design webhook config,
 * and HMAC/APP_BASE_URL presence. Does not disable n8n or mutate Drive.
 *
 * Usage: node grok/verify-cutover.mjs
 */
import { loadRuntimeConfig, resolveDesignWebhookUrl } from "./lib/config.mjs";
// resolveDesignWebhookUrl used for webhook-mode reporting
import { getGoogleAuth, googleClients } from "./lib/google-auth.mjs";
import { listRecentCalendarEvents } from "./lib/google-apis.mjs";
import { createSupabase } from "./lib/supabase.mjs";

function check(name, ok, detail) {
  return { name, ok: Boolean(ok), detail: detail || null };
}

async function main() {
  const cfg = loadRuntimeConfig();
  const checks = [];

  checks.push(
    check("SUPABASE_URL", Boolean(cfg.supabaseUrl), cfg.supabaseUrl || "missing"),
  );
  checks.push(
    check(
      "SUPABASE_SERVICE_ROLE_KEY",
      Boolean(cfg.supabaseKey),
      cfg.supabaseKey ? "set" : "missing",
    ),
  );
  checks.push(
    check("APP_BASE_URL", Boolean(cfg.appBaseUrl), cfg.appBaseUrl || "missing"),
  );
  checks.push(
    check(
      "N8N_WEBHOOK_HMAC_SECRET",
      Boolean(cfg.hmacSecret),
      cfg.hmacSecret ? "set" : "missing",
    ),
  );
  const cursorAi = String(cfg.aiBackend || "").toLowerCase() === "cursor";
  const claudeApiReady =
    Boolean(cfg.claudeApiDesignEnabled) &&
    Boolean(String(cfg.anthropicApiKey || "").trim());
  checks.push(
    check(
      "AI backend (Grok Designs)",
      cursorAi || Boolean(cfg.anthropicApiKey || cfg.openaiApiKey || cfg.geminiApiKey),
      cursorAi
        ? "cursor (3 Grok Designs via Cursor/Grok models)"
        : [
            cfg.anthropicApiKey ? "anthropic" : null,
            cfg.openaiApiKey ? "openai" : null,
            cfg.geminiApiKey ? "gemini" : null,
          ]
            .filter(Boolean)
            .join(",") || "none",
    ),
  );
  checks.push(
    check(
      "Claude Design (--claude-api)",
      claudeApiReady || !cfg.claudeApiDesignEnabled,
      claudeApiReady
        ? `enabled (${cfg.anthropicModel || "anthropic model"})`
        : cfg.claudeApiDesignEnabled
          ? "AIWP_CLAUDE_API_DESIGN=true but ANTHROPIC_API_KEY missing"
          : "disabled (AIWP_CLAUDE_API_DESIGN=false)",
    ),
  );
  if (cursorAi && cfg.openaiApiKey) {
    checks.push(
      check(
        "No personal OpenAI for Grok Designs",
        false,
        "OPENAI_API_KEY is set — Grok Designs should use Cursor models only; leave OpenAI unset",
      ),
    );
  }
  if (cursorAi && cfg.geminiApiKey) {
    checks.push(
      check(
        "No personal Gemini for Grok Designs",
        false,
        "GEMINI_API_KEY is set — Grok Designs should use Cursor models only; leave Gemini unset",
      ),
    );
  }

  const designUrl = resolveDesignWebhookUrl(cfg);
  const mode = String(cfg.designMode || "").toLowerCase();
  const designOk =
    mode === "cursor-agent" ||
    mode === "inline" ||
    Boolean(designUrl);
  checks.push(
    check(
      "Design trigger",
      designOk,
      mode === "cursor-agent"
        ? cfg.cursorAutomationWebhookUrl
          ? "cursor-agent + webhook wake configured"
          : "cursor-agent (queue ok; set CURSOR_AUTOMATION_WEBHOOK_URL to wake on transcript)"
        : mode === "inline"
          ? "inline"
          : designUrl || "Set AIWP_DESIGN_MODE=cursor-agent",
    ),
  );
  checks.push(
    check(
      "n8n retired",
      !cfg.n8nBaseUrl,
      cfg.n8nBaseUrl
        ? `N8N_BASE_URL still set (${cfg.n8nBaseUrl}) — remove from .env for full cutover`
        : "N8N_BASE_URL unset",
    ),
  );

  // Google auth
  try {
    const auth = await getGoogleAuth();
    const { calendar, drive } = googleClients(auth);
    const events = await listRecentCalendarEvents(calendar, { hours: 1 });
    checks.push(
      check("Google Calendar auth", true, `ok (${events.length} events in last hour)`),
    );
    const about = await drive.about.get({ fields: "user(emailAddress,displayName)" });
    checks.push(
      check(
        "Google Drive auth",
        true,
        about.data.user?.emailAddress || about.data.user?.displayName || "ok",
      ),
    );
  } catch (e) {
    checks.push(check("Google auth", false, String(e?.message || e)));
  }

  // Supabase
  try {
    const sb = createSupabase(cfg.supabaseUrl, cfg.supabaseKey);
    const rows = await sb.get("clients", "select=id&limit=1");
    checks.push(
      check("Supabase REST", true, `clients reachable (${Array.isArray(rows) ? rows.length : 0} sample)`),
    );
  } catch (e) {
    checks.push(check("Supabase REST", false, String(e?.message || e)));
  }

  // Optional: HMAC target HEAD/GET (may 405 — still proves DNS)
  if (cfg.appBaseUrl) {
    try {
      const res = await fetch(`${cfg.appBaseUrl}/api/webhooks/n8n/callback`, {
        method: "OPTIONS",
        signal: AbortSignal.timeout(8000),
      }).catch(() => null);
      checks.push(
        check(
          "Dashboard callback host",
          true,
          res ? `HTTP ${res.status}` : "OPTIONS failed (host may still work for POST)",
        ),
      );
    } catch (e) {
      checks.push(check("Dashboard callback host", false, String(e?.message || e)));
    }
  }

  const failed = checks.filter((c) => !c.ok);
  const report = {
    ok: failed.length === 0,
    checks,
    cutoverNotes: [
      "Runtime is Grok scripts only (npm run aiwp:server / aiwp:intake).",
      "Grok Designs: AIWP_AI_BACKEND=cursor + finalize with cursor-* model labels.",
      "Claude Design: same Grok Automation runs --claude-api (ANTHROPIC_API_KEY).",
      "Pending jobs: wake Automations AIWP-53-webhook (not n8n).",
      "Deactivate legacy n8n AIWP-53 on n8n.bestechvision.com so stubs stop posting.",
    ],
  };

  console.log(JSON.stringify(report, null, 2));
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
