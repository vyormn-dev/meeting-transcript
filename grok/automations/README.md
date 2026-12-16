# AIWP Automations (event-driven)

**Do not** run a Cloud Agent on `*/5 * * * *` just to poll for meetings — every empty run still costs usage.

## Hybrid design flow (one Grok Automation)

| Design Review tab | Who generates | How |
| --- | --- | --- |
| **Grok Designs** | Cursor/Grok subscription models | 3× `--finalize` with `cursor-claude` / `cursor-gpt` / `cursor-gemini` |
| **Claude Design** | Personal Anthropic + OpenAI + Gemini keys | `node grok/aiwp-design.mjs --personal-api --job <job>` |

n8n is retired. Do not leave AIWP-53 active on `n8n.bestechvision.com`.

## Recommended architecture

1. **Local (cheap, always-on):** install once with `npm run aiwp:autostart:install` — Windows starts intake at login and re-checks every 5 minutes. Or run `npm run aiwp:server` manually.
2. **When a transcript is found:** intake queues `grok/jobs/pending/*.json` (includes `runPersonalApi` + provider list) and POSTs `CURSOR_AUTOMATION_WEBHOOK_URL` (Bearer `CURSOR_AUTOMATION_WEBHOOK_KEY`). Soft-waits (does not hard-fail) while Meet publishes the Doc.
3. **Cloud Agent (paid only then):** webhook automation [AIWP-53-webhook.md](AIWP-53-webhook.md) materializes the job, generates 3 Grok Designs, then runs Claude Design `--personal-api`.
4. **Review designs:** Design Review (`APP_BASE_URL`) + Drive `prototype.html`. Editable Figma layers need to.design credits (MCP/API). Auto PNG→Figma paste is disabled.

## Create the webhook automation

Use [AIWP-53-webhook.md](AIWP-53-webhook.md) in **Agents Window → Automations** (or cursor.com/automations):

- Trigger: **Webhook only** (no schedule)
- Paste instructions from that file
- After save: copy URL + `crsr_…` key into local `.env`
- **Disable** any old “AIWP Full Pipeline” cron (`*/5`)
- **Deactivate** legacy n8n AIWP-53

## Checklist

- [ ] Webhook automation created + Active (instructions from AIWP-53-webhook.md)
- [ ] `CURSOR_AUTOMATION_WEBHOOK_URL` + `CURSOR_AUTOMATION_WEBHOOK_KEY` in `.env`
- [ ] Cloud Agent secrets: Supabase, Google OAuth, `APP_BASE_URL`, `N8N_WEBHOOK_HMAC_SECRET`, optional Figma
- [ ] Cloud Agent secrets for Claude Design: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` (+ optional model envs)
- [ ] Grok Designs still use Cursor models only (`--finalize` + `cursor-*`); personal keys are for `--personal-api` only
- [ ] Old every-5-min Cloud cron **disabled**
- [ ] Legacy n8n AIWP-53 **deactivated**
- [ ] `npm run aiwp:autostart:install` once (keeps intake alive without opening chat)
- [ ] Or `AIWP_INTAKE_INTERVAL_MS=300000` + `npm run aiwp:server` running while you meet
- [ ] Dry: `npm run aiwp:intake:dry` then a real wake after one Meet

## Legacy / optional docs

| File | Notes |
| --- | --- |
| [AIWP-53-webhook.md](AIWP-53-webhook.md) | **Use this** — webhook design (hybrid) |
| [AIWP-full-pipeline.md](AIWP-full-pipeline.md) | Old cron full pipeline — prefer disable |
| [AIWP-52-intake.md](AIWP-52-intake.md) | Intake-only Cloud cron — prefer local server |
| [AIWP-53-cursor-models.md](AIWP-53-cursor-models.md) | Old design cron — prefer webhook |
| [AIWP-53-design.md](AIWP-53-design.md) | Deprecated draft |

Until Automations exist, run locally:

```bash
npm run aiwp:server
# or
npm run aiwp:intake
# then process pending jobs with the same finalize + --personal-api steps
```
