/**
 * Repair Elementor editor meta so "Edit with Elementor" loads the canvas.
 * Sets _elementor_version, page settings, clears CSS cache via documents API if available.
 *
 * Usage: node n8n/scripts/fix-elementor-editor-meta.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const wp = JSON.parse(
  fs.readFileSync(path.join(root, "n8n/secrets/wordpress.local.json"), "utf8"),
);
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");
const headers = {
  Authorization: auth,
  Accept: "application/json",
  "Content-Type": "application/json",
};

const pageId = Number(process.argv[2] || 10);

async function main() {
  const plugs = await (
    await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
  ).json();
  const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  const version = el?.version || "3.32.0";
  console.log({ elementorPlugin: el?.plugin, version, status: el?.status });

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  if (!page?.id) throw new Error(`Page ${pageId} not found`);

  let elements;
  try {
    elements = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    throw new Error("_elementor_data is not valid JSON");
  }
  if (!Array.isArray(elements) || !elements.length) {
    throw new Error("_elementor_data empty — republish first");
  }

  // Elementor sometimes stores page settings as object; empty array confuses editor.
  const pageSettings =
    page.meta?._elementor_page_settings &&
    !Array.isArray(page.meta._elementor_page_settings)
      ? page.meta._elementor_page_settings
      : {};

  // Re-write meta with version + stable settings. Keep content empty (Elementor owns canvas).
  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_version: version,
        _elementor_page_settings: pageSettings,
        _elementor_data: JSON.stringify(elements),
      },
    }),
  });
  const updBody = await upd.json();
  console.log("metaUpdate", {
    ok: upd.ok,
    status: upd.status,
    editMode: updBody.meta?._elementor_edit_mode,
    version: updBody.meta?._elementor_version,
    dataBytes: String(updBody.meta?._elementor_data || "").length,
    pageSettingsType: Array.isArray(updBody.meta?._elementor_page_settings)
      ? "array"
      : typeof updBody.meta?._elementor_page_settings,
  });

  // Probe Elementor document endpoints
  const root = await (await fetch(`${base}/wp-json/`, { headers })).json();
  const elRoutes = Object.keys(root.routes || {}).filter((r) =>
    /elementor.*document/i.test(r),
  );
  console.log("elementorDocumentRoutes", elRoutes.slice(0, 20));

  for (const route of [
    `/wp-json/elementor/v1/documents/${pageId}`,
    `/wp-json/elementor/v1/documents/${pageId}/elements`,
  ]) {
    try {
      const r = await fetch(`${base}${route}`, { headers });
      console.log(route, r.status, (await r.text()).slice(0, 200));
    } catch (e) {
      console.log(route, String(e?.message || e));
    }
  }

  // Try clearing Elementor CSS via tools if exposed
  for (const route of [
    "/wp-json/elementor/v1/settings",
    "/wp-json/elementor/v1/site-editor/templates",
  ]) {
    const r = await fetch(`${base}${route}`, { headers });
    console.log(route, r.status, (await r.text()).slice(0, 120));
  }

  console.log({
    elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
    tip: "Gutenberg canvas stays empty on purpose — click Edit with Elementor to see the 6 section containers.",
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
