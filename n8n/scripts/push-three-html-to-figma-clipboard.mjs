/**
 * Convert the 3 local AIWP HTML designs via code.to.design (clip mode)
 * and save Figma clipboard payloads for paste into the open Figma file.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const IMPORT_DIR = path.join(ROOT, "n8n/exports/figma-import");
const OUT_DIR = path.join(ROOT, "n8n/exports/figma-clipboard");
const secrets = JSON.parse(
  fs.readFileSync(path.join(ROOT, "n8n/secrets/figma.local.json"), "utf8"),
);
const KEY = String(secrets.toDesignApiKey || "").trim();
if (!KEY) throw new Error("toDesignApiKey missing in figma.local.json");

const files = [
  {
    html: "Claude_claude-sonnet-5-5.html",
    title: "Claude · claude-sonnet-5-5",
  },
  {
    html: "ChatGPT_gpt-4.1.html",
    title: "ChatGPT · gpt-4.1",
  },
  {
    html: "Gemini_gemini-3.5-flash.html",
    title: "Gemini · gemini-3.5-flash",
  },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

const bal0 = await (
  await fetch("https://api.to.design/balance", {
    headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
  })
).json();
console.log(JSON.stringify({ remainingBefore: bal0.remaining }, null, 2));

const results = [];
for (const item of files) {
  const htmlPath = path.join(IMPORT_DIR, item.html);
  const html = fs.readFileSync(htmlPath, "utf8");
  const res = await fetch("https://api.to.design/html", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${KEY}`,
      Accept: "application/json, text/plain, */*",
    },
    body: JSON.stringify({
      html,
      clip: true,
      topLayerName: item.title,
      width: 1440,
      height: 900,
      theme: "light",
    }),
  });
  const body = await res.text();
  const ok = res.status >= 200 && res.status < 300;
  const outName = item.title.replace(/[^\w.-]+/g, "_") + ".figclip.html";
  const outPath = path.join(OUT_DIR, outName);
  if (ok) fs.writeFileSync(outPath, body, "utf8");
  results.push({
    title: item.title,
    status: res.status,
    ok,
    bytes: body.length,
    outPath: ok ? outPath : null,
    error: ok ? null : body.slice(0, 240),
  });
  console.log(JSON.stringify(results[results.length - 1], null, 2));
}

const bal1 = await (
  await fetch("https://api.to.design/balance", {
    headers: { Authorization: `Bearer ${KEY}`, Accept: "application/json" },
  })
).json();

fs.writeFileSync(
  path.join(OUT_DIR, "README-PASTE.md"),
  `# Paste into Figma

Converted with code.to.design. Remaining credits: ${bal1.remaining}

1. Open https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6
2. Click the empty canvas
3. For each file below: copy its contents to the HTML clipboard, then Ctrl+V in Figma

Files:
${results
  .filter((r) => r.ok)
  .map((r) => `- ${path.basename(r.outPath)} → ${r.title}`)
  .join("\n")}
`,
  "utf8",
);

console.log(JSON.stringify({ remainingAfter: bal1.remaining, results }, null, 2));
if (results.some((r) => !r.ok)) process.exitCode = 2;
