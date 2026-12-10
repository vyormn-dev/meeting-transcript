/**
 * Rebuild WP page as native Elementor widgets (heading/button/image/text)
 * so buttons are editable as Button widgets, not full HTML.
 *
 * Usage: node n8n/scripts/republish-native-elementor.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNativeElementorPayload } from "./lib/html-to-elementor-native.mjs";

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

function collectHtmlFromElementor(elements, into = { css: "", parts: [] }) {
  for (const el of elements || []) {
    if (el.widgetType === "html" && el.settings?.html) {
      const html = String(el.settings.html);
      if (html.includes("aiwp-prototype-css") || html.includes("<style")) {
        into.css += html;
      } else if (!html.includes("AIWP ELEMENTOR MARKER")) {
        into.parts.push(html);
      }
    }
    if (Array.isArray(el.elements)) collectHtmlFromElementor(el.elements, into);
  }
  return into;
}

async function main() {
  const plugs = await (
    await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
  ).json();
  const version =
    (Array.isArray(plugs) ? plugs : []).find((p) =>
      String(p.plugin || "").toLowerCase().startsWith("elementor/"),
    )?.version || "4.4.3";

  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  if (!page?.id) throw new Error(`Page ${pageId} not found`);

  const raw = JSON.parse(page.meta?._elementor_data || "[]");
  const collected = collectHtmlFromElementor(raw);
  if (!collected.parts.length && !collected.css) {
    throw new Error("No HTML source found on page to convert");
  }

  const prototypeHtml = `<!doctype html><html><head><meta charset="utf-8"/>${collected.css}</head><body>${collected.parts.join("\n")}</body></html>`;

  const title =
    typeof page.title === "object"
      ? page.title.raw || page.title.rendered || "Website Design"
      : String(page.title || "Website Design");

  const { payload, converted } = buildNativeElementorPayload({
    title,
    html: prototypeHtml,
    status: page.status || "publish",
    template: wp.wordpressPageTemplate || "no-title",
    elementorVersion: version,
  });

  console.log({
    nativeWidgets: converted.nativeWidgets,
    htmlFallbacks: converted.htmlFallbacks,
    sections: converted.sections.map((s) => ({
      label: s.label,
      widgets: s.widgets,
    })),
  });

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await upd.json();
  if (!upd.ok) {
    console.error(body);
    throw new Error(`Update failed HTTP ${upd.status}`);
  }

  // Trigger Document::save via maintainer snippet
  await fetch(`${base}/?aiwp_native=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_native2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let excerpt = after.excerpt?.raw || "";
  try {
    excerpt = JSON.parse(String(excerpt).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* ignore */
  }

  const data = JSON.parse(after.meta?._elementor_data || "[]");
  const widgetTypes = [];
  const walk = (nodes) => {
    for (const n of nodes || []) {
      if (n.widgetType) widgetTypes.push(n.widgetType);
      walk(n.elements);
    }
  };
  walk(data);

  const counts = widgetTypes.reduce((acc, t) => {
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});

  console.log(
    JSON.stringify(
      {
        ok: true,
        pageId,
        widgetCounts: counts,
        excerptSave: excerpt?.save || null,
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        tip: "Reopen Elementor + Ctrl+F5. Click a Button widget — settings panel should show Text/Link, not HTML code.",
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
