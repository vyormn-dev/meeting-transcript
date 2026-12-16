# Grok Automation — AIWP 53 (legacy draft)

> **Do not use this file.** It describes the old “run `aiwp-design.mjs --payload` fan-out” path.  
> Use **[AIWP-53-webhook.md](AIWP-53-webhook.md)** instead.

Current hybrid flow (one Grok Automation):

1. **Grok Designs tab** — 3 Cursor/Grok HTML variants (`--finalize` + `cursor-*` model labels)
2. **Claude Design tab** — personal Anthropic/OpenAI/Gemini via `node grok/aiwp-design.mjs --personal-api --job <jobfile>`

n8n AIWP-53 is retired. Do not point intake or Design Review at `n8n.bestechvision.com`.
