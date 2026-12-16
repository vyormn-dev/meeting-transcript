import fs from "node:fs";
import { spawnSync } from "node:child_process";

const raw = fs.readFileSync(".env", "utf8");
const env = {};
for (const line of raw.split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith("#")) continue;
  const i = t.indexOf("=");
  if (i < 0) continue;
  const k = t.slice(0, i).trim();
  let v = t.slice(i + 1).trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  if (k) env[k] = v;
}

if (!env.APP_BASE_URL || /aiwebsite-jet|localhost/i.test(env.APP_BASE_URL)) {
  env.APP_BASE_URL = "https://aiwebsite-five.vercel.app";
}
if (
  !env.NEXT_PUBLIC_APP_URL ||
  /aiwebsite-jet|localhost/i.test(env.NEXT_PUBLIC_APP_URL || "")
) {
  env.NEXT_PUBLIC_APP_URL = env.APP_BASE_URL;
}

const keys = [
  "AGENCY_EMAIL_DOMAINS",
  "GOOGLE_DRIVE_ROOT_FOLDER_ID",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_JWKS_URL",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "APP_BASE_URL",
  "NEXT_PUBLIC_APP_URL",
  "N8N_WEBHOOK_HMAC_SECRET",
  "AIWP_AI_BACKEND",
  "AIWP_DESIGN_MODE",
  "AIWP_CLAUDE_API_DESIGN",
  "AIWP_OPENAI_API_DESIGN",
  "AIWP_GEMINI_API_DESIGN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "OPENAI_API_KEY",
  "OPENAI_MODEL",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "CURSOR_AUTOMATION_WEBHOOK_URL",
  "CURSOR_AUTOMATION_WEBHOOK_KEY",
  "TO_DESIGN_API_KEY",
  "FIGMA_FILE_KEY",
  "FIGMA_ACCESS_TOKEN",
  "FIGMA_CLIP_MODE",
];

try {
  const g = JSON.parse(fs.readFileSync("n8n/secrets/google.local.json", "utf8"));
  if (!env.GOOGLE_OAUTH_CLIENT_ID && g.client_id) env.GOOGLE_OAUTH_CLIENT_ID = g.client_id;
  if (!env.GOOGLE_OAUTH_CLIENT_SECRET && g.client_secret) {
    env.GOOGLE_OAUTH_CLIENT_SECRET = g.client_secret;
  }
  if (!env.GOOGLE_REFRESH_TOKEN && g.refresh_token) {
    env.GOOGLE_REFRESH_TOKEN = g.refresh_token;
  }
} catch {
  /* optional local google secrets */
}

let ok = 0;
let skip = 0;
let fail = 0;
for (const k of keys) {
  const v = env[k];
  if (v == null || String(v).trim() === "") {
    skip += 1;
    continue;
  }
  const r = spawnSync(
    "vercel",
    ["env", "add", k, "production", "--force", "--scope", "vyormn-7305"],
    {
      input: `${String(v)}\n`,
      encoding: "utf8",
      shell: true,
    },
  );
  if (r.status === 0) {
    ok += 1;
    process.stdout.write(`set ${k}\n`);
  } else {
    fail += 1;
    const msg = (r.stderr || r.stdout || "").split("\n")[0];
    process.stdout.write(`fail ${k}: ${msg}\n`);
  }
}
console.log(JSON.stringify({ ok, skip, fail }));
