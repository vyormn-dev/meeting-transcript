# Setup Checklist — Grok AIWP (Meet Transcript → Drive → Design)

Follow this once. After it works, every ended Google Meet with transcripts enabled will land in the correct client Drive folder and trigger design generation.

## 0. Security

1. Rotate any Anthropic/OpenAI/Gemini/HMAC keys that were pasted into chat or embedded in old n8n workflow JSON.
2. Copy `.env.example` → `.env` and fill values locally.
3. Never commit `.env` or `n8n/secrets/*.local.json`.

## 1. Supabase

1. Create a Supabase project (intake DB).
2. Open **SQL Editor** and run [`supabase/schema.sql`](../supabase/schema.sql).
3. For Design Review, use the **AIwebsite** Supabase project + migration `20261201210000_design_concepts_transcript_drive.sql` (see phase doc). Design script HMAC callback targets AIwebsite; set `SUPABASE_*` in `.env` to the project your intake tables use, and ensure design dedupe/`design_concepts` access matches your deployment (often the AIwebsite project for AIWP 53).
4. Copy:
   - Project URL → `SUPABASE_URL`
   - **service_role** key → `SUPABASE_SERVICE_ROLE_KEY`

## 2. Google Cloud OAuth (scripts)

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project.
2. Enable APIs:
   - Google Calendar API
   - Google Drive API
   - Google Docs API
   - Google Meet REST API
3. Configure **OAuth consent screen** (Internal for Workspace is easiest).
4. Create **OAuth client ID** → Desktop or Web application.
5. Add redirect URI for the helper:

   ```text
   http://127.0.0.1:53682/oauth2callback
   ```

6. Required scopes:

   | Scope | Why |
   | --- | --- |
   | `https://www.googleapis.com/auth/calendar.readonly` | Find recently ended Meet events |
   | `https://www.googleapis.com/auth/meetings.space.readonly` | Read conference records + transcript metadata |
   | `https://www.googleapis.com/auth/drive` | Create client folders and copy transcript Docs |
   | `https://www.googleapis.com/auth/documents.readonly` | Export Docs as text |

7. Put `GOOGLE_OAUTH_CLIENT_ID` / `GOOGLE_OAUTH_CLIENT_SECRET` in `.env`, then:

   ```bash
   node grok/scripts/google-oauth-refresh-token.mjs
   ```

   Save the printed JSON as `n8n/secrets/google.local.json`.

8. Sign in with the **agency Google account that hosts client Meets**.

Alternative: service account JSON + domain-wide delegation (`GOOGLE_WORKSPACE_IMPERSONATE`).

## 3. Google Meet prerequisites

- Google Workspace Meet with **Transcripts** available.
- Transcripts **on** during the call (or auto-artifacts enabled).
- Calendar invite includes the **client’s email** as an attendee.

If Meet API cannot find a transcript, use the manual upload script.

## 4. Install Grok scripts

```bash
cp .env.example .env
# edit .env — Supabase, AGENCY_EMAIL_DOMAINS, APP_BASE_URL, N8N_WEBHOOK_HMAC_SECRET, AI keys
cp n8n/secrets/google.local.json.example n8n/secrets/google.local.json
# paste refresh_token

npm install
npm run aiwp:verify
```

Set `AGENCY_EMAIL_DOMAINS` so staff emails are not treated as the client.  
Optional: `GOOGLE_DRIVE_ROOT_FOLDER_ID` for a parent of all client folders.

## 5. Create Cursor Automations

1. Open **Agents Window → Automations**.
2. Create **AIWP 52 Meet Transcript Intake** from [`grok/automations/AIWP-52-intake.md`](../grok/automations/AIWP-52-intake.md) (cron `*/5 * * * *`).
3. Create **AIWP 53 Transcript to Website Design** from [`grok/automations/AIWP-53-design.md`](../grok/automations/AIWP-53-design.md) (webhook).
4. Copy the design webhook URL → `AIWP_DESIGN_WEBHOOK_URL` in `.env` / Cloud Agent secrets.

## 6. Activate / smoke test

```bash
npm run aiwp:intake:dry
# then a real run when ready:
npm run aiwp:intake -- --skip-design-trigger   # optional first
npm run aiwp:intake
```

## 7. End-to-end test (auto path)

1. Create a Calendar event with Google Meet.
2. Invite one external client email (not your agency domain).
3. Join the Meet, turn **Transcripts** on, speak for ~1–2 minutes, end the meeting.
4. Wait for transcript generation, then run intake (or wait for the 5-minute automation).
5. Verify Drive:

   ```text
   client@example.com/
     01_Meeting_Transcripts/
       Meeting_YYYY-MM-DD_HHMM
   ```

6. Verify Supabase `clients` / `meetings` / `files`.
7. Verify Design Review receives Claude/ChatGPT/Gemini concepts (or surgical revision on follow-up).

## 8. Manual fallback test

```bash
printf '%s' '{"clientEmail":"client@example.com","title":"Manual discovery notes","transcript":"Client wants a new homepage..."}' > /tmp/manual.json
npm run aiwp:manual -- --payload /tmp/manual.json
```

## 9. Cutover from n8n Cloud

1. `npm run aiwp:verify`
2. Point intake at Grok design webhook; keep `n8n.bestechvision.com` AIWP 53 available briefly for rollback.
3. Confirm Drive + Design Review parity.
4. Deactivate n8n workflows; cancel subscription.
5. Run `node grok/scripts/redact-aiwp53-secrets.mjs` if not already applied; rotate leaked secrets.

## 10. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Google auth error | Missing `google.local.json` / refresh token / scopes |
| No candidate events | Event still future, no Meet link, or outside lookback |
| No conferenceRecords | Wrong host account or Meet scope |
| Transcript not ready | Transcripts disabled in the meeting |
| Wrong client folder | `AGENCY_EMAIL_DOMAINS` or multiple external attendees |
| Design webhook skipped | `AIWP_DESIGN_WEBHOOK_URL` unset |
| HMAC callback fails | `N8N_WEBHOOK_HMAC_SECRET` / `APP_BASE_URL` mismatch with AIwebsite |

## Legacy n8n (optional)

Local Docker: `meeting transcript/docker-compose.yml`. Workflow JSON under `n8n/workflows/` is reference only once Grok is live.
