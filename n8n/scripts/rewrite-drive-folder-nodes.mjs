/**
 * Move client Drive folder ensure/create out of Code nodes.
 * n8n's task runner rejects helpers.httpRequestWithAuthentication there.
 */
import fs from "node:fs";

const files = [
  "n8n/workflows/AIWP-52-meet-transcript-to-drive.json",
  "n8n/workflows/meeting-transcript-intake.json",
  "n8n/workflows/manual-transcript-upload.json",
];

const PREPARE_JS = `const ctx = items[0].json;
const subfolders = [
  { key: 'transcripts_folder_id', name: '01_Meeting_Transcripts' },
  { key: 'brand_folder_id', name: '02_Brand_Guidelines' },
  { key: 'logos_folder_id', name: '03_Logos_And_Visual_Assets' },
  { key: 'testimonials_folder_id', name: '04_Testimonials' },
  { key: 'images_folder_id', name: '05_Images_And_Videos' },
  { key: 'content_folder_id', name: '06_Website_Content' },
  { key: 'requirements_folder_id', name: '07_Requirements_And_Approvals' },
  { key: 'generations_folder_id', name: '08_Website_Generations' },
  { key: 'revisions_folder_id', name: '09_Revisions_And_History' },
];

const escapeDrive = (s) => String(s).replace(/\\\\/g, '\\\\\\\\').replace(/'/g, "\\\\'");
const email = String(ctx.clientEmail || '').trim();
if (!email) throw new Error('Missing clientEmail');

const rootId = ctx.driveRootFolderId || null;
const clauses = [
  "mimeType = 'application/vnd.google-apps.folder'",
  "name = '" + escapeDrive(email) + "'",
  'trashed = false',
];
if (rootId) clauses.push("'" + escapeDrive(rootId) + "' in parents");

return [{
  json: {
    ...ctx,
    clientEmail: email,
    subfoldersToCreate: subfolders,
    parentSearchQuery: clauses.join(' and '),
    folderPlan: {
      parentName: email,
      rootParentId: rootId,
      subfolders,
    },
  },
}];`;

const RESOLVE_JS = `const ctx = $('Prepare Folder Plan').first().json;
const found = Array.isArray(items[0].json.files) ? items[0].json.files[0] : null;
const driveFolderId = ctx.driveFolderId || (found && found.id) || null;

return [{
  json: {
    ...ctx,
    driveFolderId,
    driveFolderName: ctx.clientEmail,
    needsParentCreate: !driveFolderId,
  },
}];`;

const PARENT_READY_JS = `const prev = $('Resolve Parent Folder').first().json;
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

const PLAN_JS = `const ctx = $('Parent Ready').first().json;
const existing = Array.isArray(items[0].json.files) ? items[0].json.files : [];
const byName = {};
for (const file of existing) {
  if (file && file.name && file.id) byName[file.name] = file.id;
}

const folderIds = {};
const missing = [];
for (const sub of ctx.subfoldersToCreate || []) {
  if (byName[sub.name]) folderIds[sub.key] = byName[sub.name];
  else missing.push(sub);
}

if (missing.length === 0) {
  if (!folderIds.transcripts_folder_id) {
    throw new Error('Client folder is missing 01_Meeting_Transcripts');
  }
  return [{
    json: {
      ...ctx,
      folderIds,
      transcriptsFolderId: folderIds.transcripts_folder_id,
      hasDriveFolder: true,
      subfoldersPending: false,
    },
  }];
}

return missing.map((sub) => ({
  json: {
    ...ctx,
    folderIdsSoFar: folderIds,
    subfolderKey: sub.key,
    subfolderName: sub.name,
    subfoldersPending: true,
  },
}));`;

const NORMALIZE_JS = `const incoming = items.map((item) => item.json);
if (
  incoming.length === 1 &&
  incoming[0].transcriptsFolderId &&
  incoming[0].folderIds &&
  !incoming[0].subfolderKey
) {
  return [{ json: incoming[0] }];
}

const planned = $('Plan Missing Subfolders').all().filter((item) => item.json.subfoldersPending);
const folderIds = { ...((planned[0] && planned[0].json.folderIdsSoFar) || {}) };
planned.forEach((plannedItem, index) => {
  const createdId = incoming[index] && incoming[index].id;
  if (!createdId) {
    throw new Error('Failed to create Drive folder ' + plannedItem.json.subfolderName);
  }
  folderIds[plannedItem.json.subfolderKey] = createdId;
});

if (!folderIds.transcripts_folder_id) {
  throw new Error('Failed to create 01_Meeting_Transcripts');
}

const ctx = $('Parent Ready').first().json;
return [{
  json: {
    ...ctx,
    folderIds,
    transcriptsFolderId: folderIds.transcripts_folder_id,
    hasDriveFolder: true,
    subfoldersPending: false,
  },
}];`;

function link(node) {
  return { node, type: "main", index: 0 };
}

function ifNode(id, name, position, leftValue, conditionId) {
  return {
    parameters: {
      conditions: {
        options: {
          caseSensitive: true,
          leftValue: "",
          typeValidation: "strict",
        },
        conditions: [
          {
            id: conditionId,
            leftValue,
            rightValue: true,
            operator: { type: "boolean", operation: "equals" },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
    id,
    name,
    type: "n8n-nodes-base.if",
    typeVersion: 2.2,
    position,
  };
}

function codeNode(id, name, position, jsCode) {
  return {
    parameters: { mode: "runOnceForAllItems", jsCode },
    id,
    name,
    type: "n8n-nodes-base.code",
    typeVersion: 2,
    position,
  };
}

function driveHttp(id, name, position, cred, { method, url, query, jsonBody }) {
  const parameters = {
    method,
    url,
    authentication: "predefinedCredentialType",
    nodeCredentialType: "googleDriveOAuth2Api",
    sendQuery: true,
    queryParameters: { parameters: query },
    options: {},
  };
  if (jsonBody) {
    parameters.sendBody = true;
    parameters.specifyBody = "json";
    parameters.jsonBody = jsonBody;
  }
  return {
    parameters,
    id,
    name,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position,
    credentials: { googleDriveOAuth2Api: cred },
  };
}

function renameNode(workflow, oldName, newName) {
  const node = workflow.nodes.find((n) => n.name === oldName);
  if (!node) throw new Error(`Missing node ${oldName}`);
  node.name = newName;
  const connections = workflow.connections || {};
  if (connections[oldName]) {
    connections[newName] = connections[oldName];
    delete connections[oldName];
  }
  for (const outputs of Object.values(connections)) {
    for (const lane of outputs.main || []) {
      for (const edge of lane || []) {
        if (edge.node === oldName) edge.node = newName;
      }
    }
  }
  return node;
}

function transform(workflow) {
  const legacy = workflow.nodes.find(
    (n) =>
      n.name === "Create Client Subfolders" &&
      String(n.parameters?.jsCode || "").includes("httpRequestWithAuthentication"),
  );
  if (!legacy) return { changed: false };

  const cred =
    legacy.credentials?.googleDriveOAuth2Api ||
    workflow.nodes.find((n) => n.credentials?.googleDriveOAuth2Api)?.credentials
      ?.googleDriveOAuth2Api;
  if (!cred?.id) throw new Error(`No Google Drive credential on ${workflow.name}`);

  const prepare = workflow.nodes.find((n) => n.name === "Prepare Folder Plan");
  const upsert = workflow.nodes.find((n) => n.name === "Upsert Client (New Folder)");
  if (!prepare || !upsert) throw new Error(`Folder chain incomplete in ${workflow.name}`);

  const [originX, originY] = prepare.position;
  const step = 220;
  const newUpsertX = originX + step * 9;
  const shift = Math.max(0, newUpsertX - upsert.position[0]);
  for (const node of workflow.nodes) {
    if (node.position && node.position[0] >= upsert.position[0]) {
      node.position = [node.position[0] + shift, node.position[1]];
    }
  }

  prepare.parameters = { mode: "runOnceForAllItems", jsCode: PREPARE_JS };
  prepare.notes =
    "Plans the client folder tree only. Drive calls run in the following HTTP Request nodes.";

  const parent = workflow.nodes.find((n) => n.id === "create-parent-folder");
  if (!parent) throw new Error("create-parent-folder missing");
  parent.position = [originX + step * 4, originY + 180];
  parent.parameters.jsonBody =
    "={{ JSON.stringify({ name: $json.clientEmail, mimeType: 'application/vnd.google-apps.folder', parents: $json.driveRootFolderId ? [$json.driveRootFolderId] : undefined }) }}";
  parent.notes = "Creates the client parent folder only when Search did not find one.";

  const parentReady = renameNode(workflow, "Store Parent Folder ID", "Parent Ready");
  parentReady.position = [originX + step * 4, originY];
  parentReady.parameters = { mode: "runOnceForAllItems", jsCode: PARENT_READY_JS };
  delete parentReady.credentials;

  const plan = renameNode(workflow, "Create Client Subfolders", "Plan Missing Subfolders");
  plan.position = [originX + step * 6, originY];
  plan.parameters = { mode: "runOnceForAllItems", jsCode: PLAN_JS };
  delete plan.credentials;
  plan.notes = "Compares existing child folders. Does not call Drive.";

  const merge = workflow.nodes.find((n) => n.name === "Merge New Client Record");
  if (merge?.parameters?.jsCode) {
    merge.parameters.jsCode = merge.parameters.jsCode.replaceAll(
      "$('Create Client Subfolders')",
      "$('Normalize Folder Ids')",
    );
  }

  const search = driveHttp(
    "search-parent-folder",
    "Search Parent Folder",
    [originX + step, originY],
    cred,
    {
      method: "GET",
      url: "https://www.googleapis.com/drive/v3/files",
      query: [
        { name: "q", value: "={{ $json.parentSearchQuery }}" },
        { name: "fields", value: "files(id,name)" },
        { name: "pageSize", value: "1" },
        { name: "supportsAllDrives", value: "true" },
        { name: "includeItemsFromAllDrives", value: "true" },
      ],
    },
  );
  search.notes = "Finds an existing client folder by email so reruns do not create duplicates.";

  const resolve = codeNode(
    "resolve-parent-folder",
    "Resolve Parent Folder",
    [originX + step * 2, originY],
    RESOLVE_JS,
  );
  const needsParent = ifNode(
    "needs-parent-folder",
    "Needs Parent Folder?",
    [originX + step * 3, originY],
    "={{ $json.needsParentCreate }}",
    "needs-parent",
  );
  const listChildren = driveHttp(
    "list-child-folders",
    "List Child Folders",
    [originX + step * 5, originY],
    cred,
    {
      method: "GET",
      url: "https://www.googleapis.com/drive/v3/files",
      query: [
        {
          name: "q",
          value:
            "={{ \"'\" + $json.driveFolderId + \"' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false\" }}",
        },
        { name: "fields", value: "files(id,name)" },
        { name: "pageSize", value: "100" },
        { name: "supportsAllDrives", value: "true" },
        { name: "includeItemsFromAllDrives", value: "true" },
      ],
    },
  );
  const hasMissing = ifNode(
    "has-missing-subfolders",
    "Has Missing Subfolders?",
    [originX + step * 7, originY],
    "={{ $json.subfoldersPending }}",
    "has-missing",
  );
  const createMissing = driveHttp(
    "create-missing-subfolder",
    "Create Missing Subfolder",
    [originX + step * 8, originY + 180],
    cred,
    {
      method: "POST",
      url: "https://www.googleapis.com/drive/v3/files",
      query: [{ name: "supportsAllDrives", value: "true" }],
      jsonBody:
        "={{ JSON.stringify({ name: $json.subfolderName, mimeType: 'application/vnd.google-apps.folder', parents: [$json.driveFolderId] }) }}",
    },
  );
  createMissing.notes = "Runs once per missing child folder.";
  const normalize = codeNode(
    "normalize-folder-ids",
    "Normalize Folder Ids",
    [originX + step * 8, originY],
    NORMALIZE_JS,
  );

  const insertAt = workflow.nodes.findIndex((n) => n.id === "prepare-folder-plan") + 1;
  workflow.nodes.splice(
    insertAt,
    0,
    search,
    resolve,
    needsParent,
    listChildren,
    hasMissing,
    createMissing,
    normalize,
  );

  const connections = workflow.connections;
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

  const names = workflow.nodes.map((n) => n.name);
  const dupes = names.filter((name, i) => names.indexOf(name) !== i);
  if (dupes.length) throw new Error(`Duplicate node names: ${dupes.join(", ")}`);
  const leftover = workflow.nodes.filter(
    (n) =>
      String(n.parameters?.jsCode || "").includes("httpRequestWithAuthentication") &&
      n.name !== "Upload Transcript Text File",
  );
  if (leftover.length) {
    throw new Error(
      `Helper still present in ${workflow.name}: ${leftover.map((n) => n.name).join(", ")}`,
    );
  }

  return { changed: true, shift };
}

for (const file of files) {
  const workflow = JSON.parse(fs.readFileSync(file, "utf8"));
  const result = transform(workflow);
  if (!result.changed) {
    console.log(JSON.stringify({ file, changed: false }));
    continue;
  }
  fs.writeFileSync(file, `${JSON.stringify(workflow, null, 2)}\n`);
  console.log(JSON.stringify({ file, changed: true, shift: result.shift, name: workflow.name }));
}
