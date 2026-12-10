/**
 * Rewrite maintainer snippet to run AFTER Elementor loads (elementor/loaded),
 * so Document::save actually runs and editor can read a proper document.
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

const code = `
update_option('elementor_experiment-e_opt_in_v4', 'inactive');
update_option('elementor_experiment-e_atomic_elements', 'inactive');
update_option('elementor_experiment-container', 'active');
update_option('elementor_experiment-nested-elements', 'active');

/**
 * Must run after Elementor boots — snippets often execute before class Elementor\\Plugin exists.
 */
add_action('elementor/loaded', function () {
  static $done = false;
  if ($done) return;
  $done = true;

  $page_id = ${pageId};
  delete_post_meta($page_id, '_elementor_element_cache');
  delete_post_meta($page_id, '_elementor_css');
  delete_post_meta($page_id, '_elementor_page_assets');

  $raw = get_post_meta($page_id, '_elementor_data', true);
  $elements = is_string($raw) ? json_decode($raw, true) : null;
  if (!is_array($elements)) {
    $elements = is_string($raw) ? json_decode(wp_unslash($raw), true) : null;
  }

  $debug = array(
    'at' => gmdate('c'),
    'hook' => 'elementor/loaded',
    'plugin' => class_exists('\\Elementor\\Plugin'),
    'count' => is_array($elements) ? count($elements) : -1,
    'types' => is_array($elements) ? array_values(array_map(function ($e) {
      return isset($e['elType']) ? $e['elType'] : '?';
    }, $elements)) : array(),
  );

  if (!is_array($elements) || !count($elements)) {
    $debug['save'] = 'no_elements';
    wp_update_post(array('ID' => $page_id, 'post_excerpt' => wp_json_encode($debug)));
    return;
  }

  $json = wp_json_encode($elements);
  update_post_meta($page_id, '_elementor_data', wp_slash($json));
  update_post_meta($page_id, '_elementor_edit_mode', 'builder');
  update_post_meta($page_id, '_elementor_template_type', 'wp-page');
  if (defined('ELEMENTOR_VERSION')) {
    update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
  }

  $documents = \\Elementor\\Plugin::$instance->documents;
  if ($documents && method_exists($documents, 'get')) {
    $document = $documents->get($page_id);
    if ($document && method_exists($document, 'save')) {
      $result = $document->save(array('elements' => $elements));
      $debug['save'] = is_wp_error($result) ? $result->get_error_message() : 'ok';
      if (method_exists($document, 'get_elements_data')) {
        $after = $document->get_elements_data();
        $debug['doc_count'] = is_array($after) ? count($after) : -1;
      }
    } else {
      $debug['save'] = 'no_document';
    }
  } else {
    $debug['save'] = 'no_documents_api';
  }

  if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
    \\Elementor\\Plugin::$instance->files_manager->clear_cache();
  }

  wp_update_post(array(
    'ID' => $page_id,
    'post_excerpt' => wp_json_encode($debug),
  ));
}, 20);

// Also run late on init if Elementor is up but save has not succeeded yet.
add_action('init', function () {
  if (!class_exists('\\Elementor\\Plugin')) return;
  $page_id = ${pageId};
  $excerpt = get_post_field('post_excerpt', $page_id);
  if (is_string($excerpt) && strpos($excerpt, '"save":"ok"') !== false) {
    return;
  }
  if (!did_action('elementor/loaded')) return;
  // Call save logic directly once.
  delete_post_meta($page_id, '_elementor_element_cache');
  $raw = get_post_meta($page_id, '_elementor_data', true);
  $elements = is_string($raw) ? json_decode($raw, true) : null;
  if (!is_array($elements)) return;
  $document = \\Elementor\\Plugin::$instance->documents->get($page_id);
  if ($document && method_exists($document, 'save')) {
    $document->save(array('elements' => $elements));
    wp_update_post(array(
      'ID' => $page_id,
      'post_excerpt' => wp_json_encode(array(
        'at' => gmdate('c'),
        'hook' => 'init',
        'save' => 'ok',
        'doc_count' => method_exists($document, 'get_elements_data') ? count($document->get_elements_data()) : -1,
      )),
    ));
  }
}, 100);
`;

async function main() {
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  const snip = (Array.isArray(list) ? list : []).find(
    (s) => s.name === "AIWP Disable Elementor Atomic V4",
  );
  if (!snip?.id) throw new Error("maintainer snippet not found");

  const u = await fetch(`${base}/wp-json/code-snippets/v1/snippets/${snip.id}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({
      name: snip.name,
      desc: "Disable Atomic V4; after Elementor loads, Document::save AIWP page.",
      code: code.trim(),
      scope: "global",
      active: true,
      tags: ["aiwp", "elementor"],
    }),
  });
  console.log("update", u.status, (await u.text()).slice(0, 200));
  await fetch(`${base}/wp-json/code-snippets/v1/snippets/${snip.id}/activate`, {
    method: "POST",
    headers,
    body: "{}",
  });

  await fetch(`${base}/?aiwp_hook_save=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_hook_save2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let excerpt = after.excerpt?.raw || "";
  try {
    excerpt = JSON.parse(String(excerpt).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* keep */
  }

  console.log(
    JSON.stringify(
      {
        excerpt,
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        public: after.link,
        tip: "Close Elementor, reopen link, Ctrl+F5. Look for neon green marker heading first.",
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
