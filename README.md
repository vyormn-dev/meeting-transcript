# AI Website Production — Meeting Transcript MVP

Automation that, **after a Google Meet ends**:

1. Fetches the Meet transcript  
2. Identifies the client by email (Client ID)  
3. Creates **or reuses** one permanent Google Drive folder per client  
4. Saves the transcript under `01_Meeting_Transcripts`  
5. Registers client / meeting / file rows in Supabase  
6. Triggers website design generation (Claude + ChatGPT + Gemini) → Design Review  

**Runtime:** Grok scripts + Cursor Automations (n8n Cloud is optional/legacy only).

## Architecture

```text
Google Meet ends
    → Grok cron (every 5 min) → grok/aiwp-intake.mjs
    → Calendar + Meet API (conference record → transcript Doc)
    → Resolve client email (exclude agency domains)
    → Supabase client lookup
    → Create Drive tree once  OR  reuse drive_folder_id
    → Copy transcript into 01_Meeting_Transcripts
    → meetings.status = ready_for_brief
    → POST AIWP_DESIGN_WEBHOOK_URL
    → grok/aiwp-design.mjs (fan-out or surgical revision)
    → Drive 08_Website_Generations + Figma + HMAC → Design Review
```

Manual fallback: `npm run aiwp:manual -- --payload body.json` when Meet auto-retrieval fails.

## Quick start (Grok)

```bash
cp .env.example .env
# Fill SUPABASE_*, AGENCY_EMAIL_DOMAINS, APP_BASE_URL, N8N_WEBHOOK_HMAC_SECRET, AI keys
cp n8n/secrets/google.local.json.example n8n/secrets/google.local.json
# Add OAuth refresh_token (see: node grok/scripts/google-oauth-refresh-token.mjs)

npm install
npm run aiwp:verify
npm run aiwp:intake:dry
```

**Always-on (replaces n8n Cloud):**

```bash
npm run aiwp:server
```

Polls Meet every 5 minutes and exposes design/manual webhooks on port `8787`. Optional: Cursor Automations from [`grok/automations/`](grok/automations/) (Agents Window).

Full checklist: **[docs/SETUP.md](docs/SETUP.md)** · Grok details: **[grok/README.md](grok/README.md)**

## Repo layout

| Path | Purpose |
| --- | --- |
| `grok/aiwp-intake.mjs` | AIWP 52 replacement |
| `grok/aiwp-design.mjs` | AIWP 53 replacement (Phase 1, no Wait) |
| `grok/aiwp-manual-upload.mjs` | Manual transcript fallback |
| `grok/automations/` | Cursor Automation drafts |
| `n8n/workflows/` | Legacy n8n JSON (reference / rollback) |
| `n8n/secrets/*.example` | Local secret templates (gitignored `*.local.json`) |
| `supabase/schema.sql` | `clients`, `meetings`, `files` |
| `docs/SETUP.md` | OAuth scopes, secrets, E2E test |
| `meeting transcript/docker-compose.yml` | Optional local n8n only |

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
