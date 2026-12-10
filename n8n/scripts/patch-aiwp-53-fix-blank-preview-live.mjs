/**
 * Fix blank Design Review previews caused by:
 * 1) .page{display:none} with no visible home when router JS fails
 * 2) broken injected router regexes from prior patch escaping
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
  // Keep this string free of fragile escaped regexes. Prefer indexOf/split.
  return [
    '<script>(function(){',
    'function qs(s,r){return (r||document).querySelector(s)}',
    'function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}',
    'function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\\\/+/,"").toLowerCase()}',
    'function pageMatches(p,target){if(!p||!target)return false;var id=String(p.id||"").toLowerCase();var key=String(p.getAttribute("data-key")||p.getAttribute("data-page")||"").toLowerCase();var bare=id.replace(/^page-/,"");return id===target||id===("page-"+target)||bare===target||key===target}',
    'function showPage(raw){var pages=qsa(".page,[data-page],[data-key]");var target=norm(raw)||"home";if(target.indexOf("property/")===0){target="page-property-"+target.slice(9)}else{target=target.split("/")[0]||"home"}if(!pages.length){var el=document.getElementById(target)||document.getElementById("page-"+target);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}var found=false;pages.forEach(function(p){var on=pageMatches(p,target);if(on)found=true;p.classList.toggle("active",on);p.classList.toggle("is-active",on);p.style.setProperty("display",on?"block":"none","important")});if(!found){var home=qs("#page-home,#home,[data-key=\\\\"home\\\\"]")||pages[0];if(home){home.classList.add("active");home.classList.add("is-active");home.style.setProperty("display","block","important")}}try{window.scrollTo(0,0)}catch(e){}}',
    'function normalizeHref(href){href=String(href||"").trim();if(!href)return"home";if(/^https?:/i.test(href)||/^mailto:/i.test(href)||/^tel:/i.test(href))return null;if(href.charAt(0)==="#"){var h=norm(href);if(!h)return"home";if(h.indexOf("property/")===0)return"page-property-"+h.slice(9);return h.split("/")[0]||"home"}return norm(href).split("/")[0]||"home"}',
    'function fromHash(){showPage(location.hash||"#home")}',
    'document.addEventListener("click",function(e){var t=e.target;var a=t&&t.closest?t.closest("a"):null;if(!a)return;var href=a.getAttribute("href");if(href==null)return;var id=normalizeHref(href);if(id==null)return;e.preventDefault();e.stopPropagation();a.setAttribute("target","_self");var next="#"+id;if(location.hash!==next)location.hash=next;else showPage(id)},true);',
    'window.addEventListener("hashchange",fromHash);',
    'var burger=qs("#burger,.burger");if(burger){burger.addEventListener("click",function(ev){ev.preventDefault();burger.classList.toggle("open");var nav=qs("#navlinks,.nav-links,nav .links,#mmenu,.mobile-menu");if(nav){nav.classList.toggle("open");nav.style.display=nav.classList.contains("open")?"flex":""}})}',
    'fromHash();',
    '})();</script>'
  ].join('');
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

  // If truncated, cut to last complete page block when possible.
  if (!/<\\/html>/i.test(out)) {
    const lastPageClose = Math.max(
      out.toLowerCase().lastIndexOf('</article>'),
      out.toLowerCase().lastIndexOf('</div>'),
    );
    // keep content; just ensure closers later
  }

  // CSS fallback so home remains visible even if router JS fails.
  if (!/aiwp-page-fallback/i.test(out)) {
    const css = '<style id="aiwp-page-fallback">.page{display:none}#home,#page-home,.page.active,.page.is-active{display:block!important}</style>';
    if (/<\\/head>/i.test(out)) out = out.replace(/<\\/head>/i, css + '</head>');
    else out = css + out;
  }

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

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: {
        fallbackCss: code.includes("aiwp-page-fallback"),
        markHomeActive: code.includes("page-home"),
        safeRouterJoin: code.includes("].join('')"),
      },
    },
    null,
    2,
  ),
);

fs.writeFileSync(
  "D:/Projects/meeting transcript/n8n/scripts/_tmp-design-blankfix.js",
  code,
);
