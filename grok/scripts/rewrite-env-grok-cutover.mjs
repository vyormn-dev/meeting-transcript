/**
 * Rewrite .env for Grok-only cutover: keep secret values, comment n8n block,
 * force AIWP_AI_BACKEND=api + AIWP_DESIGN_MODE=inline (working local Grok path).
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const envPath = path.join(root, ".env");
const raw = fs.readFileSync(envPath, "utf8");

const map = {};
for (const line of raw.split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#") || !t.includes("=")) continue;
  const i = t.indexOf("=");
  map[t.slice(0, i).trim()] = t.slice(i + 1);
}

function v(key, fallback = "") {
  return map[key] ?? fallback;
}

const out = `# =============================================================================
# Grok AIWP runtime (ACTIVE) — n8n is retired (see commented block at bottom)
# =============================================================================

# Comma-separated agency domains excluded when resolving the client email
AGENCY_EMAIL_DOMAINS=${v("AGENCY_EMAIL_DOMAINS", "youragency.com")}

# Optional: parent Drive folder that holds all client folders
GOOGLE_DRIVE_ROOT_FOLDER_ID=${v("GOOGLE_DRIVE_ROOT_FOLDER_ID", "")}

# -----------------------------------------------------------------------------
# Supabase (Postgres)
# -----------------------------------------------------------------------------
SUPABASE_URL=${v("SUPABASE_URL")}
SUPABASE_PUBLISHABLE_KEY=${v("SUPABASE_PUBLISHABLE_KEY")}
SUPABASE_SECRET_KEY=${v("SUPABASE_SECRET_KEY")}
SUPABASE_JWKS_URL=${v("SUPABASE_JWKS_URL")}
SUPABASE_SERVICE_ROLE_KEY=${v("SUPABASE_SERVICE_ROLE_KEY")}

# -----------------------------------------------------------------------------
# Google OAuth for Grok scripts (also n8n/secrets/google.local.json)
# -----------------------------------------------------------------------------
GOOGLE_OAUTH_CLIENT_ID=${v("GOOGLE_OAUTH_CLIENT_ID")}
GOOGLE_OAUTH_CLIENT_SECRET=${v("GOOGLE_OAUTH_CLIENT_SECRET")}
# GOOGLE_REFRESH_TOKEN=  # prefer google.local.json refresh_token

# -----------------------------------------------------------------------------
# Design Review dashboard (AIwebsite on Vercel)
# -----------------------------------------------------------------------------
APP_BASE_URL=${v("APP_BASE_URL")}
NEXT_PUBLIC_APP_URL=${v("NEXT_PUBLIC_APP_URL", v("APP_BASE_URL"))}
# Kept name for AIwebsite HMAC callback compatibility (not an n8n runtime dep)
N8N_WEBHOOK_HMAC_SECRET=${v("N8N_WEBHOOK_HMAC_SECRET")}

# Grok pipeline: design runs inside grok/aiwp-design.mjs (no n8n webhooks)
AIWP_AI_BACKEND=api
AIWP_DESIGN_MODE=inline
# AIWP_DESIGN_WEBHOOK_URL=
AIWP_SERVER_PORT=${v("AIWP_SERVER_PORT", "8787")}
AIWP_INTAKE_INTERVAL_MS=${v("AIWP_INTAKE_INTERVAL_MS", "300000")}

# -----------------------------------------------------------------------------
# AI providers for Grok design script (replaces n8n Claude/OpenAI/Gemini nodes)
# -----------------------------------------------------------------------------
ANTHROPIC_API_KEY=${v("ANTHROPIC_API_KEY")}
OPENAI_API_KEY=${v("OPENAI_API_KEY")}
OPENAI_MODEL=${v("OPENAI_MODEL", "gpt-4.1")}
GEMINI_API_KEY=${v("GEMINI_API_KEY")}
GEMINI_MODEL=${v("GEMINI_MODEL", "gemini-3.5-flash")}

# Figma / code.to.design
TO_DESIGN_API_KEY=${v("TO_DESIGN_API_KEY")}
FIGMA_FILE_KEY=${v("FIGMA_FILE_KEY")}
FIGMA_ACCESS_TOKEN=${v("FIGMA_ACCESS_TOKEN")}
FIGMA_CLIP_MODE=${v("FIGMA_CLIP_MODE", "true")}

# =============================================================================
# LEGACY n8n Docker / Cloud — COMMENTED OUT (do not enable)
# =============================================================================
# N8N_PORT=5678
# N8N_HOST=localhost
# N8N_PROTOCOL=http
# WEBHOOK_URL=http://localhost:5678/
# GENERIC_TIMEZONE=UTC
# N8N_ENCRYPTION_KEY=${v("N8N_ENCRYPTION_KEY")}
# N8N_BASIC_AUTH_ACTIVE=true
# N8N_BASIC_AUTH_USER=admin
# N8N_BASIC_AUTH_PASSWORD=${v("N8N_BASIC_AUTH_PASSWORD")}
# N8N_BASE_URL=https://n8n.bestechvision.com
`;

fs.writeFileSync(envPath, out.replace(/\n/g, "\r\n"));
console.log("rewrote .env for Grok cutover (n8n commented)");
console.log(
  JSON.stringify({
    AIWP_AI_BACKEND: "api",
    AIWP_DESIGN_MODE: "inline",
    N8N_BASE_URL: "commented",
    has_hmac: Boolean(v("N8N_WEBHOOK_HMAC_SECRET")),
    has_supabase: Boolean(v("SUPABASE_URL")),
  }),
);
