/**
 * Hotfix Design_V02_8561 prototype HTML in AIwebsite Supabase.
 */
import fs from "node:fs";
import { fixPrototypeNavHtml } from "./_nav_ensure_helper.mjs";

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
const n8nKey = (app.N8N_API_KEY || "").trim();
const supabaseUrl = (
  app.NEXT_PUBLIC_SUPABASE_URL ||
  app.SUPABASE_URL ||
  ""
).replace(/\/$/, "");
const supabaseKey = (app.SUPABASE_SERVICE_ROLE_KEY || "").trim();

if (!n8nKey) throw new Error("N8N_API_KEY missing");
if (!supabaseUrl || !supabaseKey) throw new Error("AIwebsite Supabase URL/service key missing");

const headers = { "X-N8N-API-KEY": n8nKey, Accept: "application/json" };
const ex = await (
  await fetch(
    "https://n8n.bestechvision.com/api/v1/executions/3803?includeData=true",
    { headers },
  )
).json();
const run = ex.data?.resultData?.runData || {};
const design =
  run["Claude Website Design Generation"]?.at(-1)?.data?.main?.[0]?.[0]?.json;
const label = design?.designVersionLabel || "Design_V02_8561";
const contentHash = design?.contentHash || null;
const clientId = design?.clientId || design?.resolvedClientId || null;

let html = design?.prototypeHtml || "";
if (!html && fs.existsSync("D:/Projects/meeting transcript/n8n/scripts/_tmp-3803.html")) {
  html = fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/scripts/_tmp-3803.html",
    "utf8",
  );
}
if (!html) throw new Error("No prototype HTML");

const fixed = fixPrototypeNavHtml(html);
fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-3803-fixed.html",
  fixed,
);

async function sb(path, init = {}) {
  const res = await fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  return { res, json };
}

const queries = [];
if (contentHash) {
  queries.push(
    `/rest/v1/design_concepts?content_hash=eq.${encodeURIComponent(contentHash)}&select=id,title,version_number,updated_at,status,content_hash&limit=5`,
  );
}
if (clientId) {
  queries.push(
    `/rest/v1/design_concepts?client_id=eq.${encodeURIComponent(clientId)}&select=id,title,version_number,updated_at,status,content_hash&order=updated_at.desc&limit=10`,
  );
}
queries.push(
  `/rest/v1/design_concepts?select=id,title,version_number,updated_at,status,content_hash&order=updated_at.desc&limit=15`,
);

let concept = null;
for (const q of queries) {
  const { res, json } = await sb(q);
  console.log("lookup", res.status, Array.isArray(json) ? json.length : json);
  if (Array.isArray(json) && json.length) {
    concept =
      json.find((c) => String(c.title || "").includes("V02") || String(c.content_hash || "") === contentHash) ||
      json.find((c) => Number(c.version_number) === 2) ||
      json[0];
    if (concept) break;
  }
}

if (!concept?.id) {
  console.log({ label, contentHash, clientId, supabaseUrl });
  throw new Error("Could not locate design concept row");
}

const { res: patchRes, json: patched } = await sb(
  `/rest/v1/design_concepts?id=eq.${encodeURIComponent(concept.id)}`,
  {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      prototype_html: fixed,
      updated_at: new Date().toISOString(),
    }),
  },
);

console.log(
  JSON.stringify(
    {
      conceptId: concept.id,
      title: concept.title,
      version: concept.version_number,
      label,
      patchStatus: patchRes.status,
      beforeLen: html.length,
      afterLen: fixed.length,
      patchedLen: patched?.[0]?.prototype_html?.length || null,
      hasAbout: /page-about/i.test(fixed),
      hasContact: /page-contact/i.test(fixed),
    },
    null,
    2,
  ),
);
if (!patchRes.ok) {
  console.log(patched);
  process.exit(1);
}
