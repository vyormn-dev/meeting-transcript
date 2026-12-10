/**
 * Inspect Elementor meta + public render for a WP page.
 * Usage: node n8n/scripts/inspect-page-elementor.mjs [pageIdOrSlug]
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
};

const arg = process.argv[2] || "10";

async function main() {
  let page;
  if (/^\d+$/.test(arg)) {
    page = await (
      await fetch(`${base}/wp-json/wp/v2/pages/${arg}?context=edit`, { headers })
    ).json();
  } else {
    const list = await (
      await fetch(
        `${base}/wp-json/wp/v2/pages?slug=${encodeURIComponent(arg)}&context=edit`,
        { headers },
      )
    ).json();
    page = Array.isArray(list) ? list[0] : null;
  }
  if (!page?.id) {
    console.log(JSON.stringify({ error: "page not found", arg }, null, 2));
    return;
  }

  let elements = [];
  try {
    elements = JSON.parse(page.meta?._elementor_data || "[]");
  } catch {
    elements = [];
  }

  const publicHtml = await (await fetch(page.link)).text();

  console.log(
    JSON.stringify(
      {
        id: page.id,
        slug: page.slug,
        status: page.status,
        contentRawLen: String(page.content?.raw || "").length,
        editMode: page.meta?._elementor_edit_mode,
        templateType: page.meta?._elementor_template_type,
        elementorVersion: page.meta?._elementor_version || null,
        pageSettings: page.meta?._elementor_page_settings,
        topElements: elements.length,
        structure: elements.map((el) => ({
          id: el.id,
          elType: el.elType,
          title: el.settings?._title || el.settings?.aiwp_platform_id,
          childWidgets: (el.elements || []).map((w) => w.widgetType),
          htmlBytes: (el.elements || []).reduce(
            (n, w) => n + String(w.settings?.html || "").length,
            0,
          ),
        })),
        public: {
          hasElementor: /elementor/i.test(publicHtml),
          hasHtmlWidget: /elementor-widget-html|data-widget_type=.html/i.test(
            publicHtml,
          ),
          hasHomesReady: /Homes Ready for You/i.test(publicHtml),
          hasEmptyCanvas: /elementor-editor-must-load|elementor-location/i.test(
            publicHtml,
          ),
          len: publicHtml.length,
        },
        elementorEdit: `${base}/wp-admin/post.php?post=${page.id}&action=elementor`,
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
