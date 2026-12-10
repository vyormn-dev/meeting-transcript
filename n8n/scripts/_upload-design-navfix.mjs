import fs from "node:fs";
import vm from "node:vm";

function readEnv(p) {
  const o = {};
  try {
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      o[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return o;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const code = fs.readFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-navfix.js",
  "utf8",
);

try {
  new vm.Script(`async function __probe(){\n${code}\n}`, {
    filename: "design-node.js",
  });
} catch (e) {
  console.error("syntax error:", e.message);
  const m = String(e.stack || "").match(/design-node\.js:(\d+)/);
  if (m) {
    const line = Number(m[1]);
    const lines = code.split(/\n/);
    console.error(lines.slice(Math.max(0, line - 4), line + 3).join("\n"));
  }
  process.exit(1);
}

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

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const design = w.nodes.find((n) => n.name === "Claude Website Design Generation");
if (!design) throw new Error("Design node missing");
design.parameters.jsCode = code;
await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);
console.log(JSON.stringify({ ok: true, codeLen: code.length }, null, 2));
