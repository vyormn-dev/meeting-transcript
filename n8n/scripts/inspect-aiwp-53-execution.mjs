/**
 * Inspect one AIWP 53 execution: node status + first error (no secrets printed).
 * Usage: node inspect-aiwp-53-execution.mjs [executionId]
 */
import fs from "node:fs";

const id = process.argv[2] || "949";
const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

const headers = { "X-N8N-API-KEY": key, Accept: "application/json" };
const res = await fetch(
  `https://n8n.bestechvision.com/api/v1/executions/${id}?includeData=true`,
  { headers },
);
const ex = await res.json();
if (!res.ok) {
  console.log(JSON.stringify({ status: res.status, body: ex }, null, 2));
  process.exit(1);
}

const run = ex.data?.resultData?.runData || {};
const nodes = Object.keys(run).map((name) => {
  const last = run[name][run[name].length - 1];
  const err = last?.error;
  return {
    node: name,
    status: err ? "error" : "ok",
    error: err
      ? {
          message: err.message,
          description: err.description || null,
          httpCode: err.httpCode || null,
        }
      : null,
  };
});

const failed = nodes.find((n) => n.status === "error");
let sample = null;
if (failed) {
  const last = run[failed.node][run[failed.node].length - 1];
  const data = last?.data?.main?.[0]?.[0]?.json;
  if (data !== undefined) {
    const s = typeof data === "string" ? data : JSON.stringify(data);
    sample = s.slice(0, 500);
  }
}

console.log(
  JSON.stringify(
    {
      id: ex.id,
      status: ex.status,
      startedAt: ex.startedAt,
      stoppedAt: ex.stoppedAt,
      nodes,
      failedNode: failed?.node || null,
      failedSample: sample,
      workflowError: ex.data?.resultData?.error
        ? {
            message: ex.data.resultData.error.message,
            node: ex.data.resultData.error.node?.name || null,
          }
        : null,
    },
    null,
    2,
  ),
);
