#!/usr/bin/env node
/**
 * Export transcript text for a Cursor Automation agent (no AI API keys).
 *
 *   node grok/aiwp-export-transcript.mjs --job grok/jobs/pending/ID.json
 *   node grok/aiwp-export-transcript.mjs --payload body.json
 */
import fs from "node:fs";
import { parseArgs } from "./lib/env.mjs";
import { exportJobTranscript } from "./aiwp-design.mjs";

const args = parseArgs();
let body;
if (args.jobPath) {
  const job = JSON.parse(fs.readFileSync(args.jobPath, "utf8"));
  body = job.payload || job;
} else if (args.jsonPath) {
  body = JSON.parse(fs.readFileSync(args.jsonPath, "utf8"));
} else {
  console.error("Pass --job or --payload");
  process.exit(1);
}

const out = await exportJobTranscript(body);
const outPath = args.positionals[0] || "grok/jobs/_transcript.txt";
fs.mkdirSync("grok/jobs", { recursive: true });
fs.writeFileSync(outPath, out.transcriptText || "", "utf8");
console.log(
  JSON.stringify(
    {
      ok: true,
      clientEmail: out.clientEmail,
      transcriptChars: (out.transcriptText || "").length,
      written: outPath,
      providers: ["anthropic", "openai", "gemini"],
    },
    null,
    2,
  ),
);
