# AI Website Production — Meeting Transcript MVP

Automation that, **after a Google Meet ends**:

1. Fetches the Meet transcript  
2. Identifies the client by email (Client ID)  
3. Creates **or reuses** one permanent Google Drive folder per client  
4. Saves the transcript under `01_Meeting_Transcripts`  
5. Registers client / meeting / file rows in Supabase  
6. Triggers website design generation (Claude + ChatGPT + Gemini) → Design Review  

**Runtime:** Grok scripts only (`npm run aiwp:server`). n8n is commented out / retired.

## Architecture

```text
Google Meet ends
    → Grok server / cron → grok/aiwp-intake.mjs
    → Calendar + Meet API, and new transcript Docs already in Drive
      (including a reused Meet link whose Calendar end time is older)
    → Resolve client email (exclude agency domains)
    → Supabase client lookup
    → Create Drive tree once  OR  reuse drive_folder_id
    → Copy transcript into 01_Meeting_Transcripts
    → meetings.status = ready_for_brief
    → queue grok/jobs/pending (Grok Automation wake)
    → Automations: 3 Cursor HTML variants (Grok Designs) + --claude-api (Claude Design)
    → Drive + Figma + Design Review
```

Manual fallback: `npm run aiwp:manual -- --payload body.json` when Meet auto-retrieval fails.

## Quick start (Grok)

```bash
cp .env.example .env
# Fill SUPABASE_*, AGENCY_EMAIL_DOMAINS, APP_BASE_URL, N8N_WEBHOOK_HMAC_SECRET
# AIWP_AI_BACKEND=cursor for Grok Designs; set ANTHROPIC_API_KEY for Claude Design tab
# Do NOT set personal OPENAI/GEMINI keys for Grok Designs
cp n8n/secrets/google.local.json.example n8n/secrets/google.local.json
# Add OAuth refresh_token (see: node grok/scripts/google-oauth-refresh-token.mjs)

npm install
npm run aiwp:verify
npm run aiwp:intake:dry
npm run aiwp:server
```

Always-on: polls Meet every 5 minutes on port `8787`. Designs use **Grok Automation** ([`grok/automations/AIWP-53-webhook.md`](grok/automations/AIWP-53-webhook.md)): Cursor models for Grok Designs + personal Anthropic for Claude Design.

Full checklist: **[docs/SETUP.md](docs/SETUP.md)** · Grok details: **[grok/README.md](grok/README.md)**

## Repo layout

| Path | Purpose |
| --- | --- |
| `grok/aiwp-intake.mjs` | Meet → Drive → Supabase → design |
| `grok/aiwp-design.mjs` | Multi-provider HTML + Design Review |
| `grok/aiwp-manual-upload.mjs` | Manual transcript fallback |
| `grok/server.mjs` | Always-on Grok runtime |
| `grok/automations/` | Optional Cursor Automation drafts |
| `n8n/workflows/` | Legacy n8n JSON (reference only) |
| `n8n/secrets/*.example` | Local secret templates (gitignored `*.local.json`) |
| `supabase/schema.sql` | `clients`, `meetings`, `files` |
| `docs/SETUP.md` | OAuth scopes, secrets, E2E test |
| `meeting transcript/docker-compose.yml` | Legacy n8n — commented out |

## Drive folder layout (per client)

```text
client@example.com/
  01_Meeting_Transcripts/
  02_Brand_Guidelines/
  03_Logos_And_Visual_Assets/
  04_Testimonials/
  05_Images_And_Videos/
  06_Website_Content/
  07_Requirements_And_Approvals/
  08_Website_Generations/
  09_Revisions_And_History/
```

## Manual upload example

```bash
npm run aiwp:manual -- --payload - <<'EOF'
{
  "clientEmail": "client@example.com",
  "title": "Discovery call",
  "transcript": "Full meeting transcript..."
}
EOF
```

Or write a JSON file and pass `--payload ./manual.json`.

## Security notes

- Put API keys only in `.env` / `n8n/secrets/*.local.json` — never in workflow JSON or git.
- Rotate any keys that were previously embedded in AIWP-53 n8n JSON.
- Use the Supabase **service_role** key only in scripts / Cloud Agent secrets.

## Phase 1 — website design from transcript

See [`docs/phases/TRANSCRIPT_TO_WEBSITE_DESIGN.md`](docs/phases/TRANSCRIPT_TO_WEBSITE_DESIGN.md) and run `grok/aiwp-design.mjs`. Dashboard Yes/No lives in AIwebsite `/design-review` (`awaiting_approval`). Phase 2 Wait-resume / WordPress upload is out of scope for the Grok cutover.

## Out of scope (Phase 2+)

Approval/rejection resume processing, design regeneration after reject, production HTML/CSS/JS, WordPress/Elementor publishing.
