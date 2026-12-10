/**
 * 1) Update the known-working Atomic-disable snippet to also:
 *    - wipe element cache
 *    - Document::save page elements
 *    - write debug into post_excerpt (readable via REST)
 * 2) Optionally inject a huge Heading widget so canvas can't be "invisibly styled".
 *
 * Usage: node n8n/scripts/force-elementor-visible-test.mjs [pageId]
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

function eid(seed) {
  let h = 0;
  const s = `aiwp|${seed}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h.toString(16) + "0000000").slice(0, 7);
}

async function main() {
  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let existing = [];
  try {
    existing = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    existing = [];
  }

  // Prepend a glaring heading container so we know if ANY widget paints.
  const marker = {
    id: eid("visible_marker"),
    elType: "container",
    isInner: false,
    settings: {
      flex_direction: "column",
      content_width: "full",
      background_background: "classic",
      background_color: "#111111",
      padding: {
        unit: "px",
        top: "40",
        right: "40",
        bottom: "40",
        left: "40",
        isLinked: true,
      },
    },
    elements: [
      {
        id: eid("visible_heading"),
        elType: "widget",
        widgetType: "heading",
        settings: {
          title: "AIWP ELEMENTOR MARKER — IF YOU SEE THIS, EDITOR WORKS",
          header_size: "h1",
          align: "center",
          title_color: "#39FF14",
        },
        elements: [],
      },
    ],
  };

  // Keep existing design containers (skip if already marked)
  const rest = existing.filter(
    (e) => e?.settings?.aiwp_platform_id !== "visible_marker",
  );
  // Ensure existing are containers with html children
  const elements = [marker, ...rest];

  // Write via REST first
  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      excerpt: "aiwp-pending-debug",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_data: JSON.stringify(elements),
        _elementor_page_settings: { hide_title: "yes" },
      },
    }),
  });
  console.log("restWrite", upd.status);

  const code = `
// Keep Atomic/V4 off; containers on.
update_option('elementor_experiment-e_opt_in_v4', 'inactive');
update_option('elementor_experiment-e_atomic_elements', 'inactive');
update_option('elementor_experiment-container', 'active');
update_option('elementor_experiment-nested-elements', 'active');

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
  'raw_type' => gettype($raw),
  'raw_len' => is_string($raw) ? strlen($raw) : 0,
  'count' => is_array($elements) ? count($elements) : -1,
  'types' => is_array($elements) ? array_values(array_map(function ($e) {
    return isset($e['elType']) ? $e['elType'] : '?';
  }, $elements)) : array(),
  'first_widget' => null,
  'version_meta' => get_post_meta($page_id, '_elementor_version', true),
  'edit_mode' => get_post_meta($page_id, '_elementor_edit_mode', true),
  'experiments' => array(
    'v4' => get_option('elementor_experiment-e_opt_in_v4'),
    'atomic' => get_option('elementor_experiment-e_atomic_elements'),
    'container' => get_option('elementor_experiment-container'),
  ),
);

if (is_array($elements) && isset($elements[0]['elements'][0])) {
  $w = $elements[0]['elements'][0];
  $debug['first_widget'] = array(
    'elType' => isset($w['elType']) ? $w['elType'] : null,
    'widgetType' => isset($w['widgetType']) ? $w['widgetType'] : null,
    'title' => isset($w['settings']['title']) ? $w['settings']['title'] : null,
  );
}

if (is_array($elements) && class_exists('\\Elementor\\Plugin')) {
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
        $debug['doc_types'] = is_array($after) ? array_values(array_map(function ($e) {
          return isset($e['elType']) ? $e['elType'] : '?';
        }, $after)) : array();
      }
    } else {
      $debug['save'] = 'no_document';
    }
  }
  if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
    \\Elementor\\Plugin::$instance->files_manager->clear_cache();
  }
}

// Put debug where REST can read it.
wp_update_post(array(
  'ID' => $page_id,
  'post_excerpt' => wp_json_encode($debug),
));
`;

  // Find Atomic disable snippet (working) or create dedicated maintainer
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  let snip = (Array.isArray(list) ? list : []).find(
    (s) => s.name === "AIWP Disable Elementor Atomic V4",
  );
  const payload = {
    name: "AIWP Disable Elementor Atomic V4",
    desc: "Disable Atomic V4 + maintain AIWP Elementor page save/cache.",
    code: code.trim(),
    scope: "global",
    active: true,
    tags: ["aiwp", "elementor"],
  };

  if (snip?.id) {
    const u = await fetch(
      `${base}/wp-json/code-snippets/v1/snippets/${snip.id}`,
      { method: "PUT", headers, body: JSON.stringify(payload) },
    );
    console.log("updateSnippet", u.status, (await u.text()).slice(0, 180));
    await fetch(
      `${base}/wp-json/code-snippets/v1/snippets/${snip.id}/activate`,
      { method: "POST", headers, body: "{}" },
    );
  } else {
    const c = await fetch(`${base}/wp-json/code-snippets/v1/snippets`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...payload, active: false }),
    });
    const b = await c.json();
    console.log("createSnippet", c.status, b.id, b.code_error);
    await fetch(`${base}/wp-json/code-snippets/v1/snippets/${b.id}/activate`, {
      method: "POST",
      headers,
      body: "{}",
    });
  }

  // Trigger snippet by hitting site + REST
  await fetch(`${base}/?aiwp_force=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  // Second pass — snippet runs again after cache delete
  await fetch(`${base}/?aiwp_force2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();

  let excerptDebug = after.excerpt?.raw || after.excerpt?.rendered || after.excerpt;
  try {
    excerptDebug = JSON.parse(String(excerptDebug).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* keep string */
  }

  let data = [];
  try {
    data = JSON.parse(after.meta?._elementor_data || "[]");
  } catch {
    data = [];
  }

  const publicHtml = await (
    await fetch(`${after.link}?nocache=${Date.now()}`)
  ).text();

  console.log(
    JSON.stringify(
      {
        excerptDebug,
        topTypes: data.map((e) => e.elType),
        firstWidgetType: data[0]?.elements?.[0]?.widgetType || null,
        firstTitle: data[0]?.elements?.[0]?.settings?.title || null,
        publicHasMarker: /AIWP ELEMENTOR MARKER/i.test(publicHtml),
        publicHasDesign: /Homes Ready|Prestige|Meant/i.test(publicHtml),
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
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
