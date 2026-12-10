/**
 * After Elementor install: check whether _elementor_* meta is writable via REST,
 * and whether we can apply designs without a custom plugin.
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
  "Content-Type": "application/json",
};

async function main() {
  const rootNs = await (await fetch(`${base}/wp-json/`, { headers })).json();
  const namespaces = rootNs.namespaces || [];
  console.log({
    hasElementorNs: namespaces.filter((n) => /elementor|aiwp/i.test(n)),
  });

  const types = await (
    await fetch(`${base}/wp-json/wp/v2/types/page?context=edit`, { headers })
  ).json();
  console.log("page meta supports", types?.supports);

  const pages = await (
    await fetch(`${base}/wp-json/wp/v2/pages?per_page=1&context=edit`, {
      headers,
    })
  ).json();
  const sample = Array.isArray(pages) ? pages[0] : null;
  console.log({
    sampleId: sample?.id,
    metaKeys: sample?.meta ? Object.keys(sample.meta) : null,
    hasElementorMeta: sample?.meta
      ? Object.keys(sample.meta).filter((k) => /elementor/i.test(k))
      : null,
  });

  // Try create draft with elementor meta (may be ignored if not registered show_in_rest)
  const draft = await fetch(`${base}/wp-json/wp/v2/pages`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      title: "AIWP Elementor Meta Probe",
      status: "draft",
      content: "",
      meta: {
        _elementor_edit_mode: "builder",
        _elementor_template_type: "wp-page",
        _elementor_data: JSON.stringify([
          {
            id: "probe001",
            elType: "container",
            isInner: false,
            settings: { flex_direction: "column" },
            elements: [
              {
                id: "probe002",
                elType: "widget",
                widgetType: "heading",
                settings: { title: "Hello from AIWP probe", header_size: "h1" },
                elements: [],
              },
            ],
          },
        ]),
      },
    }),
  });
  const draftText = await draft.text();
  let draftBody;
  try {
    draftBody = JSON.parse(draftText);
  } catch {
    draftBody = { raw: draftText.slice(0, 400) };
  }
  console.log("createDraft", draft.status, {
    id: draftBody.id,
    meta: draftBody.meta,
    link: draftBody.link,
  });

  if (draftBody.id) {
    // Read back via raw? Check elementor edit link works conceptually
    const check = await (
      await fetch(`${base}/wp-json/wp/v2/pages/${draftBody.id}?context=edit`, {
        headers,
      })
    ).json();
    console.log("readBackMeta", check.meta);

    // Cleanup draft
    await fetch(`${base}/wp-json/wp/v2/pages/${draftBody.id}?force=true`, {
      method: "DELETE",
      headers,
    });
    console.log("cleaned", draftBody.id);
  }

  // Try install code-snippets as a vehicle for our PHP
  const snip = await fetch(`${base}/wp-json/wp/v2/plugins`, {
    method: "POST",
    headers,
    body: JSON.stringify({ slug: "code-snippets", status: "active" }),
  });
  console.log("codeSnippetsInstall", snip.status, (await snip.text()).slice(0, 400));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
