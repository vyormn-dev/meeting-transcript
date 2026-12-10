# Import AIWP designs into Figma (editable layers)

Preferred path: **Grok + html.to.design MCP** (editable layers, no iframe).

See **[README-GROK-MCP.md](./README-GROK-MCP.md)** for setup and the prompt:

> **Push latest AIWP designs to Figma**

## Files (with AI model title banners)

- `Claude_claude-sonnet-5-5.html` — Claude · claude-sonnet-5-5
- `ChatGPT_gpt-4.1.html` — ChatGPT · gpt-4.1
- `Gemini_gemini-3.5-flash.html` — Gemini · gemini-3.5-flash

## Fallback (no MCP)

1. Open https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6
2. Install [HTML → Figma (free)](https://www.figma.com/community/plugin/1686826631993936364/html-figma-free)
3. Plugins → HTML → Figma (free) → drop each HTML file one by one

Do **not** paste raw HTML as a Code / iframe block if you need editable layers.

## Refresh exports from latest n8n runs

```powershell
node "d:\Projects\meeting transcript\n8n\scripts\export-latest-designs-for-figma.mjs"
```
