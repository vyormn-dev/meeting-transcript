/**
 * AIWP 53 — keep prototype button/nav clicks inside the HTML preview.
 *
 * Problem: preview iframe used allow-same-origin, so relative hrefs like
 * /about navigated into the Next.js Design Review app.
 *
 * Fix: harden finalizePrototypeHtml + routingScript so in-prototype
 * navigation stays hash-based and never leaves the document.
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
      out[line.slice(0, i)] = line.slice(i + 1);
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
function routingScript() {
  return '<script>(function(){function qs(s,r){return (r||document).querySelector(s)}function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}function showPage(id){var pages=qsa(".page,[data-page]");if(!pages.length){var el=document.getElementById(id);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}var target=id||"home";var found=false;pages.forEach(function(p){var on=(p.id===target);if(on)found=true;p.classList.toggle("is-active",on);p.style.display=on?"block":"none"});if(!found){var home=qs("#home")||pages[0];if(home){home.classList.add("is-active");home.style.display="block"}}qsa("a[href]").forEach(function(a){var href=a.getAttribute("href")||"";var nav=a.getAttribute("data-nav")||(href.charAt(0)==="#"&&href.slice(1));if(nav)a.classList.toggle("active",String(nav)===String(target))});var nav=qs("#navlinks,.nav-links,nav .links");var burger=qs("#burger,.burger");if(nav)nav.classList.remove("open");if(burger){burger.classList.remove("open");burger.setAttribute("aria-expanded","false")}try{window.scrollTo(0,0)}catch(e){}}function normalizeHref(href){href=String(href||"").trim();if(!href||href==="#")return "home";if(/^https?:/i.test(href)||/^mailto:/i.test(href)||/^tel:/i.test(href))return null;if(href.charAt(0)==="#")return href.slice(1)||"home";try{var u=new URL(href,"https://prototype.local/");var path=(u.pathname||"").replace(/^\\/+|\\/+$/g,"");var map={"":"home","index":"home","index.html":"home","home":"home","about":"about","about-us":"about","about.html":"about","contact":"contact","contact-us":"contact","contact.html":"contact","properties":"properties","listings":"properties","property":"properties"};if(map[path.toLowerCase()])return map[path.toLowerCase()];var m=path.match(/property[_-]?(\\d+)/i)||path.match(/listings?\\/(\\d+)/i);if(m)return "property-"+m[1];if(u.hash)return u.hash.replace(/^#/,"")||"home";return path.toLowerCase()||"home"}catch(e){return "home"}}function fromHash(){var h=(location.hash||"#home").replace(/^#/,"");showPage(h||"home")}document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a");if(!a)return;if(a.hasAttribute("download"))return;var href=a.getAttribute("href");if(href==null)return;var id=normalizeHref(href);if(id==null)return;e.preventDefault();e.stopPropagation();a.setAttribute("target","_self");var next="#"+id;if(location.hash!==next)location.hash=next;else showPage(id)},true);window.addEventListener("hashchange",fromHash);var burger=qs("#burger,.burger");if(burger){burger.addEventListener("click",function(ev){ev.preventDefault();burger.classList.toggle("open");var nav=qs("#navlinks,.nav-links,nav .links");if(nav)nav.classList.toggle("open");burger.setAttribute("aria-expanded",burger.classList.contains("open")?"true":"false")})}fromHash()})();<\\/script>';
}
function finalizePrototypeHtml(html) {
  let out = String(html || '').trim();
  const fence = out.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) out = fence[1].trim();
  if (!out.toLowerCase().includes('<html')) {
    out = '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Prototype</title></head><body>' + out + '</body></html>';
  }
  if (!/name=["']viewport["']/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  out = out.replace(/\\s+target=["'](_parent|_top|_blank)["']/gi, ' target="_self"');
  if (!/<\\/html>/i.test(out)) {
    const lastArticle = out.toLowerCase().lastIndexOf('</article>');
    if (lastArticle > 0) out = out.slice(0, lastArticle + '</article>'.length);
  }
  const existingIds = new Set([...out.matchAll(/\\bid=["']([^"']+)["']/gi)].map((m) => m[1]));
  function mapPathToId(raw) {
    const path = String(raw || '').replace(/^\\/+|\\/+$/g, '').toLowerCase();
    const map = {
      '': 'home', 'index': 'home', 'index.html': 'home', 'home': 'home',
      'about': 'about', 'about-us': 'about', 'about.html': 'about',
      'contact': 'contact', 'contact-us': 'contact', 'contact.html': 'contact',
      'properties': 'properties', 'listings': 'properties', 'property': 'properties',
    };
    if (map[path]) return map[path];
    const m = path.match(/property[_-]?(\\d+)/i) || path.match(/listings?\\/(\\d+)/i);
    if (m) return 'property-' + m[1];
    return path || 'home';
  }
  out = out.replace(/href=["']([^"']+)["']/gi, function(full, href) {
    const h = String(href || '').trim();
    if (!h || /^https?:/i.test(h) || /^mailto:/i.test(h) || /^tel:/i.test(h) || h.startsWith('data:')) return full;
    if (h.startsWith('#')) {
      const id = h.slice(1);
      if (!id) return 'href="#home"';
      if (existingIds.has(id)) return 'href="#' + id + '"';
      const fallback = existingIds.has('properties') ? 'properties' : (existingIds.has('home') ? 'home' : id);
      return 'href="#' + fallback + '"';
    }
    const id = mapPathToId(h.split('#')[0].split('?')[0]);
    const finalId = existingIds.has(id) ? id : (existingIds.has('properties') ? 'properties' : (existingIds.has('home') ? 'home' : id));
    return 'href="#' + finalId + '"';
  });
  if (!/<style[^>]*>[\\s\\S]*\\.page\\s*\\{[\\s\\S]*display\\s*:\\s*none/i.test(out)) {
    out = out.replace(/<\\/head>/i, '<style>.page{display:none}.page.is-active,.page:target{display:block}body:has(.page:target) .page.is-active:not(:target){display:none}@media(max-width:768px){.grid{grid-template-columns:1fr!important}.nav-links.open,#navlinks.open{display:flex;flex-direction:column}}</style></head>');
  }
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

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const design = w.nodes.find((n) => n.name === "Claude Website Design Generation");
if (!design) throw new Error("Design node missing");

let code = String(design.parameters.jsCode || "");
const start = code.indexOf("function routingScript()");
const end = code.indexOf("function normalizeHtml(html)");
if (start < 0 || end < 0 || end <= start) {
  throw new Error("Could not locate routingScript/finalizePrototypeHtml block");
}
code = code.slice(0, start) + replacement.trim() + "\n" + code.slice(end);
design.parameters.jsCode = code;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vCode =
  verify.nodes.find((n) => n.name === "Claude Website Design Generation")
    ?.parameters?.jsCode || "";

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: {
        normalizeHref: vCode.includes("normalizeHref"),
        mapPathToId: vCode.includes("mapPathToId"),
        stripBreakoutTargets: vCode.includes("_parent|_top|_blank"),
        captureClick: vCode.includes('addEventListener("click"'),
      },
    },
    null,
    2,
  ),
);

// Keep a local copy for debugging.
fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-nav-patched.js",
  vCode,
);
