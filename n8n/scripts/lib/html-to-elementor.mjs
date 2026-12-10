/**
 * Convert approved prototype HTML into Elementor Free canvas data.
 * Uses classic section > column > HTML widget (most compatible with Elementor editor).
 * Containers are optional via { layout: 'container' }.
 */

function eid(seed) {
  let h = 0;
  const s = `aiwp|${seed}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h.toString(16) + "0000000").slice(0, 7);
}

function extractStyles(html) {
  const parts = [];
  const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let m;
  while ((m = re.exec(html))) {
    const css = String(m[1] || "").trim();
    if (css) parts.push(css);
  }
  return parts.join("\n\n");
}

function extractBodyInner(html) {
  const m = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  if (m) return String(m[1] || "").trim();
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:html|head|meta|link|title)[^>]*>/gi, "")
    .trim();
}

function sectionIdFromHtml(html, fallback) {
  const id = html.match(/\bid=["']([^"']+)["']/i)?.[1];
  if (id) return slugify(id) || fallback;
  const page = html.match(/\bdata-page=["']([^"']+)["']/i)?.[1];
  if (page) return slugify(page) || fallback;
  return slugify(fallback);
}

function sectionLabel(html, tag, n) {
  const hm = html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
  if (hm) {
    const text = String(hm[1] || "")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text.slice(0, 48);
  }
  return `${tag.charAt(0).toUpperCase()}${tag.slice(1)} ${n}`;
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function matchTopLevelBlocks(body, tagList) {
  const tags = tagList.join("|");
  const re = new RegExp(`<(${tags})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(body))) out.push({ tag: m[1].toLowerCase(), html: m[0] });
  return out;
}

function matchClassDivs(body, className) {
  const re = new RegExp(
    `<div\\b[^>]*class=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>[\\s\\S]*?<\\/div>`,
    "gi",
  );
  const out = [];
  let m;
  while ((m = re.exec(body))) out.push(m[0]);
  return out;
}

export function splitSections(html) {
  const body = extractBodyInner(html);
  if (!body) return [];

  const landmarks = matchTopLevelBlocks(body, [
    "section",
    "header",
    "footer",
    "nav",
    "main",
  ]);
  if (landmarks.length) {
    return landmarks.map((b, i) => ({
      id: sectionIdFromHtml(b.html, `${b.tag}_${i + 1}`),
      label: sectionLabel(b.html, b.tag, i + 1),
      html: b.html,
    }));
  }

  const pages = matchClassDivs(body, "page");
  if (pages.length) {
    return pages.map((block, i) => ({
      id: sectionIdFromHtml(block, `page_${i + 1}`),
      label: sectionLabel(block, "page", i + 1),
      html: block,
    }));
  }

  const sections = matchClassDivs(body, "section");
  if (sections.length) {
    return sections.map((block, i) => ({
      id: sectionIdFromHtml(block, `section_${i + 1}`),
      label: sectionLabel(block, "section", i + 1),
      html: block,
    }));
  }

  return [];
}

function htmlWidget(id, platformId, html) {
  return {
    id,
    elType: "widget",
    widgetType: "html",
    settings: {
      html,
      aiwp_platform_id: platformId,
    },
    elements: [],
  };
}

/** Classic Elementor structure — works even when Container experiment is off. */
function sectionColumnHtml(sectionSeed, platformId, html, label) {
  const sectionId = eid(`sec_${sectionSeed}`);
  const columnId = eid(`col_${sectionSeed}`);
  const widgetId = eid(`w_${sectionSeed}`);
  return {
    id: sectionId,
    elType: "section",
    isInner: false,
    settings: {
      layout: "full_width",
      gap: "no",
      aiwp_platform_id: platformId,
      _title: label || platformId,
    },
    elements: [
      {
        id: columnId,
        elType: "column",
        isInner: false,
        settings: {
          _column_size: 100,
          _inline_size: null,
        },
        elements: [htmlWidget(widgetId, `${platformId}_html`, html)],
      },
    ],
  };
}

function containerHtml(sectionSeed, platformId, html, label) {
  return {
    id: eid(`c_${sectionSeed}`),
    elType: "container",
    isInner: false,
    settings: {
      flex_direction: "column",
      content_width: "full",
      aiwp_platform_id: platformId,
      _title: label || platformId,
    },
    elements: [htmlWidget(eid(`cw_${sectionSeed}`), `${platformId}_html`, html)],
  };
}

const COMPAT_CSS = `
.aiwp-faithful-root,.aiwp-faithful-root *{box-sizing:border-box}
.elementor-widget-html{margin:0!important;padding:0!important}
.elementor-section.aiwp-faithful-section>.elementor-container{max-width:none!important}
.elementor-element.aiwp-faithful-section{margin:0!important}
/* WordPress body.page collides with prototype .page{display:none} and blanks the site */
body.page,body.page-template,html body.elementor-page{display:block!important;opacity:1!important;visibility:visible!important}
.aiwp-faithful-root .page{display:none!important}
.aiwp-faithful-root .page.active,.aiwp-faithful-root .page.is-active{display:block!important;opacity:1!important;visibility:visible!important;animation:none!important}
.hostinger-elementor-aos.aos-animate,.hostinger-elementor-aos{opacity:1!important}
`.trim();

/** Inject/refresh WordPress+Elementor compatibility CSS into faithful HTML widgets. */
export function ensureElementorCompatCss(html) {
  const raw = String(html || "");
  const block = `<style id="aiwp-elementor-compat">\n${COMPAT_CSS}\n</style>`;
  if (/<style\b[^>]*id=["']aiwp-elementor-compat["'][^>]*>[\s\S]*?<\/style>/i.test(raw)) {
    return raw.replace(
      /<style\b[^>]*id=["']aiwp-elementor-compat["'][^>]*>[\s\S]*?<\/style>/i,
      block,
    );
  }
  if (/<\/style>/i.test(raw)) {
    return raw.replace(/<\/style>/i, `</style>\n${block}`);
  }
  return `${block}\n${raw}`;
}

/** Ensure SPA-style .page prototypes still show when page JS is stripped by Elementor. */
function ensureVisiblePrototypePages(bodyHtml) {
  let body = String(bodyHtml || "");
  if (!/\bclass=["'][^"']*\bpage\b/i.test(body)) return body;
  if (/\bclass=["'][^"']*\bactive\b/i.test(body)) return body;
  return body.replace(
    /(class=["'][^"']*\bpage\b[^"']*)(["'])/i,
    "$1 active$2",
  );
}

function stripScripts(html) {
  return String(html || "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
}

/**
 * @param {string} html
 * @param {string} title
 * @param {{ layout?: 'section'|'container', faithful?: boolean }} [opts]
 * faithful (default true): one HTML widget with CSS + full body — matches design view.
 * faithful false: split into landmark sections (more editable, less pixel-faithful).
 */
export function htmlToElementor(html, title = "Website Design", opts = {}) {
  const layout = opts.layout === "container" ? "container" : "section";
  const faithful = opts.faithful !== false;
  const css = extractStyles(html);
  const elements = [];
  const meta = [];

  const pushChunk = (seed, platformId, label, inner, kind) => {
    elements.push(
      layout === "container"
        ? containerHtml(seed, platformId, inner, label)
        : sectionColumnHtml(seed, platformId, inner, label),
    );
    meta.push({
      id: platformId,
      label,
      kind,
      bytes: String(inner || "").length,
    });
  };

  let body = stripScripts(extractBodyInner(html));
  if (!body.trim()) {
    body = `<main><h1>${String(title).replace(/</g, "")}</h1><p>Approved design package was empty.</p></main>`;
  }
  body = ensureVisiblePrototypePages(body);

  if (faithful) {
    const styleBlock =
      (css.trim()
        ? `<style id="aiwp-prototype-css">\n${css}\n</style>\n`
        : "") + `<style id="aiwp-elementor-compat">\n${COMPAT_CSS}\n</style>\n`;
    const inner = `${styleBlock}<div class="aiwp-faithful-root">${body}</div>`;
    pushChunk("faithful", "aiwp_faithful", "Approved design", inner, "faithful");
    return {
      elements,
      sections: meta,
      mode: "elementor-faithful-html",
      layout,
      htmlFallbacks: 1,
      nativeWidgets: 0,
    };
  }

  let chunks = splitSections(html);
  if (css.trim()) {
    const styleHtml =
      `<style id="aiwp-prototype-css">\n${css}\n</style>\n` +
      `<style id="aiwp-elementor-compat">\n${COMPAT_CSS}\n</style>`;
    pushChunk("style", "aiwp_style", "Prototype CSS", styleHtml, "style");
  }

  if (!chunks.length) {
    chunks = [{ id: "section_1", label: "Full page", html: body }];
  }

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const sid = chunk.id || `section_${i + 1}`;
    const label = chunk.label || `Section ${i + 1}`;
    pushChunk(sid, sid, label, stripScripts(chunk.html), "section");
  }

  return {
    elements,
    sections: meta,
    mode: "elementor-section-html-widgets",
    layout,
    htmlFallbacks: meta.length,
    nativeWidgets: 0,
  };
}

/**
 * Rebuild Elementor elements from an existing _elementor_data tree's HTML widgets.
 * Useful when original prototype HTML is no longer in post_content.
 */
export function rebuildFromExistingElementorData(rawElements, opts = {}) {
  const layout = opts.layout === "container" ? "container" : "section";
  const elements = [];
  const sections = [];
  const list = Array.isArray(rawElements) ? rawElements : [];

  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.widgetType === "html" && node.settings?.html) {
      const platformId =
        node.settings.aiwp_platform_id || `html_${elements.length + 1}`;
      const label =
        String(platformId).replace(/_html$/, "") || `Section ${elements.length + 1}`;
      const seed = `${platformId}_${elements.length}`;
      const inner = ensureElementorCompatCss(String(node.settings.html));
      elements.push(
        layout === "container"
          ? containerHtml(seed, platformId, inner, label)
          : sectionColumnHtml(seed, platformId, inner, label),
      );
      sections.push({
        id: platformId,
        label,
        kind: "section",
        bytes: inner.length,
      });
      return;
    }
    if (Array.isArray(node.elements)) {
      for (const child of node.elements) visit(child);
    }
  };

  for (const root of list) visit(root);
  return {
    elements,
    sections,
    mode: "elementor-section-html-widgets",
    layout,
  };
}

export function buildElementorPagePayload({
  title,
  html,
  status = "publish",
  slug,
  template,
  layout = "section",
  faithful = true,
  elementorVersion,
}) {
  // Faithful HTML widget(s) — preserves approved CSS/layout (n8n Code node, no jsdom).
  const converted = htmlToElementor(html, title, { layout, faithful });
  const payload = {
    title,
    status,
    content: "",
    excerpt: "",
    meta: {
      _elementor_edit_mode: "builder",
      _elementor_template_type: "wp-page",
      _elementor_data: JSON.stringify(converted.elements),
      _elementor_page_settings: { hide_title: "yes" },
    },
  };
  if (elementorVersion) {
    payload.meta._elementor_version = elementorVersion;
  }
  if (slug) payload.slug = slug;
  if (template) payload.template = template;
  return { payload, converted };
}

/**
 * Probe whether Elementor meta is exposed on wp/v2/pages (context=edit).
 * Pass n8n `this.helpers.httpRequest.bind(this.helpers)` as httpRequest — Code nodes have no global fetch.
 */
export async function probeElementorRest(baseUrl, authHeader, httpRequest) {
  const base = String(baseUrl || "").replace(/\/$/, "");
  const url = `${base}/wp-json/wp/v2/pages?per_page=1&context=edit`;
  const headers = { Authorization: authHeader, Accept: "application/json" };
  try {
    let pages;
    if (typeof httpRequest === "function") {
      const response = await httpRequest({
        method: "GET",
        url,
        headers,
        json: true,
        returnFullResponse: true,
        ignoreHttpStatusErrors: true,
      });
      const status = response.statusCode || response.status || 0;
      if (status < 200 || status >= 300) {
        return { ok: false, reason: `pages HTTP ${status}` };
      }
      pages = response.body;
    } else {
      const res = await fetch(url, { headers });
      if (!res.ok) return { ok: false, reason: `pages HTTP ${res.status}` };
      pages = await res.json();
    }
    const sample = Array.isArray(pages) ? pages[0] : null;
    const meta = sample?.meta || {};
    const ready =
      "_elementor_edit_mode" in meta && "_elementor_data" in meta;
    return { ok: ready, reason: ready ? "elementor_meta_ready" : "elementor_meta_missing" };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}
