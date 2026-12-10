/**
 * Strip <script> from Elementor HTML widgets (they crash Elementor preview iframe),
 * keep CSS + markup, preserve heading marker, Document::save via maintainer snippet.
 *
 * Usage: node n8n/scripts/sanitize-elementor-html-widgets.mjs [pageId]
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

function sanitizeHtml(html) {
  let out = String(html || "");
  out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  out = out.replace(/\son\w+\s*=\s*(['"]).*?\1/gi, "");
  // Multipage shells hide inactive pages — force all .page visible in Elementor canvas.
  if (out.includes("aiwp-prototype-css") || out.includes(".page{display:none")) {
    out +=
      "\n<style id=\"aiwp-elementor-force-visible\">.page{display:block!important}</style>\n";
  }
  return out;
}

function walkSanitize(nodes) {
  if (!Array.isArray(nodes)) return nodes;
  return nodes.map((node) => {
    const next = { ...node, settings: { ...(node.settings || {}) } };
    if (next.widgetType === "html" && next.settings.html) {
      next.settings.html = sanitizeHtml(next.settings.html);
    }
    if (Array.isArray(next.elements)) {
      next.elements = walkSanitize(next.elements);
    }
    return next;
  });
}

async function main() {
  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let elements = JSON.parse(page.meta?._elementor_data || "[]");
  elements = walkSanitize(elements);

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      content: "",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_data: JSON.stringify(elements),
      },
    }),
  });
  console.log("write", upd.status);

  // Bounce the maintainer snippet (id 8) by hitting front
  await fetch(`${base}/?aiwp_sanitize=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_sanitize2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  const data = JSON.parse(after.meta?._elementor_data || "[]");
  let scriptLeft = 0;
  const countScripts = (nodes) => {
    for (const n of nodes || []) {
      if (n.widgetType === "html" && /<script/i.test(n.settings?.html || "")) {
        scriptLeft++;
      }
      countScripts(n.elements);
    }
  };
  countScripts(data);

  let excerptDebug = after.excerpt?.raw || "";
  try {
    excerptDebug = JSON.parse(String(excerptDebug).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* ignore */
  }

  console.log(
    JSON.stringify(
      {
        containers: data.length,
        scriptWidgetsLeft: scriptLeft,
        firstTitle: data[0]?.elements?.[0]?.settings?.title || null,
        excerptDebug,
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        public: after.link,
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
