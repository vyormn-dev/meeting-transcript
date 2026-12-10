/**
 * Same AIWP 53 flow recovery: take the latest approved WordPress package
 * from n8n execution data and publish it to local WordPress, then patch
 * the design_concepts row so Design Review shows "Open WordPress page".
 */
import fs from "node:fs";
import crypto from "node:crypto";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i)] = line.slice(i + 1);
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);

const n8nKey = (app.N8N_API_KEY || "").trim();
const hmacSecret = (app.N8N_WEBHOOK_HMAC_SECRET || "").trim();
const appBaseUrl = String(
  app.NEXT_PUBLIC_APP_URL || app.APP_BASE_URL || app.AIWP_CALLBACK_BASE_URL || "",
)
  .trim()
  .replace(/\/$/, "");
const supabaseUrl = String(app.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = app.SUPABASE_SERVICE_ROLE_KEY;
const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

const wpBase = String(wp.wordpressBaseUrl || "http://localhost/aiwebsite").replace(
  /\/$/,
  "",
);
const wpUser = String(wp.wordpressUsername || "").trim();
const wpPass = String(wp.wordpressAppPassword || "").replace(/\s+/g, "");
const pageStatus = String(wp.wordpressPageStatus || "publish").trim() || "publish";

const headers = { "X-N8N-API-KEY": n8nKey };

const execList = await (
  await fetch(
    `${BASE}/api/v1/executions?workflowId=${ID53}&limit=5&includeData=false`,
    { headers },
  )
).json();

let pack = null;
let conceptId = null;
let title = "AIWP Design";
let designVersionLabel = null;
let clientEmail = null;
let chosenExec = null;

for (const meta of execList.data || []) {
  const full = await (
    await fetch(`${BASE}/api/v1/executions/${meta.id}?includeData=true`, {
      headers,
    })
  ).json();
  const runData = full.data?.resultData?.runData || {};
  const gen = runData["Generate WordPress Package"];
  if (!gen?.length) continue;
  const item = gen[gen.length - 1]?.data?.main?.[0]?.[0]?.json;
  if (!item?.wordpressPackage) continue;
  pack = item.wordpressPackage;
  conceptId = item.approvedConceptId || item.previousConceptId || null;
  title = pack.page_title || item.title || title;
  designVersionLabel = item.designVersionLabel || null;
  clientEmail = item.clientEmail || null;
  chosenExec = meta.id;
  break;
}

if (!pack) throw new Error("No WordPress package found in recent executions");

const content = String(pack.custom_html || pack.html || "").trim();
if (!content) throw new Error("Package has no HTML content");

async function uploadDirect() {
  const slugBase = String(designVersionLabel || title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "aiwp-design";
  const auth =
    "Basic " + Buffer.from(`${wpUser}:${wpPass}`, "utf8").toString("base64");
  const res = await fetch(`${wpBase}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers: {
      Authorization: auth,
      "content-type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      title,
      slug: `${slugBase}-${String(Date.now()).slice(-6)}`,
      status: pageStatus,
      content,
    }),
  });
  const text = await res.text();
  let page;
  try {
    page = JSON.parse(text);
  } catch {
    page = { raw: text.slice(0, 400) };
  }
  if (!res.ok || !page.id) {
    throw new Error(`WP upload failed ${res.status}: ${text.slice(0, 400)}`);
  }
  return {
    ok: true,
    pageId: page.id,
    slug: page.slug,
    link: page.link || `${wpBase}/?page_id=${page.id}`,
    editLink: `${wpBase}/wp-admin/post.php?post=${page.id}&action=edit`,
    status: page.status,
    via: "direct-local",
  };
}

async function uploadViaProxy() {
  const payload = {
    title,
    content,
    status: pageStatus,
    wordpressBaseUrl: wpBase,
    wordpressUsername: wpUser,
    wordpressAppPassword: wpPass,
  };
  const rawBody = JSON.stringify(payload);
  const timestamp = new Date().toISOString();
  const signature = crypto
    .createHmac("sha256", hmacSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const res = await fetch(`${appBaseUrl}/api/v1/wordpress/inject-page`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Accept: "application/json",
      "x-aiwp-signature": signature,
      "x-aiwp-timestamp": timestamp,
      "ngrok-skip-browser-warning": "true",
    },
    body: rawBody,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  if (!res.ok || !json.ok) {
    throw new Error(
      `Proxy upload failed ${res.status}: ${text.slice(0, 400)}`,
    );
  }
  return { ...json, via: "proxy" };
}

let upload;
try {
  upload = await uploadDirect();
} catch (directErr) {
  if (!appBaseUrl || !hmacSecret) throw directErr;
  upload = await uploadViaProxy();
}

// Resolve concept id if missing
if (!conceptId && clientEmail) {
  const rows = await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?select=id,status,client_email,updated_at,design_spec&status=eq.approved&order=updated_at.desc&limit=10`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      },
    )
  ).json();
  const match = (Array.isArray(rows) ? rows : []).find(
    (r) =>
      String(r.client_email || "").toLowerCase() ===
      String(clientEmail || "").toLowerCase(),
  );
  conceptId = match?.id || (Array.isArray(rows) ? rows[0]?.id : null);
}

if (conceptId) {
  const existing = await (
    await fetch(
      `${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}&select=id,design_spec,summary`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
        },
      },
    )
  ).json();
  const row = Array.isArray(existing) ? existing[0] : null;
  const designSpec = row?.design_spec && typeof row.design_spec === "object"
    ? row.design_spec
    : {};
  const phase1 =
    designSpec.phase1 && typeof designSpec.phase1 === "object"
      ? designSpec.phase1
      : {};

  await fetch(`${supabaseUrl}/rest/v1/design_concepts?id=eq.${conceptId}`, {
    method: "PATCH",
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      "content-type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      status: "approved",
      summary: `Approved design uploaded to WordPress: ${upload.link}`,
      design_spec: {
        ...designSpec,
        phase1: {
          ...phase1,
          approval_status: "approved",
          workflow_status: "approved_uploaded_to_wordpress",
          wordpress_package: pack,
          wordpress_custom_html: pack.custom_html || content,
          wordpress_upload: upload,
          wordpress_page_url: upload.link,
          wordpress_edit_url: upload.editLink,
          wordpress_page_id: upload.pageId,
        },
      },
      updated_at: new Date().toISOString(),
    }),
  });
}

console.log(
  JSON.stringify(
    {
      ok: true,
      executionId: chosenExec,
      conceptId,
      title,
      upload,
    },
    null,
    2,
  ),
);
