# Grok Automation — AIWP Full Pipeline (hands-off)

> **Deprecated for cost reasons.** A `*/5` Cloud Agent cron bills on every empty poll.  
> Prefer: local `npm run aiwp:server` + webhook [AIWP-53-webhook.md](AIWP-53-webhook.md).  
> If you still have “AIWP Full Pipeline” on a schedule, **disable it**.

One automation: Meet intake → 3 designs (Claude / GPT / Gemini via **Cursor/Grok subscription models**) → Drive + Figma + Design Review.

| Field | Value |
| --- | --- |
| **Name** | AIWP Full Pipeline |
| **Trigger** | ~~Schedule every 5 minutes~~ → use webhook (AIWP-53-webhook) instead |
| **Repo** | `muhammadtaha3626-lab/meeting-transcript` |
| **Model** | Strong Cursor model (Claude or GPT). Generate three HTML variants labeled Claude / ChatGPT / Gemini. |
| **Secrets** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_BASE_URL`, `N8N_WEBHOOK_HMAC_SECRET`, Google OAuth (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` or `n8n/secrets/google.local.json`), Figma (`TO_DESIGN_API_KEY`, optional `FIGMA_ACCESS_TOKEN` + `FIGMA_FILE_KEY`). Set `AIWP_AI_BACKEND=cursor`, `AIWP_DESIGN_MODE=cursor-agent`. **Claude Design personal keys:** `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` (optional models). Prefer webhook automation over this cron. |

## Instructions (paste into Agent Instructions)

```text
You run the full AIWP Meet→Design pipeline.
Grok Designs: Cursor/Grok subscription models for 3 HTML variants (cursor-claude / cursor-gpt / cursor-gemini). Do NOT call personal AI REST APIs for those.
Claude Design tab: run node grok/aiwp-design.mjs --personal-api (uses ANTHROPIC/OPENAI/GEMINI keys from env; skips missing). Do not call those REST APIs yourself.
Never print secrets. Never call n8n.

SETUP (mandatory — do in order)
1. git fetch origin main && git reset --hard origin/main
2. Run: grep -n "conference-pick-v2" grok/aiwp-intake.mjs
   If no matches, STOP and report "repo not on latest main".
3. npm install
4. Ensure env has AIWP_AI_BACKEND=cursor and AIWP_DESIGN_MODE=cursor-agent.
5. If n8n/secrets/google.local.json is missing but GOOGLE_OAUTH_* + GOOGLE_REFRESH_TOKEN exist in env, write google.local.json from those env vars (do not echo values).

INTAKE
6. Run: npm run aiwp:intake
7. Pull Design Review chat revisions (Cursor only, no n8n):
   node grok/aiwp-pull-revisions.mjs
8. Always continue to PROCESS JOBS after intake — even if intake processed 0 / skipped / failed some meetings.

PROCESS JOBS (same run — do not stop after intake)
9. List files: grok/jobs/pending/*.json
   - If NONE: summarize intake and exit successfully.
   - If ANY exist: you MUST complete steps 10–11 before ending. Do not stop early.
10. For the oldest pending job JSON:
   a. node grok/aiwp-export-transcript.mjs --job <jobfile> grok/jobs/_transcript.txt
   b. Read grok/jobs/_transcript.txt
   c. If payload.revisionMode is surgical and previousPrototypeHtml exists:
      Generate ONE surgical HTML revision only (provider = payload.designProvider) applying rejectionFeedback, write to grok/jobs/_revise.html, then:
      node grok/aiwp-design.mjs --finalize --provider <designProvider> --model-label "cursor-<provider>" --html grok/jobs/_revise.html --job <jobfile>
   d. Else generate THREE complete premium multi-page HTML files (self-contained HTML+CSS+tiny router JS, real Unsplash/Pexels images, mobile-perfect):
      - grok/jobs/_claude.html — refined editorial / strong typography
      - grok/jobs/_gpt.html — clean SaaS / product marketing
      - grok/jobs/_gemini.html — bold visual / colorful
      Finalize Grok Designs WITHOUT personal AI REST APIs:
      node grok/aiwp-design.mjs --finalize --provider anthropic --model-label "cursor-claude" --html grok/jobs/_claude.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider openai --model-label "cursor-gpt" --html grok/jobs/_gpt.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider gemini --model-label "cursor-gemini" --html grok/jobs/_gemini.html --job <jobfile>
   e. Claude Design tab (REQUIRED when any personal API key is set — script uses keys; never print them):
      node grok/aiwp-design.mjs --personal-api --job <jobfile>
      If all personal keys are missing, note it and continue (Grok Designs still succeed).
   f. Move job JSON to grok/jobs/done/ (or delete from pending after Grok finalizes succeed).
11. Figma: if html.to.design MCP import-html is available and Ready, import each finalized HTML
    (n8n/exports/figma-import/*.html or the just-written _claude/_gpt/_gemini/_revise.html) at width 1440 theme light.
    Name each import `{clientEmail} · {Provider} · {model}` (e.g. muhammadtaha3626@gmail.com · Claude · cursor-claude).
    If MCP is not Ready, note that Design Review still has the designs and Figma needs the plugin MCP tab open.
12. Summarize: client email, Drive generation folder, Figma export ok/fail, Design Review callbacks (3 Grok + Claude API if run).
```
