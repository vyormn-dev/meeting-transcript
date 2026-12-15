import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const envPath = path.join(root, ".env");
const googlePath = path.join(root, "n8n/secrets/google.local.json");
const outPath = path.join(root, "grok/jobs/_cloud_secrets.env");

const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      return [
        l.slice(0, i).trim(),
        l
          .slice(i + 1)
          .trim()
          .replace(/^["']|["']$/g, ""),
      ];
    }),
);

let g = {};
try {
  g = JSON.parse(fs.readFileSync(googlePath, "utf8"));
} catch {
  /* optional */
}

const keep = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "N8N_WEBHOOK_HMAC_SECRET",
  "APP_BASE_URL",
  "NEXT_PUBLIC_APP_URL",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
  "AIWP_AI_BACKEND",
  "AIWP_DESIGN_MODE",
  "AIWP_CLAUDE_API_DESIGN",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "AGENCY_EMAIL_DOMAINS",
  "GOOGLE_DRIVE_ROOT_FOLDER_ID",
  "TO_DESIGN_API_KEY",
  "FIGMA_FILE_KEY",
  "FIGMA_ACCESS_TOKEN",
  "FIGMA_CLIP_MODE",
];

const out = [];
for (const k of keep) {
  let v = env[k] || "";
  if (k === "GOOGLE_OAUTH_CLIENT_ID" && !v) v = g.client_id || g.clientId || "";
  if (k === "GOOGLE_OAUTH_CLIENT_SECRET" && !v) v = g.client_secret || g.clientSecret || "";
  if (k === "GOOGLE_REFRESH_TOKEN" && !v) v = g.refresh_token || g.refreshToken || "";
  if (v) out.push(`${k}=${v}`);
}
out.push("AIWP_AI_BACKEND=cursor");
out.push("AIWP_DESIGN_MODE=cursor-agent");

const unique = [...new Set(out)];
if (!unique.some((l) => l.startsWith("AIWP_CLAUDE_API_DESIGN="))) {
  unique.push("AIWP_CLAUDE_API_DESIGN=true");
}
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, unique.join("\n") + "\n");
console.log(`lines=${unique.length}`);
console.log(`has_refresh=${unique.some((l) => l.startsWith("GOOGLE_REFRESH_TOKEN="))}`);
console.log(
  `has_anthropic=${unique.some((l) => l.startsWith("ANTHROPIC_API_KEY="))}`,
);
