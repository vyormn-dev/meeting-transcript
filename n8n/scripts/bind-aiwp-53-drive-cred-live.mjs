/**
 * Copy Google Drive OAuth credential binding from live AIWP 52 onto AIWP 53.
 * Requires N8N_API_KEY from AIwebsite .env.local.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID52 = "SqWrfp1Sn3FpdW0X";
const ID53 = "McrZ5MO59AboCcB2";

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
    json = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const w52 = await api("GET", `/api/v1/workflows/${ID52}`);
const driveCred = w52.nodes
  .map((n) => n.credentials?.googleDriveOAuth2Api)
  .find((c) => c?.id && !String(c.id).includes("REPLACE"));
if (!driveCred) throw new Error("No Google Drive credential found on AIWP 52");

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
let bound = 0;
for (const node of w53.nodes) {
  if (node.credentials?.googleDriveOAuth2Api || /googleDriveOAuth2Api|Drive|Retrieve Google Drive Transcript|Retrieve Relevant Client Assets|Save Design To Drive/i.test(JSON.stringify(node))) {
    // Bind on any node that already declares googleDriveOAuth2Api credentials block
    // or known Drive-related Code/HTTP nodes from AIWP 53.
  }
  const needsDrive =
    Boolean(node.credentials?.googleDriveOAuth2Api) ||
    [
      "Retrieve Google Drive Transcript",
      "Retrieve Relevant Client Assets",
      "Save Design To Drive",
    ].includes(node.name);
  if (!needsDrive) continue;
  node.credentials = {
    ...(node.credentials || {}),
    googleDriveOAuth2Api: {
      id: driveCred.id,
      name: driveCred.name,
    },
  };
  bound += 1;
}

const payload = {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
};

await api("PUT", `/api/v1/workflows/${ID53}`, payload);
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const check = await api("GET", `/api/v1/workflows/${ID53}`);
const stillPlaceholder = check.nodes.filter((n) =>
  String(n.credentials?.googleDriveOAuth2Api?.id || "").includes("REPLACE"),
);

console.log(
  JSON.stringify(
    {
      ok: true,
      driveCredentialName: driveCred.name,
      driveCredentialId: driveCred.id,
      nodesBound: bound,
      active: check.active,
      remainingPlaceholders: stillPlaceholder.map((n) => n.name),
    },
    null,
    2,
  ),
);
