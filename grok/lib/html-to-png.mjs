/**
 * Full-page HTML → PNG via Chrome/Edge headless (free Figma preview path).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const CHROME_CANDIDATES = [
  process.env.AIWP_CHROME_PATH,
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

export function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    try {
      if (p && fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  return null;
}

/**
 * Render an HTML string to a PNG file. Returns { ok, pngPath, bytes, error }.
 */
export function renderHtmlToPngFile(
  html,
  outPngPath,
  { width = 1440, height = 3000, chromePath = null } = {},
) {
  const chrome = chromePath || findChrome();
  if (!chrome) {
    return { ok: false, pngPath: null, bytes: 0, error: "chrome_not_found" };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aiwp-html-png-"));
  const htmlPath = path.join(tmpDir, "page.html");
  const absPng = path.resolve(outPngPath);
  try {
    fs.writeFileSync(htmlPath, String(html || ""), "utf8");
    fs.mkdirSync(path.dirname(absPng), { recursive: true });
    if (fs.existsSync(absPng)) fs.unlinkSync(absPng);

    const uri = pathToFileURL(htmlPath).href;
    const r = spawnSync(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--no-sandbox",
        `--window-size=${width},${height}`,
        `--screenshot=${absPng}`,
        uri,
      ],
      { encoding: "utf8", timeout: 90_000 },
    );

    if (!fs.existsSync(absPng)) {
      return {
        ok: false,
        pngPath: null,
        bytes: 0,
        error: `screenshot_missing status=${r.status} stderr=${String(r.stderr || "").slice(0, 240)}`,
      };
    }
    const bytes = fs.statSync(absPng).size;
    return { ok: true, pngPath: absPng, bytes, error: null };
  } catch (e) {
    return { ok: false, pngPath: null, bytes: 0, error: String(e?.message || e) };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

export function pngFileToBase64(pngPath) {
  return fs.readFileSync(pngPath).toString("base64");
}
