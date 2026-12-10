/**
 * Rerun AIWP 53 using the same transcript/client payload as execution #3770,
 * with regenerate forced so the new meeting-faithful prompts are exercised.
 */
import fs from "node:fs";
import crypto from "node:crypto";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const mt = readEnv("D:/Projects/meeting transcript/.env");
const app = readEnv("D:/Projects/AIwebsite/.env.local");
const n8nApiKey = (app.N8N_API_KEY || "").trim();
const hmacSecret = (
  app.N8N_WEBHOOK_HMAC_SECRET ||
  mt.N8N_WEBHOOK_HMAC_SECRET ||
  ""
).trim();
if (!n8nApiKey) throw new Error("N8N_API_KEY missing");

const headersApi = { "X-N8N-API-KEY": n8nApiKey, Accept: "application/json" };
const sourceId = process.argv[2] || "3770";

const ex = await (
  await fetch(
    `https://n8n.bestechvision.com/api/v1/executions/${sourceId}?includeData=true`,
    { headers: headersApi },
  )
).json();
if (!ex?.data?.resultData?.runData) {
  console.error(JSON.stringify({ error: "source execution missing", sourceId, body: ex }, null, 2));
  process.exit(1);
}

const ctx =
  ex.data.resultData.runData["Prepare Client Context"]?.at(-1)?.data?.main?.[0]?.[0]
    ?.json;
if (!ctx) throw new Error("Prepare Client Context output missing on source execution");

const payload = {
  clientEmail: ctx.clientEmail,
  clientFolderId: ctx.clientFolderId,
  transcriptFileId: ctx.transcriptFileId,
  transcriptFileName: ctx.transcriptFileName,
  meetingId: ctx.meetingId,
  projectId: ctx.projectId,
  clientId: ctx.clientId,
  generationsFolderId: ctx.generationsFolderId,
  brandFolderId: ctx.brandFolderId,
  logosFolderId: ctx.logosFolderId,
  testimonialsFolderId: ctx.testimonialsFolderId,
  imagesFolderId: ctx.imagesFolderId,
  contentFolderId: ctx.contentFolderId,
  appBaseUrl: ctx.appBaseUrl,
  regenerate: true,
  forceRegenerate: true,
  designProvider: "anthropic",
  previousProvider: ctx.designProvider || "anthropic",
  previousConceptId: ctx.previousConceptId || null,
  parentConceptId: ctx.previousConceptId || null,
  versionNumber: Number(ctx.versionNumber || 1) + 1,
};

const body = JSON.stringify(payload);
const webhookUrl =
  "https://n8n.bestechvision.com/webhook/aiwp/transcript-to-website-design";
const headers = { "content-type": "application/json" };
if (hmacSecret) {
  const sig = crypto.createHmac("sha256", hmacSecret).update(body).digest("hex");
  headers["x-aiwp-signature"] = sig;
  headers["x-n8n-signature"] = sig;
}

const res = await fetch(webhookUrl, { method: "POST", headers, body });
const text = await res.text();
let parsed;
try {
  parsed = JSON.parse(text);
} catch {
  parsed = { raw: text.slice(0, 400) };
}

console.log(
  JSON.stringify(
    {
      sourceExecutionId: sourceId,
      webhookStatus: res.status,
      accepted: parsed,
      used: {
        clientEmail: payload.clientEmail,
        transcriptFileId: payload.transcriptFileId,
        transcriptFileName: payload.transcriptFileName,
        regenerate: true,
        versionNumber: payload.versionNumber,
      },
    },
    null,
    2,
  ),
);

const executionId = String(parsed.executionId || "");
if (!executionId) {
  console.log(JSON.stringify({ poll: "skipped", reason: "no executionId in webhook response" }));
  process.exit(res.ok ? 0 : 1);
}

for (let i = 0; i < 72; i++) {
  await new Promise((r) => setTimeout(r, 5000));
  const latestEx = await (
    await fetch(`https://n8n.bestechvision.com/api/v1/executions/${executionId}`, {
      headers: headersApi,
    })
  ).json();
  console.log(
    JSON.stringify({
      i,
      id: latestEx.id,
      status: latestEx.status,
      stoppedAt: latestEx.stoppedAt || null,
    }),
  );
  if (latestEx.status && latestEx.status !== "running") break;
}

const detailed = await (
  await fetch(
    `https://n8n.bestechvision.com/api/v1/executions/${executionId}?includeData=true`,
    { headers: headersApi },
  )
).json();
const run = detailed.data?.resultData?.runData || {};
const nodes = Object.keys(run).map((name) => {
  const last = run[name][run[name].length - 1];
  return {
    node: name,
    status: last?.error ? "error" : "ok",
    error: last?.error?.message || null,
  };
});
const design =
  run["Claude Website Design Generation"]?.at(-1)?.data?.main?.[0]?.[0]?.json;
const req =
  design?.requirements ||
  run["Claude Website Requirements Analysis"]?.at(-1)?.data?.main?.[0]?.[0]?.json
    ?.requirements;
const html = String(design?.prototypeHtml || "");

console.log(
  JSON.stringify(
    {
      execution: {
        id: detailed.id,
        status: detailed.status,
        startedAt: detailed.startedAt,
        stoppedAt: detailed.stoppedAt,
      },
      nodes,
      failedNode: nodes.find((n) => n.status === "error")?.node || null,
      brief: req
        ? {
            business_name: req.business_name,
            industry: req.industry,
            must_implement_directives: req.must_implement_directives,
            hero_specification: req.hero_specification,
            listing_or_catalog_sections: req.listing_or_catalog_sections,
            pages_and_sections: req.pages_and_sections,
          }
        : null,
      designMeta: design
        ? {
            liveAi: design.liveAi,
            model: design.model,
            htmlLen: html.length,
            htmlHasHouse: /house|property|listing|real.?estate/i.test(html),
            htmlHasOverlay: /overlay/i.test(html),
          }
        : null,
    },
    null,
    2,
  ),
);
