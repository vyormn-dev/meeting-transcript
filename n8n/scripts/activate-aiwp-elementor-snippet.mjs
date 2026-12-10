/**
 * Create/activate Code Snippet that registers aiwp/v1/apply-elementor-design.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const wp = JSON.parse(
  fs.readFileSync(path.join(root, "n8n/secrets/wordpress.local.json"), "utf8"),
);
const snippetPath = path.join(
  root,
  "n8n/wordpress-plugin/aiwp-apply-elementor/snippet-body-simple.php",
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

const NAME = "AIWP Apply Elementor Design";

async function main() {
  const code = fs.readFileSync(snippetPath, "utf8").trim();

  const listRes = await fetch(
    `${base}/wp-json/code-snippets/v1/snippets?per_page=100`,
    { headers },
  );
  const list = await listRes.json();
  const matches = Array.isArray(list)
    ? list.filter((s) => String(s.name || "").includes("AIWP Apply Elementor"))
    : [];

  for (const s of matches) {
    if (s.active) {
      await fetch(`${base}/wp-json/code-snippets/v1/snippets/${s.id}/deactivate`, {
        method: "POST",
        headers,
        body: "{}",
      });
    }
  }

  let id = matches[0]?.id;
  const payload = {
    name: NAME,
    desc: "Registers /wp-json/aiwp/v1/apply-elementor-design for approved HTML → Elementor canvas sections.",
    code,
    scope: "global",
    active: false,
    tags: ["aiwp", "elementor"],
  };

  if (id) {
    const upd = await fetch(`${base}/wp-json/code-snippets/v1/snippets/${id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload),
    });
    const t = await upd.text();
    console.log("update", upd.status, t.slice(0, 300));
    try {
      const j = JSON.parse(t);
      console.log("code_error", j.code_error);
      id = j.id || id;
    } catch {
      /* ignore */
    }
  } else {
    const cre = await fetch(`${base}/wp-json/code-snippets/v1/snippets`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const t = await cre.text();
    console.log("create", cre.status, t.slice(0, 300));
    try {
      const j = JSON.parse(t);
      console.log("code_error", j.code_error);
      id = j.id;
    } catch {
      /* ignore */
    }
  }

  if (!id) throw new Error("No snippet id");

  const act = await fetch(
    `${base}/wp-json/code-snippets/v1/snippets/${id}/activate`,
    { method: "POST", headers, body: "{}" },
  );
  const actText = await act.text();
  console.log("activate", act.status, actText.slice(0, 500));

  const health = await fetch(`${base}/wp-json/aiwp/v1/health`, { headers });
  console.log("health", health.status, await health.text());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
