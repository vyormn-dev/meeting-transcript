/**
 * Diagnose Disk IO / storage pressure on AIwebsite + intake Supabase.
 * Prints sizes/counts only — never prints secrets.
 */
import fs from "node:fs";
import path from "node:path";

function readEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function bytesPretty(n) {
  if (n == null || Number.isNaN(n)) return null;
  const u = ["B", "KB", "MB", "GB"];
  let x = Math.max(0, Number(n));
  let i = 0;
  while (x >= 1024 && i < u.length - 1) {
    x /= 1024;
    i += 1;
  }
  return `${x.toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}

async function rest(url, key, table, query, extraHeaders = {}) {
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Prefer: "count=exact",
      ...extraHeaders,
    },
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  const contentRange = res.headers.get("content-range") || "";
  const totalMatch = contentRange.match(/\/(\d+|\*)/);
  const total =
    totalMatch && totalMatch[1] !== "*" ? Number(totalMatch[1]) : null;
  return { ok: res.ok, status: res.status, total, json, contentRange };
}

async function probeProject(label, url, key) {
  const out = {
    label,
    projectHost: url.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    ok: false,
    error: null,
    tables: {},
  };
  if (!url || !key) {
    out.error = "missing_url_or_key";
    return out;
  }

  const tablesToCount = [
    "clients",
    "meetings",
    "files",
    "website_designs",
    "design_concepts",
    "projects",
  ];

  for (const table of tablesToCount) {
    const r = await rest(url, key, table, "select=id&limit=1");
    if (r.status === 404 || r.status === 406) {
      out.tables[table] = { exists: false };
      continue;
    }
    if (!r.ok) {
      out.tables[table] = {
        exists: "unknown",
        status: r.status,
        error: typeof r.json === "object" ? r.json : String(r.json).slice(0, 200),
      };
      continue;
    }
    out.tables[table] = { exists: true, count: r.total };
  }

  // Heavy blob probe for design_concepts
  if (out.tables.design_concepts?.exists) {
    const sample = await rest(url, key, "design_concepts", "select=*&limit=1");
    const cols =
      sample.ok && Array.isArray(sample.json) && sample.json[0]
        ? Object.keys(sample.json[0])
        : [];
    const prefer = [
      "id",
      "status",
      "provider",
      "client_email",
      "title",
      "version_number",
      "updated_at",
      "created_at",
      "prototype_html",
      "design_spec",
      "source",
      "desktop_preview_data_url",
      "mobile_preview_data_url",
      "png_data_url",
      "error_message",
    ];
    const want = prefer.filter((c) => cols.includes(c));
    if (!want.includes("id")) want.unshift("id");

    const metaCols = want.filter(
      (c) =>
        ![
          "prototype_html",
          "design_spec",
          "desktop_preview_data_url",
          "mobile_preview_data_url",
          "png_data_url",
        ].includes(c),
    );
    const meta = await rest(
      url,
      key,
      "design_concepts",
      [
        `select=${metaCols.join(",")}`,
        "order=updated_at.desc",
        "limit=200",
      ].join("&"),
    );
    if (!meta.ok || !Array.isArray(meta.json)) {
      out.design_concepts = {
        error: meta.status,
        columns: cols,
        body: meta.json,
      };
    } else {
      const byStatus = {};
      for (const r of meta.json) {
        byStatus[r.status || "null"] = (byStatus[r.status || "null"] || 0) + 1;
      }

      const blobCols = [
        "prototype_html",
        "design_spec",
        "desktop_preview_data_url",
        "mobile_preview_data_url",
        "png_data_url",
      ].filter((c) => cols.includes(c));

      const rows = [];
      const ids = meta.json.map((r) => r.id);
      const chunkSize = 5;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const chunk = ids.slice(i, i + chunkSize);
        const inList = `(${chunk.join(",")})`;
        const blob = await rest(
          url,
          key,
          "design_concepts",
          `select=id,${blobCols.join(",")}&id=in.${inList}`,
        );
        if (!blob.ok || !Array.isArray(blob.json)) {
          out.design_concepts = {
            error: blob.status,
            partial: true,
            body: blob.json,
            by_status: byStatus,
          };
          break;
        }
        const metaById = Object.fromEntries(meta.json.map((r) => [r.id, r]));
        for (const row of blob.json) {
          const m = metaById[row.id] || {};
          const htmlLen = row.prototype_html
            ? String(row.prototype_html).length
            : 0;
          const deskLen = row.desktop_preview_data_url
            ? String(row.desktop_preview_data_url).length
            : 0;
          const mobLen = row.mobile_preview_data_url
            ? String(row.mobile_preview_data_url).length
            : 0;
          const pngLen = row.png_data_url
            ? String(row.png_data_url).length
            : 0;
          const specLen = row.design_spec
            ? JSON.stringify(row.design_spec).length
            : 0;
          rows.push({
            id: row.id,
            status: m.status,
            provider: m.provider,
            title: m.title,
            version_number: m.version_number,
            source: m.source,
            updated_at: m.updated_at,
            html_bytes: htmlLen,
            desktop_preview_bytes: deskLen,
            mobile_preview_bytes: mobLen,
            png_bytes: pngLen,
            spec_bytes: specLen,
            total_blob_bytes: htmlLen + deskLen + mobLen + pngLen + specLen,
          });
        }
      }

      if (!out.design_concepts?.error) {
        rows.sort((a, b) => b.total_blob_bytes - a.total_blob_bytes);
        const sum = rows.reduce((s, r) => s + r.total_blob_bytes, 0);
        const previewSum = rows.reduce(
          (s, r) => s + r.desktop_preview_bytes + r.mobile_preview_bytes,
          0,
        );
        const htmlSum = rows.reduce((s, r) => s + r.html_bytes, 0);
        out.design_concepts = {
          sampled: rows.length,
          total_count: out.tables.design_concepts.count,
          blob_total: bytesPretty(sum),
          blob_bytes: sum,
          html_total: bytesPretty(htmlSum),
          preview_total: bytesPretty(previewSum),
          by_status: byStatus,
          largest: rows.slice(0, 15).map((r) => ({
            id: r.id,
            status: r.status,
            provider: r.provider,
            title: r.title,
            version_number: r.version_number,
            source: r.source,
            updated_at: r.updated_at,
            html: bytesPretty(r.html_bytes),
            desktop_preview: bytesPretty(r.desktop_preview_bytes),
            mobile_preview: bytesPretty(r.mobile_preview_bytes),
            spec: bytesPretty(r.spec_bytes),
            total: bytesPretty(r.total_blob_bytes),
          })),
          cleanup_candidates: rows
            .filter((r) =>
              ["failed", "rejected", "generating", "rendering"].includes(
                r.status,
              ),
            )
            .map((r) => ({
              id: r.id,
              status: r.status,
              title: r.title,
              updated_at: r.updated_at,
              total: bytesPretty(r.total_blob_bytes),
              html_bytes: r.html_bytes,
              preview_bytes: r.desktop_preview_bytes + r.mobile_preview_bytes,
            })),
          strip_preview_candidates: rows
            .filter(
              (r) =>
                r.desktop_preview_bytes + r.mobile_preview_bytes > 100_000 &&
                !["awaiting_approval", "approved"].includes(r.status),
            )
            .map((r) => ({
              id: r.id,
              status: r.status,
              preview: bytesPretty(
                r.desktop_preview_bytes + r.mobile_preview_bytes,
              ),
            })),
        };
      }
    }
  }

  // website_designs blob probe (intake schema variant)
  if (out.tables.website_designs?.exists) {
    const list = await rest(
      url,
      key,
      "website_designs",
      [
        "select=id,status,approval_status,client_email,title,version_number,updated_at,prototype_html,png_data_url,design_spec",
        "order=updated_at.desc",
        "limit=50",
      ].join("&"),
    );
    if (list.ok && Array.isArray(list.json)) {
      const rows = list.json.map((row) => {
        const htmlLen = row.prototype_html ? String(row.prototype_html).length : 0;
        const pngLen = row.png_data_url ? String(row.png_data_url).length : 0;
        const specLen = row.design_spec
          ? JSON.stringify(row.design_spec).length
          : 0;
        return {
          id: row.id,
          status: row.status,
          approval_status: row.approval_status,
          client_email: row.client_email,
          updated_at: row.updated_at,
          total_blob_bytes: htmlLen + pngLen + specLen,
          html_bytes: htmlLen,
          png_bytes: pngLen,
        };
      });
      rows.sort((a, b) => b.total_blob_bytes - a.total_blob_bytes);
      const sum = rows.reduce((s, r) => s + r.total_blob_bytes, 0);
      out.website_designs = {
        sampled: rows.length,
        sample_blob_total: bytesPretty(sum),
        largest: rows.slice(0, 10).map((r) => ({
          id: r.id,
          status: r.status,
          client_email: r.client_email,
          updated_at: r.updated_at,
          total: bytesPretty(r.total_blob_bytes),
          html: bytesPretty(r.html_bytes),
          png: bytesPretty(r.png_bytes),
        })),
      };
    }
  }

  out.ok = true;
  return out;
}

const root = process.cwd();
const ai = readEnv("D:/Projects/AIwebsite/.env.local");
const local = {
  ...readEnv(path.join(root, ".env")),
  ...readEnv(path.join(root, "grok/jobs/_cloud_secrets.env")),
};

const aiUrl = (ai.NEXT_PUBLIC_SUPABASE_URL || ai.SUPABASE_URL || "").replace(/\/$/, "");
const aiKey =
  ai.SUPABASE_SERVICE_ROLE_KEY ||
  ai.SUPABASE_SECRET_KEY ||
  ai.SUPABASE_SERVICE_KEY ||
  "";

const intakeUrl = (local.SUPABASE_URL || "").replace(/\/$/, "");
const intakeKey =
  local.SUPABASE_SERVICE_ROLE_KEY || local.SUPABASE_SECRET_KEY || "";

const reports = [];
reports.push(
  await probeProject(
    "AIwebsite (Disk IO alert project)",
    aiUrl || "https://obvvfahvonletxqedlle.supabase.co",
    aiKey,
  ),
);

if (intakeUrl && intakeUrl !== aiUrl) {
  reports.push(await probeProject("Intake (.env)", intakeUrl, intakeKey));
}

console.log(JSON.stringify({ generated_at: new Date().toISOString(), reports }, null, 2));
