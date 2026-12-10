const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();

async function callAnthropic(apiKey, model, system, user, maxTokens) {
  const resp = await this.helpers.httpRequest({
    method: 'POST', url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2026-10-21' },
    body: { model, max_tokens: maxTokens, thinking: { type: 'between_tools' }, output_config: { effort: 'medium' }, system, messages: [{ role: 'user', content: user }] },
    json: true,
  });
  return (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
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
    body: { contents: [{ role: 'user', parts: [{ text: system + '\n\n' + user }] }], generationConfig: { temperature: temperature == null ? 0.2 : temperature, maxOutputTokens: 16000 } },
    json: true,
  });
  return (resp.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('\n');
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
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fence ? fence[1].trim() : raw;
  try { return JSON.parse(candidate); } catch {}
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(candidate.slice(start, end + 1)); } catch {}
  }
  const match = candidate.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}

function classifyRevision(feedback, hasPreviousHtml) {
  if (!hasPreviousHtml) return 'full';
  const fb = String(feedback || '').trim();
  if (!fb) return 'surgical';
  const fullRedo = /\b((re)?do\s+(the\s+)?(entire|whole|full)\b|start\s+over|from\s+scratch|completely\s+(re)?design|redesign\s+(everything|the\s+whole|the\s+entire)|rebuild\s+(the\s+)?(entire|whole|site|website)|new\s+(website|design)\s+from\s+scratch|change\s+everything)\b/i.test(fb);
  return fullRedo ? 'full' : 'surgical';
}

const previousPrototypeHtml = String(ctx.previousPrototypeHtml || ctx.prototypeHtml || '').trim();
const rejectionFeedback = String(ctx.rejectionFeedback || '').trim();
const revisionMode = String(ctx.revisionMode || classifyRevision(rejectionFeedback, Boolean(previousPrototypeHtml)));
const isSurgical = revisionMode === 'surgical' && Boolean(previousPrototypeHtml);

const systemFull = `You are a world-class product designer creating a PREMIUM professional MULTI-PAGE website prototype from a meeting-derived brief.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=${provider} may only create subtle stylistic variation — never lower the quality bar.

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
- Broken mobile layouts`;

const systemSurgical = `You are a senior front-end designer performing a SURGICAL revision of an existing premium website prototype.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=${provider}.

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
- No markdown fences, no commentary.`;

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
  // Keep this string free of fragile escaped regexes. Prefer indexOf/split.
  return [
    '<script>(function(){',
    'function qs(s,r){return (r||document).querySelector(s)}',
    'function qsa(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))}',
    'function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\/+/,"").toLowerCase()}',
    'function pageMatches(p,target){if(!p||!target)return false;var id=String(p.id||"").toLowerCase();var key=String(p.getAttribute("data-key")||p.getAttribute("data-page")||"").toLowerCase();var bare=id.replace(/^page-/,"");return id===target||id===("page-"+target)||bare===target||key===target}',
    'function showPage(raw){var pages=qsa(".page,[data-page],[data-key]");var target=norm(raw)||"home";if(target.indexOf("property/")===0){target="page-property-"+target.slice(9)}else{target=target.split("/")[0]||"home"}if(!pages.length){var el=document.getElementById(target)||document.getElementById("page-"+target);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}var found=false;pages.forEach(function(p){var on=pageMatches(p,target);if(on)found=true;p.classList.toggle("active",on);p.classList.toggle("is-active",on);p.style.setProperty("display",on?"block":"none","important")});if(!found){var home=qs("#page-home,#home,[data-key=\\"home\\"]")||pages[0];if(home){home.classList.add("active");home.classList.add("is-active");home.style.setProperty("display","block","important")}}try{window.scrollTo(0,0)}catch(e){}}',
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
  const fence = out.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fence) out = fence[1].trim();
  if (!out.toLowerCase().includes('<html')) {
    out = '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Prototype</title></head><body>' + out + '</body></html>';
  }
  if (!/name=["']viewport["']/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  out = out.replace(/\s+target=["'](_parent|_top|_blank)["']/gi, ' target="_self"');

  // If truncated, cut to last complete page block when possible.
  if (!/<\/html>/i.test(out)) {
    const lastPageClose = Math.max(
      out.toLowerCase().lastIndexOf('</article>'),
      out.toLowerCase().lastIndexOf('</div>'),
    );
    // keep content; just ensure closers later
  }

  // CSS fallback so home remains visible even if router JS fails.
  if (!/aiwp-page-fallback/i.test(out)) {
    const css = '<style id="aiwp-page-fallback">.page{display:none}#home,#page-home,.page.active,.page.is-active{display:block!important}</style>';
    if (/<\/head>/i.test(out)) out = out.replace(/<\/head>/i, css + '</head>');
    else out = css + out;
  }

  // Mark home active in markup.
  out = out.replace(
    /(<[^>]*\bid=["'](?:home|page-home)["'][^>]*class=["'])([^"']*)(["'])/i,
    function(_, pre, cls, post) {
      return pre + (/\b(active|is-active)\b/i.test(cls) ? cls : (cls + ' active is-active').trim()) + post;
    }
  );
  out = out.replace(
    /(<[^>]*class=["'])([^"']*)(["'][^>]*\bid=["'](?:home|page-home)["'])/i,
    function(_, pre, cls, post) {
      return pre + (/\b(active|is-active)\b/i.test(cls) ? cls : (cls + ' active is-active').trim()) + post;
    }
  );

  // Replace old routers, inject safe one.
  out = out.replace(/<script\b[\s\S]*?<\/script>/gi, function(block) {
    return /showPage\(|location\.hash|hashchange/i.test(block) ? '' : block;
  });
  if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, routingScript() + '</body>');
  else out += routingScript();
  if (!/<\/body>/i.test(out)) out += '</body>';
  if (!/<\/html>/i.test(out)) out += '</html>';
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
return [{ json: { ...ctx, prototypeHtml: html, previousPrototypeHtml, revisionMode, liveAi, provider, designProvider: provider, model } }];