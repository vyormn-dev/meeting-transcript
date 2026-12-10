/**
 * Fix blank public page: prototype .page{display:none} hides WordPress body.page.
 * Patches page Elementor HTML with scoped compat CSS, then Document::save.
 *
 * Usage: node n8n/scripts/_fix-page50-wp-page-collision.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureElementorCompatCss,
  rebuildFromExistingElementorData,
} from "./lib/html-to-elementor.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wp = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../secrets/wordpress.local.json"), "utf8"),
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

const pageId = Number(process.argv[2] || 50);
const SNIPPET_NAME = "AIWP Fix WP page class collision";

function patchTree(nodes) {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map((node) => {
    if (!node || typeof node !== "object") return node;
    const next = { ...node };
    if (next.widgetType === "html" && next.settings?.html) {
      next.settings = {
        ...next.settings,
        html: ensureElementorCompatCss(String(next.settings.html)),
      };
    }
    if (Array.isArray(next.elements)) {
      next.elements = patchTree(next.elements);
    }
    return next;
  });
}

async function main() {
  const plugs = await (await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })).json();
  const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  const version = el?.version || "3.32.0";

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers })
  ).json();
  if (!page?.id) throw new Error(`Page ${pageId} not found`);

  let raw;
  try {
    raw = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    throw new Error("Invalid _elementor_data");
  }
  if (!Array.isArray(raw) || !raw.length) {
    throw new Error("No Elementor data");
  }

  const patched = patchTree(raw);
  const rebuilt = rebuildFromExistingElementorData(patched, { layout: "section" });

  const hasCompat = JSON.stringify(rebuilt.elements).includes("body.page");
  console.log({
    pageId,
    version,
    hasCompat,
    sections: rebuilt.sections.length,
    topTypes: rebuilt.elements.map((e) => e.elType),
  });
  if (!hasCompat) throw new Error("Compat CSS missing after patch");

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_version: version,
        _elementor_page_settings: { hide_title: "yes" },
        _elementor_data: JSON.stringify(rebuilt.elements),
      },
    }),
  });
  const updBody = await upd.json();
  console.log("restWrite", { ok: upd.ok, status: upd.status, id: updBody.id });

  // Force Elementor Document::save + clear CSS cache via Code Snippets if available.
  const code = `
$page_id = ${pageId};
if (!class_exists('\\Elementor\\Plugin')) { return; }
delete_post_meta($page_id, '_elementor_element_cache');
delete_post_meta($page_id, '_elementor_css');
$raw = get_post_meta($page_id, '_elementor_data', true);
$elements = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : null);
if (!is_array($elements)) { return; }
if (defined('ELEMENTOR_VERSION')) {
  update_post_meta($page_id, '_elementor_version', ELEMENTOR_VERSION);
}
update_post_meta($page_id, '_elementor_edit_mode', 'builder');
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
update_option('aiwp_wp_page_collision_fixed_' . $page_id, gmdate('c'), false);
`;

  let snippetOk = false;
  try {
    const list = await (
      await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, { headers })
    ).json();
    if (Array.isArray(list)) {
      for (const s of list) {
        if (!String(s.name || "").includes("AIWP Fix WP page")) continue;
        if (s.active) {
          await fetch(`${base}/wp-json/code-snippets/v1/snippets/${s.id}/deactivate`, {
            method: "POST",
            headers,
            body: "{}",
          });
        }
      }
      const created = await fetch(`${base}/wp-json/code-snippets/v1/snippets`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          name: SNIPPET_NAME,
          code,
          scope: "global",
          active: true,
          priority: 10,
        }),
      });
      const snip = await created.json();
      await fetch(`${base}/?aiwp_fix_collision=${Date.now()}`, {
        headers: { "Cache-Control": "no-cache" },
      });
      if (snip?.id) {
        await fetch(`${base}/wp-json/code-snippets/v1/snippets/${snip.id}/deactivate`, {
          method: "POST",
          headers,
          body: "{}",
        });
      }
      snippetOk = true;
    }
  } catch {
    snippetOk = false;
  }

  const pub = await fetch(`${base}/design-v03-ope-5818-744207/?nocache=${Date.now()}`, {
    headers: { Accept: "text/html", "Cache-Control": "no-cache" },
  });
  const html = await pub.text();
  const check = {
    status: pub.status,
    hasCompat: /body\.page/.test(html),
    hasPrestige: /Prestige/i.test(html),
    hasDisplayNonePage: /\.page\{display:none/.test(html),
    snippetOk,
  };
  console.log("public", check);
  if (!check.hasCompat || !check.hasPrestige) {
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
