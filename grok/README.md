# Grok AIWP pipelines (n8n replacement)

Deterministic Node scripts that replace AIWP 52 / 53 n8n workflows. Grok Build Automations are thin cron/webhook triggers that run these scripts.

## Scripts

| Command | Replaces |
| --- | --- |
| `npm run aiwp:intake` | AIWP 52 Meet → Drive → Supabase → design webhook |
| `npm run aiwp:design -- --payload body.json` | AIWP 53 design fan-out / surgical revision → Drive → Figma → dashboard callback |
| `npm run aiwp:manual -- --payload body.json` | Manual transcript upload webhook |
| `npm run aiwp:verify` | Pre-cutover connectivity checks |
| `npm run aiwp:server` | **Always-on n8n replacement** — intake every 5 min + design/manual webhooks |

Default: `AIWP_AI_BACKEND=cursor` + `AIWP_DESIGN_MODE=cursor-agent`  
→ intake queues `grok/jobs/pending/*.json`; Cursor Automation generates HTML with **Grok subscription models** (no personal Claude/GPT/Gemini API keys); finalize script saves Drive + Design Review.

Dry-run:

```bash
npm run aiwp:intake:dry
node grok/aiwp-design.mjs --dry-run --payload ./payload.json
```

## Secrets

1. Copy `.env.example` → `.env` (Supabase, agency domains, `APP_BASE_URL`, AI keys, `N8N_WEBHOOK_HMAC_SECRET`, `AIWP_DESIGN_WEBHOOK_URL`).
2. Copy [`n8n/secrets/google.local.json.example`](../n8n/secrets/google.local.json.example) → `n8n/secrets/google.local.json` with OAuth refresh token (or service account).
3. Optional: `n8n/secrets/figma.local.json` for code.to.design.

Never put secrets in workflow JSON or commit `*.local.json`.

## Automations

Drafts: [`automations/AIWP-52-intake.md`](automations/AIWP-52-intake.md), [`automations/AIWP-53-design.md`](automations/AIWP-53-design.md).

Create them in the Cursor Automations editor (Agents Window), then set `AIWP_DESIGN_WEBHOOK_URL` to the design automation webhook.

## Cutover

1. `npm run aiwp:verify`
2. Dual-run: intake → Grok design webhook while n8n 53 still available for rollback.
3. Confirm Drive `08_Website_Generations` + AIwebsite Design Review.
4. Deactivate `n8n.bestechvision.com` workflows; cancel n8n subscription.
