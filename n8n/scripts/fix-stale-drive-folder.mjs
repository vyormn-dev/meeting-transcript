/**
 * A stored drive_folder_id that Drive cannot open makes files.create 404.
 * Verify that id before creating child folders, and create a new parent when it is gone.
 */
import fs from "node:fs";

const FILES = [
  "n8n/workflows/AIWP-52-meet-transcript-to-drive.json",
  "n8n/workflows/meeting-transcript-intake.json",
  "n8n/workflows/manual-transcript-upload.json",
];

const CONFIRM_JS = `const prev = $('Resolve Parent Folder').first().json;
const incoming = items[0].json || {};
let driveFolderId = prev.driveFolderId || null;

if (driveFolderId) {
  let body = incoming.body !== undefined ? incoming.body : incoming;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const status = Number(incoming.statusCode || body.error?.code || 0);
  const trashed = body.trashed === true;
  const ok = !body.error && !trashed && body.id && (incoming.statusCode ? status === 200 : true);
  if (!ok) driveFolderId = null;
}

return [{
  json: {
    ...prev,
    driveFolderId,
    driveFolderName: prev.clientEmail,
    needsParentCreate: !driveFolderId,
  },
}];`;

const PARENT_READY_JS = `const prev = $('Confirm Parent Folder').first().json;
const driveFolderId = prev.needsParentCreate ? (items[0].json.id || null) : prev.driveFolderId;
if (!driveFolderId) {
  throw new Error('Failed to create parent Drive folder for client ' + prev.clientEmail);
}

return [{
  json: {
    ...prev,
    driveFolderId,
    driveFolderName: (prev.needsParentCreate && items[0].json.name) || prev.clientEmail,
    needsParentCreate: false,
    subfoldersToCreate: prev.subfoldersToCreate || (prev.folderPlan && prev.folderPlan.subfolders) || [],
  },
}];`;

function link(node) {
  return { node, type: "main", index: 0 };
}

export function patchWorkflow(workflow) {
  if (workflow.nodes.some((node) => node.name === "Confirm Parent Folder")) {
    return { changed: false };
  }
  const resolve = workflow.nodes.find((node) => node.name === "Resolve Parent Folder");
  const needs = workflow.nodes.find((node) => node.name === "Needs Parent Folder?");
  const parentReady = workflow.nodes.find((node) => node.name === "Parent Ready");
  const cred = workflow.nodes.find((node) => node.credentials?.googleDriveOAuth2Api)
    ?.credentials.googleDriveOAuth2Api;
  if (!resolve || !needs || !parentReady || !cred?.id) {
    throw new Error(`Folder chain incomplete in ${workflow.name}`);
  }

  const [originX, originY] = resolve.position;
  const shift = 440;
  for (const node of workflow.nodes) {
    if (node.position && node.position[0] >= needs.position[0]) {
      node.position = [node.position[0] + shift, node.position[1]];
    }
  }

  const hasStored = {
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict" },
        conditions: [
          {
            id: "has-stored-folder",
            leftValue: "={{ Boolean($json.driveFolderId) }}",
            rightValue: true,
            operator: { type: "boolean", operation: "equals" },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
    id: "has-stored-folder-id",
    name: "Has Stored Folder Id?",
    type: "n8n-nodes-base.if",
    typeVersion: 2.2,
    position: [originX + 220, originY],
  };

  const check = {
    parameters: {
      method: "GET",
      url: "={{ 'https://www.googleapis.com/drive/v3/files/' + $json.driveFolderId }}",
      authentication: "predefinedCredentialType",
      nodeCredentialType: "googleDriveOAuth2Api",
      sendQuery: true,
      queryParameters: {
        parameters: [
          { name: "supportsAllDrives", value: "true" },
          { name: "fields", value: "id,name,mimeType,trashed" },
        ],
      },
      options: {
        response: { response: { fullResponse: true, neverError: true } },
      },
    },
    id: "check-stored-folder",
    name: "Check Stored Folder",
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position: [originX + 440, originY + 180],
    credentials: { googleDriveOAuth2Api: { id: cred.id, name: cred.name } },
    notes: "Confirms the Supabase drive_folder_id still exists before creating children inside it.",
  };

  const confirm = {
    parameters: { mode: "runOnceForAllItems", jsCode: CONFIRM_JS },
    id: "confirm-parent-folder",
    name: "Confirm Parent Folder",
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position: [originX + 440, originY],
  };

  const insertAt = workflow.nodes.findIndex((node) => node.id === resolve.id) + 1;
  workflow.nodes.splice(insertAt, 0, hasStored, check, confirm);

  parentReady.parameters.jsCode = PARENT_READY_JS;

  const connections = workflow.connections;
  connections["Resolve Parent Folder"] = { main: [[link("Has Stored Folder Id?")]] };
  connections["Has Stored Folder Id?"] = {
    main: [[link("Check Stored Folder")], [link("Confirm Parent Folder")]],
  };
  connections["Check Stored Folder"] = { main: [[link("Confirm Parent Folder")]] };
  return { changed: true };
}

const localResults = [];
for (const file of FILES) {
  const workflow = JSON.parse(fs.readFileSync(file, "utf8"));
  const result = patchWorkflow(workflow);
  if (result.changed) fs.writeFileSync(file, `${JSON.stringify(workflow, null, 2)}\n`);
  localResults.push({ file, ...result });
}

const BASE = "https://n8n.bestechvision.com";
const WORKFLOW_ID = "SqWrfp1Sn3FpdW0X";
const envText = fs.readFileSync("D:/Projects/AIwebsite/.env.local", "utf8");
const apiKey = envText
  .split(/\r?\n/)
  .find((line) => line.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();
if (!apiKey) throw new Error("N8N_API_KEY missing");

async function api(method, pathname, body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: { "content-type": "application/json", "X-N8N-API-KEY": apiKey },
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

const live = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);
const liveResult = patchWorkflow(live);
if (liveResult.changed) {
  await api("PUT", `/api/v1/workflows/${WORKFLOW_ID}`, {
    name: live.name,
    nodes: live.nodes,
    connections: live.connections,
    settings: { executionOrder: "v1" },
  });
  await api("POST", `/api/v1/workflows/${WORKFLOW_ID}/activate`);
}

const check = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);
console.log(
  JSON.stringify(
    {
      localResults,
      live: {
        changed: liveResult.changed,
        active: check.active,
        updatedAt: check.updatedAt,
        checkToConfirm: check.connections?.["Check Stored Folder"]?.main?.[0]?.[0]?.node || null,
        resolveTo: check.connections?.["Resolve Parent Folder"]?.main?.[0]?.[0]?.node || null,
        parentReadyUsesConfirm: String(
          check.nodes.find((node) => node.name === "Parent Ready")?.parameters?.jsCode || "",
        ).includes("Confirm Parent Folder"),
      },
    },
    null,
    2,
  ),
);
