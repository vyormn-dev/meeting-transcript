/**
 * Republish Prestige (or given slug) as Elementor section HTML widgets.
 * Falls back message if Elementor meta not writable.
 *
 * Usage: node n8n/scripts/republish-prestige-elementor.mjs [slug]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildElementorPagePayload,
  probeElementorRest,
} from "./lib/html-to-elementor.mjs";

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

const slugArg = process.argv[2] || "design-v03-ope-5818-698263";

function extractPrototypeFromIframeContent(content) {
  const raw = String(content || "");
  // data-URI base64
  const dataUri = raw.match(
    /src=["']data:text\/html;charset=utf-8;base64,([^"']+)["']/i,
  );
  if (dataUri) {
    return Buffer.from(dataUri[1], "base64").toString("utf8");
  }
  // srcdoc
  const srcdoc = raw.match(/srcdoc=["']([\s\S]*?)["']\s*(?:loading|referrerpolicy|style|id|>)/i);
  if (srcdoc) {
    return srcdoc[1]
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
  }
  // If already raw HTML document
  if (/<html[\s>]/i.test(raw)) return raw;
  return "";
}

async function main() {
  const probe = await probeElementorRest(base, auth);
  console.log("probe", probe);
  if (!probe.ok) {
    throw new Error(`Elementor REST meta not ready: ${probe.reason}`);
  }

  const listRes = await fetch(
    `${base}/wp-json/wp/v2/pages?slug=${encodeURIComponent(slugArg)}&context=edit`,
    { headers },
  );
  const pages = await listRes.json();
  const page = Array.isArray(pages) ? pages[0] : null;
  if (!page?.id) throw new Error(`Page not found for slug ${slugArg}`);

  const content =
    typeof page.content === "object"
      ? page.content.raw || page.content.rendered || ""
      : String(page.content || "");
  let prototype = extractPrototypeFromIframeContent(content);
  if (!prototype) {
    // Maybe already Elementor — try reading nothing useful from content
    throw new Error(
      "Could not extract prototype HTML from page content (no data-URI/srcdoc).",
    );
  }

  // Ensure page-fallback CSS for multipage previews
  if (!prototype.includes("aiwp-preview-page-fallback")) {
    const fallback =
      '<style id="aiwp-preview-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
    if (/<\/head>/i.test(prototype)) {
      prototype = prototype.replace(/<\/head>/i, `${fallback}</head>`);
    } else {
      prototype = fallback + prototype;
    }
  }

  const title =
    typeof page.title === "object"
      ? page.title.raw || page.title.rendered || "Website Design"
      : String(page.title || "Website Design");

  const { payload, converted } = buildElementorPagePayload({
    title,
    html: prototype,
    status: page.status || "publish",
    template: wp.wordpressPageTemplate || "no-title",
  });

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${page.id}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const text = await upd.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 500) };
  }
  console.log(
    JSON.stringify(
      {
        ok: upd.ok,
        status: upd.status,
        pageId: body.id || page.id,
        link: body.link,
        elementorEdit: `${base}/wp-admin/post.php?post=${body.id || page.id}&action=elementor`,
        mode: converted.mode,
        sections: converted.sections,
        metaEditMode: body.meta?._elementor_edit_mode,
        elementorDataBytes: String(body.meta?._elementor_data || "").length,
      },
      null,
      2,
    ),
  );
  if (!upd.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
