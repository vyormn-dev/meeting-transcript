/**
 * Shared HTTP request handler for local server + Vercel serverless.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRuntimeConfig } from "./lib/config.mjs";
import { runIntake } from "./aiwp-intake.mjs";
import { runDesign } from "./aiwp-design.mjs";
import { runManualUpload } from "./aiwp-manual-upload.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function runPullRevisions() {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, "aiwp-pull-revisions.mjs")], {
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      err += d;
    });
    child.on("close", (code) => {
      resolve({ code, out: out.trim(), err: err.trim() });
    });
  });
}

function send(res, status, body) {
  const json = JSON.stringify(body, null, 2);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.end(json);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === "object") {
      resolve(req.body);
      return;
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

/**
 * @param {import("node:http").IncomingMessage} req
 * @param {import("node:http").ServerResponse} res
 * @param {{ waitUntil?: (p: Promise<unknown>) => void }} [opts]
 */
export async function handleAiwpRequest(req, res, opts = {}) {
  const cfg = loadRuntimeConfig();
  const host = req.headers?.host || "localhost";
  const url = new URL(req.url || "/", `http://${host}`);
  const pathname = url.pathname.replace(/\/$/, "") || "/";

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }

  try {
    if (req.method === "GET" && (pathname === "/" || pathname === "/health")) {
      send(res, 200, {
        ok: true,
        runtime: "grok-aiwp",
        platform: process.env.VERCEL ? "vercel" : "node",
        designMode: cfg.designMode,
        aiBackend: cfg.aiBackend,
        intakeIntervalMs: cfg.intakeCronMs,
        endpoints: {
          health: "GET /health",
          intake: "POST /run/intake",
          design: "POST /webhook/aiwp/transcript-to-website-design",
          manual: "POST /webhook/manual-transcript-upload",
        },
      });
      return;
    }

    if (req.method === "POST" && pathname === "/webhook/aiwp/transcript-to-website-design") {
      const body = await readJson(req);
      send(res, 202, {
        accepted: true,
        transcriptFileId: body.transcriptFileId || null,
        clientEmail: body.clientEmail || null,
        designProvider: body.designProvider || null,
      });
      const work = runDesign(body)
        .then((out) => console.log("[design]", JSON.stringify({ ok: out.ok, mode: out.mode })))
        .catch((e) => console.error("[design]", e));
      if (typeof opts.waitUntil === "function") opts.waitUntil(work);
      else setImmediate(() => work);
      return;
    }

    if (req.method === "POST" && pathname === "/webhook/manual-transcript-upload") {
      const body = await readJson(req);
      const out = await runManualUpload(body, { skipDesignTrigger: false });
      send(res, 200, out);
      return;
    }

    if (
      (req.method === "POST" || req.method === "GET") &&
      pathname === "/run/intake"
    ) {
      const out = await runIntake({ skipDesignTrigger: false });
      try {
        const rev = await runPullRevisions();
        if (rev.out) console.log("[revisions]", rev.out);
        if (rev.err) console.error("[revisions]", rev.err);
      } catch (e) {
        console.error("[revisions]", e);
      }
      send(res, 200, out);
      return;
    }

    send(res, 404, { ok: false, error: "not_found", path: pathname });
  } catch (e) {
    console.error(e);
    send(res, 500, { ok: false, error: String(e?.message || e) });
  }
}
