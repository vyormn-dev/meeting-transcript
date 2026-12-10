/**
 * Convert an existing iframe/HTML WordPress page into native Elementor widgets.
 * Usage: node n8n/scripts/convert-page-to-native-elementor.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNativeLiteElementorPayload } from "./lib/html-to-elementor-native-lite.mjs";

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

const pageId = Number(process.argv[2] || 47);

function decodeEntities(s) {
  return String(s || "")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function extractPrototypeHtml(content, title) {
  const raw = String(content || "");
  const dataUri = raw.match(
    /src=["']data:text\/html;charset=utf-8;base64,([^"']+)["']/i,
  );
  if (dataUri) {
    return Buffer.from(dataUri[1], "base64").toString("utf8");
  }
  const srcdoc = raw.match(/srcdoc=["']([\s\S]*?)["']/i);
  if (srcdoc) return decodeEntities(srcdoc[1]);

  // Gutenberg HTML block may wrap iframe differently
  const b64 = raw.match(/base64,([A-Za-z0-9+/=]{100,})/);
  if (b64) {
    try {
      return Buffer.from(b64[1], "base64").toString("utf8");
    } catch {
      /* ignore */
    }
  }

  if (/<html[\s>]/i.test(raw)) return raw;
  if (raw.trim()) {
    return `<!doctype html><html><head><meta charset="utf-8"/><title>${title}</title></head><body>${raw}</body></html>`;
  }
  return "";
}

async function main() {
  const page = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  if (!page?.id) throw new Error(`Page ${pageId} not found`);

  const title =
    typeof page.title === "object"
      ? page.title.raw || page.title.rendered || "Website Design"
      : String(page.title || "Website Design");

  const content = String(page.content?.raw || "");
  let html = extractPrototypeHtml(content, title);

  // Fallback: prestige prototype cache if extraction fails
  const cachePath = path.join(
    root,
    "n8n/wordpress-plugin/.cache/prestige-prototype.html",
  );
  if ((!html || html.length < 500) && fs.existsSync(cachePath)) {
    html = fs.readFileSync(cachePath, "utf8");
  }
  if (!html || html.length < 200) {
    throw new Error("Could not extract prototype HTML from page content");
  }

  // Prefer layout-native converter when available (better Prestige fidelity).
  let payload;
  let converted;
  try {
    const layout = await import("./lib/html-to-elementor-layout.mjs");
    const plugs = await (
      await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
    ).json();
    const version =
      (Array.isArray(plugs) ? plugs : []).find((p) =>
        String(p.plugin || "").toLowerCase().startsWith("elementor/"),
      )?.version || undefined;
    const built = layout.buildLayoutElementorPayload({
      title,
      html,
      status: page.status || "publish",
      template: wp.wordpressPageTemplate || "no-title",
      elementorVersion: version,
    });
    payload = built.payload;
    converted = built.converted;
  } catch {
    const plugs = await (
      await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })
    ).json();
    const version =
      (Array.isArray(plugs) ? plugs : []).find((p) =>
        String(p.plugin || "").toLowerCase().startsWith("elementor/"),
      )?.version || undefined;
    const built = buildNativeLiteElementorPayload({
      title,
      html,
      status: page.status || "publish",
      template: wp.wordpressPageTemplate || "no-title",
      elementorVersion: version,
    });
    payload = built.payload;
    converted = built.converted;
  }

  // Keep slug; clear classic content so Elementor owns the page.
  payload.slug = page.slug;
  payload.content = "";

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await upd.json();
  if (!upd.ok) {
    console.error(JSON.stringify(body, null, 2));
    throw new Error(`Update failed HTTP ${upd.status}`);
  }

  try {
    await fetch(`${base}/wp-json/elementor/v1/cache`, {
      method: "DELETE",
      headers,
    });
  } catch {
    /* optional */
  }

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  let elements = [];
  try {
    elements = JSON.parse(after.meta?._elementor_data || "[]");
  } catch {
    elements = [];
  }

  console.log(
    JSON.stringify(
      {
        ok: after.meta?._elementor_edit_mode === "builder" && elements.length > 0,
        pageId,
        slug: after.slug,
        link: after.link,
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        editMode: after.meta?._elementor_edit_mode || null,
        mode: converted.mode,
        nativeWidgets: converted.nativeWidgets,
        htmlFallbacks: converted.htmlFallbacks,
        topElements: elements.length,
        sections: (converted.sections || []).map((s) => s.label),
        contentCleared: !/aiwp-design-frame|srcdoc=/i.test(
          String(after.content?.raw || ""),
        ),
        prototypeBytes: html.length,
      },
      null,
      2,
    ),
  );
}

await main();
