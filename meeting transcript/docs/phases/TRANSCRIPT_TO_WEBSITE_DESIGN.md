# Phase 1: Transcript → Website Design (AIWP 53)

**Status:** Implemented (workflow + handoff)  
**Dashboard:** Reuse `D:\Projects\AIwebsite` Design Review (`/design-review`)

## Flow

```text
AIWP 52 Meet Transcript to Drive
  → transcript saved under client 01_Meeting_Transcripts
  → HTTP POST /webhook/aiwp/transcript-to-website-design
AIWP 53 - Transcript to Website Design
  → Identify client (email + Drive folder IDs)
  → Export transcript text (Google Doc → text/plain)
  → Load brand/logos/images/content file lists (same client only)
  → Claude requirements analysis (n8n → Anthropic)
  → Claude HTML/CSS visual prototype (not production code)
  → qa-runner POST /render-html → PNG (or stub SVG)
  → Save 08_Website_Generations/Design_V00N/{website-design.png,design-specification.json,prototype.html}
  → HMAC callback → AIwebsite /api/webhooks/n8n/callback
  → Design Review shows image + Yes / No
  → n8n Wait (webhook resume) — status Awaiting Approval
```

## Webhook payload (AIWP 52 → 53)

| Field | Required |
| --- | --- |
| `clientEmail` | yes |
| `clientFolderId` | yes |
| `transcriptFileId` | yes |
| `transcriptFileName` | yes |
| `meetingId` | if available |
| `projectId` | if available |
| `clientId` | if available |
| `generationsFolderId` | yes (existing `08_Website_Generations`) |
| `brandFolderId` / `logosFolderId` / `imagesFolderId` / `contentFolderId` | optional |

Do **not** create new client folders in AIWP 53.

## Import / activate

1. Run SQL: `supabase/schema_phase1_website_designs.sql` on the transcript Supabase project **or** AIwebsite migration `20261201210000_design_concepts_transcript_drive.sql` when using the main dashboard DB.
2. Import `n8n/workflows/AIWP-53-transcript-to-website-design.json`.
3. Attach Google Drive OAuth; paste HMAC secret into **Sign Callback Next.js**.
4. Set env/vars: `SUPABASE_*`, `APP_BASE_URL` / `NEXT_PUBLIC_APP_URL`, `ANTHROPIC_API_KEY`, `RENDER_SERVICE_URL`, `RENDER_SERVICE_SECRET`.
5. Re-import/update AIWP 52 so **Trigger AIWP 53 Design Workflow** runs after **Success Summary**.
6. Activate both workflows.

## Phase 1 non-goals

- Approval/rejection resume processing (Wait resume is prepared only)
- Design regeneration after rejection
- Production HTML/CSS/JS
- WordPress / Elementor / publishing
