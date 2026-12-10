import fs from "node:fs";

function readEnv(path) {
  const out = {};
  for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[line.slice(0, i).trim()] = v.trim();
  }
  return out;
}

const wp = JSON.parse(
  fs.readFileSync(
    "D:/Projects/meeting transcript/n8n/secrets/wordpress.local.json",
    "utf8",
  ),
);
const wpBase = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword || "").replace(/\s+/g, "")}`,
    "utf8",
  ).toString("base64");

const pageId = process.argv[2] || "5";
const res = await fetch(`${wpBase}/wp-json/wp/v2/pages/${pageId}`, {
  headers: { Authorization: auth, Accept: "application/json" },
});
const page = await res.json();
const content = String(page.content?.raw || page.content?.rendered || "");
const publicRes = await fetch(
  page.link || `${wpBase}/?page_id=${pageId}`,
  { headers: { "user-agent": "aiwp-check" } },
);
const publicHtml = await publicRes.text();

console.log(
  JSON.stringify(
    {
      ok: res.ok,
      pageId: page.id,
      link: page.link,
      template: page.template,
      contentHasIframe: content.includes("aiwp-design-frame"),
      contentHasSrcdoc: content.includes("srcdoc"),
      publicHasIframe: publicHtml.includes("aiwp-design-frame"),
      publicHasSrcdoc: publicHtml.includes("srcdoc"),
      publicHasWelcome: /WELCOME/i.test(publicHtml),
      publicHasGrow: /grow/i.test(publicHtml),
    },
    null,
    2,
  ),
);
