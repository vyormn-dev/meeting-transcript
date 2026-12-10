/**
 * Replace live "Ensure Client Drive Folder" Code node.
 * helpers.httpRequestWithAuthentication is blocked in the Code node task runner.
 * Drive calls move to HTTP Request nodes that use the existing Google Drive credential.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const WORKFLOW_ID = "SqWrfp1Sn3FpdW0X";

function loadApiKey() {
  if (process.env.N8N_API_KEY) return process.env.N8N_API_KEY.trim();
  const text = fs.readFileSync("D:/Projects/AIwebsite/.env.local", "utf8");
  const line = text.split(/\r?\n/).find((l) => l.startsWith("N8N_API_KEY="));
  if (!line) throw new Error("N8N_API_KEY missing");
  return line.slice("N8N_API_KEY=".length).trim();
}

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": loadApiKey(),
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

function link(node) {
  return { node, type: "main", index: 0 };
}

const local = JSON.parse(
  fs.readFileSync("n8n/workflows/AIWP-52-meet-transcript-to-drive.json", "utf8"),
);
const localByName = Object.fromEntries(local.nodes.map((node) => [node.name, node]));
const localPrepare = localByName["Prepare Folder Plan"];
const cloneNames = [
  "Search Parent Folder",
  "Resolve Parent Folder",
  "Needs Parent Folder?",
  "Create Parent Client Folder",
  "Parent Ready",
  "List Child Folders",
  "Plan Missing Subfolders",
  "Has Missing Subfolders?",
  "Create Missing Subfolder",
  "Normalize Folder Ids",
];

const live = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);
const ensure = live.nodes.find((node) => node.name === "Ensure Client Drive Folder");
if (!ensure) throw new Error("Ensure Client Drive Folder is not on the live workflow");

const driveCred = ensure.credentials?.googleDriveOAuth2Api;
if (!driveCred?.id) throw new Error("Ensure node has no Google Drive credential");

const orphanNames = [
  "Create Parent Client Folder",
  "Store Parent Folder ID",
  "Create Client Subfolders",
  "Expand Subfolders",
  "Collect Subfolder IDs",
];
const parentIn = Object.values(live.connections || {}).some((outputs) =>
  (outputs.main || []).some((lane) =>
    (lane || []).some((edge) => edge.node === "Create Parent Client Folder"),
  ),
);
if (parentIn) {
  throw new Error("Create Parent Client Folder is reachable; refusing to remove it");
}
const removed = [];
const drop = new Set(orphanNames.filter((name) => live.nodes.some((node) => node.name === name)));
live.nodes = live.nodes.filter((node) => {
  if (!drop.has(node.name)) return true;
  removed.push(node.name);
  return false;
});
for (const name of drop) delete live.connections[name];
for (const outputs of Object.values(live.connections || {})) {
  outputs.main = (outputs.main || []).map((lane) =>
    (lane || []).filter((edge) => !drop.has(edge.node)),
  );
}

for (const name of cloneNames) {
  if (live.nodes.some((node) => node.name === name)) {
    throw new Error(`Live workflow already has ${name}`);
  }
}

const [originX, originY] = ensure.position;
const [localX, localY] = localPrepare.position;
const upsert = live.nodes.find((node) => node.name === "Upsert Client (New Folder)");
if (!upsert) throw new Error("Upsert Client (New Folder) missing");
const localUpsert = localByName["Upsert Client (New Folder)"];
const shift = Math.max(0, originX + (localUpsert.position[0] - localX) - upsert.position[0]);
for (const node of live.nodes) {
  if (node.id !== ensure.id && node.position && node.position[0] >= upsert.position[0]) {
    node.position = [node.position[0] + shift, node.position[1]];
  }
}

ensure.name = "Prepare Folder Plan";
ensure.parameters = {
  mode: "runOnceForAllItems",
  jsCode: localPrepare.parameters.jsCode,
};
ensure.notes = localPrepare.notes;
delete ensure.credentials;

const cloned = cloneNames.map((name) => {
  const source = localByName[name];
  const node = {
    parameters: structuredClone(source.parameters),
    id: source.id,
    name: source.name,
    type: source.type,
    typeVersion: source.typeVersion,
    position: [originX + (source.position[0] - localX), originY + (source.position[1] - localY)],
  };
  if (source.notes) node.notes = source.notes;
  if (source.credentials?.googleDriveOAuth2Api) {
    node.credentials = { googleDriveOAuth2Api: { id: driveCred.id, name: driveCred.name } };
  }
  return node;
});

const insertAt = live.nodes.findIndex((node) => node.id === ensure.id) + 1;
live.nodes.splice(insertAt, 0, ...cloned);

for (const node of live.nodes) {
  if (typeof node.parameters?.jsCode === "string") {
    node.parameters.jsCode = node.parameters.jsCode
      .replaceAll("$('Ensure Client Drive Folder')", "$('Normalize Folder Ids')")
      .replaceAll("$('Create Client Subfolders')", "$('Normalize Folder Ids')")
      .replaceAll("$('Store Parent Folder ID')", "$('Parent Ready')");
  }
}

const connections = live.connections || {};
delete connections["Ensure Client Drive Folder"];
connections["Prepare Folder Plan"] = { main: [[link("Search Parent Folder")]] };
connections["Search Parent Folder"] = { main: [[link("Resolve Parent Folder")]] };
connections["Resolve Parent Folder"] = { main: [[link("Needs Parent Folder?")]] };
connections["Needs Parent Folder?"] = {
  main: [[link("Create Parent Client Folder")], [link("Parent Ready")]],
};
connections["Create Parent Client Folder"] = { main: [[link("Parent Ready")]] };
connections["Parent Ready"] = { main: [[link("List Child Folders")]] };
connections["List Child Folders"] = { main: [[link("Plan Missing Subfolders")]] };
connections["Plan Missing Subfolders"] = { main: [[link("Has Missing Subfolders?")]] };
connections["Has Missing Subfolders?"] = {
  main: [[link("Create Missing Subfolder")], [link("Normalize Folder Ids")]],
};
connections["Create Missing Subfolder"] = { main: [[link("Normalize Folder Ids")]] };
connections["Normalize Folder Ids"] = { main: [[link("Upsert Client (New Folder)")]] };
live.connections = connections;

for (const outputs of Object.values(connections)) {
  for (const lane of outputs.main || []) {
    for (const edge of lane || []) {
      if (edge.node === "Ensure Client Drive Folder") edge.node = "Prepare Folder Plan";
    }
  }
}

const names = live.nodes.map((node) => node.name);
const dupes = names.filter((name, index) => names.indexOf(name) !== index);
if (dupes.length) throw new Error(`Duplicate names: ${dupes.join(", ")}`);
const helpers = live.nodes
  .filter((node) => String(node.parameters?.jsCode || "").includes("httpRequestWithAuthentication"))
  .map((node) => node.name);
if (helpers.length) throw new Error(`Helper still present: ${helpers.join(", ")}`);

const updated = await api("PUT", `/api/v1/workflows/${WORKFLOW_ID}`, {
  name: live.name,
  nodes: live.nodes,
  connections: live.connections,
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${WORKFLOW_ID}/activate`);

const check = await api("GET", `/api/v1/workflows/${WORKFLOW_ID}`);
const checkHelpers = (check.nodes || [])
  .filter((node) => String(node.parameters?.jsCode || "").includes("httpRequestWithAuthentication"))
  .map((node) => node.name);

console.log(
  JSON.stringify(
    {
      ok: true,
      id: WORKFLOW_ID,
      active: check.active,
      removed,
      shift,
      putName: updated.name,
      hasEnsure: (check.nodes || []).some((node) => node.name === "Ensure Client Drive Folder"),
      intoUpsert: check.connections?.["Normalize Folder Ids"]?.main?.[0]?.[0]?.node || null,
      fromHasFolder: check.connections?.["Has Drive Folder?"]?.main?.map((lane) =>
        (lane || []).map((edge) => edge.node),
      ),
      helpers: checkHelpers,
    },
    null,
    2,
  ),
);
