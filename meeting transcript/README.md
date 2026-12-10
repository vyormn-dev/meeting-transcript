# AI Website Production — Meeting Transcript MVP

n8n-orchestrated automation that, **after a Google Meet ends**, automatically:

1. Fetches the Meet transcript  
2. Identifies the client by email (Client ID)  
3. Creates **or reuses** one permanent Google Drive folder per client  
4. Saves the transcript under `01_Meeting_Transcripts`  
5. Registers client / meeting / file rows in Supabase  

This is Steps 1–5 of the AI-Powered Website Production Platform proposal.

## Architecture

```text
Google Meet ends
    → n8n (every 5 min)
    → Calendar + Meet API (conference record → transcript Doc)
    → Resolve client email (exclude agency domains)
    → Supabase client lookup
    → Create Drive tree once  OR  reuse drive_folder_id
    → Copy transcript into 01_Meeting_Transcripts
    → meetings.status = ready_for_brief
```

Manual fallback webhook uploads transcript text when Meet auto-retrieval is unavailable.

## Quick start

```bash
cp .env.example .env
# Fill SUPABASE_*, AGENCY_EMAIL_DOMAINS, N8N_ENCRYPTION_KEY

docker compose up -d
```

Then complete the full checklist: **[docs/SETUP.md](docs/SETUP.md)**  
(Google OAuth, Supabase schema, import workflows, test meeting).

## Repo layout

| Path | Purpose |
| --- | --- |
| `docker-compose.yml` | Local n8n |
| `.env.example` | Env template (secrets stay in `.env`) |
| `supabase/schema.sql` | `clients`, `meetings`, `files` |
| `n8n/workflows/meeting-transcript-intake.json` | Auto Meet → Drive |
| `n8n/workflows/manual-transcript-upload.json` | Manual webhook fallback |
| `n8n/shared/client-helpers.js` | Shared email/folder helpers (reference) |
| `docs/SETUP.md` | OAuth scopes, credentials, E2E test |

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
curl -X POST http://localhost:5678/webhook/manual-transcript-upload \
  -H 'Content-Type: application/json' \
  -d '{
    "clientEmail": "client@example.com",
    "title": "Discovery call",
    "transcript": "Full meeting transcript..."
  }'
```

## Security notes

- Put API keys only in `.env` — never in workflow JSON or git.
- Rotate any keys that were shared in chat before adding them for phase 2 (AI brief).
- Use the Supabase **service_role** key only inside n8n; RLS is enabled with no anon policies.

## Phase 1 — website design from transcript

Import and activate `n8n/workflows/AIWP-53-transcript-to-website-design.json`. AIWP 52 ends with an HTTP call that starts AIWP 53 after each saved transcript.

Details: `docs/phases/TRANSCRIPT_TO_WEBSITE_DESIGN.md`

Dashboard Yes/No review lives in the AIwebsite app (`/design-review`).

## Out of scope (Phase 2+)

Approval/rejection resume processing, design regeneration, production HTML/CSS/JS, WordPress/Elementor, and publishing.
