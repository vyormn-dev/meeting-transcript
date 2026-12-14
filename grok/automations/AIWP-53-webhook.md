# Grok Automation — AIWP 53 Design (webhook, hybrid)

**Preferred setup.** Cloud Agent runs **only when** local intake finds a transcript and wakes this webhook.  
Do **not** use a `*/5` cron for this — that bills every empty poll.

| Field | Value |
| --- | --- |
| **Name** | AIWP 53 Design (on transcript) |
| **Description** | Webhook: Grok Designs (3 Cursor models) + Claude Design (personal Anthropic API) → Drive + Figma + Design Review. |
| **Trigger** | Incoming HTTP webhook (only) |
| **Repo** | `muhammadtaha3626-lab/meeting-transcript` |
| **Model** | Strong Cursor model (Claude or GPT). Generate three HTML variants labeled Claude / ChatGPT / Gemini for Grok Designs. |

## Instructions (paste into Agent Instructions)

```text
You process one AIWP website-design job from a webhook wake.

Two Design Review tabs from this ONE automation:
- Grok Designs: THREE HTML variants via Cursor/Grok subscription models only (model-labels cursor-claude / cursor-gpt / cursor-gemini). Do NOT call personal OpenAI/Gemini REST APIs for these.
- Claude Design: AFTER the three finalize steps, run node grok/aiwp-design.mjs --claude-api --job <jobfile> (script uses ANTHROPIC_API_KEY from env). That is the only personal AI REST call allowed.

Never print secrets. Never call n8n. Never invent OpenAI/Gemini personal-key calls.

SETUP
1. git fetch origin main && git reset --hard origin/main
2. npm install
3. Ensure env has AIWP_AI_BACKEND=cursor and AIWP_DESIGN_MODE=cursor-agent.
4. If n8n/secrets/google.local.json is missing but GOOGLE_OAUTH_* + GOOGLE_REFRESH_TOKEN exist in env, write google.local.json from those env vars (do not echo values).

MATERIALIZE JOB FROM WEBHOOK
5. Save the webhook JSON body to grok/jobs/_wake.json
6. Run: node grok/aiwp-accept-webhook-job.mjs --file grok/jobs/_wake.json
   - Note the printed jobPath (under grok/jobs/pending/)
   - If materialize fails with missing transcriptFileId, stop and report the webhook body shape.
   - Note job.runClaudeApi (true when ANTHROPIC_API_KEY + AIWP_CLAUDE_API_DESIGN are set).

PROCESS THAT JOB
7. For the jobPath from step 6:
   a. node grok/aiwp-export-transcript.mjs --job <jobfile> grok/jobs/_transcript.txt
   b. Read grok/jobs/_transcript.txt
   c. If payload.revisionMode is surgical and previousPrototypeHtml exists:
      Generate ONE surgical HTML revision only (provider = payload.designProvider), write grok/jobs/_revise.html, then:
      node grok/aiwp-design.mjs --finalize --provider <designProvider> --model-label "cursor-<provider>" --html grok/jobs/_revise.html --job <jobfile>
   d. Else generate THREE complete premium multi-page HTML files (self-contained HTML+CSS+tiny router JS, real Unsplash/Pexels images, mobile-perfect):
      - grok/jobs/_claude.html — refined editorial / strong typography
      - grok/jobs/_gpt.html — clean SaaS / product marketing
      - grok/jobs/_gemini.html — bold visual / colorful
      Finalize Grok Designs WITHOUT personal AI REST APIs:
      node grok/aiwp-design.mjs --finalize --provider anthropic --model-label "cursor-claude" --html grok/jobs/_claude.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider openai --model-label "cursor-gpt" --html grok/jobs/_gpt.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider gemini --model-label "cursor-gemini" --html grok/jobs/_gemini.html --job <jobfile>
   e. Claude Design tab (REQUIRED when job.runClaudeApi is true, or when ANTHROPIC_API_KEY is set):
      node grok/aiwp-design.mjs --claude-api --job <jobfile>
      If missing ANTHROPIC_API_KEY / AIWP_CLAUDE_API_DESIGN=false, note it and continue (Grok Designs still succeed).
   f. Move job JSON to grok/jobs/done/ (or delete from pending after Grok finalizes succeed).
8. Figma: if html.to.design MCP import-html is available and Ready, import each finalized HTML at width 1440 theme light.
   Name each import `{clientEmail} · {Provider} · {model}`.
9. Summarize: client email, Drive generation folder, Figma ok/fail, Design Review callbacks (3 Grok Designs + Claude Design API if run).
```

## After save (required)

1. Copy the webhook **URL** and **API key** (`crsr_…`).
2. In local `.env` set:
   - `CURSOR_AUTOMATION_WEBHOOK_URL=<url>`
   - `CURSOR_AUTOMATION_WEBHOOK_KEY=crsr_…`
3. Cloud Agent secrets: Google, Supabase, `N8N_WEBHOOK_HMAC_SECRET`, `APP_BASE_URL`, optional Figma, **and `ANTHROPIC_API_KEY` + `ANTHROPIC_MODEL` + `AIWP_CLAUDE_API_DESIGN=true`** for Claude Design.
4. Do **not** attach personal OpenAI/Gemini keys (Grok Designs use Cursor models).
5. **Disable / delete** the old `*/5 * * * *` “AIWP Full Pipeline” cron automation so empty polls stop billing.
6. **Deactivate** legacy n8n AIWP-53 on `n8n.bestechvision.com` so it cannot post stub designs to Design Review.
7. Run cheap intake locally: `npm run aiwp:server` (`AIWP_INTAKE_INTERVAL_MS=300000`).

## Local side

`npm run aiwp:intake` / `aiwp:server` queues `grok/jobs/pending/*.json` (with `runClaudeApi`) and POSTs the wake payload to this webhook when a transcript is found.
