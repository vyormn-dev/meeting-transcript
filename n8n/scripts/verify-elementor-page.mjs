/**
 * Verify page 10 Elementor data + public render has full Prestige content.
 */
import fs from "node:fs";

const wp = JSON.parse(
  fs.readFileSync("n8n/secrets/wordpress.local.json", "utf8"),
);
const base = String(wp.wordpressBaseUrl).replace(/\/$/, "");
const auth =
  "Basic " +
  Buffer.from(
    `${wp.wordpressUsername}:${String(wp.wordpressAppPassword).replace(/\s+/g, "")}`,
  ).toString("base64");
const headers = { Authorization: auth, Accept: "application/json" };
const pageId = Number(process.argv[2] || 10);

const expected = [
  "Prestige Estates",
  "Find the Home You Were Meant to Live In",
  "Browse Properties",
  "Book a Viewing",
  "Homes Ready for You",
  "Skyline Modern Villa",
  "Willow Creek Family Home",
  "Golden Hour Estate",
  "Maple Street Townhouse",
  "Harbor View Residence",
  "Oakwood Craftsman",
  "Frequently Asked Questions",
  "$2,450,000",
];

const page = await (
  await fetch(`${base}/wp-json/wp/v2/pages/${pageId}?context=edit`, { headers })
).json();
const data = JSON.parse(page.meta?._elementor_data || "[]");

let images = 0;
let buttons = 0;
let cards = 0;
const walk = (nodes) => {
  for (const n of nodes || []) {
    if (n.widgetType === "image") images++;
    if (n.widgetType === "button") buttons++;
    if (n.settings?._title && /Villa|Home|Estate|Townhouse|Residence|Craftsman/i.test(n.settings._title)) {
      cards++;
    }
    walk(n.elements);
  }
};
walk(data);

const featured = data.find((d) => d.settings?._title === "Homes Ready for You");
const featuredChildWidths = (featured?.elements || [])
  .flatMap((e) => e.elements || [e])
  .filter((e) => e.elType === "container")
  .slice(0, 8)
  .map((e) => ({
    title: e.settings?._title,
    width: e.settings?.width,
    kids: (e.elements || []).length,
  }));

const pub = await (await fetch(`${page.link}?nocache=${Date.now()}`)).text();
const missing = expected.filter((t) => !pub.includes(t) && !new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(pub));

const boxed = [];
function walkBoxed(nodes, path = []) {
  for (const n of nodes || []) {
    if (n.settings?.content_width === "boxed" || (n.settings?.width?.unit === "px" && n.settings?.width?.size >= 1000)) {
      boxed.push({ path: path.join(">"), title: n.settings?._title, width: n.settings?.width, cw: n.settings?.content_width });
    }
    walkBoxed(n.elements, [...path, n.settings?._title || n.widgetType || n.elType]);
  }
}
walkBoxed(data);

console.log(
  JSON.stringify(
    {
      ok: missing.length === 0 && images >= 6 && cards >= 6,
      images,
      buttons,
      propertyCards: cards,
      missingOnPublic: missing,
      featuredChildWidths,
      boxedContainers: boxed,
      publicHasHeroBg: /1613490493576|background.*unsplash|elementor-background/i.test(pub),
      link: page.link,
      elementorEdit: `${base}/wp-admin/post.php?post=${pageId}&action=elementor`,
    },
    null,
    2,
  ),
);
