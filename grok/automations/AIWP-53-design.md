# Grok Automation — AIWP 53 Transcript to Website Design

Create this in **Cursor → Automations** (Agents Window). Phase 1 ends at dashboard HMAC callback (`awaiting_approval`) — no n8n Wait resume.

| Field | Value |
| --- | --- |
| **Name** | AIWP 53 Transcript to Website Design |
| **Description** | Webhook: fan-out Claude/ChatGPT/Gemini (or surgical revision), save Drive package, Figma export, HMAC callback to Design Review. |
| **Trigger** | Incoming HTTP webhook |
| **Tools** | Terminal / shell with repo checkout |
| **Repo** | This meeting-transcript repo |

## Instructions (paste into automation prompt)

```text
You are running the AIWP 53 design pipeline. Do not invent steps or skip providers.

1. Read the webhook JSON body (clientEmail, clientFolderId, transcriptFileId, folder IDs, optional designProvider).
2. Write the body to a temp file, e.g. /tmp/aiwp53-payload.json (or OS equivalent).
3. Ensure `npm install` has been run.
4. Run exactly:
   node grok/aiwp-design.mjs --payload /tmp/aiwp53-payload.json
5. The script fans out anthropic+openai+gemini when designProvider is absent, or runs one provider / surgical follow-up when appropriate.
6. Return the script JSON result. Never print API keys or HMAC secrets.
7. On failure, surface stderr and exit non-zero — do not hand-roll Anthropic/Drive calls.
```

## After save

1. Copy the automation webhook URL.
2. Set `AIWP_DESIGN_WEBHOOK_URL=<that URL>` in `.env` / Cloud Agent secrets.
3. Point AIWP intake (`npm run aiwp:intake`) at that URL (intake posts the design payload).
4. Keep n8n AIWP 53 disabled only after Design Review parity is confirmed.

## To finish in editor

- Configure webhook auth as required by the Automations UI.
- Ensure Cloud Agent has Anthropic/OpenAI/Gemini keys, Supabase, HMAC, Google, optional `TO_DESIGN_API_KEY`.
