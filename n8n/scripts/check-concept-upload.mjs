import fs from "node:fs";

function readEnv(path) {
  const out = {};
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
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const supabaseUrl = app.NEXT_PUBLIC_SUPABASE_URL.replace(/\/$/, "");
const supabaseKey = app.SUPABASE_SERVICE_ROLE_KEY;
const n8nKey = app.N8N_API_KEY;
const conceptId = process.argv[2] || "11b42036-5a5d-45c9-9088-4a8a58c7e2bb";
const executionId = process.argv[3] || "3753";

const concept = (
  await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}&select=id,status,updated_at,design_spec`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      },
    )
  ).json()
)[0];

const phase1 = concept?.design_spec?.phase1 || {};
const upload = phase1.wordpress_upload || null;

let execution = null;
if (n8nKey) {
  const execRes = await fetch(
    `https://n8n.bestechvision.com/api/v1/executions/${executionId}?includeData=false`,
    { headers: { "X-N8N-API-KEY": n8nKey } },
  );
  execution = await execRes.json();
}

console.log(
  JSON.stringify(
    {
      concept: {
        id: concept?.id,
        status: concept?.status,
        updated_at: concept?.updated_at,
        approval_status: phase1.approval_status || null,
        workflow_status: phase1.workflow_status || null,
        wordpress_page_url: phase1.wordpress_page_url || null,
        uploadOk: upload?.ok ?? null,
        uploadStatus: upload?.status || null,
        uploadMessage: String(upload?.message || "").slice(0, 300) || null,
        link: upload?.link || null,
      },
      execution: execution
        ? {
            id: execution.id,
            finished: execution.finished,
            status: execution.status,
            mode: execution.mode,
          }
        : null,
    },
    null,
    2,
  ),
);
