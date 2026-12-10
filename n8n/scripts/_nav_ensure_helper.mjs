/** Shared HTML nav repair for prototypes (About/Contact stubs + safe router). */

export function fixPrototypeNavHtml(html) {
  let out = String(html || "");

  // Salvage truncations where a <script> was spliced into a broken tag.
  if (/<img[^>]*src=["'][^"']*<script/i.test(out) || /<[^>]*<script/i.test(out)) {
    const lower = out.toLowerCase();
    const cut = Math.max(
      lower.lastIndexOf("</div></div></div>"),
      lower.lastIndexOf("</section></div>"),
    );
    if (cut > 5000) {
      const closeLen = lower.startsWith("</div></div></div>", cut)
        ? 18
        : lower.startsWith("</section></div>", cut)
          ? 16
          : 6;
      out = out.slice(0, cut + closeLen);
    }
    out = out.replace(/<[^>]*$/, "");
  }

  const wants = new Set();
  const re = /(?:href=["']#\/?([^"'#?]+)|data-nav=["']([^"']+))["']/gi;
  let m;
  while ((m = re.exec(out))) {
    const raw = String(m[1] || m[2] || "")
      .trim()
      .toLowerCase();
    if (!raw) continue;
    if (raw.startsWith("property/")) wants.add(`property:${raw.slice(9)}`);
    else wants.add(raw.split("/")[0]);
  }

  const has = (...names) =>
    names.some((n) => new RegExp(`\\bid=["']${n}["']`, "i").test(out));

  const brand =
    (out.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "Our Company")
      .replace(/Website design concept/i, "")
      .trim() || "Our Company";

  const chunks = [];

  if (
    (wants.has("about") || wants.has("about-us")) &&
    !has("about", "page-about", "about-us")
  ) {
    chunks.push(`<div class="page" id="page-about" data-page="about" data-key="about">
  <div class="banner" style="background-image:url('https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1920&q=80')">
    <div class="container"><h1>About <em>Us</em></h1><p>Our story, values, and the team behind ${brand}.</p></div>
  </div>
  <section class="pad"><div class="container">
    <div class="sec-head"><h2>Who We Are</h2><div class="bar"></div>
    <p>We help clients find exceptional homes with clear guidance, honest advice, and a premium end-to-end experience.</p></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px">
      <article class="card"><div class="body"><h3>Client-first service</h3><p>Every recommendation is tailored to your lifestyle, budget, and timeline.</p></div></article>
      <article class="card"><div class="body"><h3>Local expertise</h3><p>Deep market knowledge across neighborhoods, pricing, and negotiation.</p></div></article>
      <article class="card"><div class="body"><h3>Premium portfolio</h3><p>Curated listings chosen for design quality, location, and long-term value.</p></div></article>
    </div>
    <div style="text-align:center;margin-top:40px"><a href="#/contact" class="btn">Talk to our team</a></div>
  </div></section>
</div>`);
  }

  if (
    (wants.has("contact") || wants.has("contact-us")) &&
    !has("contact", "page-contact", "contact-us")
  ) {
    chunks.push(`<div class="page" id="page-contact" data-page="contact" data-key="contact">
  <div class="banner" style="background-image:url('https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=1920&q=80')">
    <div class="container"><h1>Contact <em>Us</em></h1><p>Tell us what you are looking for — we respond within 24 hours.</p></div>
  </div>
  <section class="pad"><div class="container" style="max-width:760px">
    <div class="sec-head"><h2>Get in Touch</h2><div class="bar"></div><p>Call, email, or send a message and a specialist will follow up.</p></div>
    <form onsubmit="event.preventDefault();alert('Thanks — we will contact you shortly.');return false;" style="display:grid;gap:14px">
      <input required placeholder="Full name" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>
      <input required type="email" placeholder="Email" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>
      <input placeholder="Phone" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>
      <textarea required rows="5" placeholder="How can we help?" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"></textarea>
      <button class="btn" type="submit">Send Message</button>
    </form>
    <p style="margin-top:24px;opacity:.8">Email: hello@example.com · Phone: (555) 010-2000</p>
  </div></section>
</div>`);
  }

  for (const token of wants) {
    if (!String(token).startsWith("property:")) continue;
    const slug = String(token).slice("property:".length);
    if (!slug || has(`page-${slug}`, `page-property-${slug}`, slug)) continue;
    const title = slug
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    chunks.push(`<div class="page" id="page-${slug}" data-page="${slug}" data-key="${slug}">
  <div class="container detail" style="padding:40px 20px">
    <div class="crumb"><a href="#/properties">← Back to Properties</a> / ${title}</div>
    <h1>${title}</h1>
    <p>Full details for this listing are being finalized. Contact us to schedule a private viewing.</p>
    <div class="actions" style="margin-top:24px"><a href="#/contact" class="btn">Inquire Now</a> <a href="#/properties" class="btn btn-outline">Back to Listings</a></div>
  </div>
</div>`);
  }

  if (chunks.length) {
    const missing = chunks.join("\n");
    if (/<footer[\s>]/i.test(out)) out = out.replace(/<footer[\s>]/i, `${missing}<footer`);
    else if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, `${missing}</body>`);
    else out += missing;
  }

  out = out.replace(/<style id=["']aiwp-page-fallback["'][\s\S]*?<\/style>/i, "");
  const css =
    '<style id="aiwp-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
  if (/<\/head>/i.test(out)) out = out.replace(/<\/head>/i, `${css}</head>`);
  else out = css + out;

  out = out.replace(
    /(<[^>]*\bid=["'](?:home|page-home)["'][^>]*class=["'])([^"']*)(["'])/i,
    (_, pre, cls, post) =>
      pre +
      (/\b(active|is-active)\b/i.test(cls) ? cls : `${cls} active is-active`.trim()) +
      post,
  );

  const router = `<script>(function(){
try{document.documentElement.classList.add("aiwp-routed")}catch(e){}
function qs(s,r){return (r||document).querySelector(s)}
function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}
function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\/+/,"").toLowerCase()}
function pageMatches(p,target){
  if(!p||!target)return false;
  var id=String(p.id||"").toLowerCase();
  var key=String(p.getAttribute("data-key")||p.getAttribute("data-page")||"").toLowerCase();
  var bare=id.replace(/^page-/,"");
  var t=String(target).toLowerCase();
  var tBare=t.replace(/^page-/,"");
  if(tBare.indexOf("property-")===0)tBare=tBare.slice(9);
  return id===t||id===("page-"+t)||id===("page-"+tBare)||id===("page-property-"+tBare)||bare===t||bare===tBare||key===t||key===tBare;
}
function showPage(raw){
  var pages=qsa(".page,[data-page],[data-key]");
  var target=norm(raw)||"home";
  if(target.indexOf("property/")===0){target=target.slice(9)}
  else{target=target.split("/")[0]||"home"}
  if(!pages.length){
    var el=document.getElementById(target)||document.getElementById("page-"+target)||document.getElementById("page-property-"+target);
    if(el)el.scrollIntoView({behavior:"smooth",block:"start"});
    return;
  }
  var found=false;
  pages.forEach(function(p){
    var on=pageMatches(p,target);
    if(on)found=true;
    p.classList.toggle("active",on);
    p.classList.toggle("is-active",on);
    p.style.setProperty("display",on?"block":"none","important");
  });
  if(!found){
    var home=qs("#page-home,#home,[data-key=\\"home\\"]")||pages[0];
    if(home){
      home.classList.add("active");
      home.classList.add("is-active");
      home.style.setProperty("display","block","important");
    }
  }
  try{window.scrollTo(0,0)}catch(e){}
}
function normalizeHref(href){
  href=String(href||"").trim();
  if(!href)return"home";
  if(/^https?:/i.test(href)||/^mailto:/i.test(href)||/^tel:/i.test(href))return null;
  if(href.charAt(0)==="#"){
    var h=norm(href);
    if(!h)return"home";
    if(h.indexOf("property/")===0)return h.slice(9);
    return h.split("/")[0]||"home";
  }
  return norm(href).split("/")[0]||"home";
}
function fromHash(){showPage(location.hash||"#home")}
document.addEventListener("click",function(e){
  var t=e.target;
  var a=t&&t.closest?t.closest("a"):null;
  if(!a)return;
  var href=a.getAttribute("href");
  if(href==null)return;
  var id=normalizeHref(href);
  if(id==null)return;
  e.preventDefault();
  e.stopPropagation();
  a.setAttribute("target","_self");
  var next="#"+id;
  if(location.hash!==next)location.hash=next;
  else showPage(id);
},true);
window.addEventListener("hashchange",fromHash);
var burger=qs("#burger,.burger");
if(burger){
  burger.addEventListener("click",function(ev){
    ev.preventDefault();
    burger.classList.toggle("open");
    var nav=qs("#navlinks,.nav-links,nav .links,#mmenu,.mobile-menu");
    if(nav){
      nav.classList.toggle("open");
      nav.style.display=nav.classList.contains("open")?"flex":"";
    }
  });
}
fromHash();
})();</script>`;

  out = out.replace(/<script\b[\s\S]*?<\/script>/gi, (block) =>
    /showPage\(|location\.hash|hashchange/i.test(block) ? "" : block,
  );
  if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, `${router}</body>`);
  else out += router;
  if (!/<\/body>/i.test(out)) out += "</body>";
  if (!/<\/html>/i.test(out)) out += "</html>";
  return out;
}
