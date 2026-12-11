# Grok Automation — AIWP Full Pipeline (hands-off)

One automation: Meet intake → 3 designs (Claude / GPT / Gemini via **Cursor/Grok subscription models**) → Drive + Figma + Design Review.

| Field | Value |
| --- | --- |
| **Name** | AIWP Full Pipeline |
| **Trigger** | Schedule every 5 minutes |
| **Repo** | `muhammadtaha3626-lab/meeting-transcript` |
| **Model** | Strong Cursor model (Claude or GPT). Generate three HTML variants labeled Claude / ChatGPT / Gemini. |
| **Secrets** | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `APP_BASE_URL`, `N8N_WEBHOOK_HMAC_SECRET`, Google OAuth (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` or `n8n/secrets/google.local.json`), Figma (`TO_DESIGN_API_KEY`, optional `FIGMA_ACCESS_TOKEN` + `FIGMA_FILE_KEY`). Set `AIWP_AI_BACKEND=cursor`, `AIWP_DESIGN_MODE=cursor-agent`. **No** personal Anthropic/OpenAI/Gemini API keys. |

## Instructions (paste into Agent Instructions)

```text
You run the full AIWP Meet→Design pipeline using Cursor/Grok subscription models only.
Never call Anthropic/OpenAI/Gemini REST APIs with personal keys. Never print secrets.

SETUP
0. Always sync latest code first:
   git fetch origin main && git reset --hard origin/main
   Confirm the fix is present: grep -n "conference-pick-v2" grok/aiwp-intake.mjs
   If grep finds nothing, STOP and report "repo not on latest main".
1. npm install
2. Ensure env has AIWP_AI_BACKEND=cursor and AIWP_DESIGN_MODE=cursor-agent.
3. If n8n/secrets/google.local.json is missing but GOOGLE_OAUTH_* + GOOGLE_REFRESH_TOKEN exist in env, write google.local.json from those env vars (do not echo values).

INTAKE
4. Run: npm run aiwp:intake
5. Always continue to PROCESS JOBS after intake (even if intake processed 0 / skipped already_processed). Intake may re-queue design jobs for meetings that already have transcripts.

PROCESS JOBS (same run — do not stop after intake)
6. List: grok/jobs/pending/*.json
   If none, exit successfully summarizing intake result.
   If any exist, you MUST generate HTML + finalize before ending the run.
7. For the oldest job file:
   a. Run: node grok/aiwp-export-transcript.mjs --job <jobfile> grok/jobs/_transcript.txt
   b. Read grok/jobs/_transcript.txt
   c. Generate THREE complete premium multi-page HTML files (self-contained HTML+CSS+tiny router JS, real Unsplash/Pexels images, mobile-perfect):
      - grok/jobs/_claude.html — refined editorial / strong typography
      - grok/jobs/_gpt.html — clean SaaS / product marketing
      - grok/jobs/_gemini.html — bold visual / colorful
      If payload.revisionMode is surgical and previousPrototypeHtml exists, generate ONE surgical revision only (provider = payload.designProvider) into one HTML file.
   d. Finalize WITHOUT AI REST APIs:
      node grok/aiwp-design.mjs --finalize --provider anthropic --model-label "cursor-claude" --html grok/jobs/_claude.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider openai --model-label "cursor-gpt" --html grok/jobs/_gpt.html --job <jobfile>
      node grok/aiwp-design.mjs --finalize --provider gemini --model-label "cursor-gemini" --html grok/jobs/_gemini.html --job <jobfile>
   e. Move job JSON to grok/jobs/done/ (or delete from pending after all succeed).

8. Summarize: client email, Drive generation folder, Figma export ok/fail, Design Review callbacks.
```
