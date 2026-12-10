/**
 * Fix blank Elementor editor:
 * - Rebuild as classic section > column > HTML (not Flexbox container)
 * - Clear _elementor_element_cache
 * - Force Elementor Document::save()
 *
 * Usage: node n8n/scripts/fix-elementor-blank-editor.mjs [pageId]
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
const SNIPPET_NAME = "AIWP Fix Elementor Blank Editor";

async function main() {
  const plugs = await (
    await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
  ).json();
  const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  const version = el?.version || "3.32.0";

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  if (!page?.id) throw new Error(`Page ${pageId} not found`);

  let raw;
  try {
    raw = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    throw new Error("Invalid _elementor_data");
  }
  if (!Array.isArray(raw) || !raw.length) {
    throw new Error("No Elementor data to rebuild — republish from prototype first");
  }

  const rebuilt = rebuildFromExistingElementorData(raw, { layout: "section" });
  console.log({
    from: raw.map((e) => e.elType),
    to: rebuilt.elements.map((e) => e.elType),
    sections: rebuilt.sections.length,
    version,
  });

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_version: version,
        _elementor_page_settings: {},
        _elementor_data: JSON.stringify(rebuilt.elements),
      },
    }),
  });
  const updBody = await upd.json();
  console.log("restWrite", {
    ok: upd.ok,
    status: upd.status,
    editMode: updBody.meta?._elementor_edit_mode,
    topTypes: (() => {
      try {
        return JSON.parse(updBody.meta?._elementor_data || "[]").map((e) => e.elType);
      } catch {
        return [];
      }
    })(),
  });

  // One-shot PHP: clear element cache + Document::save
  const code = `
$page_id = ${pageId};
if (!class_exists('\\Elementor\\Plugin')) { return; }

// Critical: empty element cache makes editor/frontend look blank.
delete_post_meta($page_id, '_elementor_element_cache');
delete_post_meta($page_id, '_elementor_css');

$raw = get_post_meta($page_id, '_elementor_data', true);
$elements = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : null);
if (!is_array($elements)) { return; }

if (defined('ELEMENTOR_VERSION')) {
  update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
}
update_post_meta($page_id, '_elementor_edit_mode', 'builder');
update_post_meta($page_id, '_elementor_template_type', 'wp-page');

$documents = \\Elementor\\Plugin::$instance->documents;
if ($documents && method_exists($documents, 'get')) {
  $document = $documents->get($page_id);
  if ($document && method_exists($document, 'save')) {
    $document->save(array('elements' => $elements));
  }
}

if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
  \\Elementor\\Plugin::$instance->files_manager->clear_cache();
}

// Ensure Container experiment does not matter — we use classic sections.
update_option('aiwp_blank_editor_fixed_' . $page_id, gmdate('c') . '|sections=' . count($elements), false);
`;

  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  for (const s of Array.isArray(list) ? list : []) {
    if (!String(s.name || "").includes("AIWP Fix Elementor Blank")) continue;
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
      name: SNIPPET_NAME,
      desc: `Clear element cache and Document::save for page ${pageId}`,
      code: code.trim(),
      scope: "global",
      active: false,
      tags: ["aiwp", "elementor", "oneshot"],
    }),
  });
  const created = await cre.json();
  console.log("snippet", cre.status, {
    id: created.id,
    code_error: created.code_error,
  });
  if (!created.id) throw new Error("snippet create failed");

  const act = await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/activate`,
    { method: "POST", headers, body: "{}" },
  );
  console.log("activate", act.status, await act.text());

  // Trigger execution
  await fetch(`${base}/?aiwp_fix_blank=${pageId}&t=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });

  const cacheDel = await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  console.log("cacheDelete", cacheDel.status);

  await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${created.id}/deactivate`,
    { method: "POST", headers, body: "{}" },
  );

  const check = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let elements = [];
  try {
    elements = JSON.parse(check.meta?._elementor_data || "[]");
  } catch {
    elements = [];
  }
  const publicHtml = await (await fetch(check.link + `?nocache=${Date.now()}`)).text();

  console.log(
    JSON.stringify(
      {
        ok: true,
        pageId,
        layout: elements.map((e) => e.elType),
        sectionCount: elements.length,
        hasColumn: elements.some((e) =>
          (e.elements || []).some((c) => c.elType === "column"),
        ),
        publicHasDesign: /Homes Ready for You|Meant to Live|Prestige/i.test(
          publicHtml,
        ),
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        note: "Gutenberg (action=edit) stays empty. Open action=elementor URL to see sections.",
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
