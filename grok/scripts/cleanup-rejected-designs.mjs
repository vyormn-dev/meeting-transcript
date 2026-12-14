/**
 * Clean rejected design_concepts on AIwebsite Supabase.
 * Modes:
 *   (default) dry-run
 *   --strip   null large blobs on rejected rows (safe for FKs)
 *   --apply   delete rejected rows (retries after clearing parent refs)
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

const apply = process.argv.includes("--apply");
const strip = process.argv.includes("--strip");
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
  `${url}/rest/v1/design_concepts?status=eq.rejected&select=id,title,provider,version_number,updated_at,parent_concept_id&order=updated_at.desc`,
  { headers },
);
const rows = await listRes.json();
if (!listRes.ok || !Array.isArray(rows)) {
  console.error(JSON.stringify({ ok: false, status: listRes.status, body: rows }));
  process.exit(1);
}

const result = {
  ok: true,
  project: url.replace(/^https?:\/\//, ""),
  mode: apply ? "apply" : strip ? "strip" : "dry-run",
  rejected_count: rows.length,
  with_parent: rows.filter((r) => r.parent_concept_id).length,
  sample: rows.slice(0, 8).map((r) => ({
    id: r.id,
    title: r.title,
    provider: r.provider,
    version_number: r.version_number,
    parent_concept_id: r.parent_concept_id,
    updated_at: r.updated_at,
  })),
};

if (!apply && !strip) {
  console.log(JSON.stringify(result, null, 2));
  console.error(
    "\nDry-run only. Use --strip to null blobs on rejected rows, or --apply to delete.",
  );
  process.exit(0);
}

if (strip || apply) {
  // Shrink rejected rows first (helps Disk IO + space even if delete is blocked)
  const patch = await fetch(
    `${url}/rest/v1/design_concepts?status=eq.rejected`,
    {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        prototype_html: null,
        design_spec: {},
        desktop_preview_data_url: null,
        mobile_preview_data_url: null,
        summary: null,
        decision_feedback: null,
        error_message: null,
      }),
    },
  );
  result.strip_status = patch.status;
  result.strip_ok = patch.ok;
  if (!patch.ok) {
    result.strip_body = await patch.text();
  }
}

if (apply) {
  const ids = rows.map((r) => r.id);
  // Clear self-FK: any row pointing at a rejected parent
  if (ids.length) {
    const inList = `(${ids.join(",")})`;
    const clearParent = await fetch(
      `${url}/rest/v1/design_concepts?parent_concept_id=in.${inList}`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=minimal" },
        body: JSON.stringify({ parent_concept_id: null }),
      },
    );
    result.clear_parent_status = clearParent.status;
    result.clear_parent_ok = clearParent.ok;
    if (!clearParent.ok) {
      result.clear_parent_body = await clearParent.text();
    }
  }

  // Delete children-looking rejected first (those with parent), then the rest
  const withParent = rows.filter((r) => r.parent_concept_id).map((r) => r.id);
  const roots = rows.filter((r) => !r.parent_concept_id).map((r) => r.id);
  let deleted = 0;
  const failures = [];

  for (const batch of [withParent, roots]) {
    if (!batch.length) continue;
    const inList = `(${batch.join(",")})`;
    const del = await fetch(
      `${url}/rest/v1/design_concepts?id=in.${inList}`,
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
    else failures.push({ status: del.status, body });
  }

  result.deleted_count = deleted;
  result.delete_failures = failures;
}

const countHeaders = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  Prefer: "count=exact",
  Range: "0-0",
};
result.remaining = {};
for (const s of ["rejected", "ready", "approved"]) {
  const r = await fetch(
    `${url}/rest/v1/design_concepts?status=eq.${s}&select=id`,
    { headers: countHeaders },
  );
  result.remaining[s] = (r.headers.get("content-range") || "").split("/")[1];
}

console.log(JSON.stringify(result, null, 2));
