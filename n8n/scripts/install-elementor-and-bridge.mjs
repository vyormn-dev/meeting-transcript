/**
 * Install Elementor Free (if missing) and deploy AIWP apply-elementor plugin
 * via WordPress REST. Uses n8n/secrets/wordpress.local.json.
 *
 * Usage: node n8n/scripts/install-elementor-and-bridge.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const secretsPath = path.join(root, "n8n/secrets/wordpress.local.json");
const pluginSrc = path.join(
  root,
  "n8n/wordpress-plugin/aiwp-apply-elementor",
);

const wp = JSON.parse(fs.readFileSync(secretsPath, "utf8"));
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const user = String(wp.wordpressUsername || "");
const pass = String(wp.wordpressAppPassword || "").replace(/\s+/g, "");
const auth =
  "Basic " + Buffer.from(`${user}:${pass}`, "utf8").toString("base64");
const headers = {
  Authorization: auth,
  Accept: "application/json",
  "Content-Type": "application/json",
};

async function getJson(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 1000) };
  }
  return { ok: res.ok, status: res.status, body };
}

function zipPlugin() {
  const zipPath = path.join(root, "n8n/wordpress-plugin/aiwp-apply-elementor.zip");
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
  // Prefer PowerShell Compress-Archive for Windows
  const ps = spawnSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${pluginSrc}\\*' -DestinationPath '${zipPath}' -Force`,
    ],
    { encoding: "utf8" },
  );
  if (ps.status !== 0) {
    throw new Error(`Zip failed: ${ps.stderr || ps.stdout}`);
  }
  return zipPath;
}

async function main() {
  console.log(JSON.stringify({ base, pluginSrc }, null, 2));

  const me = await getJson(`${base}/wp-json/wp/v2/users/me?context=edit`);
  const caps = Object.fromEntries(
    Object.entries(me.body?.capabilities || {}).filter(
      ([k, v]) => v && /plugin|install|activate|upload|manage_options/i.test(k),
    ),
  );
  console.log(
    JSON.stringify(
      { user: me.body?.name, roles: me.body?.roles, caps },
      null,
      2,
    ),
  );

  const plugs = await getJson(`${base}/wp-json/wp/v2/plugins`);
  const list = Array.isArray(plugs.body) ? plugs.body : [];
  console.log(
    "plugins",
    list.map((p) => ({ plugin: p.plugin, status: p.status, name: p.name })),
  );

  const hasElementor = list.some((p) =>
    String(p.plugin || "").toLowerCase().startsWith("elementor/"),
  );
  if (!hasElementor) {
    console.log("Installing Elementor Free…");
    const inst = await getJson(`${base}/wp-json/wp/v2/plugins`, {
      method: "POST",
      body: JSON.stringify({ slug: "elementor", status: "active" }),
    });
    console.log("installElementor", inst.status, JSON.stringify(inst.body).slice(0, 600));
    if (!inst.ok) {
      console.error("Elementor install failed — install Elementor Free manually in WP Admin → Plugins.");
    }
  } else {
    const el = list.find((p) =>
      String(p.plugin || "").toLowerCase().startsWith("elementor/"),
    );
    if (el && el.status !== "active") {
      const act = await getJson(
        `${base}/wp-json/wp/v2/plugins/${encodeURIComponent(el.plugin)}`,
        { method: "POST", body: JSON.stringify({ status: "active" }) },
      );
      console.log("activateElementor", act.status, JSON.stringify(act.body).slice(0, 400));
    } else {
      console.log("Elementor already active");
    }
  }

  // Check if our bridge route already exists
  const health = await getJson(`${base}/wp-json/aiwp/v1/health`);
  console.log("aiwpHealth", health.status, JSON.stringify(health.body).slice(0, 400));

  if (!health.ok) {
    console.log(
      "AIWP apply-elementor plugin not installed. Zip prepared for manual upload if REST install unavailable.",
    );
    const zipPath = zipPlugin();
    console.log("zip", zipPath, fs.statSync(zipPath).size);

    // Try multipart plugin upload via REST (WP 5.5+ supports plugin install from zip? — usually not; only wordpress.org slug)
    // Leave zip for Hostinger/file manager or Plugins → Add New → Upload.
  }

  const rootNs = await getJson(`${base}/wp-json/`);
  const namespaces = rootNs.body?.namespaces || [];
  console.log({
    hasElementorNs: namespaces.some((n) => /elementor/i.test(n)),
    hasAiwp: namespaces.includes("aiwp/v1"),
  });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
