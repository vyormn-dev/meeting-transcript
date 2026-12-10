/**
 * Diagnose why Elementor canvas is blank, then rebuild as Elementor 4 containers
 * and force Document::save + cache purge via Code Snippet.
 *
 * Usage: node n8n/scripts/diagnose-and-fix-elementor-canvas.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rebuildFromExistingElementorData } from "./lib/html-to-elementor.mjs";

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

async function getPage() {
  return (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
}

async function main() {
  const plugs = await (
    await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
  ).json();
  const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  const version = el?.version || "4.4.3";

  // Experiment states
  const experiments = {};
  for (const key of [
    "e_opt_in_v4",
    "e_atomic_elements",
    "container",
    "nested-elements",
  ]) {
    const r = await fetch(
      `${base}/wp-json/elementor/v1/settings/elementor_experiment-${key}`,
      { headers },
    );
    const t = await r.text();
    try {
      experiments[key] = JSON.parse(t)?.data?.value;
    } catch {
      experiments[key] = t.slice(0, 80);
    }
  }

  let page = await getPage();
  let raw;
  try {
    raw = JSON.parse(page.meta?._elementor_data || "[]");
  } catch (e) {
    throw new Error(`_elementor_data parse fail: ${e.message}`);
  }

  // Read element cache via a probe snippet output option if needed — REST won't show unregistered meta.
  console.log(
    JSON.stringify(
      {
        version,
        experiments,
        editMode: page.meta?._elementor_edit_mode,
        templateType: page.meta?._elementor_template_type,
        dataBytes: String(page.meta?._elementor_data || "").length,
        topTypes: raw.map((e) => e.elType),
        firstKeys: raw[0] ? Object.keys(raw[0]) : [],
        firstChild: raw[0]?.elements?.[0]
          ? {
              elType: raw[0].elements[0].elType,
              widgetType: raw[0].elements[0].widgetType,
              hasHtml: Boolean(raw[0].elements[0].settings?.html),
            }
          : null,
      },
      null,
      2,
    ),
  );

  // Force container experiment ON (Elementor 4 editor prefers containers; sections may not paint).
  const enableContainerCode = `
update_option('elementor_experiment-container', 'active');
update_option('elementor_experiment-nested-elements', 'active');
update_option('elementor_experiment-e_opt_in_v4', 'inactive');
update_option('elementor_experiment-e_atomic_elements', 'inactive');
`;

  // Rebuild as containers
  const rebuilt = rebuildFromExistingElementorData(raw, { layout: "container" });
  // Ensure container settings are Elementor-4 friendly
  for (const el of rebuilt.elements) {
    el.settings = {
      ...(el.settings || {}),
      flex_direction: "column",
      content_width: "full",
      flex_gap: { size: 0, unit: "px", isLinked: true },
      padding: {
        unit: "px",
        top: "0",
        right: "0",
        bottom: "0",
        left: "0",
        isLinked: true,
      },
    };
  }

  console.log("rebuilt", {
    count: rebuilt.elements.length,
    types: rebuilt.elements.map((e) => e.elType),
    htmlBytes: rebuilt.sections.reduce((n, s) => n + (s.bytes || 0), 0),
  });

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      status: "publish",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_version: version,
        _elementor_page_settings: {
          hide_title: "yes",
        },
        _elementor_data: JSON.stringify(rebuilt.elements),
      },
    }),
  });
  console.log("restWrite", upd.status);

  // PHP one-shot: enable container, clear caches, Document::save with decoded elements
  const elementsJson = JSON.stringify(rebuilt.elements).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  // Better: pass via option to avoid escaping hell
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_data: JSON.stringify(rebuilt.elements),
      },
    }),
  });

  const code = `
${enableContainerCode}
$page_id = ${pageId};

// Drop stale empty render cache (this alone can blank the editor).
delete_post_meta($page_id, '_elementor_element_cache');
delete_post_meta($page_id, '_elementor_css');
delete_post_meta($page_id, '_elementor_page_assets');

$raw = get_post_meta($page_id, '_elementor_data', true);
if (is_string($raw)) {
  // Elementor sometimes expects slashed storage; normalize.
  $elements = json_decode($raw, true);
  if (!is_array($elements)) {
    $elements = json_decode(wp_unslash($raw), true);
  }
} else {
  $elements = is_array($raw) ? $raw : null;
}

if (!is_array($elements) || !count($elements)) {
  update_option('aiwp_canvas_fix_error', 'no_elements_on_' . $page_id, false);
  return;
}

// Re-write meta the same way Elementor does.
$json = wp_json_encode($elements);
update_post_meta($page_id, '_elementor_data', wp_slash($json));
update_post_meta($page_id, '_elementor_edit_mode', 'builder');
update_post_meta($page_id, '_elementor_template_type', 'wp-page');
if (defined('ELEMENTOR_VERSION')) {
  update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
}

if (class_exists('\\Elementor\\Plugin')) {
  $documents = \\Elementor\\Plugin::$instance->documents;
  if ($documents && method_exists($documents, 'get')) {
    $document = $documents->get($page_id);
    if ($document && method_exists($document, 'save')) {
      $saved = $document->save(array(
        'elements' => $elements,
        'settings' => array('post_status' => 'publish'),
      ));
      update_option('aiwp_canvas_fix_saved', is_wp_error($saved) ? $saved->get_error_message() : 'ok:' . gmdate('c'), false);
    } else {
      update_option('aiwp_canvas_fix_saved', 'no_document', false);
    }
  }
  if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
    \\Elementor\\Plugin::$instance->files_manager->clear_cache();
  }
}

update_option('aiwp_canvas_fix_count', count($elements), false);
`;

  const NAME = "AIWP Fix Blank Canvas Save";
  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  for (const s of Array.isArray(list) ? list : []) {
    if (!String(s.name || "").includes("AIWP Fix Blank Canvas")) continue;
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
      desc: "Enable containers, clear element cache, Document::save for AIWP page",
      code: code.trim(),
      scope: "global",
      active: false,
      tags: ["aiwp", "elementor", "oneshot"],
    }),
  });
  const created = await cre.json();
  console.log("snippet", {
    id: created.id,
    code_error: created.code_error,
    status: cre.status,
  });
  if (!created.id) throw new Error("snippet failed");

  await fetch(`${base}/wp-json/code-snippets/v1/snippets/${created.id}/activate`, {
    method: "POST",
    headers,
    body: "{}",
  });

  await fetch(`${base}/?aiwp_canvas_fix=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });

  // Read back options via a tiny snippet dump into a page meta we can see… use health by checking data
  page = await getPage();
  let after;
  try {
    after = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    after = [];
  }

  // Deactivate one-shot but keep atomic-disable snippet (id 8) active
  await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/deactivate`,
    { method: "POST", headers, body: "{}" },
  );

  // Re-check experiments
  const experimentsAfter = {};
  for (const key of ["e_opt_in_v4", "e_atomic_elements", "container"]) {
    const r = await fetch(
      `${base}/wp-json/elementor/v1/settings/elementor_experiment-${key}`,
      { headers },
    );
    try {
      experimentsAfter[key] = (await r.json())?.data?.value;
    } catch {
      experimentsAfter[key] = null;
    }
  }

  const publicHtml = await (
    await fetch(`${page.link}?nocache=${Date.now()}`)
  ).text();

  console.log(
    JSON.stringify(
      {
        ok: true,
        experimentsAfter,
        afterTypes: after.map((e) => e.elType),
        afterCount: after.length,
        sampleContainerSettings: after[0]?.settings || null,
        sampleWidget: after[0]?.elements?.[0]
          ? {
              elType: after[0].elements[0].elType,
              widgetType: after[0].elements[0].widgetType,
              htmlBytes: String(after[0].elements[0].settings?.html || "")
                .length,
            }
          : null,
        publicHasDesign: /Homes Ready|Prestige|Meant/i.test(publicHtml),
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        next: "Close Elementor completely, reopen the link, Ctrl+F5. Canvas should show HTML widgets in containers.",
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
