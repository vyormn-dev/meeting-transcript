# Create the two Grok Automations

The Automations editor handoff from chat requires the **Agents Window**. Use these drafts there:

1. [`AIWP-52-intake.md`](AIWP-52-intake.md) — cron every 5 minutes → `npm run aiwp:intake`
2. [`AIWP-53-design.md`](AIWP-53-design.md) — webhook → `node grok/aiwp-design.mjs --payload …`

## Checklist after creating them

- [ ] Design automation webhook URL copied
- [ ] `AIWP_DESIGN_WEBHOOK_URL` set in `.env` and Cloud Agent secrets
- [ ] `N8N_WEBHOOK_HMAC_SECRET` matches AIwebsite
- [ ] `n8n/secrets/google.local.json` present (refresh token)
- [ ] `npm run aiwp:verify` mostly green
- [ ] One dry intake + one design dry-run with a real payload
- [ ] Deactivate n8n Cloud workflows only after Design Review parity

Until the Automations exist, you can run the same pipelines locally:

```bash
npm run aiwp:intake
node grok/aiwp-design.mjs --payload ./payload.json
```
