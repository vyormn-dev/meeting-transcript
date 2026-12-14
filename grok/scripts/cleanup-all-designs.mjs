/**
 * Delete ALL design_concepts on AIwebsite Supabase (ready + approved + any other).
 * Never prints secrets.
 */
import fs from "node:fs";

function readEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

const ai = readEnv("D:/Projects/AIwebsite/.env.local");
const url = (ai.NEXT_PUBLIC_SUPABASE_URL || ai.SUPABASE_URL || "").replace(
  /\/$/,
  "",
);
const key =
  ai.SUPABASE_SERVICE_ROLE_KEY ||
  ai.SUPABASE_SECRET_KEY ||
  ai.SUPABASE_SERVICE_KEY ||
  "";

if (!url || !key) {
  console.error(JSON.stringify({ ok: false, error: "missing_aiwebsite_supabase" }));
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "content-type": "application/json",
  Prefer: "count=exact",
};

const listRes = await fetch(
  `${url}/rest/v1/design_concepts?select=id,status,title,provider,version_number,parent_concept_id,updated_at&order=updated_at.desc&limit=500`,
  { headers },
);
const rows = await listRes.json();
if (!listRes.ok || !Array.isArray(rows)) {
  console.error(JSON.stringify({ ok: false, status: listRes.status, body: rows }));
  process.exit(1);
}

const byStatus = {};
for (const r of rows) {
  byStatus[r.status || "null"] = (byStatus[r.status || "null"] || 0) + 1;
}

const ids = rows.map((r) => r.id);
let clearParent = { ok: true, status: null };
if (ids.length) {
  const clear = await fetch(
    `${url}/rest/v1/design_concepts?parent_concept_id=in.(${ids.join(",")})`,
    {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({ parent_concept_id: null }),
    },
  );
  clearParent = { ok: clear.ok, status: clear.status };
  if (!clear.ok) clearParent.body = await clear.text();
}

// After clearing parents, all rows are roots — delete in one go, retry in batches if needed
let deleted = 0;
const failures = [];

async function deleteIds(batch) {
  if (!batch.length) return;
  const del = await fetch(
    `${url}/rest/v1/design_concepts?id=in.(${batch.join(",")})`,
    {
      method: "DELETE",
      headers: { ...headers, Prefer: "return=representation" },
    },
  );
  const text = await del.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text.slice(0, 400) };
  }
  if (del.ok && Array.isArray(body)) deleted += body.length;
  else failures.push({ status: del.status, body, batch_size: batch.length });
}

// Prefer children-first using original parent flags, then roots
const withParent = rows.filter((r) => r.parent_concept_id).map((r) => r.id);
const roots = rows.filter((r) => !r.parent_concept_id).map((r) => r.id);
await deleteIds(withParent);
await deleteIds(roots);

// Catch-all: delete anything left
const leftRes = await fetch(
  `${url}/rest/v1/design_concepts?select=id&limit=500`,
  { headers },
);
const leftRows = await leftRes.json();
if (leftRes.ok && Array.isArray(leftRows) && leftRows.length) {
  await deleteIds(leftRows.map((r) => r.id));
}

const countRes = await fetch(`${url}/rest/v1/design_concepts?select=id`, {
  headers: { ...headers, Prefer: "count=exact", Range: "0-0" },
});
const remaining = (countRes.headers.get("content-range") || "").split("/")[1];

console.log(
  JSON.stringify(
    {
      ok: failures.length === 0 && remaining === "0",
      project: url.replace(/^https?:\/\//, ""),
      before: byStatus,
      before_total: rows.length,
      clear_parent: clearParent,
      deleted_count: deleted,
      remaining,
      failures,
    },
    null,
    2,
  ),
);
