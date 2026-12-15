import { isLegacyN8nWebhookUrl } from "./config.mjs";

/**
 * Wake a Cursor Automation via its webhook trigger (Bearer crsr_… key).
 * Used after intake queues a design job so Cloud Agents run only on real work.
 */
export async function wakeDesignAutomation(cfg, body, options = {}) {
  const url = String(
    cfg.cursorAutomationWebhookUrl || cfg.designWebhookUrl || "",
  ).replace(/\/$/, "");
  const key = String(cfg.cursorAutomationWebhookKey || "").trim();
  if (!url) {
    return { skipped: true, reason: "no_webhook_url" };
  }
  if (isLegacyN8nWebhookUrl(url)) {
    return {
      skipped: false,
      ok: false,
      status: 0,
      url,
      error:
        "Refusing legacy n8n webhook. Set CURSOR_AUTOMATION_WEBHOOK_URL to the Grok Automation webhook.",
    };
  }
  if (options.dryRun) {
    return { skipped: true, reason: "dry-run", wouldPostTo: url };
  }

  const headers = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;

  const attempts = Math.max(1, Math.min(Number(options.retries) || 3, 5));
  const timeoutMs = options.timeoutMs || 15000;
  let last = null;

  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body ?? {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text().catch(() => "");
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      last = {
        skipped: false,
        ok: res.ok,
        status: res.status,
        url,
        runUuid: json?.runUuid || null,
        body: json || text || null,
        error: res.ok ? null : text || `HTTP ${res.status}`,
        attempts: i + 1,
      };
      if (res.ok) return last;
    } catch (e) {
      last = {
        skipped: false,
        ok: false,
        status: 0,
        url,
        error: String(e?.message || e),
        attempts: i + 1,
      };
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }

  return last || {
    skipped: false,
    ok: false,
    status: 0,
    url,
    error: "wake failed",
    attempts,
  };
}
