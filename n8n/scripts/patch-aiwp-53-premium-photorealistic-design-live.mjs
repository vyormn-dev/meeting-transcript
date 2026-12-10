/**
 * AIWP 53 — premium professional designs with photorealistic imagery.
 *
 * Fixes cartoon/clip-art SVG house prototypes by requiring:
 * - photorealistic HTTPS photography (Unsplash/Pexels) for heroes + listings
 * - premium professional UI for every provider (anthropic/openai/gemini)
 * - industry-correct CTAs (no "Add to Cart" for real estate)
 * - stronger JSON extraction for requirements briefs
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
    body: { contents: [{ role: 'user', parts: [{ text: system + '\\n\\n' + user }] }], generationConfig: { temperature: temperature == null ? 0.2 : temperature, maxOutputTokens: 8192 } },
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

Translate the client meeting transcript into a precise website design brief for a PREMIUM, PROFESSIONAL website concept.

PRIMARY RULES
- The meeting transcript is authoritative. Explicit client requests are MUST-IMPLEMENT directives.
- The website must look like a high-end agency deliverable — never cartoonish, clip-art, neon gaming, or toy-like.
- Imagery must be photorealistic real-life photography (or photorealistic AI photography). Never flat vector cartoon houses, emoji, or abstract blob art as photo substitutes.
- Prefer client-provided assets when available. Otherwise specify Unsplash/Pexels photorealistic subjects and search queries.
- Capture must_implement_directives, hero_specification, and listing_or_catalog_sections whenever discussed.
- Do not invent factual business claims. Mark gaps as assumptions.
- Return STRICT JSON only. No markdown, no commentary.

Required fields include:
business_name, business_overview, industry, website_purpose, business_objectives, target_audience,
pages_and_sections, navigation_structure, colours_and_typography, layout_and_style,
services_and_products, listing_or_catalog_sections, hero_specification, must_implement_directives,
cta_buttons, images_and_branding, photography_requirements, image_search_queries,
image_generation_prompts, visual_design_guidelines, additional_instructions, assumptions,
missing_information.

hero_specification should include: background_subject, overlay, heading_text, subheading_text, cta_text, photography_style.
listing_or_catalog_sections should describe e-commerce-like inventory grids when the client asked for products/listings (e.g. houses for sale), with photorealistic card imagery.
visual_design_guidelines must explicitly require: premium professional aesthetic, photorealistic imagery only, no cartoon/clip-art visuals.\`;

const user = JSON.stringify({
  task: 'Prepare a premium website design brief from the meeting transcript.',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  instructions: [
    'Extract MUST-implement directives from the meeting.',
    'Specify photorealistic imagery only (Unsplash/Pexels style real-life photos).',
    'Forbid cartoon, clip-art, flat vector house illustrations as photography substitutes.',
    'If client wants a house hero with overlay + heading, capture that in hero_specification.',
    'If client wants a product/listings section for houses, capture listing_or_catalog_sections.',
    'Design direction must be premium and professional for this industry.',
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
    website_purpose: 'Premium website based on meeting discussion',
    pages_and_sections: [],
    must_implement_directives: [],
    visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only'],
    assumptions: [out.missing ? ('Stub — ' + out.missing + ' missing') : 'No JSON from provider'],
    raw_excerpt: String(out.text || '').slice(0, 1500),
  };
} catch (e) {
  requirements = {
    business_name: null,
    website_purpose: 'Premium website based on meeting discussion',
    pages_and_sections: [],
    must_implement_directives: [],
    visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only'],
    assumptions: ['Provider failed: ' + (e.message || String(e))],
  };
}
return [{ json: { ...ctx, requirements, liveAi, provider, designProvider: provider, model } }];`;

const designJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
${providerHelpers}

const system = \`You are a world-class product designer creating a PREMIUM professional website prototype from a meeting-derived brief.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=\${provider} may only create subtle stylistic variation — never lower the quality bar.

OUTPUT
- Return ONLY one complete HTML document with embedded <style>.
- No markdown fences, no commentary.
- No external JavaScript. CSS may be embedded. Google Fonts <link> is allowed if needed for premium typography.
- PHOTOGRAPHY IS REQUIRED via real HTTPS <img> / CSS background-image URLs from Unsplash or Pexels (photorealistic only).

PREMIUM PROFESSIONAL QUALITY (NON-NEGOTIABLE)
- The site must look like a real high-end agency website ready for client presentation.
- Refined typography, balanced whitespace, restrained color palette, strong hierarchy, polished spacing.
- Real-estate (or whatever industry the meeting describes) must feel luxury/editorial — never toy-like, neon arcade, cartoon, or clip-art.
- Use industry-correct CTAs (e.g. View details / Schedule a viewing / Contact agent). NEVER use "Add to Cart" for real estate listings unless the meeting explicitly asked for a cart checkout.
- Any filler copy, sample listings, or placeholder stats must still look professional and commercially credible for the industry.
- Prefer information from the meeting/requirements. Where details are missing, keep placeholders realistic and clearly illustrative — never cartoonish nonsense.

PHOTOREALISTIC IMAGERY (NON-NEGOTIABLE)
- Heroes, listing cards, about/bands, and backgrounds that represent physical subjects MUST use photorealistic real-life photos.
- Use direct Unsplash/Pexels image URLs that depict the correct subject (e.g. beautiful house exteriors, interiors, architecture).
- Examples of acceptable sources: https://images.unsplash.com/... or https://images.pexels.com/...
- Choose DIFFERENT photorealistic images for hero vs each listing card.
- Apply a dark/gradient overlay on hero photography when the brief asks for overlay + readable heading.
- FORBIDDEN as photo substitutes: flat SVG cartoon houses, geometric clip-art homes, emoji, Lego-like shapes, neon outlined doodles, abstract blobs/circles/arches pretending to be photography.
- Small UI icons may be simple inline SVG. Large visual subjects must be photographs.

MEETING FIDELITY
- Implement must_implement_directives, hero_specification, and listing_or_catalog_sections completely.
- Implement pages_and_sections / navigation from the brief.
- If requirements JSON is thin, follow transcript_excerpt closely.
- Do not invent awards, phone numbers, real addresses, or fake testimonials presented as real.

FORBIDDEN
- Cartoon / clip-art / toy house illustrations
- Neon green/yellow gaming aesthetic on black unless the meeting requested that brand look
- Generic AI marketing-agency cream/terracotta templates when the meeting is about another business
- Dropping requested hero photography or listings grids
- "Your Business" placeholder branding when a better meeting-derived name exists

STRUCTURE
- Sticky/clean header + nav
- Full-bleed photorealistic hero with overlay + heading + CTA when requested
- Featured listings/product grid with photorealistic card images when requested
- Supporting sections grounded in the meeting
- Footer
- Desktop screenshot-ready layout\`;

const req = ctx.requirements || {};
const user = JSON.stringify({
  task: 'Create a premium professional meeting-faithful website prototype with photorealistic imagery.',
  hard_rules: [
    'Premium professional design only — never cartoonish.',
    'All major imagery must be photorealistic Unsplash/Pexels HTTPS photos.',
    'Implement meeting directives: hero house background + overlay + heading; listings/product grid when requested.',
    'Industry-correct CTAs and copy; no Add to Cart for real estate unless explicitly requested.',
    'Filler content must still look realistic and professional for this business.',
    'Return HTML only.',
  ],
  requirements: req,
  must_implement_directives: req.must_implement_directives || req.additional_instructions || [],
  hero_specification: req.hero_specification || null,
  listing_or_catalog_sections: req.listing_or_catalog_sections || null,
  pages_and_sections: req.pages_and_sections || null,
  visual_design_guidelines: req.visual_design_guidelines || ['Premium professional', 'Photorealistic imagery only'],
  industry: req.industry || null,
  business_name: req.business_name || null,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  transcript_excerpt: String(ctx.transcriptText || '').slice(0, 25000),
  image_guidance: {
    preferred_hosts: ['images.unsplash.com', 'images.pexels.com'],
    real_estate_subjects: ['luxury house exterior', 'modern home facade', 'interior living room', 'villa at dusk'],
    note: 'Use real photorealistic photo URLs. Do not draw houses with SVG.'
  },
}, null, 2);

function stubHtml(title, name) {
  return '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title></head><body style="font-family:Georgia,serif;background:#0f172a;color:#fff;padding:40px"><h1>' + title + '</h1><p>Stub for ' + name + ' — configure AI provider key.</p></body></html>';
}
function normalizeHtml(html) {
  let out = String(html || '').trim();
  const fence = out.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) out = fence[1].trim();
  if (!out.toLowerCase().includes('<html')) out = '<!doctype html><html><head><meta charset="utf-8"/><title>Prototype</title></head><body>' + out + '</body></html>';
  return out;
}
const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
let html; let liveAi = false; let model = ctx.model || provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 8192, 0.25);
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
const vReq = verify.nodes.find((n) => n.name === "Claude Website Requirements Analysis");
const designCode = String(vDesign?.parameters?.jsCode || "");
const reqCode = String(vReq?.parameters?.jsCode || "");

console.log(
  JSON.stringify(
    {
      ok: true,
      workflowId: ID53,
      checks: {
        photorealistic: designCode.includes("PHOTOREALISTIC IMAGERY"),
        unsplash: designCode.includes("images.unsplash.com"),
        forbidCartoon: designCode.includes("FORBIDDEN as photo substitutes"),
        premiumAllProviders: designCode.includes("every model/provider"),
        reqPhotoreal: reqCode.includes("photorealistic"),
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
