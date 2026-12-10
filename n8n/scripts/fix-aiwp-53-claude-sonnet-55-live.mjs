/**
 * Upgrade AIWP 53 Claude calls from retired claude-sonnet-4-5 → claude-sonnet-5-5.
 * Removes temperature (invalid on 5.5) and uses between_tools thinking.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const MODEL = "claude-sonnet-5-5";
const ANTHROPIC_VERSION = "2026-10-21";

const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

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
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    const err = new Error(`${method} ${pathname} → ${res.status}`);
    err.body = json;
    throw err;
  }
  return json;
}

const requirementsJs = `const ctx = items[0].json;
const apiKey = String($('Load Runtime Config').first().json.anthropicApiKey || '').trim();
const model = String($('Load Runtime Config').first().json.anthropicModel || '${MODEL}').trim() || '${MODEL}';
const system = 'You are a senior website strategist. Extract website requirements from meeting transcripts/notes. Use the meeting as the primary source. Do not invent factual business information. Where details are missing, mark them as assumptions. Return STRICT JSON only.';
const user = JSON.stringify({
  task: 'Analyze meeting transcript for website design requirements',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  fields: ['business_name','industry','website_purpose','target_audience','pages_and_sections','colours_and_typography','layout_and_style','services_and_products','cta_buttons','images_and_branding','additional_instructions','assumptions'],
  transcript: String(ctx.transcriptText || '').slice(0, 60000),
}, null, 2);

let requirements;
let liveAi = false;
if (!apiKey) {
  requirements = {
    business_name: null,
    industry: null,
    website_purpose: 'Marketing website based on meeting discussion',
    target_audience: null,
    pages_and_sections: ['Home','About','Services','Contact'],
    colours_and_typography: { note: 'Stub — Anthropic key not configured in n8n' },
    layout_and_style: 'Modern clean hero + services grid + footer',
    services_and_products: [],
    cta_buttons: ['Contact us'],
    images_and_branding: ctx.clientAssets,
    additional_instructions: [],
    assumptions: ['Stub analysis until ANTHROPIC_API_KEY is available in n8n'],
  };
} else {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '${ANTHROPIC_VERSION}',
    },
    body: {
      model,
      max_tokens: 4096,
      thinking: { type: 'between_tools' },
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  const text = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n');
  const match = text.match(/\\{[\\s\\S]*\\}/);
  requirements = match ? JSON.parse(match[0]) : { raw: text };
  liveAi = true;
}
return [{ json: { ...ctx, requirements, liveAi, provider: 'anthropic', model } }];`;

const designJs = `const ctx = items[0].json;
const apiKey = String($('Load Runtime Config').first().json.anthropicApiKey || '').trim();
const model = String($('Load Runtime Config').first().json.anthropicModel || ctx.model || '${MODEL}').trim() || '${MODEL}';
const system = 'You are a professional website designer and UI/UX specialist. Generate a SINGLE self-contained HTML document with embedded CSS that visually prototypes the proposed website (header, nav, hero, sections, CTAs, footer). No external scripts or network assets. Do not invent factual business claims beyond the requirements JSON. Return ONLY the HTML document.';
const user = JSON.stringify({
  task: 'Create lightweight visual website prototype HTML/CSS for PNG screenshotting',
  requirements: ctx.requirements,
  clientEmail: ctx.clientEmail,
  assets: ctx.clientAssets,
}, null, 2);

let html;
let liveAi = ctx.liveAi;
if (!apiKey) {
  const title = (ctx.requirements && ctx.requirements.business_name) || 'Website design concept';
  html = '<!doctype html><html><head><meta charset="utf-8"/><title>' + title + '</title><style>body{margin:0;font-family:Georgia,serif;background:#0f172a;color:#f8fafc}header,footer{padding:24px 40px;background:#020617}main{padding:48px 40px}h1{font-size:48px;margin:0 0 12px}.hero{min-height:60vh;display:flex;flex-direction:column;justify-content:center}.cta{display:inline-block;margin-top:24px;padding:14px 22px;background:#38bdf8;color:#0f172a;text-decoration:none;border-radius:999px;font-weight:700}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-top:40px}.card{background:#1e293b;padding:20px;border-radius:16px}</style></head><body><header>Design concept</header><main><section class="hero"><h1>' + title + '</h1><p>Stub prototype — Anthropic key not configured.</p><a class="cta" href="#">Get started</a></section><section class="grid"><div class="card">About</div><div class="card">Services</div><div class="card">Contact</div></section></main><footer>AIWP 53 stub</footer></body></html>';
  liveAi = false;
} else {
  const resp = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.anthropic.com/v1/messages',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '${ANTHROPIC_VERSION}',
    },
    body: {
      model,
      max_tokens: 8192,
      thinking: { type: 'between_tools' },
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content: user }],
    },
    json: true,
  });
  html = (resp.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\\n').trim();
  const fence = html.match(/\`\`\`(?:html)?\\s*([\\s\\S]*?)\`\`\`/i);
  if (fence) html = fence[1].trim();
  if (!html.toLowerCase().includes('<html')) {
    html = '<!doctype html><html><head><meta charset="utf-8"/><title>Prototype</title></head><body>' + html + '</body></html>';
  }
  liveAi = true;
}
return [{ json: { ...ctx, prototypeHtml: html, liveAi, model } }];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);

const load = w.nodes.find((n) => n.name === "Load Runtime Config");
const assignments = load.parameters?.assignments?.assignments || [];
const modelAssign = assignments.find((a) => a.name === "anthropicModel");
if (modelAssign) modelAssign.value = MODEL;
else {
  assignments.push({
    id: "a7",
    name: "anthropicModel",
    value: MODEL,
    type: "string",
  });
}

const reqNode = w.nodes.find((n) => n.name === "Claude Website Requirements Analysis");
reqNode.parameters.jsCode = requirementsJs;

const designNode = w.nodes.find((n) => n.name === "Claude Website Design Generation");
designNode.parameters.jsCode = designJs;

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
      model: MODEL,
      anthropicVersion: ANTHROPIC_VERSION,
      updated: [
        "Load Runtime Config.anthropicModel",
        "Claude Website Requirements Analysis",
        "Claude Website Design Generation",
      ],
    },
    null,
    2,
  ),
);
