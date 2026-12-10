/**
 * Restore Prestige page to layout-faithful Elementor HTML sections
 * (undo native-widget flatten that broke the design).
 *
 * Tries: (1) concept prototype from APP/Supabase if configured,
 * (2) reconstruct from public Elementor render is lossy — prefer Drive/concept,
 * (3) fall back to scraping design-review is not available — use WP public
 *     raw meta if we saved a backup, else rebuild from Design Review package
 *     stored on the page revisions / excerpt is useless.
 *
 * Best source: re-fetch prototype from the last known good HTML widgets backup
 * written during native convert input (we still have collect logic if a backup
 * file exists), or from AIwebsite concept API.
 *
 * Usage: node n8n/scripts/restore-elementor-html-layout.mjs [pageId]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildElementorPagePayload,
  htmlToElementor,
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

const pageId = Number(process.argv[2] || 10);
const backupPath = path.join(
  root,
  "n8n/wordpress-plugin/.cache/prestige-prototype.html",
);

function eid(seed) {
  let h = 0;
  const s = `aiwp|${seed}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h.toString(16) + "0000000").slice(0, 7);
}

/** Prefer container + HTML widget (worked visually in Elementor for this site). */
function htmlToElementorContainers(html, title) {
  const converted = htmlToElementor(html, title, { layout: "container" });
  // Force-visible CSS for multipage shells
  for (const el of converted.elements) {
    if (el.widgetType === "html" && el.settings?.html?.includes("aiwp-prototype-css")) {
      el.settings.html +=
        '\n<style id="aiwp-elementor-force-visible">.page{display:block!important}</style>\n';
    }
    if (Array.isArray(el.elements)) {
      for (const child of el.elements) {
        if (
          child.widgetType === "html" &&
          String(child.settings?.html || "").includes("aiwp-prototype-css")
        ) {
          child.settings.html +=
            '\n<style id="aiwp-elementor-force-visible">.page{display:block!important}</style>\n';
        }
      }
    }
  }
  return converted;
}

async function loadPrototypeHtml() {
  if (fs.existsSync(backupPath)) {
    const html = fs.readFileSync(backupPath, "utf8");
    if (html.length > 500) return { html, source: "backup-file" };
  }

  // Try env / local secrets for supabase concept
  const envPath = path.join(root, ".env");
  const env = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m) env[m[1]] = m[2].trim();
    }
  }

  const supabaseUrl = (env.SUPABASE_URL || "").replace(/\/$/, "");
  const supabaseKey =
    env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "";
  if (supabaseUrl && supabaseKey) {
    const url =
      `${supabaseUrl}/rest/v1/design_concepts?select=id,title,prototype_html,design_version_label,updated_at` +
      `&prototype_html=not.is.null&order=updated_at.desc&limit=5`;
    const res = await fetch(url, {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        Accept: "application/json",
      },
    });
    if (res.ok) {
      const rows = await res.json();
      const hit = (Array.isArray(rows) ? rows : []).find(
        (r) =>
          String(r.prototype_html || "").length > 1000 &&
          (/prestige|ope-5818|Meant to Live|Homes Ready/i.test(
            `${r.title || ""} ${r.design_version_label || ""} ${r.prototype_html || ""}`,
          ) ||
            true),
      );
      // Prefer one that looks like Prestige
      const prestige = (Array.isArray(rows) ? rows : []).find((r) =>
        /Prestige|Meant to Live|Homes Ready for You/i.test(
          String(r.prototype_html || ""),
        ),
      );
      const chosen = prestige || hit;
      if (chosen?.prototype_html) {
        return {
          html: chosen.prototype_html,
          source: `supabase:${chosen.id}`,
        };
      }
    }
  }

  // Last resort: pull rendered public page is Elementor-native broken — skip.
  throw new Error(
    "No prototype HTML backup found. Save design HTML to n8n/wordpress-plugin/.cache/prestige-prototype.html or ensure Supabase design_concepts has prototype_html.",
  );
}

async function main() {
  const { html: prototypeHtml, source } = await loadPrototypeHtml();
  fs.mkdirSync(path.dirname(backupPath), { recursive: true });
  fs.writeFileSync(backupPath, prototypeHtml, "utf8");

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

  const converted = htmlToElementorContainers(prototypeHtml, title);
  const payload = {
    title,
    status: "publish",
    content: "",
    excerpt: "",
    meta: {
      _elementor_edit_mode: "builder",
      _elementor_template_type: "wp-page",
      _elementor_version: version,
      _elementor_page_settings: { hide_title: "yes" },
      _elementor_data: JSON.stringify(converted.elements),
    },
    template: wp.wordpressPageTemplate || "no-title",
  };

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

  await fetch(`${base}/?aiwp_restore_layout=${Date.now()}`);
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers });
  await fetch(`${base}/wp-json/elementor/v1/cache`, {
    method: "DELETE",
    headers,
  });
  await fetch(`${base}/?aiwp_restore_layout2=${Date.now()}`);

  const after = await (
    await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, {
      headers,
    })
  ).json();
  const data = JSON.parse(after.meta?._elementor_data || "[]");
  const types = [];
  const walk = (nodes) => {
    for (const n of nodes || []) {
      if (n.widgetType) types.push(n.widgetType);
      else if (n.elType) types.push(n.elType);
      walk(n.elements);
    }
  };
  walk(data);

  const publicHtml = await (
    await fetch(`${after.link}?nocache=${Date.now()}`)
  ).text();

  console.log(
    JSON.stringify(
      {
        ok: true,
        source,
        prototypeBytes: prototypeHtml.length,
        topContainers: data.length,
        widgetTypes: types.reduce((a, t) => {
          a[t] = (a[t] || 0) + 1;
          return a;
        }, {}),
        publicHasHero: /Meant to Live|Homes Ready|Prestige/i.test(publicHtml),
        elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
        note: "Layout restored via HTML sections. Button clicks edit HTML again — visual fidelity first.",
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
