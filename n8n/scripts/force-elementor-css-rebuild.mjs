/**
 * Force Elementor Post CSS rebuild for a page after meta was written via REST.
 * Deletes caches and Document::save so direction/gap/align generate real CSS.
 *
 * Usage: node n8n/scripts/force-elementor-css-rebuild.mjs [pageId]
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
const NAME = "AIWP Force Elementor CSS Rebuild (one-shot)";

const code = `
$page_id = ${pageId};
if (!class_exists('\\\\Elementor\\\\Plugin')) {
  update_option('aiwp_css_rebuild_' . $page_id, array('ok' => false, 'err' => 'no_elementor'), false);
  return;
}

delete_post_meta($page_id, '_elementor_element_cache');
delete_post_meta($page_id, '_elementor_css');
delete_post_meta($page_id, '_elementor_page_assets');

$raw = get_post_meta($page_id, '_elementor_data', true);
$elements = is_string($raw) ? json_decode($raw, true) : null;
if (!is_array($elements)) {
  $elements = is_string($raw) ? json_decode(wp_unslash($raw), true) : null;
}
if (!is_array($elements) || !count($elements)) {
  update_option('aiwp_css_rebuild_' . $page_id, array('ok' => false, 'err' => 'no_elements'), false);
  return;
}

// Ensure Elementor Flex Container group keys (name "flex" → flex_direction, etc.).
$walk = function (&$nodes) use (&$walk) {
  foreach ($nodes as &$n) {
    if (!empty($n['settings']) && is_array($n['settings'])) {
      $s = &$n['settings'];
      if (isset($s['direction']) && !isset($s['flex_direction'])) $s['flex_direction'] = $s['direction'];
      if (isset($s['justify_content']) && !isset($s['flex_justify_content'])) $s['flex_justify_content'] = $s['justify_content'];
      if (isset($s['align_items']) && !isset($s['flex_align_items'])) $s['flex_align_items'] = $s['align_items'];
      if (isset($s['gap']) && !isset($s['flex_gap'])) $s['flex_gap'] = $s['gap'];
      if (isset($s['wrap']) && !isset($s['flex_wrap'])) $s['flex_wrap'] = $s['wrap'];
      unset($s['direction'], $s['justify_content'], $s['align_items'], $s['gap'], $s['wrap']);
    }
    if (!empty($n['elements']) && is_array($n['elements'])) {
      $walk($n['elements']);
    }
  }
};
$walk($elements);

update_post_meta($page_id, '_elementor_data', wp_slash(wp_json_encode($elements)));
update_post_meta($page_id, '_elementor_edit_mode', 'builder');
update_post_meta($page_id, '_elementor_template_type', 'wp-page');
if (defined('ELEMENTOR_VERSION')) {
  update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
}

$document = \\\\Elementor\\\\Plugin::$instance->documents->get($page_id);
$save = 'no_document';
if ($document && method_exists($document, 'save')) {
  $result = $document->save(array('elements' => $elements));
  $save = is_wp_error($result) ? $result->get_error_message() : 'ok';
}

if (class_exists('\\\\Elementor\\\\Core\\\\Files\\\\CSS\\\\Post')) {
  $css = \\\\Elementor\\\\Core\\\\Files\\\\CSS\\\\Post::create($page_id);
  if ($css) {
    $css->delete();
    $css->update();
  }
}

if (isset(\\\\Elementor\\\\Plugin::$instance->files_manager) && method_exists(\\\\Elementor\\\\Plugin::$instance->files_manager, 'clear_cache')) {
  \\\\Elementor\\\\Plugin::$instance->files_manager->clear_cache();
}

$sample = null;
foreach ($elements as $el) {
  if (!empty($el['settings']['direction'])) {
    $sample = array('title' => isset($el['settings']['_title']) ? $el['settings']['_title'] : '', 'direction' => $el['settings']['direction']);
    break;
  }
}

update_option('aiwp_css_rebuild_' . $page_id, array(
  'ok' => $save === 'ok',
  'save' => $save,
  'at' => gmdate('c'),
  'count' => count($elements),
  'sample' => $sample,
), false);

wp_update_post(array(
  'ID' => $page_id,
  'post_excerpt' => wp_json_encode(array('save' => $save, 'css_rebuild' => true, 'at' => gmdate('c'))),
));
`;

async function main() {
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  const existing = (Array.isArray(list) ? list : []).filter((s) =>
    String(s.name || "").includes("AIWP Force Elementor CSS Rebuild"),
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
      desc: `Force CSS rebuild for page ${pageId}`,
      code: code.trim(),
      scope: "global",
      active: false,
      tags: ["aiwp", "elementor", "oneshot"],
    }),
  });
  const created = await cre.json();
  if (!created.id) {
    console.error(created);
    throw new Error("snippet create failed");
  }

  await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/activate`,
    { method: "POST", headers, body: "{}" },
  );

  await fetch(`${base}/?aiwp_css_rebuild=${Date.now()}`, { headers });
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
    headers,
  });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_css_rebuild2=${Date.now()}`);

  // Deactivate one-shot
  await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/deactivate`,
    { method: "POST", headers, body: "{}" },
  );

  const opt = await (
    await fetch(
      `${base}/wp-json/wp/v2/settings`,
      { headers },
    ).catch(() => null)
  );

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let excerpt = page.excerpt?.raw || "";
  try {
    excerpt = JSON.parse(String(excerpt).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* keep */
  }

  console.log(
    JSON.stringify(
      {
        snippetId: created.id,
        excerpt,
        public: page.link,
        tip: "Hard-refresh public page; check --flex-direction: column in post CSS",
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
