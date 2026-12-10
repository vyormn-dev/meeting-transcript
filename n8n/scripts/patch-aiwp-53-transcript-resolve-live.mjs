/**
 * AIWP 53 — fix transcript retrieval when drive_file_id 404s.
 *
 * Root cause: export neverError=true + Extract treated Drive error JSON as
 * transcript text. Also missing supportsAllDrives / folder fallback.
 *
 * Adds:
 * 1) Supabase file-row lookup (source_document_id, drive_folder_id)
 * 2) Drive folder listing + candidate resolve
 * 3) Export with supportsAllDrives=true
 * 4) Extract that throws on Google API error payloads
 *
 * Run: node n8n/scripts/patch-aiwp-53-transcript-resolve-live.mjs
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
if (!key) throw new Error("N8N_API_KEY missing");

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

const mergeFileMetaJs = `const ctx = $('Not Duplicate?').first().json;
const rows = $input.first().json;
const list = Array.isArray(rows) ? rows : (rows && rows.id ? [rows] : []);
const row = list.find((r) => r && !r.code && !r.message) || null;
const folder = row?.drive_folder_id || ctx.transcriptsFolderId || ctx.drive_folder_id || null;
if (!folder) {
  throw new Error('transcripts folder id missing for transcript ' + ctx.transcriptFileId + ' (files lookup returned no drive_folder_id)');
}
return [{ json: {
  ...ctx,
  sourceDocumentId: row?.source_document_id || ctx.sourceDocumentId || null,
  transcriptsFolderId: folder,
  resolvedFileName: row?.file_name || ctx.transcriptFileName || null,
  supabaseFileMimeType: row?.mime_type || null,
}}];`;

const resolveCandidatesJs = `const ctx = $('Merge Transcript File Meta').first().json;
const listed = $('List Transcript Folder Files').first().json;
const searched = $input.first().json;
if (listed && listed.error) {
  // Folder list can fail if folder id is stale; continue with name search.
}
if (searched && searched.error && !(Array.isArray(listed?.files) && listed.files.length)) {
  throw new Error('Drive transcript search failed: ' + (searched.error.message || JSON.stringify(searched.error)));
}
const folderFiles = Array.isArray(listed?.files) ? listed.files : [];
const searchFiles = Array.isArray(searched?.files) ? searched.files : [];
const byId = new Map();
for (const f of [...folderFiles, ...searchFiles]) {
  if (f && f.id) byId.set(f.id, f);
}
const files = [...byId.values()];
const wantedIds = [ctx.transcriptFileId, ctx.sourceDocumentId].filter(Boolean);
const wantedName = String(ctx.transcriptFileName || ctx.resolvedFileName || '').trim().toLowerCase();

function score(file) {
  let s = 0;
  const id = String(file.id || '');
  const name = String(file.name || '').toLowerCase();
  const mime = String(file.mimeType || '');
  if (wantedIds.includes(id)) s += 100;
  if (wantedName && (name === wantedName || name === wantedName + '.txt' || name === wantedName + '.gdoc')) s += 50;
  if (wantedName && name.includes(wantedName)) s += 20;
  if (mime === 'application/vnd.google-apps.document' || mime === 'text/plain') s += 10;
  if (/meeting|transcript/i.test(name)) s += 5;
  return s;
}

const ranked = [...files].sort((a, b) => {
  const ds = score(b) - score(a);
  if (ds) return ds;
  return String(b.modifiedTime || '').localeCompare(String(a.modifiedTime || ''));
});

const chosen = ranked.find((f) => {
  const mime = String(f.mimeType || '');
  if (mime === 'application/vnd.google-apps.folder') return false;
  return score(f) >= 20;
}) || null;
if (!chosen?.id) {
  throw new Error(
    'No transcript files found in Drive for ' +
      (ctx.transcriptFileName || ctx.transcriptFileId) +
      ' (folder ' +
      (ctx.transcriptsFolderId || 'missing') +
      '). Stored Drive ids appear deleted; re-run AIWP 52 to recreate the transcript Doc.'
  );
}

return [{ json: {
  ...ctx,
  transcriptFileId: chosen.id,
  transcriptFileName: chosen.name || ctx.transcriptFileName,
  transcriptMimeType: chosen.mimeType || ctx.supabaseFileMimeType || 'application/vnd.google-apps.document',
  transcriptResolveSource: wantedIds.includes(chosen.id)
    ? 'exact'
    : (folderFiles.some((f) => f.id === chosen.id) ? 'folder_fallback' : 'name_search_fallback'),
  transcriptCandidates: ranked.slice(0, 8).map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, score: score(f) })),
}}];`;

const extractJs = `const ctx = $('Resolve Transcript File').first().json;
const exportBody = $input.first().json;
let text = '';
if (typeof exportBody === 'string') text = exportBody;
else if (exportBody?.data !== undefined) text = String(exportBody.data);
else if (exportBody?.body !== undefined) text = String(exportBody.body);
else text = JSON.stringify(exportBody);
text = String(text || '').trim();

function isDriveErrorPayload(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  if (raw.startsWith('{') && /"error"\\s*:/.test(raw)) return true;
  try {
    const parsed = JSON.parse(raw);
    return Boolean(parsed && parsed.error);
  } catch {
    return false;
  }
}

if (!text) {
  throw new Error('Empty transcript content for file ' + ctx.transcriptFileId);
}
if (isDriveErrorPayload(text)) {
  let message = 'Google Drive transcript export failed for file ' + ctx.transcriptFileId;
  try {
    const parsed = JSON.parse(text);
    message += ': ' + (parsed?.error?.message || text.slice(0, 180));
  } catch {
    message += ': ' + text.slice(0, 180);
  }
  throw new Error(message);
}
if (text.length < 80) {
  throw new Error('Transcript too short (' + text.length + ' chars) for file ' + ctx.transcriptFileId);
}

return [{ json: {
  ...ctx,
  transcriptText: text.slice(0, 120000),
  transcriptMimeType: ctx.transcriptMimeType || 'application/vnd.google-apps.document',
  transcriptCharCount: text.length,
}}];`;

const mtEnv = (() => {
  const out = {};
  try {
    for (const line of fs.readFileSync("D:/Projects/meeting transcript/.env", "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return out;
})();
const filesSupabaseUrl = String(mtEnv.SUPABASE_URL || "").replace(/\/$/, "");
const filesSupabaseKey = String(mtEnv.SUPABASE_SERVICE_ROLE_KEY || "").trim();
if (!filesSupabaseUrl || !filesSupabaseKey) {
  throw new Error("meeting transcript .env missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
}

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const nodes = w.nodes;
const connections = w.connections || {};

const load = nodes.find((n) => n.name === "Load Runtime Config");
const assigns = load?.parameters?.assignments?.assignments;
if (!Array.isArray(assigns)) throw new Error("Load Runtime Config assignments missing");
function upsertAssign(name, value) {
  const i = assigns.findIndex((a) => a.name === name);
  const row = { id: name, name, value, type: "string" };
  if (i >= 0) assigns[i] = { ...assigns[i], ...row };
  else assigns.push(row);
}
upsertAssign("filesSupabaseUrl", filesSupabaseUrl);
upsertAssign("filesSupabaseKey", filesSupabaseKey);

function upsertNode(node) {
  const idx = nodes.findIndex((n) => n.name === node.name);
  if (idx >= 0) nodes[idx] = { ...nodes[idx], ...node, parameters: node.parameters, credentials: node.credentials };
  else nodes.push(node);
}

const notDup = nodes.find((n) => n.name === "Not Duplicate?");
const baseX = notDup?.position?.[0] ?? 1800;
const baseY = notDup?.position?.[1] ?? 220;

upsertNode({
  id: "w53-lookup-transcript-file",
  name: "Lookup Transcript File Row",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [baseX + 160, baseY],
  parameters: {
    method: "GET",
    url: "={{ String($('Load Runtime Config').item.json.filesSupabaseUrl || $('Load Runtime Config').item.json.supabaseUrl || '').replace(/\\/$/, '') + '/rest/v1/files' }}",
    sendQuery: true,
    queryParameters: {
      parameters: [
        {
          name: "drive_file_id",
          value: "=eq.{{ $json.transcriptFileId }}",
        },
        { name: "select", value: "*" },
        { name: "limit", value: "1" },
      ],
    },
    sendHeaders: true,
    headerParameters: {
      parameters: [
        {
          name: "apikey",
          value:
            "={{ $('Load Runtime Config').item.json.filesSupabaseKey || $('Load Runtime Config').item.json.supabaseKey }}",
        },
        {
          name: "Authorization",
          value:
            "=Bearer {{ $('Load Runtime Config').item.json.filesSupabaseKey || $('Load Runtime Config').item.json.supabaseKey }}",
        },
      ],
    },
    options: {
      response: { response: { neverError: true } },
    },
  },
});

upsertNode({
  id: "w53-merge-transcript-file-meta",
  name: "Merge Transcript File Meta",
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [baseX + 320, baseY],
  parameters: { jsCode: mergeFileMetaJs },
});

upsertNode({
  id: "w53-list-transcript-folder",
  name: "List Transcript Folder Files",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [baseX + 480, baseY],
  credentials: { googleDriveOAuth2Api: DRIVE_CRED },
  parameters: {
    method: "GET",
    url: "https://www.googleapis.com/drive/v3/files",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "googleDriveOAuth2Api",
    sendQuery: true,
    queryParameters: {
      parameters: [
        {
          name: "q",
          value:
            "={{ \"'\" + ($json.transcriptsFolderId || 'missing') + \"' in parents and trashed = false\" }}",
        },
        {
          name: "fields",
          value: "files(id,name,mimeType,modifiedTime)",
        },
        { name: "pageSize", value: "100" },
        { name: "supportsAllDrives", value: "true" },
        { name: "includeItemsFromAllDrives", value: "true" },
        { name: "corpora", value: "allDrives" },
      ],
    },
    options: {
      response: { response: { neverError: true } },
    },
  },
});

upsertNode({
  id: "w53-search-transcript-by-name",
  name: "Search Transcript By Name",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [baseX + 560, baseY + 160],
  credentials: { googleDriveOAuth2Api: DRIVE_CRED },
  parameters: {
    method: "GET",
    url: "https://www.googleapis.com/drive/v3/files",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "googleDriveOAuth2Api",
    sendQuery: true,
    queryParameters: {
      parameters: [
        {
          name: "q",
          value:
            "={{ \"name contains '\" + String($('Merge Transcript File Meta').item.json.transcriptFileName || $('Merge Transcript File Meta').item.json.resolvedFileName || '').replace(/'/g, \"\\\\'\") + \"' and trashed = false and mimeType != 'application/vnd.google-apps.folder'\" }}",
        },
        {
          name: "fields",
          value: "files(id,name,mimeType,modifiedTime,parents)",
        },
        { name: "pageSize", value: "25" },
        { name: "supportsAllDrives", value: "true" },
        { name: "includeItemsFromAllDrives", value: "true" },
        { name: "corpora", value: "allDrives" },
      ],
    },
    options: {
      response: { response: { neverError: true } },
    },
  },
});

upsertNode({
  id: "w53-resolve-transcript-file",
  name: "Resolve Transcript File",
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [baseX + 640, baseY],
  parameters: { jsCode: resolveCandidatesJs },
});

upsertNode({
  id: "w53-retrieve-transcript",
  name: "Retrieve Google Drive Transcript",
  type: "n8n-nodes-base.httpRequest",
  typeVersion: 4.2,
  position: [baseX + 800, baseY],
  credentials: { googleDriveOAuth2Api: DRIVE_CRED },
  parameters: {
    method: "GET",
    url: "=https://www.googleapis.com/drive/v3/files/{{ $json.transcriptFileId }}/export",
    authentication: "predefinedCredentialType",
    nodeCredentialType: "googleDriveOAuth2Api",
    sendQuery: true,
    queryParameters: {
      parameters: [
        { name: "mimeType", value: "text/plain" },
        { name: "supportsAllDrives", value: "true" },
      ],
    },
    options: {
      response: {
        response: {
          responseFormat: "text",
          neverError: true,
        },
      },
    },
  },
  notes: "Export resolved Google Doc as text/plain with supportsAllDrives.",
});

upsertNode({
  id: "w53-extract-transcript",
  name: "Extract Transcript Content",
  type: "n8n-nodes-base.code",
  typeVersion: 2,
  position: [baseX + 960, baseY],
  parameters: { jsCode: extractJs },
});

// Rewire: Not Duplicate? → Lookup → Merge → List → Resolve → Retrieve → Extract → Assets
connections["Not Duplicate?"] = {
  main: [
    [
      {
        node: "Lookup Transcript File Row",
        type: "main",
        index: 0,
      },
    ],
    [],
  ],
};
connections["Lookup Transcript File Row"] = {
  main: [[{ node: "Merge Transcript File Meta", type: "main", index: 0 }]],
};
connections["Merge Transcript File Meta"] = {
  main: [[{ node: "List Transcript Folder Files", type: "main", index: 0 }]],
};
connections["List Transcript Folder Files"] = {
  main: [[{ node: "Search Transcript By Name", type: "main", index: 0 }]],
};
connections["Search Transcript By Name"] = {
  main: [[{ node: "Resolve Transcript File", type: "main", index: 0 }]],
};
connections["Resolve Transcript File"] = {
  main: [[{ node: "Retrieve Google Drive Transcript", type: "main", index: 0 }]],
};
connections["Retrieve Google Drive Transcript"] = {
  main: [[{ node: "Extract Transcript Content", type: "main", index: 0 }]],
};
connections["Extract Transcript Content"] = {
  main: [[{ node: "Retrieve Relevant Client Assets", type: "main", index: 0 }]],
};

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes,
  connections,
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      patched: [
        "Lookup Transcript File Row",
        "Merge Transcript File Meta",
        "List Transcript Folder Files",
        "Search Transcript By Name",
        "Resolve Transcript File",
        "Retrieve Google Drive Transcript",
        "Extract Transcript Content",
      ],
      filesSupabaseHost: new URL(filesSupabaseUrl).host,
    },
    null,
    2,
  ),
);
