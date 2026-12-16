#!/usr/bin/env node
/**
 * Materialize a design job from a Cursor Automation webhook body.
 * Cloud workspace does not share local pending/ — the wake payload must be written here.
 *
 *   node grok/aiwp-accept-webhook-job.mjs --file /tmp/wake.json
 *   echo '{...}' | node grok/aiwp-accept-webhook-job.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { writeDesignJob } from "./lib/jobs.mjs";

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

function parseArgs(argv) {
  const out = { file: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--file" || argv[i] === "-f") out.file = argv[++i];
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let raw = "";
  if (args.file) {
    raw = fs.readFileSync(path.resolve(args.file), "utf8");
  } else if (!process.stdin.isTTY) {
    raw = await readStdin();
  } else {
    console.error(
      JSON.stringify({
        ok: false,
        error: "pass --file <wake.json> or pipe webhook JSON on stdin",
      }),
    );
    process.exit(1);
  }

  const body = JSON.parse(raw);
  const jobFromWake = body.job && typeof body.job === "object" ? body.job : null;
  const payload =
    (jobFromWake && jobFromWake.payload) ||
    body.payload ||
    (body.transcriptFileId ? body : null);

  if (!payload || !payload.transcriptFileId) {
    console.error(
      JSON.stringify({
        ok: false,
        error: "webhook body missing job.payload / payload / transcriptFileId",
      }),
    );
    process.exit(1);
  }

  const providers =
    body.providers ||
    jobFromWake?.providers ||
    (payload.designProvider ? [payload.designProvider] : ["anthropic", "openai", "gemini"]);

  const runClaudeApi = Boolean(
    body.runClaudeApi ?? jobFromWake?.runClaudeApi ?? false,
  );
  const runPersonalApi = Boolean(
    body.runPersonalApi ??
      jobFromWake?.runPersonalApi ??
      runClaudeApi ??
      false,
  );
  const personalApiProviders =
    body.personalApiProviders ||
    jobFromWake?.personalApiProviders ||
    (runClaudeApi && !body.personalApiProviders ? ["anthropic"] : []);

  const queued = writeDesignJob(payload, {
    providers,
    runClaudeApi,
    runPersonalApi,
    personalApiProviders,
  });
  console.log(
    JSON.stringify(
      {
        ok: true,
        jobId: queued.id,
        jobPath: queued.filePath,
        providers,
        runClaudeApi,
        runPersonalApi,
        personalApiProviders: queued.job.personalApiProviders,
        clientEmail: payload.clientEmail || null,
        transcriptFileId: payload.transcriptFileId,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});
