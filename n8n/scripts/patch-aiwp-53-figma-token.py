#!/usr/bin/env python3
"""Inject Figma PAT into AIWP-53 Load Runtime Config and refresh Send Design to Figma."""

from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOKEN = os.environ.get("FIGMA_ACCESS_TOKEN", "").strip()
if not TOKEN:
    raise SystemExit(
        "Set FIGMA_ACCESS_TOKEN in the environment before running this script."
    )

PATHS = [
    ROOT / "n8n" / "workflows" / "AIWP-53-transcript-to-website-design.json",
    ROOT / "meeting transcript" / "n8n" / "workflows" / "AIWP-53-transcript-to-website-design.json",
    ROOT / "n8n" / "exports" / "figma-downloadables" / "AIWP-53-transcript-to-website-design.json",
]

SEND_TO_FIGMA_CODE = r"""
const ctx = items[0].json;
const cfg = $('Load Runtime Config').first().json;
const provider = String(ctx.designProvider || ctx.provider || 'anthropic').toLowerCase();
const providerLabels = { anthropic: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
const providerLabel = ctx.providerLabel || providerLabels[provider] || provider;
const model = String(ctx.model || cfg[provider + 'Model'] || providerLabel).trim();
const figmaTitle = String(providerLabel + ' · ' + model).slice(0, 120);
const html = String(ctx.prototypeHtml || ctx.htmlContent || '').trim();
const toDesignKey = String(cfg.toDesignApiKey || cfg.figmaToDesignApiKey || '').trim();
const figmaToken = String(cfg.figmaAccessToken || '').trim();
const figmaFileKey = String(cfg.figmaFileKey || '').trim();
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
  fileKey: figmaFileKey || null,
  message: null,
};

if (!enabled) {
  return [{ json: { ...ctx, providerLabel, figmaExport: { ...baseFigma, status: 'disabled', message: 'figmaExportEnabled=false' } } }];
}
if (!html) {
  return [{ json: { ...ctx, providerLabel, figmaExport: { ...baseFigma, status: 'missing_html', message: 'No prototype HTML to send to Figma' } } }];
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

let toDesignResult = null;
if (toDesignKey) {
  try {
    const response = await this.helpers.httpRequest({
      method: 'POST',
      url: 'https://api.to.design/html',
      headers: {
        'content-type': 'application/json',
        Authorization: 'Bearer ' + toDesignKey,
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
    let body = response.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { body = { clipboard: body }; }
    }
    const ok = statusCode >= 200 && statusCode < 300;
    toDesignResult = {
      ok,
      status: ok ? (clipMode ? 'clipboard_ready' : 'plugin_payload_ready') : 'export_failed',
      statusCode,
      clipboard: typeof body === 'string' ? body : (body && (body.clipboard || body.data || null)),
      modelPayload: (!clipMode && body && typeof body === 'object') ? {
        hasModel: Boolean(body.model),
        hasImages: Boolean(body.images),
        keys: Object.keys(body || {}).slice(0, 12),
      } : null,
      message: ok
        ? ('code.to.design payload ready for "' + figmaTitle + '"')
        : ('code.to.design HTTP ' + statusCode + ': ' + JSON.stringify(body).slice(0, 300)),
    };
  } catch (e) {
    toDesignResult = {
      ok: false,
      status: 'request_failed',
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

let figmaApiResult = null;
if (figmaToken) {
  try {
    const me = await this.helpers.httpRequest({
      method: 'GET',
      url: 'https://api.figma.com/v1/me',
      headers: { 'X-Figma-Token': figmaToken, Accept: 'application/json' },
      json: true,
      returnFullResponse: true,
      ignoreHttpStatusErrors: true,
    });
    const meStatus = me.statusCode || me.status || 0;
    const meBody = me.body || {};
    if (meStatus < 200 || meStatus >= 300) {
      figmaApiResult = {
        ok: false,
        status: 'token_invalid',
        statusCode: meStatus,
        message: 'Figma PAT rejected HTTP ' + meStatus + ': ' + JSON.stringify(meBody).slice(0, 300),
      };
    } else if (!figmaFileKey) {
      figmaApiResult = {
        ok: true,
        status: 'token_ok_missing_file_key',
        handle: meBody.handle || meBody.email || null,
        message: 'Figma token valid for ' + (meBody.handle || meBody.email || 'user') + '. Set figmaFileKey (from figma.com/design/<FILE_KEY>/...) so each AI design can be annotated in that file.',
      };
    } else {
      const commentMsg =
        'AIWP design · ' + figmaTitle + '\n' +
        'Provider: ' + providerLabel + '\n' +
        'Model: ' + model + '\n' +
        'Version: ' + String(ctx.designVersionLabel || '') + '\n' +
        'Client: ' + String(ctx.clientEmail || '') + '\n' +
        'Preview length: ' + String((ctx.desktopPreviewDataUrl || '').length) + ' chars';
      const commentResp = await this.helpers.httpRequest({
        method: 'POST',
        url: 'https://api.figma.com/v1/files/' + encodeURIComponent(figmaFileKey) + '/comments',
        headers: {
          'X-Figma-Token': figmaToken,
          'content-type': 'application/json',
          Accept: 'application/json',
        },
        body: {
          message: commentMsg,
          client_meta: { x: 0, y: 0 },
        },
        json: true,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
      });
      const cStatus = commentResp.statusCode || commentResp.status || 0;
      const cBody = commentResp.body || {};
      const cok = cStatus >= 200 && cStatus < 300;
      figmaApiResult = {
        ok: cok,
        status: cok ? 'comment_posted' : 'comment_failed',
        statusCode: cStatus,
        commentId: cBody.id || (cBody.comment && cBody.comment.id) || null,
        fileUrl: 'https://www.figma.com/design/' + figmaFileKey,
        message: cok
          ? ('Posted Figma highlight for "' + figmaTitle + '" on file ' + figmaFileKey)
          : ('Figma comment HTTP ' + cStatus + ': ' + JSON.stringify(cBody).slice(0, 300)),
      };
    }
  } catch (e) {
    figmaApiResult = {
      ok: false,
      status: 'figma_api_failed',
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

const ok = Boolean((toDesignResult && toDesignResult.ok) || (figmaApiResult && figmaApiResult.ok && figmaApiResult.status === 'comment_posted'));
let status = 'not_configured';
let message = 'Set figmaAccessToken (+ figmaFileKey) and/or toDesignApiKey in Load Runtime Config.';
if (toDesignResult && toDesignResult.ok) {
  status = toDesignResult.status;
  message = toDesignResult.message;
} else if (figmaApiResult && figmaApiResult.status === 'comment_posted') {
  status = 'figma_comment_posted';
  message = figmaApiResult.message;
} else if (figmaApiResult && figmaApiResult.status === 'token_ok_missing_file_key') {
  status = 'token_ok_missing_file_key';
  message = figmaApiResult.message;
} else if (figmaApiResult && !figmaApiResult.ok) {
  status = figmaApiResult.status;
  message = figmaApiResult.message;
} else if (toDesignResult && !toDesignResult.ok) {
  status = toDesignResult.status;
  message = toDesignResult.message;
} else if (!figmaToken && !toDesignKey) {
  status = 'not_configured';
}

return [{ json: {
  ...ctx,
  providerLabel,
  figmaExport: {
    ...baseFigma,
    ok,
    status,
    message,
    toDesign: toDesignResult,
    figmaApi: figmaApiResult,
  },
}}];
""".strip()


def main() -> None:
    for path in PATHS:
        if not path.exists():
            print("skip missing", path)
            continue
        wf = json.loads(path.read_text(encoding="utf-8"))
        cfg = next(n for n in wf["nodes"] if n["name"] == "Load Runtime Config")
        for a in cfg["parameters"]["assignments"]["assignments"]:
            if a.get("name") == "figmaAccessToken":
                a["value"] = TOKEN
            if a.get("name") == "figmaExportEnabled":
                a["value"] = "true"
        fig = next((n for n in wf["nodes"] if n["name"] == "Send Design to Figma"), None)
        if fig:
            fig["parameters"]["jsCode"] = SEND_TO_FIGMA_CODE
            fig["notes"] = (
                "Uses Figma PAT (figmaAccessToken) to validate/post titled comments when figmaFileKey is set. "
                "Optional toDesignApiKey (code.to.design) places editable layers. "
                "Titles = Claude/ChatGPT/Gemini · model."
            )
        path.write_text(json.dumps(wf, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print("updated", path)

    # Validate token quickly
    try:
        import urllib.request

        req = urllib.request.Request(
            "https://api.figma.com/v1/me",
            headers={"X-Figma-Token": TOKEN},
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        print("token_ok", data.get("handle") or data.get("email") or data.get("id"))
    except Exception as e:
        print("token_check_failed", e)


if __name__ == "__main__":
    main()
