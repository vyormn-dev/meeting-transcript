/**
 * Republish page with layout-preserving native Elementor widgets
 * (buttons/headings/images editable; structure kept via containers).
 *
 * Usage: node n8n/scripts/republish-layout-native-elementor.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildLayoutElementorPayload } from "./lib/html-to-elementor-layout.mjs";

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
const backupPath = path.join(
  root,
  "n8n/wordpress-plugin/.cache/prestige-prototype.html",
);

async function main() {
  if (!fs.existsSync(backupPath)) {
    throw new Error(`Missing prototype backup at ${backupPath}`);
  }
  const html = fs.readFileSync(backupPath, "utf8");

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
  const title =
    typeof page.title === "object"
      ? page.title.raw || page.title.rendered || "Website Design"
      : "Website Design";

  const { payload, converted } = buildLayoutElementorPayload({
    title,
    html,
    status: "publish",
    template: wp.wordpressPageTemplate || "no-title",
    elementorVersion: version,
  });

  console.log({
    mode: converted.mode,
    sections: converted.sections.map((s) => s.label),
    nativeWidgets: converted.nativeWidgets,
    htmlFallbacks: converted.htmlFallbacks,
    topContainers: converted.elements.length,
  });

  const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const body = await upd.json();
  if (!upd.ok) {
    console.error(body);
    throw new Error(`Update failed ${upd.status}`);
  }

  await fetch(`${base}/?aiwp_layout_native=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_layout_native2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  const data = JSON.parse(after.meta?._elementor_data || "[]");
  const counts = {};
  const walk = (nodes) => {
    for (const n of nodes || []) {
      const t = n.widgetType || n.elType;
      if (t) counts[t] = (counts[t] || 0) + 1;
      walk(n.elements);
    }
  };
  walk(data);

  let excerpt = after.excerpt?.raw || "";
  try {
    excerpt = JSON.parse(String(excerpt).replace(/<[^>]+>/g, "").trim());
  } catch {
    /* ignore */
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        widgetCounts: counts,
        save: excerpt?.save || null,
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        public: after.link,
        tip: "Close Elementor, reopen, Ctrl+F5. Click Browse Properties → Button settings (not HTML). Layout uses containers + cards.",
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
