# Grok Automation — AIWP 53 Design (Cursor / Grok models)

> Prefer **[AIWP-53-webhook.md](AIWP-53-webhook.md)** (webhook wake). This file is the cron-style variant.

**Grok Designs:** Cursor/Grok subscription models (no personal OpenAI/Gemini keys).  
**Claude Design:** personal `ANTHROPIC_API_KEY` via `--claude-api` in the same automation.

Create this in **Agents Window → Automations**.

| Field | Value |
| --- | --- |
| **Name** | AIWP 53 Design (Cursor models) |
| **Description** | Process pending design jobs: 3 Cursor HTML variants (Grok Designs) + Anthropic-key Claude Design → Drive + Design Review. |
| **Trigger** | ~~Schedule every 5 minutes~~ → prefer webhook ([AIWP-53-webhook.md](AIWP-53-webhook.md)) |
| **Repo** | This meeting-transcript project |
| **Model** | Prefer a strong coding/design-capable Cursor model (Claude or GPT). Generate three stylistic variants labeled Claude / ChatGPT / Gemini for the dashboard. |

## Instructions (paste into automation prompt)

```text
You process AIWP website-design jobs for Design Review.
Grok Designs: Cursor/Grok subscription models only (cursor-claude / cursor-gpt / cursor-gemini). Do NOT call personal OpenAI/Gemini REST APIs.
Claude Design: AFTER finalize, run --claude-api (script uses ANTHROPIC_API_KEY). That is the only personal AI REST call allowed.
Never print secrets. Never call n8n.

1. List pending jobs:
   Get-ChildItem grok/jobs/pending/*.json
   If none, exit successfully with "no jobs".

2. For the oldest job file:
   - Read the JSON (payload has clientEmail, transcriptFileId, folder IDs).
   - Run: node grok/aiwp-export-transcript.mjs --job <jobfile> grok/jobs/_transcript.txt
   - Read the transcript text.

3. Generate THREE complete premium multi-page HTML prototypes (self-contained HTML+CSS+tiny router JS, Unsplash/Pexels images, mobile-perfect), as distinct creative directions:
   A) "Claude" style — refined editorial, strong typography
   B) "ChatGPT" style — clean SaaS / product marketing
   C) "Gemini" style — bold visual / colorful
   If payload.revisionMode is surgical and previousPrototypeHtml exists, generate ONE surgical revision only (provider = payload.designProvider).

4. Save each HTML to a temp file, then finalize WITHOUT AI APIs:
   node grok/aiwp-design.mjs --finalize --provider anthropic --model-label "cursor-claude" --html <a.html> --job <jobfile>
   node grok/aiwp-design.mjs --finalize --provider openai --model-label "cursor-gpt" --html <b.html> --job <jobfile>
   node grok/aiwp-design.mjs --finalize --provider gemini --model-label "cursor-gemini" --html <c.html> --job <jobfile>

5. Claude Design tab (Anthropic personal key — script uses ANTHROPIC_API_KEY; never print it):
   node grok/aiwp-design.mjs --claude-api --job <jobfile>
   If the key is missing, note it and continue.

6. Move the job file to grok/jobs/done/ (or delete from pending after Grok finalizes succeed).

7. Summarize Drive folder IDs and Design Review callbacks (3 Grok + Claude API if run).
```

## To finish in editor

- Attach this repo + Cloud Agent secrets for Google (`n8n/secrets/google.local.json` contents or env), Supabase, `N8N_WEBHOOK_HMAC_SECRET`, `APP_BASE_URL`, optional Figma `TO_DESIGN_API_KEY`, and `ANTHROPIC_API_KEY` for the Claude Design tab.
- Grok Designs do **not** need OpenAI/Gemini personal keys.
- Prefer webhook wake over cron (see AIWP-53-webhook.md).
