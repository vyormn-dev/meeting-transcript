import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
const plugs = await (await fetch(`${base}/wp-json/wp/v2/plugins`, { headers })).json();
const el = (Array.isArray(plugs) ? plugs : []).find((p) =>
  String(p.plugin || "").toLowerCase().startsWith("elementor/"),
);
const version = el?.version || "4.4.3";

const page = await (
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers })
).json();
const data = page.meta?._elementor_data;

const upd = await fetch(`${base}/wp-json/wp/v2/pages/${pageId}`, {
  method: "POST",
  headers,
  body: JSON.stringify({
    meta: {
      _elementor_edit_mode: "builder",
      _elementor_template_type: "wp-page",
      _elementor_version: version,
      _elementor_page_settings: { hide_title: "yes" },
      ...(data ? { _elementor_data: data } : {}),
    },
  }),
});
const body = await upd.json();
await fetch(`${base}/wp-json/elementor/v1/cache`, { method: "DELETE", headers });

console.log({
  ok: upd.ok,
  pageId,
  version,
  editMode: body.meta?._elementor_edit_mode,
  savedVersion: body.meta?._elementor_version,
  dataBytes: String(body.meta?._elementor_data || "").length,
  public: page.link,
  elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
});
