/**
 * Install AIWP apply-elementor REST routes as an active Code Snippet
 * (custom plugin zip upload needs WP admin password; app passwords can't cookie-login).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const wp = JSON.parse(
  fs.readFileSync(path.join(root, "n8n/secrets/wordpress.local.json"), "utf8"),
);
const phpPath = path.join(
  root,
  "n8n/wordpress-plugin/aiwp-apply-elementor/aiwp-apply-elementor.php",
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

async function main() {
  // Strip plugin header — Code Snippets runs raw PHP functions.
  let php = fs.readFileSync(phpPath, "utf8");
  // Remove opening <?php and plugin header block comment + ABSPATH guard + defines that conflict.
  php = php.replace(/^<\?php\s*/i, "");
  php = php.replace(/\/\*\*[\s\S]*?\*\/\s*/m, ""); // first docblock (plugin header)
  php = php.replace(/declare\(strict_types=1\);\s*/m, "");
  php = php.replace(/if\s*\(\s*!\s*defined\(\s*'ABSPATH'\s*\)\s*\)\s*\{\s*exit;\s*\}\s*/m, "");
  php = php.replace(/define\(\s*'AIWP_AE_VERSION'[\s\S]*?;\s*/m, "if (!defined('AIWP_AE_VERSION')) { define('AIWP_AE_VERSION', '1.0.0'); }\n");
  php = php.replace(/define\(\s*'AIWP_AE_PLUGIN_FILE'[\s\S]*?;\s*/m, "");

  // Probe code-snippets REST
  const rootNs = await (await fetch(`${base}/wp-json/`, { headers })).json();
  const snipNs = (rootNs.namespaces || []).filter((n) =>
    /snippet|code-snippets/i.test(n),
  );
  console.log("snippetNamespaces", snipNs);

  // Try common endpoints
  const candidates = [
    "/wp-json/code-snippets/v1/snippets",
    "/wp-json/snippet/v1/snippets",
    "/wp-json/wp/v2/snippets",
    "/wp-json/code-snippets/v1",
  ];
  for (const p of candidates) {
    const res = await fetch(`${base}${p}`, { headers });
    const text = await res.text();
    console.log(p, res.status, text.slice(0, 200));
  }

  // Also list routes containing snippet
  const routes = Object.keys(rootNs.routes || {}).filter((k) =>
    /snippet/i.test(k),
  );
  console.log("snippetRoutes", routes.slice(0, 40));

  // Persist stripped PHP for manual paste if API missing
  const outPhp = path.join(
    root,
    "n8n/wordpress-plugin/aiwp-apply-elementor/snippet-body.php",
  );
  fs.writeFileSync(outPhp, php, "utf8");
  console.log("wrote", outPhp, php.length);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
