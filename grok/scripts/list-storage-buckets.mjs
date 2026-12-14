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
const h = { apikey: key, Authorization: `Bearer ${key}` };

const bucketsRes = await fetch(`${url}/storage/v1/bucket`, { headers: h });
const buckets = await bucketsRes.json();
const summary = [];
if (Array.isArray(buckets)) {
  for (const b of buckets) {
    const listRes = await fetch(`${url}/storage/v1/object/list/${b.id}`, {
      method: "POST",
      headers: { ...h, "content-type": "application/json" },
      body: JSON.stringify({ prefix: "", limit: 100 }),
    });
    const list = await listRes.json();
    summary.push({
      id: b.id,
      public: b.public,
      entries: Array.isArray(list) ? list.length : list,
    });
  }
}

console.log(
  JSON.stringify(
    { ok: bucketsRes.ok, status: bucketsRes.status, buckets: summary, raw: Array.isArray(buckets) ? undefined : buckets },
    null,
    2,
  ),
);
