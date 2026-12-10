/**
 * AIWP 53 — surgical revisions on rejection.
 *
 * If rejection feedback asks to change a specific part (e.g. footer only),
 * keep the previous prototype HTML and edit ONLY those parts.
 * Full redesign only when the customer explicitly asks to redo everything.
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

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const byName = (name) => {
  const n = w.nodes.find((x) => x.name === name);
  if (!n) throw new Error(`Missing node: ${name}`);
  return n;
};

const validate = byName("Validate Transcript Payload");
const parse = byName("Parse Approval Decision");
const rotate = byName("Rotate Design Agent");
const requirements = byName("Claude Website Requirements Analysis");
const design = byName("Claude Website Design Generation");

// --- Validate: accept previousPrototypeHtml from webhook regenerate payload ---
validate.parameters.jsCode = String(validate.parameters.jsCode || "").replace(
  /prototypeHtml:\s*body\.prototypeHtml \|\| body\.prototype_html \|\| null,/,
  `prototypeHtml: body.prototypeHtml || body.prototype_html || body.previousPrototypeHtml || body.previous_prototype_html || null,
  previousPrototypeHtml: body.previousPrototypeHtml || body.previous_prototype_html || body.prototypeHtml || body.prototype_html || null,`,
);

// --- Parse Approval: preserve previous HTML explicitly ---
parse.parameters.jsCode = `const resume = $input.first().json || {};
const query = resume.query || {};
const body = (resume.body && typeof resume.body === 'object') ? resume.body : {};
const decision = String(
  body.decision || body.approval || query.decision || query.approval || resume.decision || ''
).toLowerCase();
const approved = decision === 'approved' || decision === 'yes' || decision === 'approve';
const rejected = decision === 'rejected' || decision === 'no' || decision === 'reject';
if (!approved && !rejected) {
  throw new Error('Wait resume missing decision (approved|rejected). Got keys: ' + Object.keys(resume).join(','));
}
const prev = $('Save Design To Drive').first().json;
const previousPrototypeHtml = String(
  body.previousPrototypeHtml ||
  body.prototypeHtml ||
  query.previousPrototypeHtml ||
  prev.prototypeHtml ||
  ''
).trim() || null;
return [{ json: {
  ...prev,
  decision: approved ? 'approved' : 'rejected',
  rejectionFeedback: body.feedback || query.feedback || body.rejectionFeedback || prev.rejectionFeedback || null,
  previousConceptId: body.conceptId || query.conceptId || body.parentConceptId || query.parentConceptId || prev.previousConceptId || null,
  previousProvider: body.previousProvider || query.previousProvider || prev.designProvider || prev.provider || 'anthropic',
  nextProvider: body.nextProvider || query.nextProvider || null,
  versionNumber: Number(body.versionNumber || query.versionNumber || ((prev.versionNumber || 1) + 1)) || 2,
  parentConceptId: body.conceptId || query.conceptId || body.parentConceptId || query.parentConceptId || prev.previousConceptId || null,
  approvedConceptId: body.conceptId || query.conceptId || null,
  previousPrototypeHtml,
  prototypeHtml: previousPrototypeHtml || prev.prototypeHtml || null,
}}];`;

// --- Rotate: classify surgical vs full + keep previous HTML ---
rotate.parameters.jsCode = `const ctx = items[0].json;
const order = ['anthropic', 'openai', 'gemini'];
const previous = String(ctx.previousProvider || ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
let next = String(ctx.nextProvider || '').toLowerCase();
if (!order.includes(next)) {
  const i = order.indexOf(previous);
  next = order[(i >= 0 ? i + 1 : 1) % order.length];
}
const versionNumber = Number(ctx.versionNumber || 2) || 2;
const designVersionLabel = 'Design_V' + String(versionNumber).padStart(2, '0') + '_' + next.slice(0, 3) + '_' + String(Date.now()).slice(-4);
const previousPrototypeHtml = String(
  ctx.previousPrototypeHtml || ctx.prototypeHtml || ''
).trim() || null;
const feedback = String(ctx.rejectionFeedback || '').trim();
function classifyRevision(fb, hasPrev) {
  if (!hasPrev) return 'full';
  if (!fb) return 'surgical';
  const fullRedo = /\\b((re)?do\\s+(the\\s+)?(entire|whole|full)\\b|start\\s+over|from\\s+scratch|completely\\s+(re)?design|redesign\\s+(everything|the\\s+whole|the\\s+entire)|rebuild\\s+(the\\s+)?(entire|whole|site|website)|new\\s+(website|design)\\s+from\\s+scratch|change\\s+everything)\\b/i.test(fb);
  return fullRedo ? 'full' : 'surgical';
}
const revisionMode = classifyRevision(feedback, Boolean(previousPrototypeHtml));
return [{ json: {
  ...ctx,
  regenerate: true,
  forceNewVersion: true,
  designProvider: next,
  provider: next,
  previousProvider: previous,
  versionNumber,
  designVersionLabel,
  previousConceptId: ctx.previousConceptId || ctx.parentConceptId || null,
  parentConceptId: ctx.previousConceptId || ctx.parentConceptId || null,
  previousPrototypeHtml,
  prototypeHtml: previousPrototypeHtml,
  revisionMode,
  rejectionFeedback: feedback || null,
}}];`;

// Pull current design/requirements helpers from live, then replace system/user/call sections.
let designCode = String(design.parameters.jsCode || "");
let reqCode = String(requirements.parameters.jsCode || "");

const providerHelpersMatch = designCode.match(
  /^([\s\S]*?function extractJson\([\s\S]*?\n\}\n)/,
);
if (!providerHelpersMatch) {
  throw new Error("Could not locate provider helpers in design node");
}
const providerHelpers = providerHelpersMatch[1];

const designJs = `${providerHelpers}
function classifyRevision(feedback, hasPreviousHtml) {
  if (!hasPreviousHtml) return 'full';
  const fb = String(feedback || '').trim();
  if (!fb) return 'surgical';
  const fullRedo = /\\b((re)?do\\s+(the\\s+)?(entire|whole|full)\\b|start\\s+over|from\\s+scratch|completely\\s+(re)?design|redesign\\s+(everything|the\\s+whole|the\\s+entire)|rebuild\\s+(the\\s+)?(entire|whole|site|website)|new\\s+(website|design)\\s+from\\s+scratch|change\\s+everything)\\b/i.test(fb);
  return fullRedo ? 'full' : 'surgical';
}

const previousPrototypeHtml = String(ctx.previousPrototypeHtml || ctx.prototypeHtml || '').trim();
const rejectionFeedback = String(ctx.rejectionFeedback || '').trim();
const revisionMode = String(ctx.revisionMode || classifyRevision(rejectionFeedback, Boolean(previousPrototypeHtml)));
const isSurgical = revisionMode === 'surgical' && Boolean(previousPrototypeHtml);

const systemFull = \`You are a world-class product designer creating a PREMIUM professional MULTI-PAGE website prototype from a meeting-derived brief.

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
- CRITICAL: Write ALL listing cards and ALL property/detail pages as STATIC HTML in the document.
- FORBIDDEN: empty JS-filled grids, truncated HTML, dead nav/detail links.
- Keep inline JS tiny: page routing + mobile menu only.

MOBILE RESPONSIVE (NON-NEGOTIABLE EVERY GENERATION)
- Mobile-first CSS. Breakpoints around 640px and 960px. No horizontal scroll at 390px.
- Working mobile nav. Touch targets >= 44px. Images max-width 100%.

PREMIUM PROFESSIONAL QUALITY
- High-end agency look. Photorealistic imagery only. Industry-correct CTAs.
- Meeting fidelity for directives, hero, listings, site map.

FORBIDDEN
- Cartoon/clip-art photography substitutes
- Dead links / single-page-only when multiple pages were requested
- Broken mobile layouts\`;

const systemSurgical = \`You are a senior front-end designer performing a SURGICAL revision of an existing premium website prototype.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=\${provider}.

REVISION MODE = SURGICAL (NON-NEGOTIABLE)
- You are given the COMPLETE previous HTML prototype.
- Apply ONLY the customer rejection feedback.
- If feedback says to change the footer (or hero/nav/about/contact/FAQ/a specific section), change ONLY that part.
- Do NOT redesign unrelated pages, sections, colors, typography, imagery, copy, or layout.
- Keep all working multi-page routes, listing cards, detail pages, scripts, and photorealistic images unless feedback explicitly asks to change them.
- Return the FULL HTML document (previous site with the requested edits applied), not a fragment.
- Full redesign is forbidden in this mode.

QUALITY FOR CHANGED PARTS ONLY
- Any edited section must still look premium, professional, and realistic.
- If feedback asks for social media logos in the footer, add proper SVG/font-awesome-free inline SVG social icons in a standard website footer structure.
- Keep mobile responsiveness intact for edited parts.
- Photorealistic Unsplash/Pexels images remain required wherever imagery is part of the requested change.

OUTPUT
- Return ONLY the complete HTML document.
- No markdown fences, no commentary.\`;

const system = isSurgical ? systemSurgical : systemFull;
const req = ctx.requirements || {};

const user = JSON.stringify(isSurgical ? {
  task: 'Surgically revise the existing website prototype using ONLY the rejection feedback.',
  revisionMode: 'surgical',
  hard_rules: [
    'Change ONLY what the rejection feedback requests.',
    'Keep everything else identical in structure, content, imagery, and style.',
    'Return the full HTML document, not a snippet.',
    'Preserve multi-page navigation and mobile behavior.',
    'Edited parts must stay premium/professional/photorealistic where relevant.',
  ],
  rejectionFeedback,
  change_scope_hint: rejectionFeedback,
  previous_prototype_html: previousPrototypeHtml.slice(0, 90000),
  requirements: req,
  designProvider: provider,
} : {
  task: 'Create a premium professional MULTI-PAGE website prototype with working navigation, property detail pages, photorealistic imagery, and perfect mobile responsiveness.',
  revisionMode: 'full',
  hard_rules: [
    'Multi-page prototype with working hash navigation for every nav item and View Details button.',
    'STATIC HTML for every listing card and every detail page — no empty JS-filled grids.',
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
  rejectionFeedback: rejectionFeedback || null,
  transcript_excerpt: String(ctx.transcriptText || '').slice(0, 25000),
  image_guidance: {
    preferred_hosts: ['images.unsplash.com', 'images.pexels.com'],
    note: 'Use real photorealistic photo URLs. Do not draw houses with SVG.'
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
  if (!/<\\/html>/i.test(out)) {
    const lastArticle = out.toLowerCase().lastIndexOf('</article>');
    if (lastArticle > 0) out = out.slice(0, lastArticle + '</article>'.length);
  }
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
  const out = await callProvider.call(this, cfg, provider, system, user, isSurgical ? 16000 : 16000, isSurgical ? 0.15 : 0.2);
  model = out.model; liveAi = out.liveAi;
  html = out.liveAi ? normalizeHtml(out.text) : (previousPrototypeHtml || stubHtml(title, provider));
  // Safety: if surgical response is suspiciously tiny vs previous, keep previous.
  if (isSurgical && previousPrototypeHtml && html.length < Math.min(5000, previousPrototypeHtml.length * 0.35)) {
    html = previousPrototypeHtml;
  }
} catch (e) {
  html = previousPrototypeHtml || stubHtml(title, provider); liveAi = false;
}
return [{ json: { ...ctx, prototypeHtml: html, previousPrototypeHtml, revisionMode, liveAi, provider, designProvider: provider, model } }];`;

design.parameters.jsCode = designJs;

// Requirements: on surgical revision, preserve previous requirements and only capture change targets
const reqHelpersMatch = reqCode.match(
  /^([\s\S]*?function extractJson\([\s\S]*?\n\}\n)/,
);
const reqHelpers = reqHelpersMatch ? reqHelpersMatch[1] : providerHelpers;

requirements.parameters.jsCode = `${reqHelpers}
const previousRequirements = ctx.requirements && typeof ctx.requirements === 'object' ? ctx.requirements : null;
const previousPrototypeHtml = String(ctx.previousPrototypeHtml || ctx.prototypeHtml || '').trim();
const rejectionFeedback = String(ctx.rejectionFeedback || '').trim();
function classifyRevision(feedback, hasPreviousHtml) {
  if (!hasPreviousHtml) return 'full';
  const fb = String(feedback || '').trim();
  if (!fb) return 'surgical';
  const fullRedo = /\\b((re)?do\\s+(the\\s+)?(entire|whole|full)\\b|start\\s+over|from\\s+scratch|completely\\s+(re)?design|redesign\\s+(everything|the\\s+whole|the\\s+entire)|rebuild\\s+(the\\s+)?(entire|whole|site|website)|new\\s+(website|design)\\s+from\\s+scratch|change\\s+everything)\\b/i.test(fb);
  return fullRedo ? 'full' : 'surgical';
}
const revisionMode = String(ctx.revisionMode || classifyRevision(rejectionFeedback, Boolean(previousPrototypeHtml)));

if (revisionMode === 'surgical' && previousRequirements && rejectionFeedback) {
  return [{ json: {
    ...ctx,
    requirements: {
      ...previousRequirements,
      revisionMode: 'surgical',
      revision_targets: [rejectionFeedback],
      additional_instructions: [
        ...(Array.isArray(previousRequirements.additional_instructions) ? previousRequirements.additional_instructions : []),
        'SURGICAL REVISION ONLY: ' + rejectionFeedback,
        'Do not redesign unrelated sections.',
      ],
      must_implement_directives: [
        ...(Array.isArray(previousRequirements.must_implement_directives) ? previousRequirements.must_implement_directives : []),
        'Apply rejection feedback only: ' + rejectionFeedback,
      ],
    },
    revisionMode: 'surgical',
    previousPrototypeHtml,
    liveAi: true,
    provider,
    designProvider: provider,
    model: ctx.model || provider,
  } }];
}

const system = \`You are a Senior Website Strategist and Creative Director for a premium web design agency.

Translate the client meeting transcript into a precise website design brief for a PREMIUM, PROFESSIONAL MULTI-PAGE website concept.

PRIMARY RULES
- Meeting transcript is authoritative. Explicit requests are MUST-IMPLEMENT directives.
- Capture site_map for every page discussed, including detail pages.
- Photorealistic imagery only. Premium professional aesthetic. Mobile-perfect.
- Return STRICT JSON only.\`;

const user = JSON.stringify({
  task: 'Prepare a premium MULTI-PAGE website design brief from the meeting transcript.',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: rejectionFeedback || null,
  revisionMode,
  instructions: [
    'Extract MUST-implement directives from the meeting.',
    'Build a complete site_map for every page discussed.',
    'Require photorealistic imagery and excellent mobile responsiveness.',
    'Return valid JSON only.'
  ],
  transcript: String(ctx.transcriptText || '').slice(0, 60000),
}, null, 2);

let requirementsOut;
let liveAi = false;
let model = provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 6000, 0.15);
  model = out.model;
  liveAi = out.liveAi;
  requirementsOut = extractJson(out.text) || {
    business_name: null,
    website_purpose: 'Premium multi-page website based on meeting discussion',
    site_map: [],
    pages_and_sections: [],
    must_implement_directives: [],
    visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only', 'Multi-page with working navigation', 'Mobile-perfect'],
    assumptions: [out.missing ? ('Stub — ' + out.missing + ' missing') : 'No JSON from provider'],
  };
} catch (e) {
  requirementsOut = {
    business_name: null,
    website_purpose: 'Premium multi-page website based on meeting discussion',
    site_map: [],
    pages_and_sections: [],
    must_implement_directives: [],
    assumptions: ['Provider failed: ' + (e.message || String(e))],
  };
}
return [{ json: { ...ctx, requirements: requirementsOut, revisionMode, previousPrototypeHtml, liveAi, provider, designProvider: provider, model } }];`;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

const verify = await api("GET", `/api/v1/workflows/${ID53}`);
const vDesign = verify.nodes.find((n) => n.name === "Claude Website Design Generation");
const vRotate = verify.nodes.find((n) => n.name === "Rotate Design Agent");
const dCode = String(vDesign?.parameters?.jsCode || "");
const rCode = String(vRotate?.parameters?.jsCode || "");

console.log(
  JSON.stringify(
    {
      ok: true,
      checks: {
        surgicalSystem: dCode.includes("REVISION MODE = SURGICAL"),
        classifyRevision: dCode.includes("classifyRevision"),
        rotateRevisionMode: rCode.includes("revisionMode"),
        previousHtmlPreserved: rCode.includes("previousPrototypeHtml"),
      },
    },
    null,
    2,
  ),
);
