# Phase 1: Transcript → Website Design (AIWP 53)

**Status:** Implemented (Grok scripts + AIwebsite Design Review ingest; n8n JSON kept for rollback)  
**Dashboard:** Reuse `D:\Projects\AIwebsite` Design Review (`/design-review`)  
**Runtime:** [`grok/aiwp-design.mjs`](../../grok/aiwp-design.mjs) triggered by Cursor Automation webhook (or CLI)

## Flow

```text
grok/aiwp-intake.mjs (AIWP 52)
  → transcript saved under client 01_Meeting_Transcripts
  → HTTP POST AIWP_DESIGN_WEBHOOK_URL
grok/aiwp-design.mjs (AIWP 53)
  → Identify client (email + Drive folder IDs)
  → Export transcript text from Drive
  → Load brand/logos/testimonials/images/content file lists (same client only)
  → Fan-out Claude + ChatGPT + Gemini (or surgical follow-up if approved design exists)
  → Requirements analysis + HTML/CSS visual prototype (not production code)
  → qa-runner POST /render-html → PNG (or stub SVG)
  → Save 08_Website_Generations/Design_V00N/{website-design.png,design-specification.json,prototype.html}
  → Optional Figma / code.to.design export
  → HMAC callback → AIwebsite /api/webhooks/n8n/callback
       event_type: design.concept.from_client_drive_transcript
  → Design Review shows image + Yes / No (status awaiting_approval)
  → Phase 1 ends (no n8n Wait resume)
```

## Webhook payload (intake → design)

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
| `brandFolderId` / `logosFolderId` / `testimonialsFolderId` / `imagesFolderId` / `contentFolderId` | optional |

Do **not** create new client folders in AIWP 53.

## Activate (Grok)

1. On the **AIwebsite** Supabase project, run migration `supabase/migrations/20261201210000_design_concepts_transcript_drive.sql`.
2. Configure `.env`: `SUPABASE_*`, `APP_BASE_URL`, `N8N_WEBHOOK_HMAC_SECRET`, `AIWP_AI_BACKEND=cursor`, `AIWP_DESIGN_MODE=cursor-agent`, `ANTHROPIC_API_KEY` (Claude Design tab only), Google secrets, optional `RENDER_SERVICE_*`, `TO_DESIGN_API_KEY`. Do not set personal OpenAI/Gemini keys for Grok Designs.
3. Create the design Automation from [`grok/automations/AIWP-53-design.md`](../../grok/automations/AIWP-53-design.md); set `AIWP_DESIGN_WEBHOOK_URL`.
4. Create the intake Automation from [`grok/automations/AIWP-52-intake.md`](../../grok/automations/AIWP-52-intake.md) (or run `npm run aiwp:intake` manually).
5. CLI smoke test:

   ```bash
   node grok/aiwp-design.mjs --dry-run --payload ./sample-payload.json
   ```

Legacy n8n import of `n8n/workflows/AIWP-53-transcript-to-website-design.json` is rollback-only. Secrets must come from env — do not re-embed keys in workflow JSON.

## Dashboard behaviour (Phase 1)

- Callback creates/updates a `design_concepts` row with `source = client_drive_transcript` and `status = awaiting_approval`.
- Stores Drive IDs, design version label, preview data URLs; `n8n_resume_url` is **null** on the Grok path.
- Resolves/creates the dashboard client by **email**.
- Yes / No buttons update dashboard approval status only. **They do not resume a Wait execution** (Phase 2).

## Follow-up meetings (same client)

When intake sends a **new transcript** for a client who already has an **approved** design:

1. Design script loads that approved concept (`prototype_html` + prior requirements).
2. It runs a **surgical** revision for that provider only (does not fan out three models).
3. The model extracts **only the changes** from the new transcript and applies those to the approved HTML.
4. A new version label is saved (`Design_V0N_rev_…`) for Design Review.

Full redesign happens only if the follow-up meeting clearly asks to start over / redesign everything.

## Phase 1 non-goals

- Approval/rejection resume processing
- Design regeneration after rejection
- Production HTML/CSS/JS
- WordPress / Elementor / publishing
