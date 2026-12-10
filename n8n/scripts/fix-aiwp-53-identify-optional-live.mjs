/**
 * Make Identify Client optional (empty Supabase lookup must not stop the flow).
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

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
    json = { raw: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const prepareJs = `const ctx = $('Validate Transcript Payload').first().json;
let lookup = {};
try { lookup = $input.first().json; } catch (e) { lookup = {}; }
const rows = Array.isArray(lookup) ? lookup : (lookup && lookup.id ? [lookup] : []);
const client = rows[0] || null;
const generationsFolderId = ctx.generationsFolderId || client?.generations_folder_id || null;
const brandFolderId = ctx.brandFolderId || client?.brand_folder_id || null;
const logosFolderId = ctx.logosFolderId || client?.logos_folder_id || null;
const imagesFolderId = ctx.imagesFolderId || client?.images_folder_id || null;
const contentFolderId = ctx.contentFolderId || client?.content_folder_id || null;
const testimonialsFolderId = ctx.testimonialsFolderId || client?.testimonials_folder_id || null;
if (!generationsFolderId) {
  throw new Error('generations_folder_id missing — cannot save to 08_Website_Generations without creating new client folders.');
}
return [{ json: {
  ...ctx,
  resolvedClientId: ctx.clientId || client?.id || null,
  generationsFolderId,
  brandFolderId,
  logosFolderId,
  imagesFolderId,
  contentFolderId,
  testimonialsFolderId,
  displayName: client?.display_name || null,
}}];`;

const w53 = await api("GET", `/api/v1/workflows/${ID53}`);

const identify = w53.nodes.find((n) => n.name === "Identify Client");
if (!identify) throw new Error("Identify Client missing");
identify.alwaysOutputData = true;
identify.onError = "continueRegularOutput";
identify.continueOnFail = true;
identify.parameters = identify.parameters || {};
identify.parameters.options = {
  ...(identify.parameters.options || {}),
  response: { response: { neverError: true } },
};

const prepare = w53.nodes.find((n) => n.name === "Prepare Client Context");
if (!prepare) throw new Error("Prepare Client Context missing");
prepare.parameters.jsCode = prepareJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w53.name,
  nodes: w53.nodes,
  connections: w53.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    { ok: true, identifyOptional: true, prepareUpdated: true },
    null,
    2,
  ),
);
