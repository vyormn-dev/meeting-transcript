#!/usr/bin/env python3
"""
Patch AIWP-53:
- Keep WordPress nodes/code intact, but disable the live WordPress upload path.
- After each design is saved, send that design to Figma (code.to.design / html.to.design)
  with a top-layer title = AI model name (Claude / ChatGPT / Gemini + model id).
- Approval path still builds downloadable HTML/CSS/JS files (no WordPress upload).
- Do not change generation, fan-out, dashboard, or Wait behaviour.
"""

from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WF_PATH = ROOT / "n8n" / "workflows" / "AIWP-53-transcript-to-website-design.json"
EXPORT_DIR = ROOT / "n8n" / "exports" / "figma-downloadables"
SECRETS_EXAMPLE = ROOT / "n8n" / "secrets" / "figma.local.json.example"


SEND_TO_FIGMA_CODE = r"""
const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
const providerLabel = ctx.providerLabel || providerLabels[provider] || provider;
const model = String(ctx.model || cfg[provider + 'Model'] || providerLabel).trim();
const figmaTitle = String(providerLabel + ' · ' + model).slice(0, 120);
const html = String(ctx.prototypeHtml || ctx.htmlContent || '').trim();
const apiKey = String(cfg.toDesignApiKey || cfg.figmaToDesignApiKey || '').trim();
const clipMode = String(cfg.figmaClipMode || 'true').toLowerCase() !== 'false';
const enabled = String(cfg.figmaExportEnabled || 'true').toLowerCase() !== 'false';

const baseFigma = {
  ok: false,
  status: 'skipped',
  title: figmaTitle,
  provider,
  providerLabel,
  model,
  clipMode,
  message: null,
};

if (!enabled) {
  return [{ json: { ...ctx, providerLabel, figmaExport: { ...baseFigma, status: 'disabled', message: 'figmaExportEnabled=false' } } }];
}
if (!html) {
  return [{ json: { ...ctx, providerLabel, figmaExport: { ...baseFigma, status: 'missing_html', message: 'No prototype HTML to send to Figma' } } }];
}
if (!apiKey) {
  // Do not fail the design pipeline — Figma is additive until secrets are configured.
  return [{ json: {
    ...ctx,
    providerLabel,
    figmaExport: {
      ...baseFigma,
      status: 'not_configured',
      message: 'Set toDesignApiKey (code.to.design / html.to.design) in Load Runtime Config to push designs into Figma.',
    },
  }}];
}

const wrappedHtml =
  '<!-- AIWP Figma title: ' + figmaTitle.replace(/-->/g, '') + ' -->\n' +
  '<div data-aiwp-figma-title="' + figmaTitle.replace(/"/g, '&quot;') + '" style="font-family:Inter,Arial,sans-serif">' +
  '<header style="padding:24px 32px;background:#111827;color:#f8fafc;border-bottom:4px solid #38bdf8">' +
  '<p style="margin:0;font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.75">AIWP design concept</p>' +
  '<h1 style="margin:8px 0 0;font-size:28px;line-height:1.2">' + figmaTitle.replace(/</g, '') + '</h1>' +
  '</header>' +
  '<div class="aiwp-figma-prototype">' + html + '</div>' +
  '</div>';

try {
  const response = await this.helpers.httpRequest({
    method: 'POST',
    url: 'https://api.to.design/html',
    headers: {
      'content-type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
      Accept: 'application/json, text/plain, */*',
    },
    body: {
      html: wrappedHtml,
      clip: clipMode,
      topLayerName: figmaTitle,
      width: 1440,
      height: 900,
      theme: 'light',
    },
    returnFullResponse: true,
    ignoreHttpStatusErrors: true,
  });
  const statusCode = response.statusCode || response.status || 0;
  const raw = response.body;
  let body = raw;
  if (typeof raw === 'string') {
    try { body = JSON.parse(raw); } catch { body = { clipboard: raw }; }
  }
  const ok = statusCode >= 200 && statusCode < 300;
  const figmaExport = {
    ...baseFigma,
    ok,
    status: ok ? (clipMode ? 'clipboard_ready' : 'plugin_payload_ready') : 'export_failed',
    statusCode,
    title: figmaTitle,
    topLayerName: figmaTitle,
    clipboard: typeof body === 'string' ? body : (body && (body.clipboard || body.data || null)),
    modelPayload: (!clipMode && body && typeof body === 'object') ? {
      hasModel: Boolean(body.model),
      hasImages: Boolean(body.images),
      keys: Object.keys(body || {}).slice(0, 12),
    } : null,
    message: ok
      ? (clipMode
        ? ('Figma clipboard payload ready for "' + figmaTitle + '". Paste into Figma (or use html.to.design plugin).')
        : ('Figma plugin payload ready for "' + figmaTitle + '". Apply via html.to.design / code.to.design plugin.'))
      : ('Figma export HTTP ' + statusCode + ': ' + JSON.stringify(body).slice(0, 400)),
  };
  return [{ json: { ...ctx, providerLabel, figmaExport } }];
} catch (e) {
  return [{ json: {
    ...ctx,
    providerLabel,
    figmaExport: {
      ...baseFigma,
      status: 'request_failed',
      message: e instanceof Error ? e.message : String(e),
    },
  }}];
}
""".strip()


SKIP_WORDPRESS_UPLOAD_PREFIX = r"""
/* =============================================================================
 * WORDPRESS UPLOAD DISABLED (kept for restore — do not delete this node/code)
 * ---------------------------------------------------------------------------
 * Active destination is Figma (see "Send Design to Figma").
 * To re-enable WordPress later: set wordpressUploadEnabled=true in
 * Load Runtime Config and reconnect Generate WordPress Package → this node.
 * ========================================================================== */
const __AIWP_WORDPRESS_UPLOAD_ENABLED = false; // COMMENTED OUT / DISABLED
if (!__AIWP_WORDPRESS_UPLOAD_ENABLED) {
  const ctx = items[0].json;
  return [{ json: {
    ...ctx,
    wordpressUpload: {
      ok: false,
      status: 'disabled_commented',
      message: 'WordPress upload commented out — designs are sent to Figma instead. Node code preserved.',
    },
    workflowStatus: ctx.workflowStatus || 'ApprovedProductionReady',
  }}];
}
/* --- original WordPress upload implementation below (inactive while disabled) --- */

""".lstrip("\n")


def find_node(wf: dict, name: str) -> dict:
    for n in wf["nodes"]:
        if n.get("name") == name:
            return n
    raise KeyError(name)


def set_assignment(node: dict, name: str, value: str, type_: str = "string") -> None:
    assigns = node["parameters"]["assignments"]["assignments"]
    for a in assigns:
        if a.get("name") == name:
            a["value"] = value
            a["type"] = type_
            return
    assigns.append(
        {
            "id": f"auto-{name}",
            "name": name,
            "value": value,
            "type": type_,
        }
    )


def ensure_config(node: dict, name: str, value: str) -> None:
    assigns = node["parameters"]["assignments"]["assignments"]
    for a in assigns:
        if a.get("name") == name:
            return
    next_id = f"a{len(assigns) + 1}"
    assigns.append({"id": next_id, "name": name, "value": value, "type": "string"})


def patch_generate_package(code: str) -> str:
    """Keep wordpressPackage, also expose downloadPackage; clarify WP is inactive."""
    if "downloadPackage:" in code:
        return code
    old = "wordpressPackage: {"
    # Insert downloadPackage mirror after wordpressPackage block by rewriting return payload lightly
    marker = "return [{ json: {\n  ...ctx,"
    if marker not in code:
        return code
    inject = """
const downloadPackage = {
  page_title: title,
  html: prototypeHtml,
  css,
  javascript,
  files: [
    { name: 'prototype.html', mime: 'text/html', content: prototypeHtml },
    { name: 'style.css', mime: 'text/css', content: css },
    { name: 'script.js', mime: 'text/javascript', content: javascript },
    { name: 'README.txt', mime: 'text/plain', content:
      'AIWP downloadable design package (WordPress upload disabled)\\n' +
      '===========================================================\\n' +
      'AI model: ' + String(ctx.providerLabel || ctx.designProvider || ctx.provider || '') + '\\n' +
      'Version: ' + String(ctx.designVersionLabel || '') + '\\n' +
      'Figma: designs are sent via Send Design to Figma with AI model titles.\\n'
    },
  ],
};
// wordpressPackage kept for compatibility / future restore (upload node is commented/disabled).
"""
    # Place inject just before return
    code = code.replace(marker, inject + "\nreturn [{ json: {\n  ...ctx,", 1)
    code = code.replace(
        "wordpressPackage: {",
        "downloadPackage,\n  // WORDPRESS PACKAGE KEPT (upload commented/disabled)\n  wordpressPackage: {",
        1,
    )
    return code


def patch_wp_callback(code: str) -> str:
    if "download_package:" in code:
        return code
    # Add download_package + figma fields in result without removing wordpress_* keys
    needle = "wordpress_package: pack,"
    if needle not in code:
        return code
    return code.replace(
        needle,
        "download_package: ctx.downloadPackage || {\n"
        "      page_title: pack.page_title,\n"
        "      html: pack.html,\n"
        "      css: pack.css,\n"
        "      javascript: pack.javascript,\n"
        "      files: pack.files || [],\n"
        "    },\n"
        "    // wordpress_package kept for restore — upload path is commented/disabled\n"
        "    wordpress_package: pack,",
        1,
    )


def patch_dashboard_callback(code: str) -> str:
    if "figma_export:" in code:
        return code
    needle = "workflow_status: 'awaiting_approval', approval_status: 'pending',"
    if needle not in code:
        return code
    return code.replace(
        needle,
        "workflow_status: 'awaiting_approval', approval_status: 'pending',\n"
        "    figma_export: ctx.figmaExport || null,\n"
        "    figma_title: (ctx.figmaExport && ctx.figmaExport.title) || (ctx.providerLabel ? (ctx.providerLabel + ' · ' + String(ctx.model || '')) : null),",
        1,
    )


def main() -> None:
    wf = json.loads(WF_PATH.read_text(encoding="utf-8"))
    original = deepcopy(wf)

    cfg = find_node(wf, "Load Runtime Config")
    ensure_config(cfg, "figmaExportEnabled", "true")
    ensure_config(cfg, "toDesignApiKey", "")  # code.to.design / html.to.design API key
    ensure_config(cfg, "figmaClipMode", "true")
    ensure_config(cfg, "figmaFileKey", "")
    ensure_config(cfg, "figmaAccessToken", "")
    ensure_config(cfg, "wordpressUploadEnabled", "false")  # documented flag; upload hard-disabled below

    # --- Send Design to Figma node (after Save Design To Drive) ---
    figma_node = {
        "parameters": {"jsCode": SEND_TO_FIGMA_CODE},
        "id": "w53-send-figma",
        "name": "Send Design to Figma",
        "type": "n8n-nodes-base.code",
        "typeVersion": 2,
        "position": [4040, 144],
        "notes": (
            "Pushes each of the three designs (Claude / ChatGPT / Gemini) to Figma via "
            "api.to.design with topLayerName = AI model title. Requires toDesignApiKey. "
            "Does not change generation or dashboard flow."
        ),
    }
    if not any(n.get("name") == "Send Design to Figma" for n in wf["nodes"]):
        # Insert after Save Design To Drive in nodes list for readability
        names = [n["name"] for n in wf["nodes"]]
        idx = names.index("Save Design To Drive") + 1
        wf["nodes"].insert(idx, figma_node)
    else:
        find_node(wf, "Send Design to Figma")["parameters"]["jsCode"] = SEND_TO_FIGMA_CODE

    # Rewire: Save Design To Drive → Send Design to Figma → Prepare Resume URL
    wf["connections"]["Save Design To Drive"] = {
        "main": [[{"node": "Send Design to Figma", "type": "main", "index": 0}]]
    }
    wf["connections"]["Send Design to Figma"] = {
        "main": [[{"node": "Prepare Resume URL", "type": "main", "index": 0}]]
    }

    # --- Comment / disable WordPress upload (keep node + full code) ---
    wp_upload = find_node(wf, "Upload Package to WordPress")
    code = wp_upload["parameters"]["jsCode"]
    if "__AIWP_WORDPRESS_UPLOAD_ENABLED" not in code:
        wp_upload["parameters"]["jsCode"] = SKIP_WORDPRESS_UPLOAD_PREFIX + code
    wp_upload["disabled"] = True
    wp_upload["notes"] = (
        "COMMENTED/DISABLED — WordPress upload preserved but inactive. "
        "Designs go to Figma instead. Re-enable by clearing disabled + setting "
        "__AIWP_WORDPRESS_UPLOAD_ENABLED=true and reconnecting the edge."
    )

    # Bypass: Generate WordPress Package → Build WP Package Callback (skip upload)
    wf["connections"]["Generate WordPress Package"] = {
        "main": [[{"node": "Build WP Package Callback", "type": "main", "index": 0}]]
    }
    # Keep Upload Package connection orphaned but present so restoring is one reconnect
    wf["connections"]["Upload Package to WordPress"] = {
        "main": [[{"node": "Build WP Package Callback", "type": "main", "index": 0}]]
    }

    # Package + callback patches
    pkg = find_node(wf, "Generate WordPress Package")
    pkg["parameters"]["jsCode"] = patch_generate_package(pkg["parameters"]["jsCode"])
    pkg["notes"] = (
        "Builds downloadable HTML/CSS/JS package. WordPress upload is commented/disabled; "
        "wordpressPackage object kept for restore. Figma export happens earlier per design."
    )

    cb = find_node(wf, "Build WP Package Callback")
    cb["parameters"]["jsCode"] = patch_wp_callback(cb["parameters"]["jsCode"])

    dash = find_node(wf, "Build Dashboard Callback")
    dash["parameters"]["jsCode"] = patch_dashboard_callback(dash["parameters"]["jsCode"])

    # Approved done messaging
    done = find_node(wf, "Design Approved Done")
    set_assignment(
        done,
        "workflowStatus",
        "={{ $json.callbackOk ? 'ApprovedDownloadablesReady' : 'CallbackFailed' }}",
    )
    set_assignment(
        done,
        "wordpressUploadOk",
        "={{ false }}",
        "boolean",
    )
    set_assignment(
        done,
        "wordpressPageUrl",
        "={{ '' }}",
    )
    set_assignment(
        done,
        "figmaNote",
        "={{ 'WordPress upload commented out. Per-design Figma export runs after Save Design To Drive.' }}",
    )

    # Sticky note update (non-destructive append)
    note = find_node(wf, "Setup Note")
    content = note["parameters"].get("content") or ""
    if "Figma" not in content:
        note["parameters"]["content"] = content.rstrip() + (
            "\\n\\n6. Figma: each of the 3 designs is sent after Save Design To Drive "
            "with AI model title (Claude / ChatGPT / Gemini). "
            "WordPress upload is commented/disabled (node kept). "
            "Needs toDesignApiKey (code.to.design / html.to.design)."
        )

    meta = wf.setdefault("meta", {})
    meta["description"] = (
        "Phase 1: transcript → 3 AI designs → Figma (model titles) + dashboard downloadables. "
        "WordPress upload commented/disabled but preserved."
    )

    if wf == original:
        print("No structural changes detected (already patched?)")
    WF_PATH.write_text(json.dumps(wf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Updated {WF_PATH}")

    # Export downloadable bundle (exclude WordPress scripts/secrets)
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    (EXPORT_DIR / "AIWP-53-transcript-to-website-design.json").write_text(
        WF_PATH.read_text(encoding="utf-8"), encoding="utf-8"
    )
    SECRETS_EXAMPLE.write_text(
        json.dumps(
            {
                "figmaExportEnabled": "true",
                "toDesignApiKey": "YOUR_CODE_TO_DESIGN_API_KEY",
                "figmaClipMode": "true",
                "figmaFileKey": "optional-figma-file-key",
                "figmaAccessToken": "optional-figma-pat",
                "note": "Paste toDesignApiKey into AIWP-53 Load Runtime Config. WordPress secrets are intentionally omitted from this export.",
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    (EXPORT_DIR / "figma.local.json.example").write_text(
        SECRETS_EXAMPLE.read_text(encoding="utf-8"), encoding="utf-8"
    )
    (EXPORT_DIR / "README.md").write_text(
        """# AIWP 53 → Figma downloadables (WordPress excluded)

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
""",
        encoding="utf-8",
    )
    print(f"Wrote export bundle → {EXPORT_DIR}")


if __name__ == "__main__":
    main()
