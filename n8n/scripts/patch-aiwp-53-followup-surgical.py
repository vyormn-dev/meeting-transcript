#!/usr/bin/env python3
"""Patch AIWP 53 so follow-up meetings revise the approved design surgically."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WF_PATH = ROOT / "n8n" / "workflows" / "AIWP-53-transcript-to-website-design.json"
MIRROR = ROOT / "meeting transcript" / "n8n" / "workflows" / "AIWP-53-transcript-to-website-design.json"

FANOUT_CODE = r'''const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const providers = ['anthropic', 'openai', 'gemini'];
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };

async function loadApprovedDesign(clientEmail) {
  const email = String(clientEmail || '').trim().toLowerCase();
  const base = String(cfg.supabaseUrl || '').replace(/\/$/, '');
  const key = String(cfg.supabaseKey || '').trim();
  if (!email || !base || !key) return null;
  try {
    const qs =
      'client_email=eq.' + encodeURIComponent(email) +
      '&select=' + encodeURIComponent('id,status,approval_status,provider,prototype_html,design_spec,version_number,design_version_label,updated_at,created_at') +
      '&order=updated_at.desc&limit=10';
    const rows = await this.helpers.httpRequest({
      method: 'GET',
      url: base + '/rest/v1/design_concepts?' + qs,
      headers: {
        apikey: key,
        Authorization: 'Bearer ' + key,
        Accept: 'application/json',
      },
      json: true,
    });
    const list = Array.isArray(rows) ? rows : [];
    return list.find((r) => {
      const st = String(r.status || '').toLowerCase();
      const ap = String(r.approval_status || '').toLowerCase();
      const html = String(r.prototype_html || '').trim();
      return html && (st === 'approved' || st === 'ready' || ap === 'approved');
    }) || null;
  } catch (e) {
    return null;
  }
}

function requirementsFromApproved(approved) {
  const spec = approved && approved.design_spec && typeof approved.design_spec === 'object'
    ? approved.design_spec
    : {};
  if (spec.requirements && typeof spec.requirements === 'object') return spec.requirements;
  if (approved && approved.requirements && typeof approved.requirements === 'object') return approved.requirements;
  return spec && Object.keys(spec).length ? spec : null;
}

async function spawnChild(sharedBody) {
  const base = String(cfg.n8nBaseUrl || '').replace(/\/$/, '');
  if (!base) throw new Error('n8nBaseUrl missing — cannot start design run');
  return this.helpers.httpRequest({
    method: 'POST',
    url: base + '/webhook/aiwp/transcript-to-website-design',
    headers: {
      'content-type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
    },
    body: sharedBody,
    json: true,
  });
}

// Single-provider child runs, explicit regenerate, or approve/package.
if (ctx.designProvider || ctx.skipParallelFanout || ctx.approveExisting || ctx.forceApprovePackage || ctx.regenerate) {
  const designProvider = ctx.designProvider || 'anthropic';
  return [{ json: {
    ...ctx,
    designProvider,
    provider: designProvider,
    providerLabel: providerLabels[designProvider] || designProvider,
    skip: false,
    parallelFanoutParent: false,
  }}];
}

const body = ctx.rawTriggerBody && typeof ctx.rawTriggerBody === 'object' ? ctx.rawTriggerBody : {};
const shared = {
  ...body,
  clientEmail: ctx.clientEmail,
  clientFolderId: ctx.clientFolderId,
  transcriptFileId: ctx.transcriptFileId,
  transcriptFileName: ctx.transcriptFileName,
  meetingId: ctx.meetingId,
  projectId: ctx.projectId,
  clientId: ctx.clientId,
  generationsFolderId: ctx.generationsFolderId,
  brandFolderId: ctx.brandFolderId,
  logosFolderId: ctx.logosFolderId,
  imagesFolderId: ctx.imagesFolderId,
  contentFolderId: ctx.contentFolderId,
  testimonialsFolderId: ctx.testimonialsFolderId,
  skipParallelFanout: true,
};

// Same client already has an approved design → surgically revise that one only.
const approved = await loadApprovedDesign.call(this, ctx.clientEmail);
const approvedHtml = approved ? String(approved.prototype_html || '').trim() : '';
if (approved && approvedHtml) {
  const designProvider = String(approved.provider || 'anthropic').toLowerCase();
  const prevVersion = Number(approved.version_number || 1) || 1;
  const versionNumber = prevVersion + 1;
  const designVersionLabel = 'Design_V' + String(versionNumber).padStart(2, '0') + '_rev_' + String(Date.now()).slice(-4);
  const previousRequirements = requirementsFromApproved(approved);
  try {
    const res = await spawnChild.call(this, {
      ...shared,
      designProvider,
      previousPrototypeHtml: approvedHtml,
      prototypeHtml: approvedHtml,
      previousConceptId: approved.id,
      parentConceptId: approved.id,
      approvedConceptId: approved.id,
      requirements: previousRequirements,
      versionNumber,
      designVersionLabel,
      revisionMode: 'surgical',
      revisionSource: 'followup_transcript',
      rejectionFeedback: null,
    });
    return [{ json: {
      ...ctx,
      skip: true,
      parallelFanoutParent: true,
      followupSurgical: true,
      approvedConceptId: approved.id,
      fanoutResults: [{ designProvider, providerLabel: providerLabels[designProvider] || designProvider, ok: true, response: res }],
      reason: 'Follow-up meeting — surgical revision of approved design ' + approved.id,
    }}];
  } catch (error) {
    return [{ json: {
      ...ctx,
      skip: true,
      parallelFanoutParent: true,
      followupSurgical: true,
      fanoutResults: [{
        designProvider,
        providerLabel: providerLabels[designProvider] || designProvider,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }],
      reason: 'Follow-up surgical spawn failed',
    }}];
  }
}

const base = String(cfg.n8nBaseUrl || '').replace(/\/$/, '');
if (!base) {
  throw new Error('n8nBaseUrl missing — cannot fan out Claude/ChatGPT/Gemini design runs');
}

const results = [];
for (const designProvider of providers) {
  try {
    const res = await spawnChild.call(this, { ...shared, designProvider });
    results.push({ designProvider, providerLabel: providerLabels[designProvider], ok: true, response: res });
  } catch (error) {
    results.push({
      designProvider,
      providerLabel: providerLabels[designProvider],
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

return [{ json: {
  ...ctx,
  skip: true,
  parallelFanoutParent: true,
  fanoutResults: results,
  reason: 'Fanned out to Claude, ChatGPT, and Gemini',
}}];
'''

REQUIREMENTS_CODE = r'''const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || 'anthropic').toLowerCase();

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

const previousRequirements = ctx.requirements && typeof ctx.requirements === 'object' ? ctx.requirements : null;
const previousPrototypeHtml = String(ctx.previousPrototypeHtml || ctx.prototypeHtml || '').trim();
const rejectionFeedback = String(ctx.rejectionFeedback || '').trim();
const revisionSource = String(ctx.revisionSource || '').trim() || (previousPrototypeHtml ? 'revision' : 'new');
const transcriptText = String(ctx.transcriptText || '').trim();
function classifyRevision(feedback, hasPreviousHtml) {
  if (!hasPreviousHtml) return 'full';
  const fb = String(feedback || '').trim();
  if (!fb && revisionSource === 'followup_transcript' && transcriptText) return 'surgical';
  if (!fb) return 'surgical';
  const fullRedo = /\b((re)?do\s+(the\s+)?(entire|whole|full)\b|start\s+over|from\s+scratch|completely\s+(re)?design|redesign\s+(everything|the\s+whole|the\s+entire)|rebuild\s+(the\s+)?(entire|whole|site|website)|new\s+(website|design)\s+from\s+scratch|change\s+everything)\b/i.test(fb);
  return fullRedo ? 'full' : 'surgical';
}
const revisionMode = String(ctx.revisionMode || classifyRevision(rejectionFeedback || transcriptText, Boolean(previousPrototypeHtml)));

if (revisionMode === 'surgical' && previousRequirements && rejectionFeedback && revisionSource !== 'followup_transcript') {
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

// Follow-up meeting with approved design: extract ONLY the requested changes from this transcript.
if (revisionMode === 'surgical' && previousPrototypeHtml && (revisionSource === 'followup_transcript' || previousRequirements)) {
  const system = `You extract ONLY the website design changes requested in a follow-up client meeting.

RULES
- The client already has an approved website design. Do NOT invent a new site.
- From the new transcript, list only concrete change requests (copy, sections, colors, pages, CTAs, images, footer, nav, etc.).
- Ignore small talk, greetings, and unrelated discussion.
- If the client asks to redesign everything / start over, set full_redo=true.
- Return STRICT JSON only.`;

  const user = JSON.stringify({
    task: 'Extract surgical change directives from this follow-up meeting transcript.',
    revisionMode: 'surgical',
    revisionSource: revisionSource || 'followup_transcript',
    previous_requirements: previousRequirements,
    output_schema: {
      full_redo: 'boolean',
      change_directives: ['string'],
      revision_summary: 'string',
      untouched_note: 'string',
    },
    instructions: [
      'change_directives must be specific and actionable.',
      'Do not repeat the whole previous brief.',
      'If no design changes were requested, return an empty change_directives array.',
    ],
    transcript: transcriptText.slice(0, 60000),
  }, null, 2);

  let extracted = null;
  let liveAi = false;
  let model = provider;
  try {
    const out = await callProvider.call(this, cfg, provider, system, user, 4000, 0.1);
    model = out.model;
    liveAi = out.liveAi;
    extracted = extractJson(out.text);
  } catch (e) {
    extracted = null;
  }

  const directives = Array.isArray(extracted?.change_directives)
    ? extracted.change_directives.map((d) => String(d || '').trim()).filter(Boolean)
    : [];
  const summary = String(extracted?.revision_summary || '').trim();
  const fullRedo = Boolean(extracted?.full_redo) || classifyRevision(directives.join('\n') + '\n' + transcriptText, true) === 'full';
  const changeText = directives.length
    ? directives.map((d, i) => (i + 1) + '. ' + d).join('\\n')
    : (summary || rejectionFeedback || 'Apply only the explicit website changes discussed in this follow-up meeting transcript.');

  if (!fullRedo) {
    const baseReq = previousRequirements && typeof previousRequirements === 'object' ? previousRequirements : {
      business_name: null,
      website_purpose: 'Premium multi-page website based on meeting discussion',
      site_map: [],
      pages_and_sections: [],
      must_implement_directives: [],
      visual_design_guidelines: ['Premium professional aesthetic', 'Photorealistic imagery only', 'Multi-page with working navigation', 'Mobile-perfect'],
    };
    return [{ json: {
      ...ctx,
      requirements: {
        ...baseReq,
        revisionMode: 'surgical',
        revisionSource: 'followup_transcript',
        revision_targets: directives.length ? directives : [changeText],
        revision_summary: summary || null,
        additional_instructions: [
          ...(Array.isArray(baseReq.additional_instructions) ? baseReq.additional_instructions : []),
          'SURGICAL FOLLOW-UP REVISION: change ONLY what this meeting requested.',
          changeText,
          'Do not redesign unrelated sections.',
        ],
        must_implement_directives: [
          ...(Array.isArray(baseReq.must_implement_directives) ? baseReq.must_implement_directives : []),
          ...directives.map((d) => 'Follow-up change: ' + d),
        ],
      },
      revisionMode: 'surgical',
      revisionSource: 'followup_transcript',
      rejectionFeedback: changeText,
      previousPrototypeHtml,
      liveAi,
      provider,
      designProvider: provider,
      model,
    } }];
  }
  // else: client asked for a full redesign — continue with full brief generation below
}

const system = `You are a Senior Website Strategist and Creative Director for a premium web design agency.

Translate the client meeting transcript into a precise website design brief for a PREMIUM, PROFESSIONAL MULTI-PAGE website concept.

PRIMARY RULES
- Meeting transcript is authoritative. Explicit requests are MUST-IMPLEMENT directives.
- Capture site_map for every page discussed, including detail pages.
- Photorealistic imagery only. Premium professional aesthetic. Mobile-perfect.
- Return STRICT JSON only.`;

const user = JSON.stringify({
  task: 'Prepare a premium MULTI-PAGE website design brief from the meeting transcript.',
  clientEmail: ctx.clientEmail,
  transcriptFileName: ctx.transcriptFileName,
  clientAssets: ctx.clientAssets,
  designProvider: provider,
  rejectionFeedback: rejectionFeedback || null,
  revisionMode: revisionMode === 'full' ? 'full' : revisionMode,
  instructions: [
    'Extract MUST-implement directives from the meeting.',
    'Build a complete site_map for every page discussed.',
    'Require photorealistic imagery and excellent mobile responsiveness.',
    'Return valid JSON only.'
  ],
  transcript: transcriptText.slice(0, 60000),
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
return [{ json: {
  ...ctx,
  requirements: requirementsOut,
  revisionMode: 'full',
  previousPrototypeHtml,
  liveAi,
  provider,
  designProvider: provider,
  model,
}}];
'''




def patch_validate(code: str) -> str:
    needle = "rejectionFeedback: body.rejectionFeedback || body.feedback || null,"
    insert = (
        "rejectionFeedback: body.rejectionFeedback || body.feedback || null,\n"
        "  revisionMode: body.revisionMode || body.revision_mode || null,\n"
        "  revisionSource: body.revisionSource || body.revision_source || null,"
    )
    if "revisionMode:" in code and "revisionSource:" in code:
        return code
    if needle not in code:
        raise SystemExit("Validate Transcript Payload: rejectionFeedback line not found")
    return code.replace(needle, insert, 1)


def patch_design_generation(code: str) -> str:
    old_system = """const systemSurgical = `You are a senior front-end designer performing a SURGICAL revision of an existing premium website prototype.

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
- No markdown fences, no commentary.`;"""

    new_system = """const systemSurgical = `You are a senior front-end designer performing a SURGICAL revision of an existing premium website prototype.

This instruction applies equally for every model/provider (Claude, GPT, Gemini, etc.). Provider=${provider}.

REVISION MODE = SURGICAL (NON-NEGOTIABLE)
- You are given the COMPLETE previous HTML prototype (the approved design).
- Apply ONLY the requested changes from rejection feedback and/or the follow-up meeting change list.
- If feedback/transcript says to change the footer (or hero/nav/about/contact/FAQ/a specific section), change ONLY that part.
- Do NOT redesign unrelated pages, sections, colors, typography, imagery, copy, or layout.
- Keep all working multi-page routes, listing cards, detail pages, scripts, and photorealistic images unless explicitly asked to change them.
- Return the FULL HTML document (previous site with the requested edits applied), not a fragment.
- Full redesign is forbidden in this mode.

QUALITY FOR CHANGED PARTS ONLY
- Any edited section must still look premium, professional, and realistic.
- If feedback asks for social media logos in the footer, add proper SVG/font-awesome-free inline SVG social icons in a standard website footer structure.
- Keep mobile responsiveness intact for edited parts.
- Photorealistic Unsplash/Pexels images remain required wherever imagery is part of the requested change.

OUTPUT
- Return ONLY the complete HTML document.
- No markdown fences, no commentary.`;"""

    if old_system not in code:
        if "follow-up meeting change list" in code:
            pass
        else:
            raise SystemExit("Design Generation: systemSurgical block not found")
    else:
        code = code.replace(old_system, new_system, 1)

    old_user_start = """const user = JSON.stringify(isSurgical ? {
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
} : {"""

    new_user_start = """const changeDirectives = String(
  rejectionFeedback ||
  (Array.isArray(req.revision_targets) ? req.revision_targets.join('\\n') : '') ||
  ''
).trim();
const user = JSON.stringify(isSurgical ? {
  task: 'Surgically revise the approved website prototype using ONLY the follow-up / rejection change list.',
  revisionMode: 'surgical',
  revisionSource: ctx.revisionSource || null,
  hard_rules: [
    'Change ONLY what the follow-up meeting or rejection feedback requests.',
    'Keep everything else identical in structure, content, imagery, and style.',
    'Return the full HTML document, not a snippet.',
    'Preserve multi-page navigation and mobile behavior.',
    'Edited parts must stay premium/professional/photorealistic where relevant.',
  ],
  rejectionFeedback: changeDirectives,
  change_scope_hint: changeDirectives,
  followup_change_directives: req.revision_targets || null,
  previous_prototype_html: previousPrototypeHtml.slice(0, 90000),
  requirements: req,
  designProvider: provider,
  transcript_excerpt: String(ctx.transcriptText || '').slice(0, 20000),
} : {"""

    if old_user_start not in code:
        if "followup_change_directives" in code:
            return code
        raise SystemExit("Design Generation: surgical user payload not found")
    return code.replace(old_user_start, new_user_start, 1)


def patch_workflow(path: Path) -> None:
    wf = json.loads(path.read_text(encoding="utf-8"))
    by_name = {n["name"]: n for n in wf["nodes"]}

    by_name["Fan Out Three Providers"]["parameters"]["jsCode"] = FANOUT_CODE
    by_name["Claude Website Requirements Analysis"]["parameters"]["jsCode"] = REQUIREMENTS_CODE

    validate = by_name["Validate Transcript Payload"]["parameters"]["jsCode"]
    by_name["Validate Transcript Payload"]["parameters"]["jsCode"] = patch_validate(validate)

    design = by_name["Claude Website Design Generation"]["parameters"]["jsCode"]
    by_name["Claude Website Design Generation"]["parameters"]["jsCode"] = patch_design_generation(design)

    # Keep sticky note accurate
    note = by_name.get("Setup Note")
    if note and "content" in (note.get("parameters") or {}):
        note["parameters"]["content"] = (
            "## AIWP 53 — Transcript → Website Design (parallel agents)\\n\\n"
            "1. First webhook (no designProvider) fans out Claude + ChatGPT + Gemini\\n"
            "2. If the same client already has an **approved** design, spawn one surgical revision "
            "of that design (only transcript-requested changes)\\n"
            "3. Design Review: expand / download PNG-PDF / approve the selected concept\\n"
            "4. Approving one supersedes siblings; rejecting one does NOT auto-create the next provider\\n"
            "5. Needs ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, n8nBaseUrl"
        )

    path.write_text(json.dumps(wf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Patched {path}")


def main() -> None:
    patch_workflow(WF_PATH)
    if MIRROR.exists():
        mirror = json.loads(MIRROR.read_text(encoding="utf-8"))
        names = {n.get("name") for n in mirror.get("nodes", [])}
        if "Fan Out Three Providers" in names:
            patch_workflow(MIRROR)
        else:
            print(f"Skip outdated mirror (missing Fan Out): {MIRROR}")


if __name__ == "__main__":
    main()
