import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./env.mjs";
import { uuidv4 } from "./hmac.mjs";

export const JOBS_DIR = path.join(REPO_ROOT, "grok/jobs");
export const PENDING_DIR = path.join(JOBS_DIR, "pending");
export const DONE_DIR = path.join(JOBS_DIR, "done");

function ensureDirs() {
  fs.mkdirSync(PENDING_DIR, { recursive: true });
  fs.mkdirSync(DONE_DIR, { recursive: true });
}

export function writeDesignJob(
  payload,
  { providers = ["anthropic", "openai", "gemini"], runClaudeApi = false } = {},
) {
  ensureDirs();
  const id = uuidv4();
  const job = {
    id,
    createdAt: new Date().toISOString(),
    status: "pending",
    aiBackend: "cursor",
    /** Grok Designs: 3 Cursor model variants (claude/gpt/gemini labels). */
    providers,
    /**
     * Claude Design tab: Grok Automation should also run
     * `node grok/aiwp-design.mjs --claude-api --job <this file>` when true.
     */
    runClaudeApi: Boolean(runClaudeApi),
    payload,
  };
  const filePath = path.join(PENDING_DIR, `${id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(job, null, 2) + "\n", "utf8");
  return { id, filePath, job };
}

export function listPendingJobs() {
  ensureDirs();
  return fs
    .readdirSync(PENDING_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(PENDING_DIR, f))
    .sort();
}

export function readJob(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function markJobDone(filePath, result) {
  ensureDirs();
  const job = readJob(filePath);
  job.status = "done";
  job.finishedAt = new Date().toISOString();
  job.result = result;
  const base = path.basename(filePath);
  const dest = path.join(DONE_DIR, base);
  fs.writeFileSync(dest, JSON.stringify(job, null, 2) + "\n", "utf8");
  fs.unlinkSync(filePath);
  return dest;
}
