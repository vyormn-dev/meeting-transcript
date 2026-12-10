import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const ID52 = "SqWrfp1Sn3FpdW0X";

const envText = fs.readFileSync("D:/Projects/AIwebsite/.env.local", "utf8");
const key = envText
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

await api("POST", `/api/v1/workflows/${ID53}/activate`);
const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
const w52 = await api("GET", `/api/v1/workflows/${ID52}`);
const sign = w53.nodes.find((n) => n.name === "Sign Callback Next.js");
const drive = w53.nodes.find((n) => n.credentials?.googleDriveOAuth2Api);

console.log(
  JSON.stringify(
    {
      aiwp53: { id: w53.id, active: w53.active },
      aiwp52: {
        id: w52.id,
        active: w52.active,
        hasTrigger: w52.nodes.some(
          (n) => n.name === "Trigger AIWP 53 Design Workflow",
        ),
        successTo: w52.connections?.["Success Summary"]?.main?.[0]?.[0]?.node,
      },
      driveCredential: drive?.credentials?.googleDriveOAuth2Api?.name || null,
      hmacNeedsPaste: /PASTE_SAME_SECRET/.test(sign?.parameters?.jsCode || ""),
    },
    null,
    2,
  ),
);
