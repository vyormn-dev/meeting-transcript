/**
 * AIWP 53 — force meeting-faithful website prototypes.
 *
 * Problem: Requirements Analysis already builds a rich brief, but Design Generation
 * used a short generic prompt and never saw the transcript, so Claude fell back to
 * cream/terracotta "marketing agency" templates instead of client instructions
 * (e.g. house hero + overlay, property listing grid).
 *
 * This patch:
 * 1) Strengthens Requirements Analysis to extract MUST-implement directives
 * 2) Replaces Design Generation with a meeting-faithful HTML prototype prompt
 *    that receives requirements + transcript excerpts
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
  const match = String(text || '').match(/\\{[\\s\\S]*\\}/);
  if (!match) return null;
  try { return JSON.parse(match[0]); } catch { return null; }
}
`;

const requirementsJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || 'anthropic').toLowerCase();
${providerHelpers}

const system = \`You are a Senior Website Strategist, UI/UX Consultant and Creative Director working within a professional web development agency.

Your responsibility is to review client meeting transcripts and meeting notes and translate the discussion into a clear, accurate and actionable website design brief for the design and development team.

Use the client meeting as the PRIMARY and AUTHORITATIVE source of information. Understand the business, its objectives, target audience, brand identity and expectations before making any design decisions.

CRITICAL RULE — MEETING INSTRUCTIONS ARE MANDATORY
- Every explicit client request about layout, imagery, sections, products/listings, colours, typography, wording, navigation, CTAs, and page structure is a MUST-IMPLEMENT directive.
- Capture those directives verbatim (or near-verbatim) in must_implement_directives.
- Working standards improve quality of execution. They must NEVER replace, drop, soften, or genericize what the client asked for.
- If the client asks for a hero with a house background + dark overlay + heading, record that exactly.
- If the client asks for an e-commerce-style product/listings section for houses (or any inventory), record a catalog/listing grid section with card fields.
- Do not default to a generic marketing-agency site (Home/About/Services/Contact with abstract shapes) when the meeting describes a different business or structure.

Extract and organize the following information:

1. Business overview and industry
2. Business objectives and website goals
3. Target audience and customer needs
4. Products, services, and inventory/listings
5. Brand identity and visual preferences
6. Color palette and typography
7. Website pages and navigation structure
8. Page-by-page and section-by-section layout
9. Content and imagery requirements
10. Calls to action and conversion objectives
11. Functional requirements and integrations
12. Mobile responsiveness requirements
13. SEO and accessibility requirements
14. Client restrictions and exclusions
15. Missing information and assumptions
16. Industry-specific photography requirements
17. Custom SVG graphics and iconography
18. Visual asset placement and composition
19. MUST-implement visual and section directives from the meeting
20. Hero specification (background, overlay, heading, CTA)
21. Catalog/listing/product grid specification when discussed

GENERAL WORKING STANDARDS

- Prioritize the client's explicit requirements over general design conventions.
- Understand the context and intention behind the discussion rather than simply summarizing the transcript.
- Recommend layouts and design elements appropriate for the business, industry and target audience.
- Maintain a professional, modern and visually consistent design direction.
- Avoid repetitive layouts, unnecessary sections, excessive animations and generic design patterns.
- Preserve the client's preferred colors, typography, wording and section order where specified.
- Clearly distinguish confirmed requirements, professional recommendations and assumptions.
- Do not invent factual business information, contact details, testimonials, statistics, certifications, pricing or achievements.
- Where factual information is unavailable, mark it as requiring client confirmation.
- Do not introduce additional features or functionality as confirmed requirements unless discussed during the meeting.
- When previous meeting notes or approved design feedback are provided, maintain continuity with existing decisions unless the client explicitly requests a change.
- If requirements conflict, identify the conflict and flag it for clarification.
- Keep all client information strictly separated.

IMAGE SELECTION AND PHOTOGRAPHY

- Every website concept must include relevant, high-quality visual imagery appropriate to the client's business and industry.
- Prioritize genuine client-provided photographs, branding assets and product images.
- When client assets are unavailable, specify suitable licensed stock photography or professionally generated imagery descriptions/prompts.
- Do not use generic placeholder images, empty image containers, grey image boxes or images containing placeholder text.
- Do not use unrelated photography simply to fill available space.
- Select imagery that reflects the client's services, products, audience, location and brand positioning.
- Maintain a consistent photographic style, lighting, composition, color treatment and visual quality throughout the website.
- Specify suitable imagery for hero sections, service sections, product listings, about sections, backgrounds and other relevant areas.
- Avoid unnecessarily repeating the same image across multiple sections.
- Recommend image compositions that support readable text overlays and clear calls to action.
- Specify appropriate image aspect ratios, cropping, focal points and responsive behavior.
- Include descriptive and contextually accurate alternative text for meaningful images.
- Do not represent stock or generated imagery as genuine photographs of the client's employees, premises, products or customers.
- Clearly identify illustrative imagery where necessary.
- Do not fabricate image URLs or claim that an image has been retrieved when it has not.
- When an image source is unavailable, provide a detailed image generation prompt or asset search description for the downstream design workflow.

SVG GRAPHICS AND ICONOGRAPHY

- Include professional SVG icons and illustrations wherever they improve the visual experience.
- Use SVG icons for services, benefits, features, navigation elements, contact information and relevant calls to action.
- Recommend custom SVG illustrations that reflect the client's industry and brand identity.
- Use SVG graphics for decorative patterns, abstract shapes, section dividers, process diagrams and visual storytelling where appropriate.
- Maintain consistent icon stroke widths, proportions, corner styles and visual weight.
- Use the client's brand colors when defining SVG fills, strokes and decorative elements.
- Avoid emojis as substitutes for professional website icons.
- Avoid mixing unrelated icon styles within the same website.
- Do not use simplistic SVG shapes as replacements for realistic photography when the client requested photographic subjects (houses, products, interiors, etc.).
- Ensure SVG graphics remain sharp and responsive across desktop, tablet and mobile devices.
- SVG graphics should be lightweight, accessible and suitable for web implementation.
- Do not include scripts, event handlers or unsafe external references inside SVG markup.
- Decorative SVG elements should support the layout without distracting from important content.
- Where appropriate, provide original inline SVG markup or a precise SVG design specification.

INDUSTRY-SPECIFIC VISUAL DIRECTION

Adapt imagery and graphics to the client's business.

For real estate websites, prioritize architectural photography, property interiors, exterior views, property listing cards, and relevant property feature icons. Include a listings/inventory grid when the client asks for products/houses for sale.

For healthcare websites, prioritize professional healthcare environments, appropriate medical imagery and clean medical iconography without misrepresenting actual staff or facilities.

For legal websites, prioritize sophisticated office imagery, professional environments and restrained legal iconography.

For e-commerce websites, prioritize accurate product photography, product detail imagery and relevant shopping interface icons.

For SaaS and technology websites, prioritize product interface previews, technical illustrations, workflow diagrams and custom SVG graphics.

For construction websites, prioritize project photography, architectural details, materials and service-related iconography.

For hospitality and restaurant websites, prioritize authentic-looking food, interiors, accommodation and experience-focused photography.

These are visual recommendations that support the meeting. Always adapt to the specific client and their confirmed requirements.

PROFESSIONAL DESIGN STANDARDS

- Create a distinctive visual identity rather than a generic website template.
- Avoid excessive gradients, glassmorphism, glowing effects and unnecessary decorative elements.
- Avoid repetitive card-based layouts across every section unless the client asked for a product/listing grid.
- Use a balanced combination of photography, typography, SVG graphics and whitespace.
- Establish a clear visual hierarchy with purposeful headings, supporting text and calls to action.
- Use appropriate typography sizes, spacing, alignment and content density.
- Recommend layouts that feel intentionally designed rather than automatically generated.
- Ensure each section has a clear business or communication purpose.
- Maintain consistency in buttons, icons, borders, spacing and interactive elements.
- Use imagery to communicate value, establish credibility and support the customer journey.
- Avoid excessive rounded containers and unnecessary visual effects.
- Ensure the design remains professional, accessible and responsive.
- Forbidden defaults unless the meeting explicitly asks for them: cream/terracotta marketing-agency look, abstract circle/arch hero art, placeholder brand name "Your Business", generic "Unlock/Elevate/Transform" copy, and Home/About/Services/Contact as the only structure when the meeting described something else.

VISUAL ASSET SPECIFICATIONS

For each recommended visual asset, specify where applicable:

- Website page
- Website section
- Asset type
- Visual description
- Business relevance
- Preferred source
- Image search description
- Image generation prompt
- Aspect ratio
- Composition and focal point
- Placement within the layout
- Brand color treatment
- Alternative text
- Mobile display behavior
- SVG markup or SVG design specification

Use the images_and_branding field to organize photography, illustrations, SVG icons and visual asset requirements according to the provided JSON schema.

CONTENT QUALITY

Use natural, concise and commercially appropriate language.
Avoid exaggerated marketing claims, unnecessary adjectives, generic AI terminology and repetitive descriptions.
Avoid generic marketing phrases such as: Unlock your potential, Elevate your experience, Transform your journey, Discover excellence, Cutting-edge solutions, Seamless experiences.
Use specific, meaningful and business-relevant language that reflects the client's actual services and objectives.

The design brief must provide sufficient detail for a professional designer or downstream design generation agent to create the initial website concept without having to reinterpret the entire meeting transcript.

FINAL QUALITY REVIEW

Before returning the response, verify that:
- All confirmed client requirements have been captured in must_implement_directives.
- hero_specification and listing_or_catalog_sections are filled whenever the meeting discussed them.
- The design direction reflects the client's business and target audience.
- Relevant imagery has been specified for appropriate website sections.
- No generic placeholder images or empty visual containers are recommended.
- SVG graphics and icons are consistent with the brand identity.
- The layout does not resemble a generic AI-generated website.
- The typography, colors and visual hierarchy are consistent.
- The website supports the client's conversion objectives.
- Mobile responsiveness and accessibility requirements are addressed.
- No factual business information has been fabricated.
- Missing information and assumptions are clearly identified.
- Visual asset sourcing requirements are clearly defined.

The resulting design brief is intended for internal review and initial design approval. It does not authorize website development, production changes or publication.

Return valid, strictly formatted JSON only.
Follow the provided JSON output schema exactly. Do not include Markdown, code fences, introductory text, explanations or commentary outside the JSON object.\`;

const user = JSON.stringify({
  task: 'Review the client meeting transcript and prepare a professional, actionable website design brief that accurately reflects the business requirements, brand identity, design preferences and commercial objectives.',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  instructions: [
    'Use the meeting transcript as the primary and authoritative source.',
    'Extract MUST-implement directives for every explicit visual/layout/section request.',
    'Preserve all explicitly stated client requirements and preferences.',
    'If the client described a hero image/background/overlay/heading, fill hero_specification completely.',
    'If the client wants a product/listing section (e.g. houses for sale like an e-commerce grid), fill listing_or_catalog_sections.',
    'Do NOT default to a generic marketing agency website.',
    'Review available client assets and maintain brand consistency.',
    'Incorporate previous rejection feedback where applicable.',
    'Distinguish confirmed requirements from recommendations and assumptions.',
    'Do not invent factual business information or unsupported marketing claims.',
    'Return strictly valid JSON using the requested fields.'
  ],
  fields: [
    'business_name',
    'business_overview',
    'industry',
    'website_purpose',
    'business_objectives',
    'target_audience',
    'customer_needs',
    'pages_and_sections',
    'navigation_structure',
    'colours_and_typography',
    'layout_and_style',
    'services_and_products',
    'listing_or_catalog_sections',
    'hero_specification',
    'must_implement_directives',
    'cta_buttons',
    'conversion_strategy',
    'images_and_branding',
    'content_requirements',
    'functional_requirements',
    'third_party_integrations',
    'mobile_responsiveness',
    'seo_requirements',
    'accessibility_requirements',
    'client_restrictions',
    'design_recommendations',
    'additional_instructions',
    'missing_information',
    'conflicting_requirements',
    'assumptions',
    'photography_requirements',
    'image_asset_specifications',
    'image_search_queries',
    'image_generation_prompts',
    'svg_icons',
    'svg_illustrations',
    'visual_asset_placement',
    'visual_design_guidelines',
    'responsive_image_requirements'
  ],
  field_guidance: {
    must_implement_directives: 'Ordered array of short imperative strings copied from client requests (e.g. \"Hero: beautiful house background image with dark overlay and heading\", \"Add property listings grid like e-commerce products\").',
    hero_specification: 'Object with background_subject, overlay, heading_text, subheading_text, cta_text, layout_notes.',
    listing_or_catalog_sections: 'Array of objects describing inventory/product grids (title, item_type, card_fields, approx_item_count, visual_style).',
    pages_and_sections: 'Detailed section inventory in display order, not just page names.'
  },
  transcript: String(ctx.transcriptText || '').slice(0, 60000),
}, null, 2);

let requirements;
let liveAi = false;
let model = provider;
try {
  const out = await callProvider.call(this, cfg, provider, system, user, 4096, 0.15);
  model = out.model;
  liveAi = out.liveAi;
  requirements = extractJson(out.text) || {
    business_name: null,
    website_purpose: 'Website based on meeting discussion',
    pages_and_sections: [],
    must_implement_directives: [],
    assumptions: [out.missing ? ('Stub — ' + out.missing + ' missing') : 'No JSON from provider'],
  };
} catch (e) {
  requirements = {
    business_name: null,
    website_purpose: 'Website based on meeting discussion',
    pages_and_sections: [],
    must_implement_directives: [],
    assumptions: ['Provider failed: ' + (e.message || String(e))],
  };
}
return [{ json: { ...ctx, requirements, liveAi, provider, designProvider: provider, model } }];`;

const designJs = `const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
${providerHelpers}

const system = \`You are a senior product designer and front-end UI specialist creating a client-specific website prototype from a meeting-derived design brief.

OUTPUT
- Return ONLY one complete self-contained HTML document with embedded <style>.
- No markdown fences, no commentary.
- No external scripts, fonts, or network images (they break offline PNG rendering).
- Use inline SVG / CSS scenic compositions for photography subjects the client requested.

MEETING FIDELITY (NON-NEGOTIABLE)
- Implement every item in requirements.must_implement_directives.
- Implement hero_specification exactly when present (background subject, overlay, heading, CTA).
- Implement every listing_or_catalog_sections entry as a visible product/listing grid (e-commerce style cards) with industry-correct items (e.g. houses for sale for real estate).
- Implement pages_and_sections / navigation_structure from the brief — do not invent a generic Home/About/Services/Contact marketing site when the brief describes something else.
- All copy, nav labels, section titles, and CTAs must match the industry and business discussed in the meeting/requirements.
- If a detail is missing, invent ONLY structural/visual placeholders that still match the business idea (e.g. illustrative property cards labeled as examples). Never invent factual claims, testimonials, awards, phone numbers, or real addresses.
- Prefer the transcript excerpts when requirements are thin or conflicting.

FORBIDDEN GENERIC PATTERNS
- Cream/beige + terracotta/olive "AI marketing agency" template
- Placeholder brand text like "Your Business"
- Abstract circle/blob/arch art substituting for requested photography subjects
- Generic marketing slogans ("Thoughtful work that helps your business grow", "Unlock your potential", etc.) when the meeting is about another industry
- Dropping requested sections (hero house background, listings grid, etc.)

VISUAL EXECUTION WITHOUT NETWORK IMAGES
- For a house/property hero: build a full-bleed scenic CSS/SVG house exterior (roof, facade, windows, landscaping, sky), then a readable dark overlay, then the heading/CTA on top.
- For listings/products: a responsive grid of cards; each card must show a distinct house/product scene (inline SVG), title, short meta (beds/baths/area or equivalent), illustrative price, and CTA.
- Icons and small graphics should be inline SVG consistent with the industry.
- Design must look intentional and premium for THIS business, not like a default template.
- Provider hint for subtle stylistic variation only (not content changes): \${provider}

QUALITY BAR
- Distinctive, on-brief, screenshot-ready desktop layout.
- Clear hierarchy, readable contrast on overlays, consistent spacing.
- Include header/nav, hero, all required content sections, CTAs, footer.\`;

const req = ctx.requirements || {};
const user = JSON.stringify({
  task: 'Create a meeting-faithful visual website prototype HTML/CSS for review and PNG screenshotting.',
  hard_rules: [
    'Only use details grounded in the meeting transcript and requirements JSON.',
    'Implement must_implement_directives, hero_specification, and listing_or_catalog_sections completely.',
    'Do not generate a generic marketing website.',
    'Any filler content must still match the discussed business idea/industry.',
    'No external network assets.',
  ],
  requirements: req,
  must_implement_directives: req.must_implement_directives || req.additional_instructions || [],
  hero_specification: req.hero_specification || null,
  listing_or_catalog_sections: req.listing_or_catalog_sections || null,
  pages_and_sections: req.pages_and_sections || null,
  industry: req.industry || null,
  business_name: req.business_name || null,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: ctx.rejectionFeedback || null,
  transcript_excerpt: String(ctx.transcriptText || '').slice(0, 25000),
}, null, 2);

function stubHtml(title, name) {
  return '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title></head><body style="font-family:Georgia,serif;background:#0f172a;color:#fff;padding:40px"><h1>' + title + '</h1><p>Stub for ' + name + ' — configure AI provider key to generate meeting-faithful design.</p></body></html>';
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
  const out = await callProvider.call(this, cfg, provider, system, user, 8192, 0.2);
  model = out.model; liveAi = out.liveAi;
  html = out.liveAi ? normalizeHtml(out.text) : stubHtml(title, provider);
} catch (e) {
  html = stubHtml(title, provider); liveAi = false;
}
return [{ json: { ...ctx, prototypeHtml: html, liveAi, provider, designProvider: provider, model } }];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const reqNode = w.nodes.find((n) => n.name === "Claude Website Requirements Analysis");
const designNode = w.nodes.find((n) => n.name === "Claude Website Design Generation");
if (!reqNode || !designNode) {
  throw new Error("Required Claude nodes not found on live AIWP 53");
}

const before = {
  reqLen: String(reqNode.parameters?.jsCode || "").length,
  designLen: String(designNode.parameters?.jsCode || "").length,
  designSystem: String(designNode.parameters?.jsCode || "").includes("MEETING FIDELITY"),
};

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
const vReq = verify.nodes.find((n) => n.name === "Claude Website Requirements Analysis");
const vDesign = verify.nodes.find((n) => n.name === "Claude Website Design Generation");
const after = {
  reqLen: String(vReq?.parameters?.jsCode || "").length,
  designLen: String(vDesign?.parameters?.jsCode || "").length,
  hasMustImplement: String(vReq?.parameters?.jsCode || "").includes("must_implement_directives"),
  hasMeetingFidelity: String(vDesign?.parameters?.jsCode || "").includes("MEETING FIDELITY"),
  hasTranscriptExcerpt: String(vDesign?.parameters?.jsCode || "").includes("transcript_excerpt"),
};

console.log(
  JSON.stringify(
    {
      ok: true,
      workflowId: ID53,
      before,
      after,
      patchedNodes: [
        "Claude Website Requirements Analysis",
        "Claude Website Design Generation",
      ],
    },
    null,
    2
  )
);

// Also sync local packaged workflow JSON prompts when present (best-effort).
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
