/**
 * Reset latest decided design concept(s) back to awaiting_approval
 * so Design Review shows Approve again.
 *
 * Usage:
 *   node n8n/scripts/reset-design-for-reapprove.mjs
 *   node n8n/scripts/reset-design-for-reapprove.mjs <conceptId>
 */
import fs from "node:fs";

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

/** Prefer AIwebsite dashboard DB (Design Review), not meeting-transcript .env. */
function pickAppSupabase() {
  const app = readEnv("D:/Projects/AIwebsite/.env.local");
  return {
    supabaseUrl: String(
      app.NEXT_PUBLIC_SUPABASE_URL || app.SUPABASE_URL || "",
    ).replace(/\/$/, ""),
    supabaseKey: String(app.SUPABASE_SERVICE_ROLE_KEY || "").trim(),
  };
}

const { supabaseUrl, supabaseKey } = pickAppSupabase();
if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    `Supabase URL/service key missing (url=${Boolean(supabaseUrl)} key=${Boolean(supabaseKey)})`,
  );
}
console.error(
  JSON.stringify({
    supabaseHost: (() => {
      try {
        return new URL(supabaseUrl).host;
      } catch {
        return "invalid-url";
      }
    })(),
    keyLen: supabaseKey.length,
    keyLooksJwt: supabaseKey.startsWith("eyJ"),
  }),
);

const headers = {
  apikey: supabaseKey,
  Authorization: `Bearer ${supabaseKey}`,
  "content-type": "application/json",
  Prefer: "return=representation",
};

const conceptIdArg = process.argv[2] || null;

async function loadTargets() {
  if (conceptIdArg) {
    const rows = await (
      await fetch(
        `${supabaseUrl}/rest/v1/design_concepts?id=eq.${encodeURIComponent(conceptIdArg)}&select=id,status,title,updated_at,design_spec,prototype_html,provider,version_number,content_hash,client_id`,
        { headers },
      )
    ).json();
    if (!Array.isArray(rows) || !rows[0]) {
      throw new Error(`Concept not found: ${conceptIdArg}`);
    }
    return rows;
  }

  const res = await fetch(
    `${supabaseUrl}/rest/v1/design_concepts?select=id,status,title,updated_at,design_spec,prototype_html,provider,version_number,content_hash,client_id&order=updated_at.desc&limit=20`,
    { headers },
  );
  const rows = await res.json();
  if (!res.ok || !Array.isArray(rows)) {
    throw new Error(
      `design_concepts query failed HTTP ${res.status}: ${JSON.stringify(rows).slice(0, 400)}`,
    );
  }
  if (!rows.length) {
    throw new Error(
      "No design concepts found (check SUPABASE_SERVICE_ROLE_KEY / URL)",
    );
  }

  const summary = rows.map((r) => ({
    id: r.id,
    status: r.status,
    title: r.title,
    approval: r.design_spec?.phase1?.approval_status || null,
    uploadOk: r.design_spec?.phase1?.wordpress_upload?.ok ?? null,
  }));

  const decided = rows.filter((r) =>
    ["approved", "rejected"].includes(String(r.status || "")),
  );
  const failedUpload = rows.find((r) => {
    const phase1 = r.design_spec?.phase1;
    const upload = phase1?.wordpress_upload;
    return upload && typeof upload === "object" && upload.ok === false;
  });
  const target = failedUpload || decided[0] || null;
  if (!target) {
    console.error(
      JSON.stringify({ ok: false, reason: "no_decidable_target", recent: summary }, null, 2),
    );
    throw new Error("No approved/rejected/failed-upload concept to reset");
  }
  console.error(
    JSON.stringify({ picking: { id: target.id, status: target.status }, recent: summary }, null, 2),
  );
  return [target];
}

const targets = await loadTargets();
const results = [];

for (const concept of targets) {
  const designSpec =
    concept.design_spec && typeof concept.design_spec === "object"
      ? concept.design_spec
      : {};
  const phase1 =
    designSpec.phase1 && typeof designSpec.phase1 === "object"
      ? designSpec.phase1
      : {};

  // Keep package/prototype so approve can still upload; clear failed upload + decision.
  const nextPhase1 = {
    ...phase1,
    approval_status: "pending",
    workflow_status: "awaiting_approval",
    regenerate_requested: false,
    decided_at: null,
    wordpress_upload: null,
    wordpress_page_url: null,
    wordpress_edit_url: null,
    wordpress_page_id: null,
  };

  const updated = await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?id=eq.${encodeURIComponent(concept.id)}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          status: "awaiting_approval",
          decision_feedback: null,
          decided_by: null,
          decided_at: null,
          summary: concept.title
            ? `Ready for approval: ${concept.title}`
            : "Ready for approval",
          design_spec: {
            ...designSpec,
            phase1: nextPhase1,
          },
          updated_at: new Date().toISOString(),
        }),
      },
    )
  ).json();

  const row = Array.isArray(updated) ? updated[0] : updated;
  results.push({
    id: concept.id,
    previousStatus: concept.status,
    newStatus: row?.status || "awaiting_approval",
    title: concept.title || null,
    clientId: concept.client_id || null,
    clientEmail: concept.design_spec?.phase1?.client_email || null,
    hadFailedUpload: Boolean(
      phase1.wordpress_upload && phase1.wordpress_upload.ok === false,
    ),
    hasResumeUrl: Boolean(phase1.n8n_resume_url),
    contentHash: concept.content_hash || null,
  });
}

console.log(JSON.stringify({ ok: true, reset: results }, null, 2));
