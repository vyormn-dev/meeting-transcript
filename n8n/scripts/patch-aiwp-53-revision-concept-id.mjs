/**
 * AIWP 53 — pass pre-created design_concept_id through regenerate callbacks
 * so chat revisions update the queued row instead of inserting a duplicate.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const LOCAL_WF = "D:/Projects/meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json";
const MIRROR_WF =
  "D:/Projects/AIwebsite/n8n/workflows/54-transcript-to-website-design.json";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {
    /* ignore */
  }
  return out;
}

function patchValidateCode(code) {
  let next = String(code || "");
  if (next.includes("design_concept_id: body.design_concept_id")) return next;

  const insert = `design_concept_id: body.design_concept_id || body.designConceptId || null,
  designConceptId: body.design_concept_id || body.designConceptId || null,`;

  const contentHashNeedle =
    "contentHash: body.contentHash || body.content_hash || null,";
  if (next.includes(contentHashNeedle)) {
    return next.replace(contentHashNeedle, `${contentHashNeedle}\n  ${insert}`);
  }

  const rawTriggerNeedle = "rawTriggerBody: body,";
  if (next.includes(rawTriggerNeedle)) {
    return next.replace(rawTriggerNeedle, `${insert}\n  ${rawTriggerNeedle}`);
  }

  throw new Error(
    "Validate Transcript Payload: no insertion point for design_concept_id",
  );
}

function patchBuildCallbackCode(code) {
  let next = String(code || "");
  if (
    next.includes(
      "design_concept_id: ctx.design_concept_id || ctx.designConceptId",
    )
  ) {
    return next;
  }
  const oldSnippet =
    "design_concept_id: null, create_if_missing: true, force_new_version: true,";
  const newSnippet = `design_concept_id: ctx.design_concept_id || ctx.designConceptId || null,
    create_if_missing: !(ctx.design_concept_id || ctx.designConceptId),
    force_new_version: !(ctx.design_concept_id || ctx.designConceptId),`;
  if (next.includes(oldSnippet)) {
    return next.replace(oldSnippet, newSnippet);
  }

  // Older mirrors may omit force_new_version on the same line.
  const alt = "design_concept_id: null, create_if_missing: true,";
  if (next.includes(alt)) {
    return next.replace(
      alt,
      `design_concept_id: ctx.design_concept_id || ctx.designConceptId || null, create_if_missing: !(ctx.design_concept_id || ctx.designConceptId), force_new_version: !(ctx.design_concept_id || ctx.designConceptId),`,
    );
  }

  const mirror =
    "design_concept_id: ctx.dashboardConceptId || null,\n    create_if_missing: true,\n    force_new_version: true,";
  if (next.includes(mirror)) {
    return next.replace(
      mirror,
      `design_concept_id: ctx.design_concept_id || ctx.designConceptId || ctx.dashboardConceptId || null,
    create_if_missing: !(ctx.design_concept_id || ctx.designConceptId || ctx.dashboardConceptId),
    force_new_version: !(ctx.design_concept_id || ctx.designConceptId || ctx.dashboardConceptId),`,
    );
  }

  throw new Error(
    "Build Dashboard Callback: expected design_concept_id snippet missing",
  );
}

function patchWorkflowObject(wf) {
  const byName = (name) => {
    const n = wf.nodes.find((x) => x.name === name);
    if (!n) throw new Error(`Missing node: ${name}`);
    return n;
  };
  const validate = byName("Validate Transcript Payload");
  const build = byName("Build Dashboard Callback");
  validate.parameters.jsCode = patchValidateCode(validate.parameters.jsCode);
  build.parameters.jsCode = patchBuildCallbackCode(build.parameters.jsCode);
  return wf;
}

function patchLocalFile(filePath) {
  if (!fs.existsSync(filePath)) {
    console.log(JSON.stringify({ local: filePath, skipped: true }));
    return;
  }
  try {
    const wf = JSON.parse(fs.readFileSync(filePath, "utf8"));
    patchWorkflowObject(wf);
    fs.writeFileSync(filePath, JSON.stringify(wf, null, 2) + "\n");
    console.log(JSON.stringify({ local: filePath, patched: true }));
  } catch (err) {
    console.log(
      JSON.stringify({
        local: filePath,
        skipped: true,
        reason: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

patchLocalFile(LOCAL_WF);
patchLocalFile(MIRROR_WF);

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
if (!key) {
  console.log(
    JSON.stringify({
      live: "skipped",
      reason: "N8N_API_KEY missing — local workflow JSON still patched",
    }),
  );
  process.exit(0);
}

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

async function api(method, pathname, body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const w = await api("GET", `/api/v1/workflows/${ID53}`);
patchWorkflowObject(w);

const put = await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify({
    live: "patched",
    workflowId: ID53,
    name: put.name || w.name,
    updatedAt: put.updatedAt || null,
    activated: true,
  }),
);
