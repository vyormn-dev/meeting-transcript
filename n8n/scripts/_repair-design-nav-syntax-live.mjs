/**
 * Repair syntax errors introduced in nav-pages patch and re-deploy AIWP53 design node.
 */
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
let code = String(design.parameters.jsCode || "");

const brokenNav = `const navWants = (token) => new RegExp('href=["']#\\\\/?' + token + '["']', 'i').test(out) || new RegExp('data-nav=["']' + token + '["']', 'i').test(out);`;
const fixedNav = `const navWants = (token) => {
  const t = String(token || '').toLowerCase();
  return new RegExp('href=["\\']#\\\\/?' + t + '["\\']', 'i').test(out)
    || out.toLowerCase().includes('data-nav="' + t + '"')
    || out.toLowerCase().includes("data-nav='" + t + "'");
};`;

// Also match whatever is currently in the file (single-backslash form after parse)
code = code.replace(
  /const navWants = \(token\) => new RegExp\('href=\["'\][\s\S]*?\.test\(out\);/,
  fixedNav,
);

code = code.replace(
  /return names\.some\(\(n\) => new RegExp\('\\\\bid=\["'\]' \+ n \+ '\["'\]', 'i'\)\.test\(html\)\);/,
  `return names.some((n) => new RegExp('\\\\bid=["\\']' + n + '["\\']', 'i').test(html));`,
);

// Broader fallback if first replace missed
if (code.includes(`new RegExp('href=["']`)) {
  code = code.replace(
    `new RegExp('href=["']#\\/?' + token + '["']', 'i').test(out) || new RegExp('data-nav=["']' + token + '["']', 'i').test(out)`,
    `new RegExp('href=["\\']#\\\\/?' + String(token||'').toLowerCase() + '["\\']', 'i').test(out) || out.toLowerCase().includes('data-nav="' + String(token||'').toLowerCase() + '"') || out.toLowerCase().includes("data-nav='" + String(token||'').toLowerCase() + "'")`,
  );
}
if (code.includes(`\\bid=["']`)) {
  code = code.replace(
    `new RegExp('\\bid=["']' + n + '["']', 'i')`,
    `new RegExp('\\\\bid=["\\']' + n + '["\\']', 'i')`,
  );
}

// Validate syntax. n8n Code nodes are async-capable modules; wrap loosely.
try {
  // Strip top-level await usage for syntax probe by wrapping as async function body
  new vm.Script(`async function __probe(){\n${code}\n}`, {
    filename: "design-node.js",
  });
} catch (e) {
  fs.writeFileSync(
    "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-navfix-broken.js",
    code,
  );
  console.error("syntax still broken:", e.message);
  // Show nearby lines
  const m = String(e.stack || "").match(/design-node\.js:(\d+)/);
  if (m) {
    const line = Number(m[1]);
    const lines = code.split(/\n/);
    console.error(lines.slice(Math.max(0, line - 3), line + 2).join("\n"));
  }
  process.exit(1);
}

design.parameters.jsCode = code;
await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-navfix.js",
  code,
);
console.log(
  JSON.stringify(
    {
      ok: true,
      stillBrokenQuote: code.includes(`new RegExp('href=["']`),
      hasFixedNav: code.includes("data-nav=\"' + t + '\""),
      codeLen: code.length,
    },
    null,
    2,
  ),
);
