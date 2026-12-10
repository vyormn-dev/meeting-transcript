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
function isPrototypeComplete(html) {
  const out = String(html || '');
  if (!out) return false;
  const ids = [...out.matchAll(/\bid=["']([^"']+)["']/gi)].map((m) => String(m[1] || '').toLowerCase());
  const hasId = (...names) => names.some((n) => ids.includes(String(n).toLowerCase()));
  const hasHome = hasId('home', 'page-home');
  const hasBody = /<\/body>/i.test(out) && /<\/html>/i.test(out);
  const hasPhotoreal = /(images\.unsplash\.com|images\.pexels\.com)/i.test(out);
  // Only require About/Contact/Properties when the nav actually links to them.
  const navWants = (token) => {
    const t = String(token || '').toLowerCase();
    return new RegExp("href=[\"']#\\/?" + t + "[\"']", "i").test(out)
      || out.toLowerCase().includes('data-nav="' + t + '"')
      || out.toLowerCase().includes("data-nav='" + t + "'");
  };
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
    'function norm(v){return String(v||"").replace(/^#/,"").replace(/^\\/+/,"").toLowerCase()}',
    'function pageMatches(p,target){if(!p||!target)return false;var id=String(p.id||"").toLowerCase();var key=String(p.getAttribute("data-key")||p.getAttribute("data-page")||"").toLowerCase();var bare=id.replace(/^page-/,"");var t=String(target).toLowerCase();var tBare=t.replace(/^page-/,"");if(tBare.indexOf("property-")===0)tBare=tBare.slice(9);return id===t||id===("page-"+t)||id===("page-"+tBare)||id===("page-property-"+tBare)||bare===t||bare===tBare||key===t||key===tBare}',
    'function showPage(raw){var pages=qsa(".page,[data-page],[data-key]");var target=norm(raw)||"home";if(target.indexOf("property/")===0){target=target.slice(9)}else{target=target.split("/")[0]||"home"}if(!pages.length){var el=document.getElementById(target)||document.getElementById("page-"+target)||document.getElementById("page-property-"+target);if(el)el.scrollIntoView({behavior:"smooth",block:"start"});return}var found=false;pages.forEach(function(p){var on=pageMatches(p,target);if(on)found=true;p.classList.toggle("active",on);p.classList.toggle("is-active",on);p.style.setProperty("display",on?"block":"none","important")});if(!found){var home=qs("#page-home,#home,[data-key=\\"home\\"]")||pages[0];if(home){home.classList.add("active");home.classList.add("is-active");home.style.setProperty("display","block","important")}}try{window.scrollTo(0,0)}catch(e){}}',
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
  const re = /(?:href=["']#\/?([^"'#?]+)|data-nav=["']([^"']+))["']/gi;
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
  return names.some((n) => new RegExp("\\bid=[\"']" + n + "[\"']", "i").test(html));
}

function buildMissingPages(html) {
  const wants = collectNavTargets(html);
  const chunks = [];
  const brandMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const brand = (brandMatch && brandMatch[1] ? brandMatch[1] : 'Our Company').replace(/Website design concept/i, '').trim() || 'Our Company';

  if ((wants.has('about') || wants.has('about-us')) && !hasPageId(html, ['about', 'page-about', 'about-us'])) {
    chunks.push(
      '<div class="page" id="page-about" data-page="about" data-key="about">' +
        '<div class="banner" style="background-image:url(\'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1920&q=80\')">' +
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
        '<div class="banner" style="background-image:url(\'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=1920&q=80\')">' +
          '<div class="container"><h1>Contact <em>Us</em></h1><p>Tell us what you are looking for — we respond within 24 hours.</p></div>' +
        '</div>' +
        '<section class="pad"><div class="container" style="max-width:760px">' +
          '<div class="sec-head"><h2>Get in Touch</h2><div class="bar"></div><p>Call, email, or send a message and a specialist will follow up.</p></div>' +
          '<form onsubmit="event.preventDefault();alert(\'Thanks — we will contact you shortly.\');return false;" style="display:grid;gap:14px">' +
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
    const title = slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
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

  return chunks.join('\n');
}

function repairTruncatedHtml(html) {
  let out = String(html || '');
  // If a router/script was injected mid-tag during a prior truncation salvage, drop trailing junk after last healthy page close when possible.
  if (!/<\/html>/i.test(out) || /<img[^>]*src=["'][^"']*<script/i.test(out) || /<[^>]*<script/i.test(out)) {
    const cutMarkers = [
      out.toLowerCase().lastIndexOf('</div></div></div>'),
      out.toLowerCase().lastIndexOf('</section></div>'),
      out.toLowerCase().lastIndexOf('</div>\n</div>'),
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
  const fence = out.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fence) out = fence[1].trim();
  out = repairTruncatedHtml(out);
  if (!out.toLowerCase().includes('<html')) {
    out = '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Prototype</title></head><body>' + out + '</body></html>';
  }
  if (!/name=["']viewport["']/i.test(out)) {
    out = out.replace(/<head([^>]*)>/i, '<head$1><meta name="viewport" content="width=device-width, initial-scale=1">');
  }
  out = out.replace(/\s+target=["'](_parent|_top|_blank)["']/gi, ' target="_self"');

  // Ensure missing About/Contact/property pages exist for every nav link.
  const missing = buildMissingPages(out);
  if (missing) {
    if (/<footer[\s>]/i.test(out)) out = out.replace(/<footer[\s>]/i, missing + '<footer');
    else if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, missing + '</body>');
    else out += missing;
  }

  // CSS fallback: home only when router has not taken over / no active page.
  out = out.replace(/<style id=["']aiwp-page-fallback["'][\s\S]*?<\/style>/i, '');
  const css = '<style id="aiwp-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
  if (/<\/head>/i.test(out)) out = out.replace(/<\/head>/i, css + '</head>');
  else out = css + out;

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
  if (isSurgical && previousPrototypeHtml && html.length < Math.min(5000, previousPrototypeHtml.length * 0.35)) {
    html = previousPrototypeHtml;
  }
  if (!isSurgical && liveAi && !isPrototypeComplete(html)) {
    const rescueUser = user + '\n\nEMERGENCY FIX: Previous HTML was incomplete. Return COMPLETE multipage HTML including Home, Properties, About, Contact, footer, and every linked property detail page as real id="page-*" sections. Do not truncate.';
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
