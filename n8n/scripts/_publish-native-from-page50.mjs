/**
 * Publish a NEW native-Elementor page from page 50's faithful HTML.
 * Does NOT modify page 50.
 *
 * Usage: node n8n/scripts/_publish-native-from-page50.mjs [sourcePageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNativeLiteElementorPayload } from "./lib/html-to-elementor-native-lite.mjs";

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

const sourceId = Number(process.argv[2] || 50);

function collectHtmlWidgets(nodes, out = []) {
  if (!Array.isArray(nodes)) return out;
  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.widgetType === "html" && node.settings?.html) {
      out.push(String(node.settings.html));
    }
    if (Array.isArray(node.elements)) collectHtmlWidgets(node.elements, out);
  }
  return out;
}

function toPrototypeDocument(htmlChunks, title) {
  const joined = htmlChunks.join("\n");
  // Prefer style + body-ish content already present in faithful widget.
  if (/<!doctype|<html[\s>]/i.test(joined)) return joined;
  const styles = [...joined.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map((m) => m[0]);
  const withoutStyles = joined.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "");
  return (
    `<!doctype html><html><head><meta charset="utf-8"/><title>${String(title).replace(/</g, "")}</title>` +
    `${styles.join("\n")}</head><body>${withoutStyles}</body></html>`
  );
}

async function main() {
  const plugs = await (await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })).json();
  const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  const version = el?.version || "3.32.0";

  const source = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${sourceId}?context=edit`, { headers })
  ).json();
  if (!source?.id) throw new Error(`Source page ${sourceId} not found`);

  let raw;
  try {
    raw = JSON.parse(source.meta?._elementor_data || "[]");
  } catch {
    throw new Error("Invalid source _elementor_data");
  }

  const htmlChunks = collectHtmlWidgets(raw);
  if (!htmlChunks.length) throw new Error("No HTML widgets on source page");

  const titleBase =
    typeof source.title === "object"
      ? source.title.raw || source.title.rendered
      : source.title;
  const title = `${String(titleBase || "Website design").trim()} (Native editable)`;
  const prototypeHtml = toPrototypeDocument(htmlChunks, title);
  const slug = `design-native-editable-${Date.now().toString().slice(-6)}`;

  const built = buildNativeLiteElementorPayload({
    title,
    html: prototypeHtml,
    status: "publish",
    slug,
    template: source.template || "no-title",
    elementorVersion: version,
  });

  const buttonCount = (JSON.stringify(built.converted.elements).match(/"widgetType":"button"/g) || [])
    .length;
  const headingCount = (JSON.stringify(built.converted.elements).match(/"widgetType":"heading"/g) || [])
    .length;

  console.log({
    sourceId,
    sourceSlug: source.slug,
    sourceEditMode: source.meta?._elementor_edit_mode,
    sourceDataBytes: String(source.meta?._elementor_data || "").length,
    newSlug: slug,
    mode: built.converted.mode,
    nativeWidgets: built.converted.nativeWidgets,
    htmlFallbacks: built.converted.htmlFallbacks,
    buttonCount,
    headingCount,
    sections: built.converted.sections?.length,
  });

  const created = await fetch(`${base}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify(built.payload),
  });
  const page = await created.json();
  if (!created.ok || !page?.id) {
    console.error(page);
    throw new Error(`Create failed HTTP ${created.status}`);
  }

  // Clear Elementor cache best-effort
  try {
    await fetch(`${base}/wp-json/elementor/v1/cache`, {
      method: "DELETE",
      headers,
    });
  } catch {
    /* optional */
  }

  // Confirm source page 50 unchanged
  const sourceAfter = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${sourceId}?context=edit`, { headers })
  ).json();
  const sourceUnchanged =
    String(sourceAfter.meta?._elementor_data || "") === String(source.meta?._elementor_data || "");

  const result = {
    ok: true,
    sourceUnchanged,
    sourcePage: {
      id: sourceId,
      link: source.link,
      elementorEdit: `${base}/wp-admin/post.php?post=${sourceId}&action=elementor`,
    },
    nativePage: {
      id: page.id,
      slug: page.slug,
      link: page.link,
      editLink: `${base}/wp-admin/post.php?post=${page.id}&action=edit`,
      elementorEdit: `${base}/wp-admin/post.php?post=${page.id}&action=elementor`,
      buttonCount,
      nativeWidgets: built.converted.nativeWidgets,
    },
  };
  console.log(JSON.stringify(result, null, 2));
  if (!sourceUnchanged) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
