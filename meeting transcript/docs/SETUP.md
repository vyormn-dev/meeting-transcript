# Setup Checklist — Automatic Meet Transcript → Drive

Follow this once. After it works, every ended Google Meet with transcripts enabled will land in the correct client Drive folder automatically.

## 0. Security

1. Rotate any Anthropic/Claude API keys that were pasted into chat.
2. Copy `.env.example` → `.env` and fill values locally.
3. Never commit `.env`.

## 1. Supabase

1. Create a Supabase project.
2. Open **SQL Editor** and run [`supabase/schema.sql`](../supabase/schema.sql).
3. Copy:
   - Project URL → `SUPABASE_URL`
   - **service_role** key → `SUPABASE_SERVICE_ROLE_KEY` (server-side only; used by n8n)

## 2. Google Cloud OAuth

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project.
2. Enable APIs:
   - Google Calendar API
   - Google Drive API
   - Google Docs API
   - Google Meet REST API
3. Configure **OAuth consent screen** (Internal for Workspace is easiest).
4. Create **OAuth client ID** → Application type **Web application**.
5. Authorized redirect URI (local n8n):

   ```text
   http://localhost:5678/rest/oauth2-credential/callback
   ```

6. Required scopes (add in consent screen + n8n credentials):

   | Scope | Why |
   | --- | --- |
   | `https://www.googleapis.com/auth/calendar.readonly` | Find recently ended Meet events |
   | `https://www.googleapis.com/auth/meetings.space.readonly` | Read conference records + transcript metadata |
   | `https://www.googleapis.com/auth/drive` | Create client folders and copy transcript Docs |
   | `https://www.googleapis.com/auth/documents.readonly` | Read/export Docs when needed |

7. Sign in with the **agency Google account that hosts client Meets** (organizer). Transcripts are saved to the organizer’s Drive first; the workflow copies them into the permanent client folder tree.

## 3. Google Meet prerequisites

Automatic intake only works when:

- You use Google Workspace Meet with **Transcripts** available.
- Transcripts are **turned on** during the call (or auto-artifacts are enabled for the space).
- The connected OAuth user can access the conference record (usually the meeting owner/host).
- The calendar invite includes the **client’s email** as an attendee (used as Client ID).

If Meet API cannot find a transcript, use the manual webhook fallback.

## 4. Start n8n

```bash
cp .env.example .env
# edit .env — set N8N_ENCRYPTION_KEY, Supabase, AGENCY_EMAIL_DOMAINS, optional Drive root

docker compose up -d
```

Open http://localhost:5678 and log in with `N8N_BASIC_AUTH_USER` / `N8N_BASIC_AUTH_PASSWORD`.

Set `AGENCY_EMAIL_DOMAINS` to your agency domain(s), comma-separated, so staff emails are not treated as the client.

Optional: set `GOOGLE_DRIVE_ROOT_FOLDER_ID` to a parent folder that should contain all client folders.

## 5. Import workflows

In n8n: **Workflows → Import from File**

1. [`n8n/workflows/meeting-transcript-intake.json`](../n8n/workflows/meeting-transcript-intake.json)
2. [`n8n/workflows/manual-transcript-upload.json`](../n8n/workflows/manual-transcript-upload.json)

## 6. Wire credentials in n8n

Create three credentials (you can reuse the same OAuth client):

1. **Google Calendar OAuth2** → attach to `Get Recent Calendar Events`
2. **Google OAuth2 API** (generic) with Meet scope → attach to:
   - `Get Conference Records`
   - `Get Transcripts`
3. **Google Drive OAuth2** → attach to Drive create/copy nodes and Code nodes that call Drive via `googleDriveOAuth2Api`

After import, open each red/missing credential node and select your credential.

Confirm n8n can read env vars (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AGENCY_EMAIL_DOMAINS`). With Docker Compose in this repo they are injected into the container.

## 7. Activate

1. Activate **Meeting Transcript Intake (Auto)**.
2. Activate **Manual Transcript Upload (Fallback)** (optional but recommended).
3. Copy the manual webhook URL from the webhook node (e.g. `http://localhost:5678/webhook/manual-transcript-upload`).

## 8. End-to-end test (auto path)

1. Create a Calendar event with Google Meet.
2. Invite one external client email (not your agency domain).
3. Join the Meet, turn **Transcripts** on, speak for ~1–2 minutes, end the meeting.
4. Wait for transcript generation (often a few minutes).
5. Wait for the next n8n poll (every 5 minutes) or click **Execute workflow**.
6. Verify in Google Drive:

   ```text
   client@example.com/
     01_Meeting_Transcripts/
       Meeting_YYYY-MM-DD_HHMM
   ```

7. Verify in Supabase:
   - `clients` has one row with `drive_folder_id`
   - `meetings` status is `ready_for_brief` (or `needs_review` if multiple external attendees)
   - `files` points at the copied Drive file

8. Run a **second** meeting with the same client email — the same parent folder must be reused; a new file appears under `01_Meeting_Transcripts`.

## 9. Manual fallback test

```bash
curl -X POST http://localhost:5678/webhook/manual-transcript-upload \
  -H 'Content-Type: application/json' \
  -d '{
    "clientEmail": "client@example.com",
    "title": "Manual discovery notes",
    "transcript": "Client wants a new homepage with dark blue brand colors..."
  }'
```

Expect JSON `{ "ok": true, ... }` and a `.txt` file in `01_Meeting_Transcripts`.

## 10. Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| No candidate events | Event still in the future, no Meet link, or outside 3-hour lookback |
| No conferenceRecords | Call never happened, wrong host account, or insufficient Meet scope |
| Transcript not ready after retries | Transcripts disabled in the meeting; try again with Transcripts on |
| Wrong client folder | Agency domain missing from `AGENCY_EMAIL_DOMAINS`, or multiple external attendees |
| Duplicate parent folders | Client row missing `drive_folder_id` — check Supabase upsert / unique on `email_normalized` |
| OAuth consent errors | Missing APIs/scopes, or redirect URI mismatch |

## Next phase (not in this MVP)

Meetings marked `ready_for_brief` are ready for Claude/OpenAI brief extraction into `project_brief.json` (Step 2 in the platform design).
