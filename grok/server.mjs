#!/usr/bin/env node
/**
 * Always-on Grok AIWP runtime (replaces n8n Cloud).
 *
 * - POST /webhook/aiwp/transcript-to-website-design  → design pipeline
 * - POST /webhook/manual-transcript-upload           → manual intake
 * - GET  /health
 * - Optional intake poll every AIWP_INTAKE_INTERVAL_MS (default 5 min)
 *
 * Usage:
 *   npm run aiwp:server
 *   AIWP_SERVER_PORT=8787 npm run aiwp:server
 */
import http from "node:http";
import { loadRuntimeConfig } from "./lib/config.mjs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

const cfg = loadRuntimeConfig();
const port = cfg.serverPort;
const host = cfg.serverHost;

function readJson(req) {
  return new Promise((resolve, reject) => {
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

function send(res, status, body) {
  const json = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(json);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const path = url.pathname.replace(/\/$/, "") || "/";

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
    if (req.method === "GET" && (path === "/" || path === "/health")) {
      send(res, 200, {
        ok: true,
        runtime: "grok-aiwp",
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

    if (req.method === "POST" && path === "/webhook/aiwp/transcript-to-website-design") {
      const body = await readJson(req);
      send(res, 202, {
        accepted: true,
        transcriptFileId: body.transcriptFileId || null,
        clientEmail: body.clientEmail || null,
        designProvider: body.designProvider || null,
      });
      // Continue async after accept (202 Accepted)
      setImmediate(() => {
        runDesign(body)
          .then((out) => console.log("[design]", JSON.stringify({ ok: out.ok, mode: out.mode })))
          .catch((e) => console.error("[design]", e));
      });
      return;
    }

    if (req.method === "POST" && path === "/webhook/manual-transcript-upload") {
      const body = await readJson(req);
      const out = await runManualUpload(body, { skipDesignTrigger: false });
      send(res, 200, out);
      return;
    }

    if (req.method === "POST" && path === "/run/intake") {
      const out = await runIntake({ skipDesignTrigger: false });
      send(res, 200, out);
      return;
    }

    send(res, 404, { ok: false, error: "not_found", path });
  } catch (e) {
    console.error(e);
    send(res, 500, { ok: false, error: String(e?.message || e) });
  }
});

server.on("error", (err) => {
  if (err?.code === "EADDRINUSE") {
    console.error(
      JSON.stringify({
        ok: false,
        error: "port_in_use",
        port,
        message: `AIWP server already running on port ${port}. Keep that process; do not start a second one.`,
      }),
    );
    process.exit(0);
  }
  console.error(err);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(
    JSON.stringify(
      {
        ok: true,
        message: "Grok AIWP server",
        listen: `http://${host}:${port}`,
        health: `http://127.0.0.1:${port}/health`,
        designWebhook: `http://127.0.0.1:${port}/webhook/aiwp/transcript-to-website-design`,
        manualWebhook: `http://127.0.0.1:${port}/webhook/manual-transcript-upload`,
        intakeEveryMs: cfg.intakeCronMs,
        designMode: cfg.designMode,
        autoIntake: cfg.intakeCronMs > 0,
      },
      null,
      2,
    ),
  );
});

let intakeBusy = false;

async function tickIntake() {
  if (intakeBusy) {
    console.log("[intake] skip overlapping tick");
    return;
  }
  intakeBusy = true;
  try {
    try {
      const out = await runIntake({ skipDesignTrigger: false });
      console.log("[intake]", JSON.stringify(out));
    } catch (e) {
      console.error("[intake]", e);
    }
    try {
      const rev = await runPullRevisions();
      if (rev.out) console.log("[revisions]", rev.out);
      if (rev.err) console.error("[revisions]", rev.err);
    } catch (e) {
      console.error("[revisions]", e);
    }
  } finally {
    intakeBusy = false;
  }
}

if (cfg.intakeCronMs > 0) {
  // First poll quickly after boot, then every AIWP_INTAKE_INTERVAL_MS.
  setTimeout(tickIntake, 3000);
  setInterval(tickIntake, cfg.intakeCronMs);
}
