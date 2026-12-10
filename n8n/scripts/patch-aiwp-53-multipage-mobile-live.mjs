/**
 * AIWP 53 — multi-page working navigation + mobile-perfect prototypes.
 *
 * Ensures meeting-requested pages (About, Contact, Properties, property
 * detail views) are real navigable pages inside the single HTML prototype,
 * with responsive mobile layouts every time.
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

const providerHelpers = `
async function callAnthropic(apiKey, model, system, user, maxTokens) {
  const resp = await this.helpers.httpRequest({
    method: 'POST', url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' },
    body: { model, max_tokens: maxTokens, thinking: { type: 'between_tools' }, output_config: { effort: 'medium' }, system, messages: [{ role: 'user', content: user }] },
    json: true,
  });
  return (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
}
async function callOpenAI(apiKey, model, system, user, temperature) {
  const resp = await this.helpers.httpRequest({
    method: 'POST', url: 'https://api.openai.com/v1/chat/completions',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + apiKey },
    body: { model, temperature: temperature == null ? 0.2 : temperature, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] },
    json: true,
  });
  return resp.choices?.[0]?.message?.content || '';
}
async function callGemini(apiKey, model, system, user, temperature) {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(apiKey),
    headers: { 'content-type': 'application/json' },
    body: { contents: [{ role: 'user', parts: [{ text: system + '\\n\\n' + user }] }], generationConfig: { temperature: temperature == null ? 0.2 : temperature, maxOutputTokens: 16000 } },
    json: true,
  });
  return (resp.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\\n');
}
async function callProvider(cfg, provider, system, user, maxTokens, temperature) {
  if (provider === 'openai') {
    const apiKey = String(cfg.openaiApiKey || '').trim();
    const model = String(cfg.openaiModel || 'gpt-4.1').trim();
    if (!apiKey) return { text: '', model, liveAi: false, missing: 'OPENAI_API_KEY' };
    return { text: await callOpenAI.call(this, apiKey, model, system, user, temperature), model, liveAi: true };
  }
  if (provider === 'gemini') {
    const apiKey = String(cfg.geminiApiKey || '').trim();
    const model = String(cfg.geminiModel || 'gemini-2.0-flash').trim();
    if (!apiKey) return { text: '', model, liveAi: false, missing: 'GEMINI_API_KEY' };
    return { text: await callGemini.call(this, apiKey, model, system, user, temperature), model, liveAi: true };
  }
  const apiKey = String(cfg.anthropicApiKey || '').trim();
  const model = String(cfg.anthropicModel || 'claude-sonnet-5-5').trim();
  if (!apiKey) return { text: '', model, liveAi: false, missing: 'ANTHROPIC_API_KEY' };
  return { text: await callAnthropic.call(this, apiKey, model, system, user, maxTokens || 4096), model, liveAi: true };
}
function extractJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fence = raw.match(/\`\`\`(?:json)?\\s*([\\s\\S]*?)\`\`\`/i);
  const candidate = fence ? fence[1].trim() : raw;
  try { return JSON.parse(candidate); } catch {}
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(candidate.slice(start, end + 1)); } catch {}
  }
  const match = candidate.match(/\\{[\\s\\S]*\\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}
`;

const requirementsJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || 'anthropic').toLowerCase();
${providerHelpers}

const system = \`You are a Senior Website Strategist and Creative Director for a premium web design agency.

Translate the client meeting transcript into a precise website design brief for a PREMIUM, PROFESSIONAL MULTI-PAGE website concept.

PRIMARY RULES
- The meeting transcript is authoritative. Explicit client requests are MUST-IMPLEMENT directives.
- If the meeting mentions multiple pages (Home, About, Contact, Properties, detail pages, etc.), capture a complete site_map with every page and its sections.
- Property/listing cards that open details must be modeled as real detail pages/routes, not dead buttons.
- The website must look like a high-end agency deliverable — never cartoonish or clip-art.
- Imagery must be photorealistic real-life photography. Never flat vector cartoon houses.
- Prefer client-provided assets when available. Otherwise specify Unsplash/Pexels photorealistic subjects.
- Mobile responsiveness is mandatory: every page must be planned for excellent mobile layout.
- Do not invent factual business claims. Mark gaps as assumptions.
- Return STRICT JSON only.

Required fields include:
business_name, business_overview, industry, website_purpose, target_audience,
site_map, pages_and_sections, navigation_structure, colours_and_typography, layout_and_style,
services_and_products, listing_or_catalog_sections, detail_page_templates, hero_specification,
must_implement_directives, cta_buttons, images_and_branding, photography_requirements,
image_search_queries, visual_design_guidelines, mobile_responsiveness, additional_instructions,
assumptions, missing_information.

site_map: array of { route_id, page_name, purpose, sections[], linked_from[] }.
detail_page_templates: templates for item detail views (e.g. property detail with image, address, specs, description, CTA).
mobile_responsiveness: concrete requirements for nav, grids, typography, touch targets.\`;

const user = JSON.stringify({
  task: 'Prepare a premium MULTI-PAGE website design brief from the meeting transcript.',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  instructions: [
    'Extract MUST-implement directives from the meeting.',
    'Build a complete site_map for every page discussed (Home, About, Contact, Properties, detail pages, etc.).',
    'Model View Details / product clicks as real detail pages, not dead links.',
    'Require photorealistic imagery only.',
    'Require excellent mobile responsiveness on every page.',
    'Return valid JSON only.'
  ],
  transcript: String(ctx.transcriptText || '').slice(0, 60000),
}, null, 2);

let requirements;
let liveAi = false;
let model = provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 6000, 0.15);
  model = out.model;
  liveAi = out.liveAi;
  requirements = extractJson(out.text) || {
    business_name: null,
    website_purpose: 'Premium multi-page website based on meeting discussion',
    site_map: [],
    pages_and_sections: [],
    must_implement_directives: [],
    visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only', 'Multi-page with working navigation', 'Mobile-perfect'],
    assumptions: [out.missing ? ('Stub — ' + out.missing + ' missing') : 'No JSON from provider'],
    raw_excerpt: String(out.text || '').slice(0, 1500),
  };
} catch (e) {
  requirements = {
    business_name: null,
    website_purpose: 'Premium multi-page website based on meeting discussion',
    site_map: [],
    pages_and_sections: [],
    must_implement_directives: [],
    visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only', 'Multi-page with working navigation', 'Mobile-perfect'],
    assumptions: ['Provider failed: ' + (e.message || String(e))],
  };
}
return [{ json: { ...ctx, requirements, liveAi, provider, designProvider: provider, model } }];`;

const designJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
${providerHelpers}

const system = \`You are a world-class product designer creating a PREMIUM professional MULTI-PAGE website prototype from a meeting-derived brief.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=\${provider} may only create subtle stylistic variation — never lower the quality bar.

OUTPUT
- Return ONLY one complete HTML document with embedded <style> and a small inline <script> for page routing.
- Include <meta name="viewport" content="width=device-width, initial-scale=1">.
- No markdown fences, no commentary.
- No external JS libraries. Google Fonts <link> is allowed.
- PHOTOGRAPHY IS REQUIRED via real HTTPS Unsplash/Pexels URLs.

MULTI-PAGE NAVIGATION (NON-NEGOTIABLE WHEN THE BRIEF/TRANSCRIPT MENTIONS MULTIPLE PAGES)
- Do NOT deliver a single long landing page with dead nav links.
- Include ALL pages from site_map / pages_and_sections as separate full-page views inside this one HTML file.
- Typical pages for this real-estate style brief: Home, Properties (or listings), About, Contact, and one detail view per featured listing/property.
- CRITICAL: Write ALL listing cards and ALL property/detail pages as STATIC HTML in the document.
- FORBIDDEN: empty containers like <div id="homeGrid"></div> that depend on JavaScript arrays to render cards.
- FORBIDDEN: truncating the HTML mid-tag. Finish every page, footer, routing script, and closing </html>.
- Include at least 4 complete listing cards on Home/Properties AND a matching detail page for EACH card (id="property-1", id="property-2", ...).
- Each card button must be a real link: <a href="#property-1">View Details</a> (never dead buttons).
- Keep inline JS tiny: page routing + mobile menu only. Do NOT generate listings or detail pages via JS.
- Prefer fewer complete static pages over incomplete JS-driven pages.
- Implementation requirements:
  1) Each page is a top-level section/article with a unique id (e.g. id="home", id="about", id="contact", id="properties", id="property-1").
  2) Header/nav links must use hash hrefs to those ids (href="#about") — never href="#" empty links.
  3) Only one page view is visible at a time.
  4) Include compact inline JavaScript that:
     - shows the matching page when hash changes
     - defaults to #home
     - updates active nav state
     - scrolls to top on page change
  5) Also include CSS :target / .page.is-active fallbacks so navigation still works if script is delayed.
- "View Details" (or equivalent) on each listing card MUST navigate to that property's detail page (e.g. href="#property-1") with:
  photorealistic image(s), title, illustrative address, beds/baths/area, description, price, and enquiry CTA.
- Detail pages MUST include a working Back control to listings/home (e.g. href="#properties" or href="#home").
- Contact page must include the requested map/location treatment when the brief asks for it.
- About must be its own page when the brief says so — not dumped into the homepage if forbidden.

MOBILE RESPONSIVE (NON-NEGOTIABLE EVERY GENERATION)
- Mobile-first CSS. Breakpoints around 640px and 960px.
- No horizontal scrolling at 390px width.
- Nav must work on mobile (hamburger toggle OR clean stacked mobile nav). If hamburger is used, include working inline JS toggle.
- Grids collapse to 1 column on small screens; 2 columns on tablet when appropriate.
- Hero text, overlays, and CTAs remain readable on mobile.
- Images: width 100%, object-fit cover where cropped, sensible aspect ratios.
- Touch targets >= 44px height. Comfortable spacing. Footer stacks cleanly.
- Test mentally at 390px and 1280px before finishing.

PREMIUM PROFESSIONAL QUALITY
- High-end agency look. Refined typography, whitespace, hierarchy.
- Industry-correct CTAs (View Details / Schedule a Viewing). No "Add to Cart" for real estate unless explicitly requested.
- Photorealistic imagery only. No cartoon/clip-art houses.
- Filler content must still look professional and industry-correct.
- Prefer meeting/requirements details; mark illustrative samples as sample where needed.

MEETING FIDELITY
- Implement must_implement_directives, hero_specification, listing_or_catalog_sections, site_map, detail_page_templates.
- If requirements are thin, follow transcript_excerpt.
- Do not invent awards, real phone numbers, or fake testimonials presented as fact.

FORBIDDEN
- Dead nav links / buttons that go nowhere
- Single-page-only prototypes when multiple pages were requested
- Cartoon / clip-art photography substitutes
- Broken mobile layouts, overflowing text, or tiny unusable tap targets\`;

const req = ctx.requirements || {};
const user = JSON.stringify({
  task: 'Create a premium professional MULTI-PAGE website prototype with working navigation, property detail pages, photorealistic imagery, and perfect mobile responsiveness.',
  hard_rules: [
    'Multi-page prototype with working hash navigation for every nav item and View Details button.',
    'Include Home, About, Contact, Properties/listings, and per-listing detail pages when present in the brief/transcript.',
    'STATIC HTML for every listing card and every detail page — no empty JS-filled grids.',
    'Finish the full HTML document including footer, routing script, and </html>.',
    'Mobile-perfect responsive CSS every time (390px and desktop).',
    'Photorealistic Unsplash/Pexels images only.',
    'Premium professional design — never cartoonish.',
    'Return HTML only.',
  ],
  requirements: req,
  site_map: req.site_map || null,
  must_implement_directives: req.must_implement_directives || req.additional_instructions || [],
  hero_specification: req.hero_specification || null,
  listing_or_catalog_sections: req.listing_or_catalog_sections || null,
  detail_page_templates: req.detail_page_templates || null,
  pages_and_sections: req.pages_and_sections || null,
  navigation_structure: req.navigation_structure || null,
  mobile_responsiveness: req.mobile_responsiveness || null,
  visual_design_guidelines: req.visual_design_guidelines || ['Premium professional', 'Photorealistic imagery only', 'Multi-page', 'Mobile-perfect'],
  industry: req.industry || null,
  business_name: req.business_name || null,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  transcript_excerpt: String(ctx.transcriptText || '').slice(0, 25000),
  image_guidance: {
    preferred_hosts: ['images.unsplash.com', 'images.pexels.com'],
    note: 'Use real photorealistic photo URLs. Do not draw houses with SVG.'
  },
  routing_skeleton_hint: {
    pages: ['#home', '#properties', '#about', '#contact', '#property-1', '#property-2'],
    note: 'Adapt ids/names to the brief. Ensure every CTA href points to a real page id.'
  },
}, null, 2);

function stubHtml(title, name) {
  return '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' + title + '</title></head><body style="font-family:Georgia,serif;background:#0f172a;color:#fff;padding:40px"><h1>' + title + '</h1><p>Stub for ' + name + ' — configure AI provider key.</p></body></html>';
}
function routingScript() {
  return '<script>(function(){function qs(s,r){return (r||document).querySelector(s)}function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}function showPage(id){var pages=qsa(".page,[data-page]");if(!pages.length)return;var target=id||"home";var found=false;pages.forEach(function(p){var on=(p.id===target);if(on)found=true;p.classList.toggle("is-active",on);p.style.display=on?"block":"none"});if(!found){var home=qs("#home")||pages[0];if(home){home.classList.add("is-active");home.style.display="block"}}qsa("[data-nav]").forEach(function(a){a.classList.toggle("active",a.getAttribute("data-nav")===target)});var nav=qs("#navlinks,.nav-links,nav .links");var burger=qs("#burger,.burger");if(nav)nav.classList.remove("open");if(burger)burger.classList.remove("open");window.scrollTo(0,0)}function fromHash(){var h=(location.hash||"#home").replace(/^#/,"");showPage(h||"home")}document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href^=\\"#\\"]");if(!a)return;var href=a.getAttribute("href");if(!href||href==="#")return;var id=href.slice(1);if(!document.getElementById(id))return;e.preventDefault();if(location.hash!==href)location.hash=href;else showPage(id)});window.addEventListener("hashchange",fromHash);var burger=qs("#burger,.burger");if(burger){burger.addEventListener("click",function(){burger.classList.toggle("open");var nav=qs("#navlinks,.nav-links,nav .links");if(nav)nav.classList.toggle("open");burger.setAttribute("aria-expanded",burger.classList.contains("open")?"true":"false")})}fromHash()})();</script>';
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
  // If truncated mid-document, cut back to the last complete page article/section.
  if (!/<\\/html>/i.test(out)) {
    const lastArticle = out.toLowerCase().lastIndexOf('</article>');
    if (lastArticle > 0) out = out.slice(0, lastArticle + '</article>'.length);
  }
  // Remap links that point to missing ids toward #properties or #home.
  const existingIds = new Set([...out.matchAll(/\\bid=["']([^"']+)["']/gi)].map((m) => m[1]));
  out = out.replace(/href=["']#([^"']+)["']/gi, function(_, id) {
    if (existingIds.has(id) || id === '') return 'href="#' + id + '"';
    const fallback = existingIds.has('properties') ? 'properties' : (existingIds.has('home') ? 'home' : id);
    return 'href="#' + fallback + '"';
  });
  if (!/<style[^>]*>[\\s\\S]*\\.page\\s*\\{[\\s\\S]*display\\s*:\\s*none/i.test(out)) {
    out = out.replace(/<\\/head>/i, '<style>.page{display:none}.page.is-active,.page:target{display:block}body:has(.page:target) .page.is-active:not(:target){display:none}@media(max-width:768px){.grid{grid-template-columns:1fr!important}.nav-links.open,#navlinks.open{display:flex;flex-direction:column}}</style></head>');
  }
  if (!/<script[\\s>]/i.test(out)) {
    if (/<\\/body>/i.test(out)) out = out.replace(/<\\/body>/i, routingScript() + '</body>');
    else out += routingScript();
  }
  if (!/<\\/body>/i.test(out)) out += '</body>';
  if (!/<\\/html>/i.test(out)) out += '</html>';
  return out;
}
function normalizeHtml(html) {
  return finalizePrototypeHtml(html);
}
const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
let html; let liveAi = false; let model = ctx.model || provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 16000, 0.2);
  model = out.model; liveAi = out.liveAi;
  html = out.liveAi ? normalizeHtml(out.text) : stubHtml(title, provider);
} catch (e) {
  html = stubHtml(title, provider); liveAi = false;
}
return [{ json: { ...ctx, prototypeHtml: html, liveAi, provider, designProvider: provider, model } }];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const reqNode = w.nodes.find((n) => n.name === "Claude Website Requirements Analysis");
const designNode = w.nodes.find((n) => n.name === "Claude Website Design Generation");
if (!reqNode || !designNode) throw new Error("Required Claude nodes missing");

reqNode.parameters.jsCode = requirementsJs;
designNode.parameters.jsCode = designJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vDesign = verify.nodes.find((n) => n.name === "Claude Website Design Generation");
const designCode = String(vDesign?.parameters?.jsCode || "");

console.log(
  JSON.stringify(
    {
      ok: true,
      workflowId: ID53,
      checks: {
        multipage: designCode.includes("MULTI-PAGE NAVIGATION"),
        mobile: designCode.includes("MOBILE RESPONSIVE"),
        viewDetails: designCode.includes("View Details"),
        hashRouting: designCode.includes("hash"),
        photorealistic: designCode.includes("PHOTOGRAPHY IS REQUIRED"),
      },
    },
    null,
    2,
  ),
);

const localPaths = [
  "D:/Projects/meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json",
  "D:/Projects/meeting transcript/meeting transcript/n8n/workflows/AIWP-53-transcript-to-website-design.json",
];
for (const p of localPaths) {
  try {
    if (!fs.existsSync(p)) continue;
    const local = JSON.parse(fs.readFileSync(p, "utf8"));
    const lr = local.nodes?.find((n) => n.name === "Claude Website Requirements Analysis");
    const ld = local.nodes?.find((n) => n.name === "Claude Website Design Generation");
    if (lr) lr.parameters.jsCode = requirementsJs;
    if (ld) ld.parameters.jsCode = designJs;
    fs.writeFileSync(p, JSON.stringify(local, null, 2) + "\n");
    console.log("synced local:", p);
  } catch (e) {
    console.warn("local sync skipped:", p, e.message || e);
  }
}
