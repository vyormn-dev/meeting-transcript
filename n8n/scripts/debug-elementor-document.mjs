/**
 * Register aiwp/v1/elementor-debug/{id} and print document state.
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
add_action('rest_api_init', function () {
  register_rest_route('aiwp/v1', '/elementor-debug/(?P<id>\\\\d+)', array(
    'methods' => 'GET',
    'permission_callback' => function () {
      return current_user_can('edit_pages');
    },
    'callback' => function (\$req) {
      \$id = (int) \$req['id'];
      \$raw = get_post_meta(\$id, '_elementor_data', true);
      \$decoded = null;
      if (is_string(\$raw)) {
        \$decoded = json_decode(\$raw, true);
        if (!is_array(\$decoded)) {
          \$decoded = json_decode(wp_unslash(\$raw), true);
        }
      } elseif (is_array(\$raw)) {
        \$decoded = \$raw;
      }
      \$cache = get_post_meta(\$id, '_elementor_element_cache', true);
      \$doc_elements = null;
      \$doc_error = null;
      if (class_exists('\\\\Elementor\\\\Plugin')) {
        try {
          \$doc = \\\\Elementor\\\\Plugin::\$instance->documents->get(\$id);
          if (\$doc && method_exists(\$doc, 'get_elements_data')) {
            \$doc_elements = \$doc->get_elements_data();
          }
        } catch (\\\\Throwable \$e) {
          \$doc_error = \$e->getMessage();
        }
      }
      \$types = function (\$arr) {
        if (!is_array(\$arr)) return null;
        return array_map(function (\$e) {
          return isset(\$e['elType']) ? \$e['elType'] : null;
        }, \$arr);
      };
      return array(
        'edit_mode' => get_post_meta(\$id, '_elementor_edit_mode', true),
        'version' => get_post_meta(\$id, '_elementor_version', true),
        'template_type' => get_post_meta(\$id, '_elementor_template_type', true),
        'raw_type' => gettype(\$raw),
        'raw_len' => is_string(\$raw) ? strlen(\$raw) : 0,
        'decoded_count' => is_array(\$decoded) ? count(\$decoded) : null,
        'decoded_types' => \$types(\$decoded),
        'json_last_error' => json_last_error_msg(),
        'element_cache_type' => gettype(\$cache),
        'element_cache_preview' => is_string(\$cache)
          ? substr(\$cache, 0, 240)
          : (is_array(\$cache) ? \$cache : \$cache),
        'doc_count' => is_array(\$doc_elements) ? count(\$doc_elements) : null,
        'doc_types' => \$types(\$doc_elements),
        'doc_error' => \$doc_error,
        'experiments' => array(
          'v4' => get_option('elementor_experiment-e_opt_in_v4'),
          'atomic' => get_option('elementor_experiment-e_atomic_elements'),
          'container' => get_option('elementor_experiment-container'),
        ),
      );
    },
  ));
});
`;

async function main() {
  const autos = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}/autosaves`, { headers })
  ).json();
  console.log(
    "autosaves",
    Array.isArray(autos)
      ? autos.map((a) => ({
          id: a.id,
          modified: a.modified,
          metaKeys: a.meta ? Object.keys(a.meta) : null,
          editMode: a.meta?._elementor_edit_mode,
          dataLen: String(a.meta?._elementor_data || "").length,
        }))
      : autos,
  );

  const list = await (
    await fetch(`${base}/wp-json/code-snippets/v1/snippets?per_page=100`, {
      headers,
    })
  ).json();
  const existing = (Array.isArray(list) ? list : []).find(
    (s) => s.name === "AIWP Elementor Debug REST",
  );
  let id = existing?.id;
  const payload = {
    name: "AIWP Elementor Debug REST",
    desc: "Debug elementor document state",
    code: code.trim(),
    scope: "global",
    active: true,
    tags: ["aiwp"],
  };
  if (id) {
    const u = await fetch(`${base}/wp-json/code-snippets/v1/snippets/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload),
    });
    const t = await u.text();
    console.log("updateDebug", u.status, t.slice(0, 200));
  } else {
    const c = await fetch(`${base}/wp-json/code-snippets/v1/snippets`, {
      method: "POST",
      headers,
      body: JSON.stringify({ ...payload, active: false }),
    });
    const b = await c.json();
    id = b.id;
    console.log("createDebug", c.status, id, b.code_error);
  }
  await fetch(`${base}/wp-json/code-snippets/v1/snippets/${id}/activate`, {
    method: "POST",
    headers,
    body: "{}",
  });

  // Trigger load
  await fetch(`${base}/?aiwp_dbg=${Date.now()}`);

  const dbg = await fetch(
    `${base}/wp-json/aiwp/v1/elementor-debug/${pageId}`,
    { headers },
  );
  console.log("debug", dbg.status, await dbg.text());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
