import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "./env.mjs";
import { uuidv4 } from "./hmac.mjs";

export const JOBS_DIR = path.join(REPO_ROOT, "grok/jobs");
export const PENDING_DIR = path.join(JOBS_DIR, "pending");
export const DONE_DIR = path.join(JOBS_DIR, "done");
export const FIGMA_PNG_PENDING_DIR = path.join(JOBS_DIR, "figma-png-pending");
export const FIGMA_PNG_DONE_DIR = path.join(JOBS_DIR, "figma-png-done");

function ensureDirs() {
  fs.mkdirSync(PENDING_DIR, { recursive: true });
  fs.mkdirSync(DONE_DIR, { recursive: true });
  fs.mkdirSync(FIGMA_PNG_PENDING_DIR, { recursive: true });
  fs.mkdirSync(FIGMA_PNG_DONE_DIR, { recursive: true });
}

export function writeDesignJob(
  payload,
  {
    providers = ["anthropic", "openai", "gemini"],
    runClaudeApi = false,
    runPersonalApi = false,
    personalApiProviders = [],
  } = {},
) {
  ensureDirs();
  const id = uuidv4();
  const personalProviders = Array.isArray(personalApiProviders)
    ? personalApiProviders.filter(Boolean)
    : [];
  const job = {
    id,
    createdAt: new Date().toISOString(),
    status: "pending",
    aiBackend: "cursor",
    /** Grok Designs: 3 Cursor model variants (claude/gpt/gemini labels). */
    providers,
    /**
     * Legacy: Anthropic-only Claude Design via
     * `node grok/aiwp-design.mjs --claude-api --job <this file>`.
     */
    runClaudeApi: Boolean(runClaudeApi),
    /**
     * Claude Design tab (preferred): personal Anthropic + OpenAI + Gemini via
     * `node grok/aiwp-design.mjs --personal-api --job <this file>`.
     */
    runPersonalApi: Boolean(runPersonalApi) || Boolean(runClaudeApi),
    personalApiProviders: personalProviders.length
      ? personalProviders
      : runClaudeApi
        ? ["anthropic"]
        : [],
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

function listJobFilesIn(dir) {
  ensureDirs();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(dir, f));
}

/**
 * Find local design jobs for a meeting (pending or done).
 * Used so intake does not re-wake Cloud Agents every poll.
 */
export function findJobsForMeeting(meetingId) {
  const id = String(meetingId || "").trim();
  if (!id) return { pending: [], done: [] };
  const match = (filePath) => {
    try {
      const job = readJob(filePath);
      const mid = job?.payload?.meetingId || job?.payload?.meeting_id || null;
      return String(mid || "") === id ? { filePath, job } : null;
    } catch {
      return null;
    }
  };
  return {
    pending: listJobFilesIn(PENDING_DIR).map(match).filter(Boolean),
    done: listJobFilesIn(DONE_DIR).map(match).filter(Boolean),
  };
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

/**
 * Queue a full-page PNG for local Figma paste (image clipboard → Ctrl+V).
 */
export function writeFigmaPngJob({
  title,
  clientEmail = null,
  localPngPath = null,
  driveFileId = null,
  driveDesignFolderId = null,
  provider = null,
  model = null,
} = {}) {
  ensureDirs();
  const id = uuidv4();
  const job = {
    id,
    createdAt: new Date().toISOString(),
    status: "pending",
    title: String(title || "AIWP design").trim(),
    clientEmail: clientEmail ? String(clientEmail).trim().toLowerCase() : null,
    localPngPath: localPngPath ? path.resolve(String(localPngPath)) : null,
    driveFileId: driveFileId ? String(driveFileId) : null,
    driveDesignFolderId: driveDesignFolderId ? String(driveDesignFolderId) : null,
    provider: provider || null,
    model: model || null,
  };
  const filePath = path.join(FIGMA_PNG_PENDING_DIR, `${id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(job, null, 2) + "\n", "utf8");
  return { id, filePath, job };
}

export function listFigmaPngPendingJobs() {
  ensureDirs();
  return listJobFilesIn(FIGMA_PNG_PENDING_DIR).sort();
}

export function isFigmaPngDriveDone(driveFileId) {
  const id = String(driveFileId || "").trim();
  if (!id) return false;
  ensureDirs();
  return fs.existsSync(path.join(FIGMA_PNG_DONE_DIR, `${id}.json`));
}

export function markFigmaPngJobDone(filePath, result = {}) {
  ensureDirs();
  const job = readJob(filePath);
  job.status = "done";
  job.finishedAt = new Date().toISOString();
  job.result = result;
  const base = path.basename(filePath);
  const dest = path.join(FIGMA_PNG_DONE_DIR, base);
  fs.writeFileSync(dest, JSON.stringify(job, null, 2) + "\n", "utf8");
  fs.unlinkSync(filePath);
  if (job.driveFileId) {
    fs.writeFileSync(
      path.join(FIGMA_PNG_DONE_DIR, `${job.driveFileId}.json`),
      JSON.stringify(
        {
          driveFileId: job.driveFileId,
          title: job.title,
          finishedAt: job.finishedAt,
          result,
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  }
  return dest;
}

export function markFigmaPngDriveDone(driveFileId, meta = {}) {
  const id = String(driveFileId || "").trim();
  if (!id) return null;
  ensureDirs();
  const dest = path.join(FIGMA_PNG_DONE_DIR, `${id}.json`);
  fs.writeFileSync(
    dest,
    JSON.stringify(
      {
        driveFileId: id,
        finishedAt: new Date().toISOString(),
        ...meta,
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  return dest;
}
