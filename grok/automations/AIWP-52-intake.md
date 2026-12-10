# Grok Automation — AIWP 52 Meet Transcript Intake

| Field | Value |
| --- | --- |
| **Name** | AIWP 52 Meet Transcript Intake |
| **Description** | Every 5 minutes: poll ended Meets, save to Drive/Supabase, queue design job for Cursor models. |
| **Trigger** | Schedule / cron: `*/5 * * * *` |
| **Repo** | This meeting-transcript repo |

## Instructions

```text
Run the AIWP 52 intake. Do not invent API calls.

1. npm install if needed
2. Ensure .env and n8n/secrets/google.local.json exist (Google + Supabase + HMAC). AIWP_AI_BACKEND=cursor and AIWP_DESIGN_MODE=cursor-agent.
3. Run: npm run aiwp:intake
4. Expect designTrigger.mode = cursor-agent and a new file under grok/jobs/pending/
5. Do not call personal Claude/GPT/Gemini APIs. Design HTML is produced by the AIWP 53 Cursor-models automation.
6. Never print secrets.
```

## To finish in editor

- Cloud secrets: Supabase, Google OAuth refresh token, APP_BASE_URL, N8N_WEBHOOK_HMAC_SECRET
- No personal AI API keys required for design
