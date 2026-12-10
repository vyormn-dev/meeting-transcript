# Push latest AIWP designs to Figma

Use this after Claude / ChatGPT / Gemini finishes generating.

## Checklist
1. Figma file open: https://www.figma.com/design/jtTvtQxLXhUGxuBSdnOiy6
2. **html.to.design** plugin → **MCP** tab → status **Ready**
3. Cursor has MCP server `html.to.design` → `https://mcp.to.design` (see `.cursor/mcp.json`)

## Refresh HTML (optional)
```powershell
node "d:\Projects\meeting transcript\n8n\scripts\export-latest-designs-for-figma.mjs"
```

## Prompt for Grok
```
Push latest AIWP designs to Figma
```

Grok should `import-html` these files as editable layers:

- `n8n/exports/figma-import/Claude_claude-sonnet-5-5.html` → Claude · claude-sonnet-5-5
- `n8n/exports/figma-import/ChatGPT_gpt-4.1.html` → ChatGPT · gpt-4.1
- `n8n/exports/figma-import/Gemini_gemini-3.5-flash.html` → Gemini · gemini-3.5-flash

Delete leftover `Code 1` iframe layers if present.
