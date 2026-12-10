/**
 * Fix Parse Approval Decision to read decision from Wait webhook query (GET) or body (POST).
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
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

const parseJs = `const resume = $input.first().json || {};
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
}}];`;

const w = await api("GET", `/api/v1/workflows/${ID53}`);
const parse = w.nodes.find((n) => n.name === "Parse Approval Decision");
if (!parse) throw new Error("Parse Approval Decision missing");
parse.parameters.jsCode = parseJs;

await api("PUT", `/api/v1/workflows/${ID53}`, {
  name: w.name,
  nodes: w.nodes,
  connections: w.connections || {},
  settings: { executionOrder: "v1" },
});
await api("POST", `/api/v1/workflows/${ID53}/activate`);

console.log(
  JSON.stringify({ ok: true, fixed: "Parse Approval Decision query+body" }, null, 2),
);
