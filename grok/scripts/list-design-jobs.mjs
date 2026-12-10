#!/usr/bin/env node
/**
 * List pending/done Cursor-agent design jobs (AIWP_AI_BACKEND=cursor).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pendingDir = path.join(root, "grok/jobs/pending");
const doneDir = path.join(root, "grok/jobs/done");

function listDir(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      let meta = {};
      try {
        const j = JSON.parse(fs.readFileSync(full, "utf8"));
        meta = {
          id: j.id || null,
          clientEmail: j.payload?.clientEmail || j.clientEmail || null,
          providers: j.providers || null,
        };
      } catch {
        /* ignore */
      }
      return { file: f, mtime: st.mtime.toISOString(), ...meta };
    })
    .sort((a, b) => a.mtime.localeCompare(b.mtime));
}

const pending = listDir(pendingDir);
const done = listDir(doneDir);
console.log(
  JSON.stringify(
    {
      aiBackend: "cursor",
      designMode: "cursor-agent",
      pendingCount: pending.length,
      doneCount: done.length,
      pending,
      done: done.slice(-10),
      next:
        pending.length === 0
          ? "No pending jobs. After a Meet, intake queues here for Grok/Cursor Automations."
          : "Process oldest pending job with Automations (AIWP 53) or: ask Cursor agent to run grok/automations/AIWP-53-cursor-models.md",
    },
    null,
    2,
  ),
);
