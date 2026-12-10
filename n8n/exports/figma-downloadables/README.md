# AIWP 53 → Figma downloadables (WordPress excluded)

## What changed
- Claude / ChatGPT / Gemini designs still generate and go to Design Review as before.
- After **Save Design To Drive**, each design runs **Send Design to Figma**.
- Figma top layer / title = `Claude · <model>`, `ChatGPT · <model>`, or `Gemini · <model>`.
- **Upload Package to WordPress** is commented/disabled (code kept, node kept).
- Approval still builds **downloadable** `prototype.html` / `style.css` / `script.js` (no WP upload).

## Configure
1. Create an API key at [code.to.design](https://code.to.design) / html.to.design.
2. In n8n **Load Runtime Config**, set `toDesignApiKey`.
3. Optional: `figmaClipMode=true` (clipboard paste into Figma) or `false` (plugin payload).
4. Re-import `AIWP-53-transcript-to-website-design.json`.

## Restore WordPress later
1. Open **Upload Package to WordPress**, set `disabled=false`.
2. In that node's code, set `__AIWP_WORDPRESS_UPLOAD_ENABLED = true`.
3. Reconnect **Generate WordPress Package → Upload Package to WordPress**.

## This folder
Downloadable files for the Figma path only — WordPress upload scripts/secrets are not included.
