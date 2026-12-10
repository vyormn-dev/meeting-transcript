# Create the two Grok Automations

The Automations editor handoff from chat requires the **Agents Window**. Prefer the **one-shot hands-off** automation:

1. [`AIWP-full-pipeline.md`](AIWP-full-pipeline.md) — cron every 5 minutes → intake + 3 Cursor/Grok designs + Figma + Design Review  
2. [`AIWP-52-intake.md`](AIWP-52-intake.md) — intake only (optional split)  
3. [`AIWP-53-cursor-models.md`](AIWP-53-cursor-models.md) — design jobs only (optional split)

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
