import { getAccessToken } from "./google-auth.mjs";

async function meetFetch(auth, urlPathAndQuery) {
  const token = await getAccessToken(auth);
  const res = await fetch(`https://meet.googleapis.com/v2/${urlPathAndQuery.replace(/^\//, "")}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { ok: res.ok, status: res.status, json };
}

export async function listRecentCalendarEvents(calendar, { hours = 6 } = {}) {
  const now = new Date();
  const timeMin = new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString();
  const timeMax = now.toISOString();
  const res = await calendar.events.list({
    calendarId: "primary",
    timeMin,
    timeMax,
    singleEvents: true,
    orderBy: "startTime",
    maxResults: 250,
  });
  return res.data.items || [];
}

export async function listConferenceRecords(auth, meetCode) {
  const filter = encodeURIComponent(`space.meeting_code="${meetCode}"`);
  const { ok, json } = await meetFetch(
    auth,
    `conferenceRecords?filter=${filter}&pageSize=10`,
  );
  if (!ok) return [];
  return json?.conferenceRecords || [];
}

export async function listTranscripts(auth, conferenceRecordName) {
  const name = String(conferenceRecordName || "").replace(/^\//, "");
  const { ok, json } = await meetFetch(auth, `${name}/transcripts`);
  if (!ok) return [];
  return json?.transcripts || [];
}

export async function driveSearch(drive, q, { pageSize = 10, fields = "files(id,name)" } = {}) {
  const res = await drive.files.list({
    q,
    pageSize,
    fields,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });
  return res.data.files || [];
}

export async function driveGet(drive, fileId, fields = "id,name,mimeType,trashed,webViewLink") {
  try {
    const res = await drive.files.get({
      fileId,
      fields,
      supportsAllDrives: true,
    });
    return { ok: true, file: res.data };
  } catch (e) {
    return { ok: false, error: e, file: null };
  }
}

export async function driveCreateFolder(drive, name, parentId) {
  const body = {
    name,
    mimeType: "application/vnd.google-apps.folder",
  };
  if (parentId) body.parents = [parentId];
  const res = await drive.files.create({
    requestBody: body,
    fields: "id,name",
    supportsAllDrives: true,
  });
  return res.data;
}

export async function driveListChildren(drive, parentId) {
  const q = `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  return driveSearch(drive, q, {
    pageSize: 100,
    fields: "files(id,name)",
  });
}

export async function driveCopy(drive, fileId, name, parentId) {
  const res = await drive.files.copy({
    fileId,
    requestBody: {
      name,
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id,name,mimeType,webViewLink",
    supportsAllDrives: true,
  });
  return res.data;
}

export async function driveExportText(drive, fileId) {
  const res = await drive.files.export(
    {
      fileId,
      mimeType: "text/plain",
    },
    { responseType: "text" },
  );
  return typeof res.data === "string" ? res.data : String(res.data || "");
}

/** Text/JSON upload via googleapis media upload. */
export async function driveUploadText(drive, { name, parents, mimeType, content }) {
  const res = await drive.files.create({
    requestBody: { name, parents },
    media: { mimeType, body: content },
    fields: "id,name,webViewLink",
    supportsAllDrives: true,
  });
  return res.data;
}

export async function driveUploadPng(drive, { name, parents, base64 }) {
  const binary = Buffer.from(base64, "base64");
  const boundary = `aiwp_png_${Date.now()}`;
  const meta = JSON.stringify({ name, parents });
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: image/png\r\n\r\n`,
      "utf8",
    ),
    binary,
    Buffer.from(`\r\n--${boundary}--`, "utf8"),
  ]);
  const tokenRes = await drive.context._options.auth.getAccessToken();
  const token = typeof tokenRes === "string" ? tokenRes : tokenRes?.token;
  const upload = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    },
  );
  const json = await upload.json();
  if (!upload.ok) throw new Error(`Drive PNG upload failed: ${upload.status} ${JSON.stringify(json)}`);
  return json;
}
