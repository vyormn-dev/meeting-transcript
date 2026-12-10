# Grok Automation — AIWP 53 Design (Cursor / Grok models)

Uses **your Grok/Cursor subscription models** (Claude / GPT / Gemini available in Cursor).  
Does **not** use personal `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY`.

Create this in **Agents Window → Automations**.

| Field | Value |
| --- | --- |
| **Name** | AIWP 53 Design (Cursor models) |
| **Description** | Process pending design jobs: generate 3 HTML variants with Cursor models, finalize to Drive + Design Review. |
| **Trigger** | Schedule every 5 minutes (`*/5 * * * *`) |
| **Repo** | This meeting-transcript project |
| **Model** | Prefer a strong coding/design-capable Cursor model (Claude or GPT). Generate three stylistic variants labeled Claude / ChatGPT / Gemini for the dashboard. |

## Instructions (paste into automation prompt)

```text
You process AIWP website-design jobs using Cursor/Grok models only. Never call Anthropic/OpenAI/Gemini REST APIs with personal keys. Never print secrets.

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

5. Move the job file to grok/jobs/done/ (or delete from pending after all finalizes succeed).

6. Summarize Drive folder IDs and that Design Review callbacks were sent.
```

## To finish in editor

- Attach this repo + Cloud Agent secrets for Google (`n8n/secrets/google.local.json` contents or env), Supabase, `N8N_WEBHOOK_HMAC_SECRET`, `APP_BASE_URL`, optional Figma `TO_DESIGN_API_KEY`.
- Do **not** require personal Claude/OpenAI/Gemini API keys.
- Confirm cron every 5 minutes.
