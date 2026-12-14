# Grok AIWP pipelines

Deterministic Node scripts that run Meet → Drive → design. **n8n is retired** (commented out in `.env` and docker-compose).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run aiwp:intake` | Meet → Drive → Supabase → design |
| `npm run aiwp:design -- --payload body.json` | Multi-provider HTML → Drive → Figma → Design Review |
| `npm run aiwp:manual -- --payload body.json` | Manual transcript upload |
| `npm run aiwp:verify` | Connectivity checks |
| `npm run aiwp:server` | **Always-on (cheap)** — intake every 5 min; wakes Cursor Automation webhook when a job is queued |

**Default:** `AIWP_AI_BACKEND=cursor` + `AIWP_DESIGN_MODE=cursor-agent`  
→ local intake queues `grok/jobs/pending/*.json` and POSTs `CURSOR_AUTOMATION_WEBHOOK_URL` so a Cloud Agent runs **only when a transcript exists**.  
Set `CURSOR_AUTOMATION_WEBHOOK_KEY` (`crsr_…`). Do **not** poll with a Cloud Agent cron every 5 minutes.

List jobs: `npm run aiwp:jobs`

Dry-run:

```bash
npm run aiwp:intake:dry
node grok/aiwp-design.mjs --dry-run --payload ./payload.json
```

## Secrets

1. `.env` — Supabase, agency domains, `APP_BASE_URL`, AI keys, `N8N_WEBHOOK_HMAC_SECRET` (AIwebsite HMAC name).
2. `n8n/secrets/google.local.json` — OAuth refresh token (path kept; not an n8n runtime).
3. Optional: `n8n/secrets/figma.local.json`.

## Always-on

```bash
npm run aiwp:server
```

Listens on `AIWP_SERVER_PORT` (default 8787). Health: `GET /health`.

## Legacy n8n

Workflow JSON under `n8n/workflows/` is reference only. Docker compose is fully commented out. Do not set `N8N_BASE_URL`.
