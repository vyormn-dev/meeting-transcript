/**
 * Fix nav that appears dead:
 * 1) Truncated HTML missing About/Contact → inject those pages
 * 2) #/property/slug mapped to page-property-* while HTML uses page-{slug}
 * 3) CSS fallback that always forces #page-home visible
 * 4) Completeness retry requiring real page ids (not mere hrefs)
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";

function readEnv(path) {
  const out = {};
  try {
    for (const line of fs.readFileSync(path, "utf8").split(/\r?\n/)) {
      if (!line || line.startsWith("#") || !line.includes("=")) continue;
      const i = line.indexOf("=");
      out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  } catch {}
  return out;
}

const app = readEnv("D:/Projects/AIwebsite/.env.local");
const key = (app.N8N_API_KEY || "").trim();
if (!key) throw new Error("N8N_API_KEY missing");

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

async function api(method, pathname, body) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 400) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const replacement = `
function isPrototypeComplete(html) {
  const out = String(html || '');
  if (!out) return false;
  const ids = [...out.matchAll(/\\bid=["']([^"']+)["']/gi)].map((m) => String(m[1] || '').toLowerCase());
  const hasId = (...names) => names.some((n) => ids.includes(String(n).toLowerCase()));
  const hasHome = hasId('home', 'page-home');
  const hasBody = /<\\/body>/i.test(out) && /<\\/html>/i.test(out);
  const hasPhotoreal = /(images\\.unsplash\\.com|images\\.pexels\\.com)/i.test(out);
  // Only require About/Contact/Properties when the nav actually links to them.
  const navWants = (token) => new RegExp('href=["']#\\\\/?' + token + '["']', 'i').test(out) || new RegExp('data-nav=["']' + token + '["']', 'i').test(out);
  const needAbout = navWants('about');
  const needContact = navWants('contact');
  const needProps = navWants('properties') || navWants('listings');
  const hasAbout = !needAbout || hasId('about', 'page-about', 'about-us');
  const hasContact = !needContact || hasId('contact', 'page-contact', 'contact-us');
  const hasProps = !needProps || hasId('properties', 'page-properties', 'listings', 'page-listings');
  return Boolean(hasBody && hasHome && hasPhotoreal && hasAbout && hasContact && hasProps);
}

function routingScript() {
  // Keep this string free of fragile escaped regexes. Prefer indexOf/split.
  return [
    '<script>(function(){',
    'try{document.documentElement.classList.add("aiwp-routed")}catch(e){}',
    'function qs(s,r){return (r||document).querySelector(s)}',
    'function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}',
    'function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\\\/+/,"").toLowerCase()}',
    'function pageMatches(p,target){if(!p||!target)return false;var id=String(p.id||"").toLowerCase();var key=String(p.getAttribute("data-key")||p.getAttribute("data-page")||"").toLowerCase();var bare=id.replace(/^page-/,"");var t=String(target).toLowerCase();var tBare=t.replace(/^page-/,"");if(tBare.indexOf("property-")===0)tBare=tBare.slice(9);return id===t||id===("page-"+t)||id===("page-"+tBare)||id===("page-property-"+tBare)||bare===t||bare===tBare||key===t||key===tBare}',
    'function showPage(raw){var pages=qsa(".page,[data-page],[data-key]");var target=norm(raw)||"home";if(target.indexOf("property/")===0){target=target.slice(9)}else{target=target.split("/")[0]||"home"}if(!pages.length){var el=document.getElementById(target)||document.getElementById("page-"+target)||document.getElementById("page-property-"+target);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}var found=false;pages.forEach(function(p){var on=pageMatches(p,target);if(on)found=true;p.classList.toggle("active",on);p.classList.toggle("is-active",on);p.style.setProperty("display",on?"block":"none","important")});if(!found){var home=qs("#page-home,#home,[data-key=\\\\"home\\\\"]")||pages[0];if(home){home.classList.add("active");home.classList.add("is-active");home.style.setProperty("display","block","important")}}try{window.scrollTo(0,0)}catch(e){}}',
    'function normalizeHref(href){href=String(href||"").trim();if(!href)return"home";if(/^https?:/i.test(href)||/^mailto:/i.test(href)||/^tel:/i.test(href))return null;if(href.charAt(0)==="#"){var h=norm(href);if(!h)return"home";if(h.indexOf("property/")===0)return h.slice(9);return h.split("/")[0]||"home"}return norm(href).split("/")[0]||"home"}',
    'function fromHash(){showPage(location.hash||"#home")}',
    'document.addEventListener("click",function(e){var t=e.target;var a=t&&t.closest?t.closest("a"):null;if(!a)return;var href=a.getAttribute("href");if(href==null)return;var id=normalizeHref(href);if(id==null)return;e.preventDefault();e.stopPropagation();a.setAttribute("target","_self");var next="#"+id;if(location.hash!==next)location.hash=next;else showPage(id)},true);',
    'window.addEventListener("hashchange",fromHash);',
    'var burger=qs("#burger,.burger");if(burger){burger.addEventListener("click",function(ev){ev.preventDefault();burger.classList.toggle("open");var nav=qs("#navlinks,.nav-links,nav .links,#mmenu,.mobile-menu");if(nav){nav.classList.toggle("open");nav.style.display=nav.classList.contains("open")?"flex":""}})}',
    'fromHash();',
    '})();</script>'
  ].join('');
}

function collectNavTargets(html) {
  const out = new Set();
  const re = /(?:href=["']#\\/?([^"'#?]+)|data-nav=["']([^"']+))["']/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = String(m[1] || m[2] || '').trim().toLowerCase();
    if (!raw) continue;
    if (raw.indexOf('property/') === 0) out.add('property:' + raw.slice(9));
    else out.add(raw.split('/')[0]);
  }
  return out;
}

function hasPageId(html, names) {
  return names.some((n) => new RegExp('\\\\bid=["']' + n + '["']', 'i').test(html));
}

function buildMissingPages(html) {
  const wants = collectNavTargets(html);
  const chunks = [];
  const brandMatch = html.match(/<title[^>]*>([^<]+)<\\/title>/i);
  const brand = (brandMatch && brandMatch[1] ? brandMatch[1] : 'Our Company').replace(/Website design concept/i, '').trim() || 'Our Company';

  if ((wants.has('about') || wants.has('about-us')) && !hasPageId(html, ['about', 'page-about', 'about-us'])) {
    chunks.push(
      '<div class="page" id="page-about" data-page="about" data-key="about">' +
        '<div class="banner" style="background-image:url(\\'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1920&q=80\\')">' +
          '<div class="container"><h1>About <em>Us</em></h1><p>Our story, values, and the team behind ' + brand + '.</p></div>' +
        '</div>' +
        '<section class="pad"><div class="container">' +
          '<div class="sec-head"><h2>Who We Are</h2><div class="bar"></div>' +
          '<p>We help clients find exceptional homes with clear guidance, honest advice, and a premium end-to-end experience.</p></div>' +
          '<div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:24px">' +
            '<article class="card"><div class="body"><h3>Client-first service</h3><p>Every recommendation is tailored to your lifestyle, budget, and timeline.</p></div></article>' +
            '<article class="card"><div class="body"><h3>Local expertise</h3><p>Deep market knowledge across neighborhoods, pricing, and negotiation.</p></div></article>' +
            '<article class="card"><div class="body"><h3>Premium portfolio</h3><p>Curated listings chosen for design quality, location, and long-term value.</p></div></article>' +
          '</div>' +
          '<div style="text-align:center;margin-top:40px"><a href="#/contact" class="btn">Talk to our team</a></div>' +
        '</div></section>' +
      '</div>'
    );
  }

  if ((wants.has('contact') || wants.has('contact-us')) && !hasPageId(html, ['contact', 'page-contact', 'contact-us'])) {
    chunks.push(
      '<div class="page" id="page-contact" data-page="contact" data-key="contact">' +
        '<div class="banner" style="background-image:url(\\'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=1920&q=80\\')">' +
          '<div class="container"><h1>Contact <em>Us</em></h1><p>Tell us what you are looking for — we respond within 24 hours.</p></div>' +
        '</div>' +
        '<section class="pad"><div class="container" style="max-width:760px">' +
          '<div class="sec-head"><h2>Get in Touch</h2><div class="bar"></div><p>Call, email, or send a message and a specialist will follow up.</p></div>' +
          '<form onsubmit="event.preventDefault();alert(\\'Thanks — we will contact you shortly.\\');return false;" style="display:grid;gap:14px">' +
            '<input required placeholder="Full name" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>' +
            '<input required type="email" placeholder="Email" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>' +
            '<input placeholder="Phone" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"/>' +
            '<textarea required rows="5" placeholder="How can we help?" style="padding:14px 16px;border:1px solid #ddd;border-radius:8px;font:inherit"></textarea>' +
            '<button class="btn" type="submit">Send Message</button>' +
          '</form>' +
          '<p style="margin-top:24px;opacity:.8">Email: hello@example.com · Phone: (555) 010-2000</p>' +
        '</div></section>' +
      '</div>'
    );
  }

  // Soft stubs for property detail links that have no matching page.
  for (const token of wants) {
    if (!String(token).startsWith('property:')) continue;
    const slug = String(token).slice('property:'.length);
    if (!slug) continue;
    if (hasPageId(html, ['page-' + slug, 'page-property-' + slug, slug])) continue;
    const title = slug.replace(/-/g, ' ').replace(/\\b\\w/g, (c) => c.toUpperCase());
    chunks.push(
      '<div class="page" id="page-' + slug + '" data-page="' + slug + '" data-key="' + slug + '">' +
        '<div class="container detail" style="padding:40px 20px">' +
          '<div class="crumb"><a href="#/properties">← Back to Properties</a> / ' + title + '</div>' +
          '<h1>' + title + '</h1>' +
          '<p>Full details for this listing are being finalized. Contact us to schedule a private viewing.</p>' +
          '<div class="actions" style="margin-top:24px"><a href="#/contact" class="btn">Inquire Now</a> <a href="#/properties" class="btn btn-outline">Back to Listings</a></div>' +
        '</div>' +
      '</div>'
    );
  }

  return chunks.join('\\n');
}

function repairTruncatedHtml(html) {
  let out = String(html || '');
  // If a router/script was injected mid-tag during a prior truncation salvage, drop trailing junk after last healthy page close when possible.
  if (!/<\\/html>/i.test(out) || /<img[^>]*src=["'][^"']*<script/i.test(out) || /<[^>]*<script/i.test(out)) {
    const cutMarkers = [
      out.toLowerCase().lastIndexOf('</div></div></div>'),
      out.toLowerCase().lastIndexOf('</section></div>'),
      out.toLowerCase().lastIndexOf('</div>\\n</div>'),
    ];
    const cut = Math.max(...cutMarkers);
    if (cut > 5000) {
      out = out.slice(0, cut + (out.toLowerCase().slice(cut).startsWith('</div></div></div>') ? 18 : out.toLowerCase().slice(cut).startsWith('</section></div>') ? 16 : 6));
    }
    // Strip any dangling open tags / broken attributes at the end.
    out = out.replace(/<[^>]*$/,'');
  }
  return out;
}

function finalizePrototypeHtml(html) {
  let out = String(html || '').trim();
  const fence = out.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) out = fence[1].trim();
  out = repairTruncatedHtml(out);
  if (!out.toLowerCase().includes('<html')) {
    out = '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Prototype</title></head><body>' + out + '</body></html>';
  }
  if (!/name=["']viewport["']/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  out = out.replace(/\\s+target=["'](_parent|_top|_blank)["']/gi, ' target="_self"');

  // Ensure missing About/Contact/property pages exist for every nav link.
  const missing = buildMissingPages(out);
  if (missing) {
    if (/<footer[\\s>]/i.test(out)) out = out.replace(/<footer[\\s>]/i, missing + '<footer');
    else if (/<\\/body>/i.test(out)) out = out.replace(/<\\/body>/i, missing + '</body>');
    else out += missing;
  }

  // CSS fallback: home only when router has not taken over / no active page.
  out = out.replace(/<style id=["']aiwp-page-fallback["'][\\s\\S]*?<\\/style>/i, '');
  const css = '<style id="aiwp-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
  if (/<\\/head>/i.test(out)) out = out.replace(/<\\/head>/i, css + '</head>');
  else out = css + out;

  // Mark home active in markup.
  out = out.replace(
    /(<[^>]*\\bid=["'](?:home|page-home)["'][^>]*class=["'])([^"']*)(["'])/i,
    function(_, pre, cls, post) {
      return pre + (/\\b(active|is-active)\\b/i.test(cls) ? cls : (cls + ' active is-active').trim()) + post;
    }
  );
  out = out.replace(
    /(<[^>]*class=["'])([^"']*)(["'][^>]*\\bid=["'](?:home|page-home)["'])/i,
    function(_, pre, cls, post) {
      return pre + (/\\b(active|is-active)\\b/i.test(cls) ? cls : (cls + ' active is-active').trim()) + post;
    }
  );

  // Replace old routers, inject safe one.
  out = out.replace(/<script\\b[\\s\\S]*?<\\/script>/gi, function(block) {
    return /showPage\\(|location\\.hash|hashchange/i.test(block) ? '' : block;
  });
  if (/<\\/body>/i.test(out)) out = out.replace(/<\\/body>/i, routingScript() + '</body>');
  else out += routingScript();
  if (!/<\\/body>/i.test(out)) out += '</body>';
  if (!/<\\/html>/i.test(out)) out += '</html>';
  return out;
}
`;

const generationHook = `
let html; let liveAi = false; let model = ctx.model || provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, isSurgical ? 16000 : 16000, isSurgical ? 0.15 : 0.2);
  model = out.model; liveAi = out.liveAi;
  html = out.liveAi ? normalizeHtml(out.text) : (previousPrototypeHtml || stubHtml(title, provider));
  if (isSurgical && previousPrototypeHtml && html.length < Math.min(5000, previousPrototypeHtml.length * 0.35)) {
    html = previousPrototypeHtml;
  }
  if (!isSurgical && liveAi && !isPrototypeComplete(html)) {
    const rescueUser = user + '\\n\\nEMERGENCY FIX: Previous HTML was incomplete. Return COMPLETE multipage HTML including Home, Properties, About, Contact, footer, and every linked property detail page as real id="page-*" sections. Do not truncate.';
    try {
      const rescue = await callProvider.call(this, cfg, provider, system, rescueUser, 16000, 0.15);
      model = rescue.model || model;
      liveAi = rescue.liveAi;
      if (rescue.liveAi) {
        const rescued = normalizeHtml(rescue.text);
        if (isPrototypeComplete(rescued) || rescued.length > html.length) html = rescued;
      }
    } catch (rescueErr) {}
    html = normalizeHtml(html);
  }
} catch (e) {
  html = previousPrototypeHtml || stubHtml(title, provider); liveAi = false;
}
return [{ json: { ...ctx, prototypeHtml: html, previousPrototypeHtml, revisionMode, liveAi, provider, designProvider: provider, model } }];
`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const design = w.nodes.find((n) => n.name === "Claude Website Design Generation");
if (!design) throw new Error("Design node missing");
let code = String(design.parameters.jsCode || "");

const start = code.indexOf("function routingScript()");
const end = code.indexOf("function normalizeHtml(html)");
if (start < 0 || end < 0 || end <= start) {
  throw new Error("Could not locate routingScript/finalizePrototypeHtml block");
}
// Drop any prior isPrototypeComplete sitting just before routingScript.
let insertAt = start;
const priorComplete = code.lastIndexOf("function isPrototypeComplete(", start);
if (priorComplete >= 0 && start - priorComplete < 2500) insertAt = priorComplete;

code = code.slice(0, insertAt) + replacement.trim() + "\n" + code.slice(end);

const genStart = code.indexOf("let html; let liveAi = false; let model = ctx.model || provider;");
const genEnd = code.lastIndexOf(
  "return [{ json: { ...ctx, prototypeHtml: html, previousPrototypeHtml, revisionMode, liveAi, provider, designProvider: provider, model } }];",
);
if (genStart < 0 || genEnd < 0 || genEnd <= genStart) {
  throw new Error("Could not locate generation hook");
}
code =
  code.slice(0, genStart) +
  generationHook.trim() +
  "\n" +
  code.slice(
    genEnd +
      "return [{ json: { ...ctx, prototypeHtml: html, previousPrototypeHtml, revisionMode, liveAi, provider, designProvider: provider, model } }];"
        .length,
  );

design.parameters.jsCode = code;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: {
        isPrototypeComplete: code.includes("function isPrototypeComplete("),
        buildMissingPages: code.includes("buildMissingPages"),
        aiwpRouted: code.includes("aiwp-routed"),
        propertyBareMatch: code.includes("page-property-"),
        rescueRetry: code.includes("EMERGENCY FIX"),
      },
      codeLen: code.length,
    },
    null,
    2,
  ),
);

fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-navfix.js",
  code,
);
