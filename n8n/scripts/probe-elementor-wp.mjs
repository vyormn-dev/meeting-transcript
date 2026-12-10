/**
 * Probe WordPress for Elementor availability and meta write options.
 * Does not print secrets.
 */
import fs from "node:fs";

const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");
const headers = { Authorization: auth, Accept: "application/json" };

const root = await (await fetch(`${base}/wp-json/`, { headers })).json();
const namespaces = root.namespaces || [];
const elementorNs = namespaces.filter((n) => /elementor/i.test(n));

let plugins = null;
let pluginsError = null;
try {
  const res = await fetch(`${base}/wp-json/wp/v2/plugins`, { headers });
  const body = await res.json();
  if (!res.ok) pluginsError = { status: res.status, body };
  else {
    plugins = (body || [])
      .filter((p) => /elementor|woo/i.test(`${p.plugin || ""} ${p.name || ""}`))
      .map((p) => ({ plugin: p.plugin, status: p.status, name: p.name }));
  }
} catch (e) {
  pluginsError = String(e?.message || e);
}

// Inspect page schema for meta support
const types = await (
  await fetch(`${base}/wp-json/wp/v2/types/pages`, { headers })
).json();
const pageSchema = await (
  await fetch(`${base}/wp-json/wp/v2/pages?context=edit&per_page=1`, {
    headers,
  })
).json();
const sample = Array.isArray(pageSchema) ? pageSchema[0] : null;

// Try options endpoint / elementor routes
const elRoutes = {};
for (const ns of elementorNs) {
  try {
    const r = await (await fetch(`${base}/wp-json/${ns}`, { headers })).json();
    elRoutes[ns] = Object.keys(r.routes || {}).slice(0, 30);
  } catch (e) {
    elRoutes[ns] = String(e?.message || e);
  }
}

console.log(
  JSON.stringify(
    {
      base,
      namespaces,
      elementorNs,
      plugins,
      pluginsError,
      pageRestBase: types?.rest_base || null,
      sampleMetaKeys: sample?.meta ? Object.keys(sample.meta) : null,
      sampleHasElementorEditMode: sample?.meta
        ? "_elementor_edit_mode" in sample.meta
        : null,
      elRoutes,
    },
    null,
    2,
  ),
);
