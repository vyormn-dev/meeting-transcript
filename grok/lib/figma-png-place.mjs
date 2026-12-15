/**
 * Place pending full-page design PNGs into an open Figma window (Windows).
 * Free path — no to.design credits. Requires Figma open on this PC.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { REPO_ROOT } from "./env.mjs";
import { loadRuntimeConfig } from "./config.mjs";
import { getGoogleAuth, googleClients } from "./google-auth.mjs";
import { driveSearch } from "./google-apis.mjs";
import {
  listFigmaPngPendingJobs,
  readJob,
  markFigmaPngJobDone,
  isFigmaPngDriveDone,
  markFigmaPngDriveDone,
  writeFigmaPngJob,
} from "./jobs.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLACE_PS1 = path.join(__dirname, "../scripts/place-png-in-figma.ps1");
const DOWNLOAD_DIR = path.join(REPO_ROOT, "grok/jobs/_figma_push/png/drive");

function placePngViaPowershell(pngPath) {
  if (process.platform !== "win32") {
    return { ok: false, error: "windows_only" };
  }
  if (!fs.existsSync(PLACE_PS1)) {
    return { ok: false, error: "place_script_missing" };
  }
  if (!fs.existsSync(pngPath)) {
    return { ok: false, error: "png_missing", path: pngPath };
  }
  const r = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      PLACE_PS1,
      "-PngPath",
      pngPath,
    ],
    { encoding: "utf8", timeout: 30_000 },
  );
  const raw = String(r.stdout || "").trim();
  let parsed = null;
  try {
    parsed = raw ? JSON.parse(raw) : null;
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === "object") {
    return {
      ...parsed,
      exitCode: r.status,
      stderr: String(r.stderr || "").slice(0, 200) || null,
    };
  }
  return {
    ok: r.status === 0,
    exitCode: r.status,
    stdout: raw.slice(0, 400),
    stderr: String(r.stderr || "").slice(0, 200) || null,
    error: r.status === 0 ? null : "place_failed",
  };
}

async function downloadDrivePng(drive, fileId, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const res = await drive.files.get(
    { fileId, alt: "media" },
    { responseType: "arraybuffer" },
  );
  const buf = Buffer.from(res.data);
  fs.writeFileSync(outPath, buf);
  return outPath;
}

async function resolveLocalPng(job, drive) {
  if (job.localPngPath && fs.existsSync(job.localPngPath)) {
    return job.localPngPath;
  }
  if (job.driveFileId && drive) {
    const out = path.join(DOWNLOAD_DIR, `${job.driveFileId}.png`);
    if (!fs.existsSync(out)) {
      await downloadDrivePng(drive, job.driveFileId, out);
    }
    return out;
  }
  return null;
}

/**
 * Enqueue Drive `website-fullpage.png` files modified recently that are not done yet.
 */
async function enqueueRecentDriveFullpagePngs(drive, { lookbackMinutes = 360 } = {}) {
  const since = new Date(Date.now() - lookbackMinutes * 60_000).toISOString();
  const files = await driveSearch(
    drive,
    `name='website-fullpage.png' and trashed=false and modifiedTime > '${since}'`,
    {
      pageSize: 25,
      fields: "files(id,name,modifiedTime,parents)",
    },
  );
  const created = [];
  for (const f of files) {
    if (!f?.id || isFigmaPngDriveDone(f.id)) continue;
    // Skip if already pending with same driveFileId
    const pending = listFigmaPngPendingJobs();
    const already = pending.some((p) => {
      try {
        return readJob(p).driveFileId === f.id;
      } catch {
        return false;
      }
    });
    if (already) continue;
    const job = writeFigmaPngJob({
      title: `Drive · website-fullpage · ${f.id.slice(0, 8)}`,
      driveFileId: f.id,
      driveDesignFolderId: Array.isArray(f.parents) ? f.parents[0] : null,
    });
    created.push(job.id);
  }
  return created;
}

/**
 * Process pending Figma PNG paste jobs.
 * @returns {Promise<object>}
 */
export async function runFigmaPngPlace(options = {}) {
  const maxPlaces = Math.max(1, Math.min(Number(options.maxPlaces) || 6, 12));
  const pollDrive = options.pollDrive !== false;
  const results = [];
  let drive = null;

  try {
    loadRuntimeConfig();
    const auth = await getGoogleAuth();
    drive = googleClients(auth).drive;
  } catch (e) {
    if (pollDrive) {
      console.warn(`[figma-png] Google auth unavailable: ${String(e?.message || e)}`);
    }
  }

  let enqueuedFromDrive = [];
  if (pollDrive && drive) {
    try {
      enqueuedFromDrive = await enqueueRecentDriveFullpagePngs(drive, {
        lookbackMinutes: Number(options.lookbackMinutes) || 360,
      });
    } catch (e) {
      console.warn(`[figma-png] Drive poll failed: ${String(e?.message || e)}`);
    }
  }

  const pending = listFigmaPngPendingJobs();
  let placed = 0;
  let waitingFigma = 0;

  for (const filePath of pending) {
    if (placed >= maxPlaces) break;
    let job;
    try {
      job = readJob(filePath);
    } catch (e) {
      results.push({ filePath, ok: false, error: String(e?.message || e) });
      continue;
    }

    try {
      const localPath = await resolveLocalPng(job, drive);
      if (!localPath) {
        results.push({
          id: job.id,
          ok: false,
          error: "no_png_source",
          title: job.title,
        });
        continue;
      }

      const place = placePngViaPowershell(localPath);
      if (place?.ok) {
        markFigmaPngJobDone(filePath, { place });
        placed += 1;
        results.push({
          id: job.id,
          ok: true,
          title: job.title,
          windowTitle: place.windowTitle || null,
        });
        // Brief gap so Figma can settle between pastes
        await new Promise((r) => setTimeout(r, 1200));
      } else if (place?.error === "figma_not_open") {
        waitingFigma += 1;
        results.push({
          id: job.id,
          ok: false,
          waiting: true,
          error: "figma_not_open",
          title: job.title,
        });
        // No point trying more until Figma is open
        break;
      } else {
        results.push({
          id: job.id,
          ok: false,
          error: place?.error || "place_failed",
          title: job.title,
          detail: place,
        });
      }
    } catch (e) {
      results.push({
        id: job.id,
        ok: false,
        error: String(e?.message || e),
        title: job.title,
      });
    }
  }

  return {
    ok: true,
    pendingBefore: pending.length,
    enqueuedFromDrive: enqueuedFromDrive.length,
    placed,
    waitingFigma,
    results,
  };
}

export async function markDrivePngSkipped(driveFileId, reason = "skipped") {
  return markFigmaPngDriveDone(driveFileId, { result: { reason } });
}
