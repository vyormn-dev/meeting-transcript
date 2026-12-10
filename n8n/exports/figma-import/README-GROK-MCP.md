# Grok → Figma auto-import (editable layers)

Push Claude / ChatGPT / Gemini designs into Figma as **editable layers** (not iframes) using Grok in Cursor + **html.to.design MCP**.

## One-time setup

1. Open your Figma file: https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6
2. Install / run the **html.to.design** plugin in Figma.
3. In the plugin, open the **MCP** tab.
4. Sign in with the **same Figma account** you use in Cursor.
5. Wait until status is green / **Ready**.
6. Click **Add to AI → Cursor** (or rely on this repo’s [`.cursor/mcp.json`](../../../.cursor/mcp.json) pointing at `https://mcp.to.design`).
7. Complete OAuth when Cursor prompts for html.to.design.
8. Keep the plugin **MCP tab open** while Grok imports.

Project MCP config (already added):

```json
{
  "mcpServers": {
    "html.to.design": {
      "url": "https://mcp.to.design"
    }
  }
}
```

## After each transcript (3 designs ready)

1. Refresh local HTML exports (optional if already current):

```powershell
node "d:\Projects\meeting transcript\n8n\scripts\export-latest-designs-for-figma.mjs"
```

2. In Cursor chat, say:

**Push latest AIWP designs to Figma**

Grok will call `import-html` three times for:

- `Claude_claude-sonnet-5-5.html` → `Claude · claude-sonnet-5-5`
- `ChatGPT_gpt-4.1.html` → `ChatGPT · gpt-4.1`
- `Gemini_gemini-3.5-flash.html` → `Gemini · gemini-3.5-flash`

## Limits

- Plugin MCP tab must stay open (Ready) or imports fail.
- Fully headless Figma (plugin closed) cannot receive editable layers.
- Delete any leftover `Code 1` / iframe `CODE_INSTANCE` layers manually once.

## Files in this folder

| File | Title banner |
| --- | --- |
| `Claude_claude-sonnet-5-5.html` | Claude · claude-sonnet-5-5 |
| `ChatGPT_gpt-4.1.html` | ChatGPT · gpt-4.1 |
| `Gemini_gemini-3.5-flash.html` | Gemini · gemini-3.5-flash |
