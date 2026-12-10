/**
 * Disable Elementor Editor V4 / Atomic Elements so classic section+HTML
 * documents open in the normal Elementor editor (not a blank Atomic canvas).
 *
 * Usage: node n8n/scripts/disable-elementor-atomic-v4.mjs [pageId]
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
const NAME = "AIWP Disable Elementor Atomic V4";

const code = `
// Turn off Editor V4 / Atomic so classic widgets + section/column documents work.
$keys = array(
  'elementor_experiment-e_opt_in_v4',
  'elementor_experiment-editor_v4',
  'elementor_experiment-e_atomic_elements',
  'elementor_experiment-atomic-widgets',
  'elementor_experiment-e_classes',
  'elementor_experiment-e_variables',
  'elementor_experiment-e_variables_manager',
  'elementor_experiment-e_components',
  'elementor_experiment-e_interactions',
);
foreach ($keys as $key) {
  update_option($key, 'inactive');
}

// Keep classic container available if present; our pages use section/column.
if (get_option('elementor_experiment-container') === 'inactive') {
  update_option('elementor_experiment-container', 'active');
}

$page_id = ${pageId};
delete_post_meta($page_id, '_elementor_element_cache');
delete_post_meta($page_id, '_elementor_css');

if (class_exists('\\Elementor\\Plugin')) {
  $raw = get_post_meta($page_id, '_elementor_data', true);
  $elements = is_string($raw) ? json_decode($raw, true) : null;
  if (is_array($elements) && isset(\\Elementor\\Plugin::$instance->documents)) {
    $document = \\Elementor\\Plugin::$instance->documents->get($page_id);
    if ($document && method_exists($document, 'save')) {
      $document->save(array('elements' => $elements));
    }
  }
  if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
    \\Elementor\\Plugin::$instance->files_manager->clear_cache();
  }
}

update_option('aiwp_disabled_atomic_v4', gmdate('c'), false);
`;

async function main() {
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  for (const s of Array.isArray(list) ? list : []) {
    if (!String(s.name || "").includes("AIWP Disable Elementor Atomic")) continue;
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
      desc: "Disable Elementor Atomic/V4 so AIWP classic section pages are editable.",
      code: code.trim(),
      scope: "global",
      active: false,
      tags: ["aiwp", "elementor"],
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

  // Run snippet
  await fetch(`${base}/?aiwp_disable_atomic=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });

  const cacheDel = await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  console.log("cacheDelete", cacheDel.status);

  // Probe experiment options if exposed
  const settingsProbe = [];
  for (const key of [
    "e_opt_in_v4",
    "e_atomic_elements",
    "container",
  ]) {
    const r = await fetch(
      `${base}/wp-json/elementor/v1/settings/elementor_experiment-${key}`,
      { headers },
    );
    settingsProbe.push({
      key,
      status: r.status,
      body: (await r.text()).slice(0, 120),
    });
  }

  // Keep snippet active so V4 stays off across requests (Elementor may re-enable on new installs logic)
  // Actually leave it active — it's idempotent and cheap.

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let elements = [];
  try {
    elements = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    elements = [];
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        atomicDisabledVia: NAME,
        snippetId: created.id,
        snippetLeftActive: true,
        settingsProbe,
        page: {
          id: pageId,
          topTypes: elements.map((e) => e.elType),
          count: elements.length,
        },
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        instruction:
          "Hard refresh Elementor (Ctrl+F5). Sidebar should show Widgets (HTML, Heading…) not only Atomic Elements.",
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
