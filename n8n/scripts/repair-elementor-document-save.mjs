/**
 * Force Elementor to re-save page document (sets version, regenerates CSS)
 * via a one-shot Code Snippet, then clear Elementor cache.
 *
 * Usage: node n8n/scripts/repair-elementor-document-save.mjs [pageId]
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
const NAME = "AIWP Elementor Document Resave (one-shot)";

const code = `
$page_id = ${pageId};
if (!class_exists('\\Elementor\\Plugin')) {
  return;
}
$documents = \\Elementor\\Plugin::$instance->documents;
if (!$documents || !method_exists($documents, 'get')) {
  return;
}
$document = $documents->get($page_id);
if (!$document) {
  return;
}
$raw = get_post_meta($page_id, '_elementor_data', true);
$elements = is_string($raw) ? json_decode($raw, true) : null;
if (!is_array($elements) || !count($elements)) {
  return;
}
if (method_exists($document, 'save')) {
  $document->save(array('elements' => $elements));
}
if (defined('ELEMENTOR_VERSION')) {
  update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
}
update_post_meta($page_id, '_elementor_edit_mode', 'builder');
update_post_meta($page_id, '_elementor_template_type', 'wp-page');
if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
  \\Elementor\\Plugin::$instance->files_manager->clear_cache();
}
update_option('aiwp_elementor_resave_done_' . $page_id, gmdate('c'), false);
`;

async function main() {
  // Deactivate/remove previous one-shot
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  const existing = (Array.isArray(list) ? list : []).filter((s) =>
    String(s.name || "").includes("AIWP Elementor Document Resave"),
  );
  for (const s of existing) {
    if (s.active) {
      await fetch(
        `${base}/wp-json/code-snippets/v1/snippets/${s.id}/deactivate`,
        { method: "POST", headers, body: "{}" },
      );
    }
    await fetch(`${base}/wp-json/code-snippets/v1/snippets/${s.id}`, {
      method: "DELETE",
      headers,
    });
  }

  const cre = await fetch(`${base}/wp-json/code-snippets/v1/snippets`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: NAME,
      desc: `One-shot resave of page ${pageId} through Elementor document API.`,
      code: code.trim(),
      scope: "global",
      active: false,
      tags: ["aiwp", "elementor", "oneshot"],
    }),
  });
  const created = await cre.json();
  console.log("create", cre.status, {
    id: created.id,
    code_error: created.code_error,
  });
  if (!created.id) throw new Error("snippet create failed");

  const act = await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/activate`,
    { method: "POST", headers, body: "{}" },
  );
  console.log("activate", act.status, await act.text());

  // Trigger frontend + REST so snippet runs
  await fetch(`${base}/?aiwp_resave=${pageId}`, { headers });
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });

  // Clear Elementor cache endpoint
  const cacheDel = await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  console.log("cacheDelete", cacheDel.status, (await cacheDel.text()).slice(0, 200));

  // Read back
  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  const done = await (
    await fetch(
      `${base}/wp-json/wp/v2/settings`,
      { headers },
    ).catch(() => null)
  );

  // Options aren't in that endpoint; check meta
  console.log({
    editMode: page.meta?._elementor_edit_mode,
    version: page.meta?._elementor_version,
    dataBytes: String(page.meta?._elementor_data || "").length,
    elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
  });

  // Deactivate one-shot to avoid re-running
  await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/deactivate`,
    { method: "POST", headers, body: "{}" },
  );
  console.log("deactivated one-shot", created.id);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
