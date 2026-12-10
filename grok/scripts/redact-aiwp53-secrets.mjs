#!/usr/bin/env node
/**
 * Remove plaintext secrets from AIWP-53 workflow JSON copies.
 * Replaces known secret-looking assignment values with env placeholders.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const targets = [
  "n8n/workflows/AIWP-53-transcript-to-website-design.json",
  "n8n/exports/figma-downloadables/AIWP-53-transcript-to-website-design.json",
  "meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json",
];

function redact(text) {
  let out = text;

  // Sign Callback / Sign WP: hardcoded HMAC string literals
  out = out.replace(
    /const secret = '([^']+)';/g,
    (match, val) => {
      if (val.includes("PASTE_SAME_SECRET") || val === "PLACEHOLDER") return match;
      return "const secret = process.env.N8N_WEBHOOK_HMAC_SECRET || ''; // REDACTED — set via env";
    },
  );
  out = out.replace(
    /const secret = "([^"]+)";/g,
    (match, val) => {
      if (val.includes("PASTE_SAME_SECRET") || val === "PLACEHOLDER") return match;
      return 'const secret = process.env.N8N_WEBHOOK_HMAC_SECRET || ""; // REDACTED — set via env';
    },
  );

  // Load Runtime Config set-node style assignments often store secrets as "value": "sk-..."
  const secretValuePatterns = [
    /("name":\s*"(?:anthropicApiKey|openaiApiKey|geminiApiKey|supabaseKey|toDesignApiKey|figmaToDesignApiKey|figmaAccessToken|renderServiceSecret|wordpressAppPassword|hmacSecret)"[\s\S]{0,200}?"value":\s*")([^"]+)(")/gi,
  ];
  for (const re of secretValuePatterns) {
    out = out.replace(re, `$1REDACTED_USE_ENV$3`);
  }

  // Common key prefixes left as raw strings in jsCode
  out = out.replace(/\bsk-ant-[A-Za-z0-9_-]{20,}/g, "REDACTED_ANTHROPIC_KEY");
  out = out.replace(/\bsk-[A-Za-z0-9]{20,}/g, "REDACTED_OPENAI_KEY");
  out = out.replace(/\bAIza[A-Za-z0-9_-]{20,}/g, "REDACTED_GEMINI_KEY");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "REDACTED_JWT");
  out = out.replace(/\bsb_secret_[A-Za-z0-9_]+/g, "REDACTED_SUPABASE_SECRET");
  out = out.replace(/\bsb_publishable_[A-Za-z0-9_]+/g, "REDACTED_SUPABASE_PUBLISHABLE");

  return out;
}

const report = [];
for (const rel of targets) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    report.push({ file: rel, skipped: true });
    continue;
  }
  const before = fs.readFileSync(full, "utf8");
  const after = redact(before);
  if (after !== before) {
    fs.writeFileSync(full, after, "utf8");
    report.push({ file: rel, changed: true, bytes: after.length });
  } else {
    report.push({ file: rel, changed: false });
  }
}

console.log(JSON.stringify({ ok: true, report }, null, 2));
