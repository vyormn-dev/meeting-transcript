function routingScript() {
  return `<script>(function(){
try{document.documentElement.classList.add("aiwp-routed")}catch(e){}
function qs(s,r){return (r||document).querySelector(s)}
function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}
function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\/+/,"").toLowerCase()}
function pageMatches(el,target){
  if(!el)return false;
  var id=norm(el.id),key=norm(el.getAttribute("data-page")||el.getAttribute("data-key")||"");
  var t=norm(target);
  return id===t||id==="page-"+t||key===t||id.replace(/^page-/,"")===t;
}
function showPage(raw){
  var target=norm(raw)||"home";
  if(target.indexOf("property/")===0)target=target;
  var pages=qsa(".page,[data-page],[data-key]");
  if(!pages.length)return;
  var found=null;
  for(var i=0;i<pages.length;i++){
    if(pageMatches(pages[i],target)){found=pages[i];break;}
  }
  if(!found&&target==="home"){
    found=qs("#home,#page-home,.page[data-page='home'],.page[data-key='home']")||pages[0];
  }
  pages.forEach(function(p){p.classList.remove("active","is-active");p.style.display="none";});
  if(found){found.classList.add("active","is-active");found.style.display="block";}
  try{document.documentElement.scrollTop=0;document.body.scrollTop=0;}catch(e){}
}
function fromHash(){showPage(location.hash||"#home")}
document.addEventListener("click",function(e){
  var a=e.target&&e.target.closest?e.target.closest("a[href], [data-nav]"):null;
  if(!a)return;
  var href=a.getAttribute("href")||"";
  var nav=a.getAttribute("data-nav")||"";
  var target="";
  if(nav)target=nav;
  else if(href.charAt(0)==="#")target=href.slice(1);
  else return;
  if(!target)return;
  e.preventDefault();
  try{history.pushState(null,"","#"+String(target).replace(/^#/,""))}catch(err){}
  showPage(target);
},true);
window.addEventListener("hashchange",fromHash);
fromHash();
var burger=qs("[data-mobile-toggle],.nav-toggle,.burger");
if(burger){burger.addEventListener("click",function(){document.body.classList.toggle("nav-open")});}
})();</script>`;
}

function collectNavTargets(html) {
  const out = new Set();
  const re = /(?:href=["']#\/?([^"'#?]+)|data-nav=["']([^"']+))["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = String(m[1] || m[2] || "")
      .trim()
      .toLowerCase();
    if (!raw) continue;
    if (raw.indexOf("property/") === 0) out.add("property:" + raw.slice(9));
    else out.add(raw.split("/")[0]);
  }
  return out;
}

function hasPageId(html, names) {
  return names.some((n) => new RegExp(`\\bid=["']${n}["']`, "i").test(html));
}

function buildMissingPages(html) {
  const wants = collectNavTargets(html);
  const chunks = [];
  if (
    (wants.has("about") || wants.has("about-us")) &&
    !hasPageId(html, ["about", "page-about", "about-us"])
  ) {
    chunks.push(
      '<div class="page" id="page-about" data-page="about" data-key="about"><section style="padding:48px"><h1>About</h1><p>About content.</p></section></div>',
    );
  }
  if (
    (wants.has("contact") || wants.has("contact-us")) &&
    !hasPageId(html, ["contact", "page-contact", "contact-us"])
  ) {
    chunks.push(
      '<div class="page" id="page-contact" data-page="contact" data-key="contact"><section style="padding:48px"><h1>Contact</h1><p>Contact form placeholder.</p></section></div>',
    );
  }
  for (const token of wants) {
    if (!String(token).startsWith("property:")) continue;
    const slug = String(token).slice("property:".length);
    if (!slug || hasPageId(html, ["page-" + slug, "page-property-" + slug, slug])) continue;
    chunks.push(
      `<div class="page" id="page-${slug}" data-page="${slug}" data-key="${slug}"><section style="padding:48px"><h1>Detail</h1></section></div>`,
    );
  }
  return chunks.join("\n");
}

function repairTruncatedHtml(html) {
  let out = String(html || "");
  if (
    !/<\/html>/i.test(out) ||
    /<img[^>]*src=["'][^"']*<script/i.test(out) ||
    /<[^>]*<script/i.test(out)
  ) {
    const lower = out.toLowerCase();
    const cutMarkers = [
      lower.lastIndexOf("</div></div></div>"),
      lower.lastIndexOf("</section></div>"),
      lower.lastIndexOf("</div>\n</div>"),
    ];
    const cut = Math.max(...cutMarkers);
    if (cut > 5000) {
      const slice = lower.slice(cut);
      const len = slice.startsWith("</div></div></div>")
        ? 18
        : slice.startsWith("</section></div>")
          ? 16
          : 6;
      out = out.slice(0, cut + len);
    }
    out = out.replace(/<[^>]*$/, "");
  }
  return out;
}

export function finalizePrototypeHtml(html) {
  let out = String(html || "").trim();
  const fence = out.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fence) out = fence[1].trim();
  out = repairTruncatedHtml(out);

  if (!out.toLowerCase().includes("<html")) {
    out = `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Prototype</title></head><body>${out}</body></html>`;
  }
  if (!/name=["']viewport["']/i.test(out)) {
    out = out.replace(
      /<head([^>]*)>/i,
      '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">',
    );
  }
  out = out.replace(/\s+target=["'](_parent|_top|_blank)["']/gi, ' target="_self"');

  const missing = buildMissingPages(out);
  if (missing) {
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
      pre + (/\b(active|is-active)\b/i.test(cls) ? cls : `${cls} active is-active`.trim()) + post,
  );

  out = out.replace(/<script\b[\s\S]*?<\/script>/gi, (block) =>
    /showPage\(|location\.hash|hashchange/i.test(block) ? "" : block,
  );
  if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, `${routingScript()}</body>`);
  else out += routingScript();
  if (!/<\/body>/i.test(out)) out += "</body>";
  if (!/<\/html>/i.test(out)) out += "</html>";
  return out;
}

export function stubHtml(title) {
  const t = title || "Website design concept";
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>${t}</title><style>body{margin:0;font-family:Georgia,serif;background:#0b1220;color:#f8fafc}header{padding:56px 40px;background:linear-gradient(135deg,#0ea5e9,#0369a1)}h1{margin:0;font-size:48px}nav{display:flex;gap:16px;padding:16px 40px;background:#020617}main{padding:40px;display:grid;gap:24px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}section{background:#111827;border-radius:16px;padding:24px}.cta{display:inline-block;margin-top:16px;padding:12px 20px;background:#fbbf24;color:#111;border-radius:999px;text-decoration:none;font-weight:700}footer{padding:32px 40px;opacity:.7}</style></head><body><nav><span>Home</span><span>Services</span><span>About</span><span>Contact</span></nav><header id="home" class="page active is-active" data-page="home"><h1>${t}</h1><p>Concept generated from meeting transcript (stub AI until provider keys are configured).</p><a class="cta" href="#contact">Contact us</a></header><main><section><h2>Services</h2><p>Derived from meeting discussion.</p></section><section><h2>About</h2><p>No invented business facts.</p></section><section id="contact" class="page" data-page="contact"><h2>Contact</h2><p>Form placeholder.</p></section></main><footer>Design preview only — not production code.</footer></body></html>`;
}

export function svgDataUrl(label, w, h) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0ea5e9"/><stop offset="1" stop-color="#0369a1"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><rect x="40" y="40" width="${w - 80}" height="${h - 80}" rx="24" fill="#0f172a" opacity="0.35"/><text x="50%" y="46%" text-anchor="middle" fill="#f8fafc" font-family="Georgia,serif" font-size="36">${label}</text><text x="50%" y="54%" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="18">Stub preview — configure RENDER_SERVICE_URL</text></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

export function wrapFigmaBanner(html, title) {
  const banner = `<div data-aiwp-figma-title="${String(title).replace(/"/g, "")}" style="font:600 14px/1.4 system-ui,sans-serif;padding:10px 16px;background:#111827;color:#f8fafc;border-bottom:3px solid #38bdf8">${title}</div>`;
  if (/<body[^>]*>/i.test(html)) {
    return html.replace(/<body([^>]*)>/i, `<body$1>${banner}`);
  }
  return banner + html;
}

export const SYSTEM_FULL = `You are a world-class product designer creating a PREMIUM professional MULTI-PAGE website prototype from a meeting-derived brief.

OUTPUT
- Return ONLY one complete HTML document with embedded <style> and a small inline <script> for page routing.
- Include <meta name="viewport" content="width=device-width, initial-scale=1">.
- No markdown fences, no commentary.
- No external JS libraries. Google Fonts <link> is allowed.
- PHOTOGRAPHY IS REQUIRED via real HTTPS Unsplash/Pexels URLs.

MULTI-PAGE NAVIGATION
- Include ALL pages from site_map / pages_and_sections as separate full-page views inside this one HTML file.
- Write listing cards and detail pages as STATIC HTML.
- Keep inline JS tiny: page routing + mobile menu only.

MOBILE RESPONSIVE
- Mobile-first CSS. Breakpoints around 640px and 960px. No horizontal scroll at 390px.

PREMIUM PROFESSIONAL QUALITY
- High-end agency look. Photorealistic imagery only. Industry-correct CTAs.
- Meeting fidelity for directives, hero, listings, site map.

FORBIDDEN
- Cartoon/clip-art photography substitutes
- Dead links / single-page-only when multiple pages were requested
- Broken mobile layouts`;

export const SYSTEM_SURGICAL = `You are a senior front-end designer performing a SURGICAL revision of an existing premium website prototype.

REVISION MODE = SURGICAL (NON-NEGOTIABLE)
- You are given the COMPLETE previous HTML prototype (the approved design).
- Apply ONLY the requested changes from rejection feedback and/or the follow-up meeting change list.
- Do NOT redesign unrelated pages, sections, colors, typography, imagery, copy, or layout.
- Keep all working multi-page routes, listing cards, detail pages, scripts, and photorealistic images unless explicitly asked to change them.
- Return the FULL HTML document (previous site with the requested edits applied), not a fragment.
- Full redesign is forbidden in this mode.

OUTPUT
- Return ONLY the complete HTML document.
- No markdown fences, no commentary.`;

export const SYSTEM_REQUIREMENTS = `You are a Senior Website Strategist and Creative Director for a premium web design agency.

Translate the client meeting transcript into a precise website design brief for a PREMIUM, PROFESSIONAL MULTI-PAGE website concept.

PRIMARY RULES
- Meeting transcript is authoritative. Explicit requests are MUST-IMPLEMENT directives.
- Capture site_map for every page discussed, including detail pages.
- Photorealistic imagery only. Premium professional aesthetic. Mobile-perfect.
- Return STRICT JSON only.`;

export const SYSTEM_FOLLOWUP_EXTRACT = `You extract ONLY the website design changes requested in a follow-up client meeting.

RULES
- The client already has an approved website design. Do NOT invent a new site.
- From the new transcript, list only concrete change requests (copy, sections, colors, pages, CTAs, images, footer, nav, etc.).
- Ignore small talk, greetings, and unrelated discussion.
- If the client asks to redesign everything / start over, set full_redo=true.
- Return STRICT JSON only.`;
