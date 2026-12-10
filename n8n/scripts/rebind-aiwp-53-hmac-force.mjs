/**
 * Force-rebake N8N_WEBHOOK_HMAC_SECRET into live AIWP 53 signing Code nodes.
 * Does not print the secret.
 */
import fs from "node:fs";
import crypto from "node:crypto";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const PLACEHOLDER = "PASTE_SAME_SECRET_AS_N8N_WEBHOOK_HMAC_SECRET";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      let v = line.slice(i + 1).trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      out[line.slice(0, i).trim()] = v.trim();
    }
  } catch {}
  return out;
}

function hash(s) {
  return crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);
}

function extractAssignedSecret(code, varName) {
  const re = new RegExp(
    String.raw`const\s+${varName}\s*=\s*(["'])([\s\S]*?)\1\s*;`,
  );
  const m = String(code).match(re);
  if (!m) return null;
  // Unescape a JSON/JS string literal enough for comparison
  try {
    return JSON.parse(`"${m[2].replace(/"/g, '\\"')}"`);
  } catch {
    return m[2]
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
}

function setAssignedSecret(code, varName, secret) {
  const literal = JSON.stringify(secret);
  const re = new RegExp(
    String.raw`const\s+${varName}\s*=\s*(["'])(?:\\.|(?!\1).)*\1\s*;`,
  );
  if (!re.test(code)) return { code, changed: false };
  return {
    code: code.replace(re, `const ${varName} = ${literal};`),
    changed: true,
  };
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const mt = readEnv("D:/Projects/meeting transcript/.env");
const key = (app.N8N_API_KEY || "").trim();
const hmac = (
  app.N8N_WEBHOOK_HMAC_SECRET ||
  mt.N8N_WEBHOOK_HMAC_SECRET ||
  ""
).trim();
if (!key) throw new Error("N8N_API_KEY missing");
if (!hmac || hmac.length < 16) throw new Error("N8N_WEBHOOK_HMAC_SECRET missing/short");
if (hmac === PLACEHOLDER) {
  throw new Error("N8N_WEBHOOK_HMAC_SECRET is still the placeholder value");
}

const hmacHash = hash(hmac);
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

const targets = [
  { name: "Sign Callback Next.js", vars: ["secret"] },
  { name: "Sign WP Package Callback", vars: ["secret"] },
  { name: "Upload Package to WordPress", vars: ["hmacSecret", "secret"] },
];

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);
const report = [];

for (const t of targets) {
  const node = w53.nodes.find((n) => n.name === t.name);
  if (!node?.parameters?.jsCode) {
    report.push({ name: t.name, status: "missing" });
    continue;
  }
  let code = String(node.parameters.jsCode);
  const beforePlaceholder = code.includes(PLACEHOLDER);
  let changed = false;
  let beforeHash = null;

  for (const varName of t.vars) {
    const current = extractAssignedSecret(code, varName);
    if (current != null) beforeHash = hash(current);
    const result = setAssignedSecret(code, varName, hmac);
    if (result.changed) {
      code = result.code;
      changed = true;
    }
  }

  // Also replace any remaining placeholder text (comments / unused)
  if (code.includes(PLACEHOLDER)) {
    code = code.replaceAll(PLACEHOLDER, hmac);
    changed = true;
  }

  if (changed) {
    node.parameters.jsCode = code;
  }

  const after = extractAssignedSecret(
    code,
    t.vars.find((v) => extractAssignedSecret(code, v) != null) || t.vars[0],
  );

  report.push({
    name: t.name,
    status: changed ? "updated" : "unchanged",
    beforePlaceholder,
    beforeHash,
    afterHash: after ? hash(after) : null,
    matchesEnv: after === hmac,
  });
}

const anyChange = report.some((r) => r.status === "updated");
if (anyChange) {
  await api("PUT", `/api/v1/workflows/${ID53}`, {
    name: w53.name,
    nodes: w53.nodes,
    connections: w53.connections || {},
    settings: { executionOrder: "v1" },
  });
  await api("POST", `/api/v1/workflows/${ID53}/activate`);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      envHmacHash: hmacHash,
      changed: anyChange,
      nodes: report,
      secretValueLogged: false,
    },
    null,
    2,
  ),
);
