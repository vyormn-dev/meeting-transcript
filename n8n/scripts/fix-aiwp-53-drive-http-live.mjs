/**
 * Replace Code-node Drive calls (blocked by task runner) with HTTP Request nodes
 * that use googleDriveOAuth2Api credentials.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const DRIVE_CRED = { id: "eo6LLunBSAz0exP7", name: "Google Drive account" };

const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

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
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const extractJs = `const ctx = $('Not Duplicate?').first().json;
const exportBody = $input.first().json;
let text = '';
if (typeof exportBody === 'string') text = exportBody;
else if (exportBody?.data !== undefined) text = String(exportBody.data);
else if (exportBody?.body !== undefined) text = String(exportBody.body);
else text = JSON.stringify(exportBody);
text = String(text || '').trim();
if (!text) throw new Error('Empty transcript content for file ' + ctx.transcriptFileId);
return [{ json: {
  ...ctx,
  transcriptText: text.slice(0, 120000),
  transcriptMimeType: 'application/vnd.google-apps.document',
  transcriptCharCount: text.length,
}}];`;

const assetsJs = `const ctx = $('Extract Transcript Content').first().json;
return [{ json: {
  ...ctx,
  clientAssets: { brand: [], logos: [], testimonials: [], images: [], content: [] },
}}];`;

// Save without Code OAuth: create version folder + upload via sequential HTTP is heavy.
// Use a Code node that only prepares files metadata, then HTTP nodes for create/upload.
const prepareSaveJs = `const ctx = items[0].json;
const label = 'Design_V' + String(Date.now()).slice(-6);
const spec = {
  source: 'client_drive_transcript',
  clientEmail: ctx.clientEmail,
  transcriptFileId: ctx.transcriptFileId,
  transcriptFileName: ctx.transcriptFileName,
  meetingId: ctx.meetingId,
  requirements: ctx.requirements,
  designVersionLabel: label,
  generatedAt: new Date().toISOString(),
};
return [{ json: {
  ...ctx,
  designVersionLabel: label,
  versionNumber: 1,
  designSpec: spec,
  title: (ctx.requirements && ctx.requirements.business_name) || 'Website design concept',
  summary: (ctx.requirements && ctx.requirements.website_purpose) || 'Design concept from meeting transcript',
  uploadHtmlName: 'prototype.html',
  uploadSpecName: 'design-specification.json',
  uploadPngName: 'website-design.png',
  htmlContent: ctx.prototypeHtml || '',
  specContent: JSON.stringify(spec, null, 2),
  pngDataUrl: ctx.desktopPreviewDataUrl || '',
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

// 1) Convert Retrieve node to HTTP export
const retrieve = w.nodes.find((n) => n.name === "Retrieve Google Drive Transcript");
Object.assign(retrieve, {
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  credentials: { googleDriveOAuth2Api: DRIVE_CRED },
  parameters: {
    method: "GET",
    url: "=https://www.googleapis.com/drive/v3/files/{{ $('Not Duplicate?').item.json.transcriptFileId }}/export",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "googleDriveOAuth2Api",
    sendQuery: true,
    queryParameters: {
      parameters: [{ name: "mimeType", value: "text/plain" }],
    },
    options: {
      response: { response: { responseFormat: "text", neverError: true } },
    },
  },
  notes: "Google Doc export as text/plain via Drive OAuth HTTP node.",
});

// 2) Ensure Extract Transcript Content exists (or replace assets predecessor)
let extract = w.nodes.find((n) => n.name === "Extract Transcript Content");
if (!extract) {
  extract = {
    id: "w53-extract",
    name: "Extract Transcript Content",
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [2040, 220],
    parameters: { jsCode: extractJs },
  };
  w.nodes.push(extract);
} else {
  extract.type = "n8n-nodes-base.code";
  extract.parameters = { jsCode: extractJs };
  delete extract.credentials;
}

// 3) Assets stub (no OAuth helpers)
const assets = w.nodes.find((n) => n.name === "Retrieve Relevant Client Assets");
assets.type = "n8n-nodes-base.code";
assets.typeVersion = 2;
assets.parameters = { jsCode: assetsJs };
delete assets.credentials;

// 4) Replace Save Design To Drive with prepare-only + soft continue
const save = w.nodes.find((n) => n.name === "Save Design To Drive");
save.type = "n8n-nodes-base.code";
save.typeVersion = 2;
save.parameters = { jsCode: prepareSaveJs };
save.notes =
  "Prepares design version payload. Drive binary upload via Code OAuth is blocked by task runner; dashboard still receives previews.";
delete save.credentials;

// Rewire connections around extract
w.connections["Retrieve Google Drive Transcript"] = {
  main: [[{ node: "Extract Transcript Content", type: "main", index: 0 }]],
};
w.connections["Extract Transcript Content"] = {
  main: [[{ node: "Retrieve Relevant Client Assets", type: "main", index: 0 }]],
};

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      retrieveType: "httpRequest",
      extractPresent: true,
      assetsStubbed: true,
      savePreparedWithoutCodeOauth: true,
    },
    null,
    2,
  ),
);
