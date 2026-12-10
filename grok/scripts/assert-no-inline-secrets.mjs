#!/usr/bin/env node
/** Fail if AIWP-53 workflow JSON still contains common secret prefixes. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const files = [
  "n8n/workflows/AIWP-53-transcript-to-website-design.json",
  "n8n/exports/figma-downloadables/AIWP-53-transcript-to-website-design.json",
];
const bad = [
  /sk-ant-[A-Za-z0-9_-]{10,}/,
  /\bsk-[A-Za-z0-9]{20,}/,
  /\bAIza[A-Za-z0-9_-]{20,}/,
  /\bsb_secret_[A-Za-z0-9_]+/,
  /const secret = '[^']{16,}'/,
  /const secret = "[^"]{16,}"/,
];

let failed = false;
for (const rel of files) {
  const text = fs.readFileSync(path.join(root, rel), "utf8");
  for (const re of bad) {
    if (re.test(text)) {
      console.error(`FAIL ${rel} matches ${re}`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log(JSON.stringify({ ok: true, checked: files.length }));
