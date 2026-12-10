/**
 * jsdom-free HTML → native Elementor widgets for n8n Code nodes.
 * Produces heading / button / image / text-editor widgets inside containers.
 * Only uses an HTML widget for prototype CSS (not page content).
 */

function eid(seed) {
  let h = 0;
  const s = `aiwp|${seed}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h.toString(16) + "0000000").slice(0, 7);
}

function stripTags(html) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
  const m = String(html || "").match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  if (m) return String(m[1] || "").trim();
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<\/?(?:html|head|meta|link|title)[^>]*>/gi, "")
    .trim();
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
      id: slugify(b.html.match(/\bid=["']([^"']+)["']/i)?.[1] || `${b.tag}_${i + 1}`),
      label:
        stripTags(b.html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] || "").slice(0, 48) ||
        `${b.tag} ${i + 1}`,
      html: b.html,
    }));
  }

  const pages = matchClassDivs(body, "page");
  if (pages.length) {
    return pages.map((block, i) => ({
      id: slugify(block.match(/\bid=["']([^"']+)["']/i)?.[1] || `page_${i + 1}`),
      label:
        stripTags(block.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] || "").slice(0, 48) ||
        `Page ${i + 1}`,
      html: block,
    }));
  }

  return [
    {
      id: "section_1",
      label: "Full page",
      html: body,
    },
  ];
}

function headingWidget(seed, level, title) {
  return {
    id: eid(`h_${seed}`),
    elType: "widget",
    widgetType: "heading",
    settings: {
      title,
      header_size: `h${level}`,
      aiwp_platform_id: `heading_${seed}`,
    },
    elements: [],
  };
}

function textWidget(seed, html) {
  const editor = String(html || "").trim();
  if (!editor) return null;
  return {
    id: eid(`t_${seed}`),
    elType: "widget",
    widgetType: "text-editor",
    settings: {
      editor,
      aiwp_platform_id: `text_${seed}`,
    },
    elements: [],
  };
}

function imageWidget(seed, src, alt) {
  if (!src) return null;
  return {
    id: eid(`i_${seed}`),
    elType: "widget",
    widgetType: "image",
    settings: {
      image: { url: src, id: "", alt: alt || "" },
      image_size: "full",
      align: "center",
      aiwp_platform_id: `image_${seed}`,
    },
    elements: [],
  };
}

function buttonWidget(seed, text, href, cls) {
  const settings = {
    text: text || "Button",
    link: { url: href || "#", is_external: "", nofollow: "", custom_attributes: "" },
    align: "center",
    aiwp_platform_id: `button_${seed}`,
  };
  if (/primary|btn-primary|solid|fill|cta/i.test(cls) || /Get in Touch|Browse|Book|Contact|View/i.test(text)) {
    settings.background_color = "#39FF14";
    settings.button_text_color = "#0a0a0a";
  } else if (/outline|ghost|secondary|border/i.test(cls)) {
    settings.background_color = "rgba(0,0,0,0)";
    settings.button_text_color = "#39FF14";
    settings.border_border = "solid";
    settings.border_width = {
      unit: "px",
      top: "2",
      right: "2",
      bottom: "2",
      left: "2",
      isLinked: true,
    };
    settings.border_color = "#39FF14";
  }
  return {
    id: eid(`b_${seed}`),
    elType: "widget",
    widgetType: "button",
    settings,
    elements: [],
  };
}

function cssHtmlWidget(css) {
  return {
    id: eid("css"),
    elType: "widget",
    widgetType: "html",
    settings: {
      html:
        `<style id="aiwp-prototype-css">\n${css}\n</style>\n` +
        `<style id="aiwp-elementor-force-visible">` +
        /* Native mode stacks all .page sections for editing; never hide WP body.page */
        `body.page,body.page-template,html body.elementor-page{display:block!important;opacity:1!important;visibility:visible!important}` +
        `.page,.page.active,.page.is-active{display:block!important;opacity:1!important;visibility:visible!important;animation:none!important}` +
        `.hostinger-elementor-aos{opacity:1!important}` +
        `</style>`,
      aiwp_platform_id: "aiwp_style",
    },
    elements: [],
  };
}

function container(seed, children, settings = {}) {
  return {
    id: eid(`c_${seed}`),
    elType: "container",
    isInner: false,
    settings: {
      flex_direction: "column",
      content_width: "full",
      flex_gap: { size: 12, unit: "px", isLinked: true },
      ...settings,
    },
    elements: children.filter(Boolean),
  };
}

function isButtonLike(cls, text, href) {
  if (/\bbtn\b|\bbutton\b|cta|get-in-touch|browse|book-/i.test(cls)) return true;
  if (/Get in Touch|Browse|Book a|Contact|View Listings|Learn More|Enquire|Shop Now/i.test(text)) {
    return true;
  }
  // Short nav links become editable Button widgets too
  if ((/\bnav\b|\bmenu\b/i.test(cls) || /^#|^\//.test(String(href || ""))) && text && text.length <= 28) {
    return true;
  }
  return false;
}

/**
 * Convert one section's HTML into native widgets (order preserved approximately).
 */
export function sectionToNativeWidgets(sectionHtml, counter) {
  const widgets = [];
  const html = String(sectionHtml || "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  const markers = [];
  const pushMarker = (index, build) => markers.push({ index, build });

  for (const hm of html.matchAll(/<(h[1-6])(\b[^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const title = stripTags(hm[3]);
    if (!title) continue;
    const level = Number(hm[1].slice(1));
    pushMarker(hm.index, () => headingWidget(String(++counter.n), level, title));
  }
  for (const im of html.matchAll(/<img\b([^>]*?)\/?>/gi)) {
    const attrs = im[1] || "";
    const src = attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1] || "";
    const alt = attrs.match(/\balt=["']([^"']*)["']/i)?.[1] || "";
    if (!src) continue;
    pushMarker(im.index, () => imageWidget(String(++counter.n), src, alt));
  }
  for (const am of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = am[1] || "";
    const cls = attrs.match(/\bclass=["']([^"']*)["']/i)?.[1] || "";
    const href = attrs.match(/\bhref=["']([^"']*)["']/i)?.[1] || "#";
    const text = stripTags(am[2]);
    if (!text) continue;
    if (!isButtonLike(cls, text, href)) continue;
    pushMarker(am.index, () => buttonWidget(String(++counter.n), text, href, cls));
  }
  for (const pm of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const inner = String(pm[1] || "").trim();
    if (!inner || !stripTags(inner)) continue;
    if (
      /^\s*<a\b/i.test(inner) &&
      isButtonLike(
        inner.match(/\bclass=["']([^"']*)["']/i)?.[1] || "",
        stripTags(inner),
        "#",
      )
    ) {
      continue;
    }
    pushMarker(pm.index, () => textWidget(String(++counter.n), `<p>${inner}</p>`));
  }

  markers.sort((a, b) => a.index - b.index);
  for (const marker of markers) {
    const w = marker.build();
    if (w) widgets.push(w);
  }

  return widgets;
}

/**
 * @param {string} html
 * @param {string} title
 */
export function htmlToElementorNativeLite(html, title = "Website Design") {
  const css = extractStyles(html);
  let chunks = splitSections(html);
  const elements = [];
  const meta = [];
  const counter = { n: 0 };
  let nativeWidgets = 0;
  let htmlFallbacks = 0;

  if (css.trim()) {
    elements.push(
      container("style", [cssHtmlWidget(css)], {
        _title: "Prototype CSS",
        aiwp_platform_id: "aiwp_style",
      }),
    );
    htmlFallbacks += 1;
    meta.push({ id: "aiwp_style", label: "Prototype CSS", kind: "style" });
  }

  if (!chunks.length) {
    const body = extractBodyInner(html) || `<main><h1>${String(title).replace(/</g, "")}</h1></main>`;
    chunks = [{ id: "section_1", label: "Full page", html: body }];
  }

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const widgets = sectionToNativeWidgets(chunk.html, counter);
    for (const w of widgets) {
      if (w.widgetType === "html") htmlFallbacks += 1;
      else nativeWidgets += 1;
    }

    // If conversion found almost nothing, keep a single text widget with stripped content
    // rather than an HTML blob — still Elementor-editable.
    if (widgets.length < 1) {
      const fallbackText = stripTags(chunk.html).slice(0, 2000);
      const tw = textWidget(String(++counter.n), `<p>${fallbackText || chunk.label}</p>`);
      if (tw) {
        widgets.push(tw);
        nativeWidgets += 1;
      }
    }

    elements.push(
      container(`sec_${i}_${chunk.id}`, widgets, {
        _title: chunk.label,
        aiwp_platform_id: chunk.id || `section_${i + 1}`,
      }),
    );
    meta.push({
      id: chunk.id || `section_${i + 1}`,
      label: chunk.label,
      kind: "section",
      widgets: widgets.map((w) => w.widgetType),
    });
  }

  return {
    elements,
    sections: meta,
    mode: "elementor-native-widgets",
    nativeWidgets,
    htmlFallbacks,
  };
}

export function buildNativeLiteElementorPayload({
  title,
  html,
  status = "publish",
  slug,
  template,
  elementorVersion,
}) {
  const converted = htmlToElementorNativeLite(html, title);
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
  if (elementorVersion) payload.meta._elementor_version = elementorVersion;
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
    const ready = "_elementor_edit_mode" in meta && "_elementor_data" in meta;
    return { ok: ready, reason: ready ? "elementor_meta_ready" : "elementor_meta_missing" };
  } catch (e) {
    return { ok: false, reason: String(e?.message || e) };
  }
}
