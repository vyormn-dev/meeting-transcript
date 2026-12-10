import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wp = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../secrets/wordpress.local.json"), "utf8"),
);
const base = String(wp.wordpressBaseUrl || "").replace(/\/$/, "");
const url = `${base}/design-v03-ope-5818-744207/`;

const r = await fetch(url, {
  headers: {
    Accept: "text/html",
    "Cache-Control": "no-cache",
    "ngrok-skip-browser-warning": "true",
  },
});
const html = await r.text();
fs.writeFileSync(path.join(__dirname, "_tmp-page50-public.html"), html);

const styleMatch = html.match(/<style id="aiwp-prototype-css">([\s\S]*?)<\/style>/i);
const css = styleMatch ? styleMatch[1] : "";

const pick = (re, src = css) => (src.match(re) || []).slice(0, 8);

const summary = {
  status: r.status,
  bytes: html.length,
  hasPrestige: /Prestige/i.test(html),
  hasElementor: /elementor/i.test(html),
  hasFaithful: /aiwp-faithful|aiwp-prototype/i.test(html),
  displayNoneCount: (html.match(/display\s*:\s*none/gi) || []).length,
  visibilityHiddenCount: (html.match(/visibility\s*:\s*hidden/gi) || []).length,
  opacity0Count: (html.match(/opacity\s*:\s*0/gi) || []).length,
  bodyClass: (html.match(/<body[^>]*class="([^"]*)"/i) || [])[1] || null,
  title: (html.match(/<title[^>]*>([^<]*)/i) || [])[1] || null,
  cssBytes: css.length,
  htmlRules: pick(/html\s*\{[^}]+\}/gi),
  bodyRules: pick(/body\s*\{[^}]+\}/gi),
  pageRules: pick(/\.page[^{]*\{[^}]+\}/gi),
  activePageRules: pick(/\.page\.active[^{]*\{[^}]+\}/gi),
  hiddenPageRules: pick(/\.page(?![\w-])[^{]*\{[^}]*display\s*:\s*none[^}]*\}/gi),
  colorWhiteOnHtmlBody: pick(/(?:html|body)[^{]*\{[^}]*(?:color\s*:\s*#fff|background\s*:\s*#fff)[^}]*\}/gi),
  elementorHtmlWidgetPresent: /elementor-widget-html/i.test(html),
  firstWidgetSnippet: (() => {
    const m = html.match(/elementor-widget-html[\s\S]{0,400}/i);
    return m ? m[0].slice(0, 350) : null;
  })(),
};

console.log(JSON.stringify(summary, null, 2));
