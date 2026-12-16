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
import { handleAiwpRequest } from "./http-handler.mjs";
import { runIntake } from "./aiwp-intake.mjs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = loadRuntimeConfig();
const port = cfg.serverPort;
const host = cfg.serverHost;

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

const server = http.createServer((req, res) => {
  handleAiwpRequest(req, res).catch((e) => {
    console.error(e);
    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }));
    }
  });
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
  setTimeout(tickIntake, 3000);
  setInterval(tickIntake, cfg.intakeCronMs);
}
