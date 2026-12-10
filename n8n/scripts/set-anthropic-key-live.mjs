/**
 * Upsert n8n variable ANTHROPIC_API_KEY on live host.
 * Reads key from argv[2] or ANTHROPIC_API_KEY env. Never prints the secret.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const VAR_KEY = "ANTHROPIC_API_KEY";
const value = (process.argv[2] || process.env.ANTHROPIC_API_KEY || "").trim();
if (!value) throw new Error("Pass Anthropic key as argv or ANTHROPIC_API_KEY env");
if (!value.startsWith("sk-ant-")) {
  throw new Error("Expected an Anthropic key starting with sk-ant-");
}

const apiKey = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();
if (!apiKey) throw new Error("N8N_API_KEY missing in AIwebsite .env.local");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": apiKey,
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
    json = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const listed = await api("GET", "/api/v1/variables");
const rows = Array.isArray(listed.data) ? listed.data : Array.isArray(listed) ? listed : [];
const existing = rows.find((v) => v.key === VAR_KEY || v.name === VAR_KEY);

if (existing?.id) {
  await api("PATCH", `/api/v1/variables/${existing.id}`, {
    key: VAR_KEY,
    value,
  });
  console.log(JSON.stringify({ ok: true, action: "updated", variable: VAR_KEY, id: existing.id }));
} else {
  const created = await api("POST", "/api/v1/variables", {
    key: VAR_KEY,
    value,
  });
  console.log(
    JSON.stringify({
      ok: true,
      action: "created",
      variable: VAR_KEY,
      id: created.id || null,
    }),
  );
}
