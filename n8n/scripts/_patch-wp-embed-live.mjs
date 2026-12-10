/**
 * Patch live AIWP 53 Generate/Upload WordPress nodes to use data-URI embeds.
 */
import fs from "node:fs";

const BASE = "https://n8n.bestechvision.com";
const ID53 = "McrZ5MO59AboCcB2";
const key = fs
  .readFileSync("D:/Projects/AIwebsite/.env.local", "utf8")
  .split(/\r?\n/)
  .find((l) => l.startsWith("N8N_API_KEY="))
  ?.slice("N8N_API_KEY=".length)
  .trim();

const headers = {
  "content-type": "application/json",
  "X-N8N-API-KEY": key,
};

const helpers = `function ensureFullDocument(html, pageTitle) {
  const raw = String(html || '').trim();
  if (!raw) {
    return '<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
      String(pageTitle).replace(/</g, '') +
      '</title></head><body><main style="font-family:system-ui;padding:2rem"><h1>' +
      String(pageTitle).replace(/</g, '') +
      '</h1><p>Approved design package was empty.</p></main></body></html>';
  }
  if (/<html[\\s>]/i.test(raw)) return raw;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>' +
    String(pageTitle).replace(/</g, '') +
    '</title></head><body>' + raw + '</body></html>';
}
function utf8ToBase64(str) {
  const s = String(str || '');
  if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(++i);
      c = 0x10000 + ((c & 0x3ff) << 10) + (next & 0x3ff);
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[a >> 2] + alphabet[((a & 3) << 4) | (b >> 4)] + (i + 1 < bytes.length ? alphabet[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < bytes.length ? alphabet[c & 63] : '=');
  }
  return out;
}
function prepareForWordPress(html, pageTitle) {
  let out = ensureFullDocument(html, pageTitle);
  const fallback = '<style id="aiwp-preview-page-fallback">.page{display:none!important}.page.active,.page.is-active{display:block!important}html:not(.aiwp-routed) #home,html:not(.aiwp-routed) #page-home{display:block!important}</style>';
  if (!out.includes('aiwp-preview-page-fallback')) {
    if (/<\\/head>/i.test(out)) out = out.replace(/<\\/head>/i, fallback + '</head>');
    else out = fallback + out;
  }
  out = out.replace(/(<[^>]*\\bid=["'](?:home|page-home)["'][^>]*\\bclass=["'])([^"']*)(["'])/i, function(full, pre, cls, post) {
    if (/\\bactive\\b/i.test(cls)) return full;
    return pre + cls + ' active' + post;
  });
  return out;
}
function wrapFaithfulIframe(prototypeHtml, pageTitle) {
  let raw = String(prototypeHtml || '').trim();
  if (raw.includes('aiwp-design-frame') || /srcdoc\\s*=|data:text\\/html/i.test(raw)) {
    // Already wrapped — extract is not available here; caller should pass raw HTML.
    throw new Error('wrapFaithfulIframe expects raw prototype HTML');
  }
  const full = prepareForWordPress(raw, pageTitle);
  const safeTitle = String(pageTitle).replace(/"/g, '&quot;');
  const dataUrl = 'data:text/html;charset=utf-8;base64,' + utf8ToBase64(full);
  return [
    '<!-- wp:html -->',
    '<style id="aiwp-wp-chrome-reset">',
    '.wp-site-blocks > header.wp-block-template-part,',
    '.wp-site-blocks > footer.wp-block-template-part,',
    '.wp-block-template-part,',
    '.wp-block-post-title { display: none !important; }',
    'body { margin: 0 !important; background: #fff !important; }',
    '.wp-site-blocks, .entry-content.wp-block-post-content, .wp-block-post-content { max-width: none !important; width: 100% !important; margin: 0 !important; padding: 0 !important; }',
    '.has-global-padding { padding-left: 0 !important; padding-right: 0 !important; }',
    '.is-layout-constrained > :where(:not(.alignleft):not(.alignright):not(.alignfull)) { max-width: none !important; margin-left: 0 !important; margin-right: 0 !important; }',
    '#aiwp-design-frame { display:block; width:100%; min-height:100vh; border:0; background:#fff; }',
    '</style>',
    '<iframe id="aiwp-design-frame" title="' + safeTitle + '" src="' + dataUrl + '" loading="eager" referrerpolicy="no-referrer"></iframe>',
    '<script>(function(){var f=document.getElementById("aiwp-design-frame");if(!f)return;function fit(){try{var d=f.contentDocument||f.contentWindow.document;if(!d)return;var h=Math.max(d.body&&d.body.scrollHeight||0,d.documentElement&&d.documentElement.scrollHeight||0,window.innerHeight||800);f.style.height=h+"px";}catch(e){}}f.addEventListener("load",function(){fit();setTimeout(fit,250);setTimeout(fit,1000);});window.addEventListener("resize",fit);})();</script>',
    '<!-- /wp:html -->',
  ].join('\\n');
}
`;

const w = await (
  await fetch(`${BASE}/api/v1/workflows/${ID53}`, { headers })
).json();

const gen = w.nodes.find((n) => n.name === "Generate WordPress Package");
const upload = w.nodes.find((n) => n.name === "Upload Package to WordPress");
if (!gen || !upload) throw new Error("nodes missing");

function replaceHelpersBlock(code) {
  let next = String(code || "");
  // Only replace contiguous helper *functions*. Never wipe the
  // const prototypeHtml / css / javascript bindings between helpers.
  const helperNames = [
    "ensureFullDocument",
    "utf8ToBase64",
    "prepareForWordPress",
    "wrapFaithfulIframe",
    "escapeAttr",
  ];
  if (next.includes("function wrapFaithfulIframe")) {
    const start = next.search(/function ensureFullDocument/);
    if (start < 0) throw new Error("helper anchors missing");
    // Find last helper function end among known helpers (skip vars in between).
    let end = start;
    for (const name of helperNames) {
      const re = new RegExp(`function\\s+${name}\\s*\\(`);
      const m = re.exec(next);
      if (!m || m.index < start) continue;
      let i = next.indexOf("{", m.index);
      let depth = 0;
      for (; i < next.length; i++) {
        if (next[i] === "{") depth++;
        else if (next[i] === "}") {
          depth--;
          if (depth === 0) {
            end = Math.max(end, i + 1);
            break;
          }
        }
      }
    }
    // Preserve any top-level bindings that sit after helpers.
    const after = next.slice(end);
    const before = next.slice(0, start);
    let preserved = after;
    if (!/\bconst\s+prototypeHtml\s*=/.test(before + preserved)) {
      preserved =
        "\nconst prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);\n" +
        "const css = (typeof extractCss === 'function' ? extractCss(prototypeHtml) : '') || '/* styles embedded in approved HTML */';\n" +
        "const javascript = (typeof extractJs === 'function' ? extractJs(prototypeHtml) : '') || '/* scripts embedded in approved HTML */';\n" +
        preserved;
    }
    if (!preserved.includes("const customHtml = wrapFaithfulIframe")) {
      // Drop old array-built customHtml if present.
      preserved = preserved.replace(
        /const customHtml = \[[\s\S]*?\]\.join\('\\n'\);/,
        "const customHtml = wrapFaithfulIframe(prototypeHtml, title);",
      );
      if (!preserved.includes("const customHtml = wrapFaithfulIframe")) {
        preserved =
          "\nconst customHtml = wrapFaithfulIframe(prototypeHtml, title);\n" +
          preserved;
      }
    }
    return before + helpers + preserved;
  }
  const genAnchor = next.indexOf("function escapeAttr");
  const genCustom = next.indexOf("const customHtml = [");
  const genJoin = next.indexOf("].join('\\n');", genCustom);
  if (genAnchor >= 0 && genCustom > genAnchor && genJoin > genCustom) {
    const before = next.slice(0, genAnchor);
    const after = next.slice(genJoin + "].join('\\n');".length);
    const binding = /\bconst\s+prototypeHtml\s*=/.test(before)
      ? ""
      : "\nconst prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);\n";
    return (
      before +
      helpers +
      binding +
      "\nconst customHtml = wrapFaithfulIframe(prototypeHtml, title);\n" +
      after
    );
  }
  throw new Error("Unrecognized WordPress package helper format");
}

let genCode = replaceHelpersBlock(String(gen.parameters.jsCode || ""));
if (!/\bconst\s+prototypeHtml\s*=/.test(genCode)) {
  genCode = genCode.replace(
    "const customHtml = wrapFaithfulIframe(prototypeHtml, title);",
    "const prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);\nconst customHtml = wrapFaithfulIframe(prototypeHtml, title);",
  );
}
if (!genCode.includes("const customHtml = wrapFaithfulIframe")) {
  // Ensure customHtml assignment exists for generate node
  if (genCode.includes("const customHtml = [")) {
    const genCustom = genCode.indexOf("const customHtml = [");
    const genJoin = genCode.indexOf("].join('\\n');", genCustom);
    const binding = /\bconst\s+prototypeHtml\s*=/.test(genCode)
      ? ""
      : "const prototypeHtml = ensureFullDocument(ctx.prototypeHtml || ctx.approvedPrototypeHtml || '', title);\n";
    genCode =
      genCode.slice(0, genCustom) +
      binding +
      "const customHtml = wrapFaithfulIframe(prototypeHtml, title);\n" +
      genCode.slice(genJoin + "].join('\\n');".length);
  }
}
gen.parameters.jsCode = genCode;

let uploadCode = String(upload.parameters.jsCode || "");
uploadCode = replaceHelpersBlock(uploadCode);
const contentFn = `const packagedCustom = String(pack.custom_html || '').trim();
const prototype = String(
  ctx.prototypeHtml ||
  ctx.approvedPrototypeHtml ||
  pack.html ||
  ''
).trim();
const content = (() => {
  const rawCandidate = prototype && !/aiwp-design-frame|srcdoc\\s*=|data:text\\/html/i.test(prototype)
    ? prototype
    : (String(pack.html || '').trim() && !/aiwp-design-frame|srcdoc\\s*=|data:text\\/html/i.test(String(pack.html || ''))
        ? String(pack.html || '').trim()
        : '');
  if (rawCandidate) return wrapFaithfulIframe(rawCandidate, title);
  if (packagedCustom.includes('aiwp-design-frame') && packagedCustom.includes('data:text/html') && packagedCustom.includes('aiwp-preview-page-fallback')) {
    return packagedCustom;
  }
  if (packagedCustom && (/srcdoc\\s*=/.test(packagedCustom) || (packagedCustom.includes('data:text/html') && !packagedCustom.includes('aiwp-preview-page-fallback')))) {
    if (rawCandidate) return wrapFaithfulIframe(rawCandidate, title);
  }
  return packagedCustom;
})();
`;
if (uploadCode.includes("// Prefer packaged faithful custom_html")) {
  uploadCode = uploadCode.replace(
    /\/\/ Prefer packaged faithful custom_html[\s\S]*?const content = \(\(\) => \{[\s\S]*?\}\)\(\);\n/,
    `// Prefer packaged faithful custom_html (data-URI iframe + page fallback).\n${contentFn}`,
  );
}
upload.parameters.jsCode = uploadCode;

const put = await fetch(`${BASE}/api/v1/workflows/${ID53}`, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    name: w.name,
    nodes: w.nodes,
    connections: w.connections || {},
    settings: { executionOrder: "v1" },
  }),
});
const putBody = await put.json();
if (!put.ok) {
  console.log(JSON.stringify(putBody, null, 2));
  process.exit(1);
}
await fetch(`${BASE}/api/v1/workflows/${ID53}/activate`, {
  method: "POST",
  headers,
});

console.log(
  JSON.stringify(
    {
      ok: true,
      genHasDataUri: gen.parameters.jsCode.includes(
        "data:text/html;charset=utf-8;base64",
      ),
      genHasSrcdoc: /srcdoc="/.test(gen.parameters.jsCode),
      uploadHasDataUri: upload.parameters.jsCode.includes(
        "data:text/html;charset=utf-8;base64",
      ),
      uploadHasSrcdoc: /srcdoc="/.test(upload.parameters.jsCode),
    },
    null,
    2,
  ),
);
