import fs from "node:fs";
import { fixPrototypeNavHtml } from "./_nav_ensure_helper.mjs";

const html = fs.readFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-3803.html",
  "utf8",
);
const fixed = fixPrototypeNavHtml(html);
fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-3803-fixed.html",
  fixed,
);
const pages = [...fixed.matchAll(/\bid=["']([^"']+)["']/gi)]
  .map((m) => m[1])
  .filter((id) => /home|about|contact|properties|page-/i.test(id));
console.log(
  JSON.stringify(
    {
      before: html.length,
      after: fixed.length,
      hasAbout: /page-about/i.test(fixed),
      hasContact: /page-contact/i.test(fixed),
      hasHeritage: /page-heritage-townhouse/i.test(fixed),
      hasRouted: /aiwp-routed/i.test(fixed),
      pages,
      brokenScriptInImg: /<img[^>]*src=["'][^"']*<script/i.test(fixed),
    },
    null,
    2,
  ),
);
