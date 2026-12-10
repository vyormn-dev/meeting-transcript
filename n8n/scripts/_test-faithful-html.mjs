import { htmlToElementor } from "./lib/html-to-elementor.mjs";

const html = `<!doctype html><html><head><style>
.hero{background:url(x)}.nav a{color:gold}.page{display:none}.page.active{display:block}
</style></head><body>
<div class="page" id="home"><header><a class="logo">Prestige</a><nav class="nav">
<a href="#">Home</a><a class="btn get-in-touch" href="#">Get in Touch</a></nav></header>
<section class="hero"><h1>Find the Home You Were <em>Meant</em> to Live In</h1>
<p>Desc</p><a class="btn">Browse Properties</a></section></div>
<div class="page" id="listings"><h2>Homes Ready for You</h2></div>
</body></html>`;

const r = htmlToElementor(html, "Prestige");
const blob = JSON.stringify(r.elements);
console.log({
  mode: r.mode,
  sections: r.sections.length,
  hasStyle: blob.includes("aiwp-prototype-css"),
  hasHeroMarkup: blob.includes('class="hero"'),
  hasActivePage: blob.includes("active"),
  hasNativeButton: blob.includes('"widgetType":"button"'),
  widgetType: r.elements[0]?.elements?.[0]?.elements?.[0]?.widgetType,
});
