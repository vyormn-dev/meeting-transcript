import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  .slice(12)
  .trim();
const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

const w = await (
  await fetch(`${BASE}/api/v1/workflows/${ID53}`, { headers })
).json();
const node = w.nodes.find((n) => n.name === "Validate Transcript Payload");
const code = String(node.parameters.jsCode || "");
if (!code.includes("wordpressBaseUrl")) {
  const anchor =
    "versionNumber: Number(body.versionNumber || body.version_number || 1) || 1,\n}}];";
  const insert = `versionNumber: Number(body.versionNumber || body.version_number || 1) || 1,
  websiteId: body.websiteId || body.website_id || null,
  wordpressBaseUrl: String(body.wordpressBaseUrl || body.wordpress_base_url || cfg.wordpressBaseUrl || '').replace(/\\/$/, '') || null,
  wordpressUsername: String(body.wordpressUsername || body.wordpress_username || cfg.wordpressUsername || '').trim() || null,
  wordpressAppPassword: String(body.wordpressAppPassword || body.wordpress_app_password || cfg.wordpressAppPassword || '').trim() || null,
  wordpressPageStatus: String(body.wordpressPageStatus || body.wordpress_page_status || cfg.wordpressPageStatus || 'draft').trim() || 'draft',
}}];`;
  if (!code.includes(anchor)) throw new Error("Validate patch anchor not found");
  node.parameters.jsCode = code.replace(anchor, insert);
}

await fetch(`${BASE}/api/v1/workflows/${ID53}`, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    name: w.name,
    nodes: w.nodes,
    connections: w.connections || {},
    settings: { executionOrder: "v1" },
  }),
});
await fetch(`${BASE}/api/v1/workflows/${ID53}/activate`, {
  method: "POST",
  headers,
});

const check = await (
  await fetch(`${BASE}/api/v1/workflows/${ID53}`, { headers })
).json();
const v = check.nodes.find((n) => n.name === "Validate Transcript Payload");
console.log(
  JSON.stringify(
    {
      active: check.active,
      validateHasWp: String(v.parameters.jsCode).includes("wordpressBaseUrl"),
      uploadPresent: check.nodes.some(
        (n) => n.name === "Upload Package to WordPress",
      ),
    },
    null,
    2,
  ),
);
