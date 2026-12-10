/**
 * Convert prototype HTML → native Elementor widgets (heading, button, image, text)
 * so clicking a button in Elementor edits THAT button, not a giant HTML blob.
 *
 * Complex leftovers still use an HTML widget as last resort.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

function loadJsdom() {
  const candidates = [
    "D:/Projects/AIwebsite/node_modules/jsdom",
    path.resolve(process.cwd(), "node_modules/jsdom"),
  ];
  for (const c of candidates) {
    try {
      const require = createRequire(pathToFileURL(path.join(c, "package.json")).href);
      return require("jsdom");
    } catch {
      try {
        const require = createRequire(pathToFileURL(c + "/../jsdom/package.json").href);
        // fallback
      } catch {
        /* continue */
      }
    }
  }
  // Direct createRequire from AIwebsite package
  try {
    const require = createRequire("D:/Projects/AIwebsite/package.json");
    return require("jsdom");
  } catch (e) {
    throw new Error(`jsdom required for native Elementor convert: ${e.message}`);
  }
}

const { JSDOM } = loadJsdom();

function eid(seed) {
  let h = 0;
  const s = `aiwp|${seed}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h.toString(16) + "0000000").slice(0, 7);
}

function textOf(el) {
  return String(el?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function isButtonLike(a) {
  const cls = String(a.getAttribute("class") || "");
  const role = String(a.getAttribute("role") || "");
  if (role === "button") return true;
  if (/\bbtn\b|\bbutton\b|cta|get-in-touch|browse|book-/i.test(cls)) return true;
  // Nav CTAs often look like buttons
  if (/\bcta\b/i.test(cls)) return true;
  return false;
}

function parseColor(el) {
  const style = String(el.getAttribute("style") || "");
  const m = style.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i);
  return m ? m[1].trim() : "";
}

function parseBg(el) {
  const style = String(el.getAttribute("style") || "");
  const m = style.match(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/i);
  return m ? m[1].trim() : "";
}

function headingWidget(seed, el) {
  const tag = el.tagName.toLowerCase();
  const level = /^h[1-6]$/.test(tag) ? Number(tag[1]) : 2;
  const settings = {
    title: textOf(el),
    header_size: `h${level}`,
    aiwp_platform_id: `heading_${seed}`,
  };
  const color = parseColor(el);
  if (color) settings.title_color = color;
  return {
    id: eid(`h_${seed}`),
    elType: "widget",
    widgetType: "heading",
    settings,
    elements: [],
  };
}

function textWidget(seed, htmlOrText, asHtml = true) {
  const editor = asHtml
    ? String(htmlOrText || "").trim()
    : `<p>${String(htmlOrText || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")}</p>`;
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

function imageWidget(seed, img) {
  const url = img.getAttribute("src") || "";
  if (!url) return null;
  return {
    id: eid(`i_${seed}`),
    elType: "widget",
    widgetType: "image",
    settings: {
      image: { url, id: "", alt: img.getAttribute("alt") || "" },
      image_size: "full",
      align: "center",
      aiwp_platform_id: `image_${seed}`,
    },
    elements: [],
  };
}

function buttonWidget(seed, a) {
  const label = textOf(a) || "Button";
  const url = a.getAttribute("href") || "#";
  const cls = String(a.getAttribute("class") || "");
  const settings = {
    text: label,
    link: { url, is_external: "", nofollow: "", custom_attributes: "" },
    align: "center",
    aiwp_platform_id: `button_${seed}`,
  };
  // Neon / primary CTA heuristic
  if (/primary|btn-primary|solid|fill/i.test(cls) || /Get in Touch|Browse|Book/i.test(label)) {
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
  const bg = parseBg(a);
  const color = parseColor(a);
  if (bg) settings.background_color = bg;
  if (color) settings.button_text_color = color;

  return {
    id: eid(`b_${seed}`),
    elType: "widget",
    widgetType: "button",
    settings,
    elements: [],
  };
}

function htmlWidget(seed, html) {
  const clean = String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .trim();
  if (!clean) return null;
  return {
    id: eid(`html_${seed}`),
    elType: "widget",
    widgetType: "html",
    settings: {
      html: clean,
      aiwp_platform_id: `html_${seed}`,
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

/**
 * Convert a DOM subtree into Elementor widgets.
 * Returns { widgets, usedNodes } — usedNodes are removed from leftover HTML.
 */
function convertElement(el, widgets, counter, used) {
  if (!el || el.nodeType !== 1) return;
  const tag = el.tagName.toLowerCase();
  if (tag === "script" || tag === "style" || tag === "noscript") {
    used.add(el);
    return;
  }

  // Skip hidden mobile-only chrome that isn't content
  const style = String(el.getAttribute("style") || "");
  if (/display\s*:\s*none/i.test(style) && !/page|section|hero/i.test(el.className || "")) {
    // still try convert children of multipage shells later
  }

  if (/^h[1-6]$/.test(tag)) {
    const t = textOf(el);
    if (t) {
      widgets.push(headingWidget(String(++counter.n), el));
      used.add(el);
    }
    return;
  }

  if (tag === "img") {
    const w = imageWidget(String(++counter.n), el);
    if (w) {
      widgets.push(w);
      used.add(el);
    }
    return;
  }

  if (tag === "a" && isButtonLike(el)) {
    widgets.push(buttonWidget(String(++counter.n), el));
    used.add(el);
    return;
  }

  if (tag === "p") {
    const html = el.innerHTML?.trim();
    if (html) {
      const w = textWidget(String(++counter.n), `<p>${html}</p>`, true);
      if (w) widgets.push(w);
      used.add(el);
    }
    return;
  }

  const cls = String(el.getAttribute("class") || "");

  // CTA groups → individual buttons
  if (/\b(hero-cta|cta-row|btn-row|actions)\b/i.test(cls)) {
    const anchors = [...el.querySelectorAll("a")];
    if (anchors.length) {
      for (const a of anchors) {
        widgets.push(buttonWidget(String(++counter.n), a));
      }
      used.add(el);
      return;
    }
  }

  if (/\b(hero-title|section-title|logo-text)\b/i.test(cls)) {
    const t = textOf(el);
    if (t) {
      // Fake an h2-like element for settings
      const fake = { tagName: "H2", textContent: t, getAttribute: () => "" };
      widgets.push(headingWidget(String(++counter.n), fake));
      used.add(el);
      return;
    }
  }

  if (/\b(hero-desc|section-desc|lead|subtitle)\b/i.test(cls)) {
    const html = el.innerHTML?.trim();
    if (html) {
      const w = textWidget(String(++counter.n), html, true);
      if (w) widgets.push(w);
      used.add(el);
      return;
    }
  }

  // Recurse into structural wrappers
  if (
    ["div", "section", "header", "footer", "main", "article", "nav", "ul", "li", "span"].includes(
      tag,
    )
  ) {
    // If this is a nav of plain links (not CTA buttons), convert as text/buttons mix
    if (tag === "nav" || /\bnav\b|\bmenu\b/i.test(cls)) {
      const anchors = [...el.querySelectorAll(":scope > a, :scope li > a")];
      if (anchors.length && anchors.length <= 12) {
        for (const a of anchors) {
          if (isButtonLike(a)) widgets.push(buttonWidget(String(++counter.n), a));
          else {
            // text link as button with transparent style for editability
            const w = buttonWidget(String(++counter.n), a);
            w.settings.background_color = "rgba(0,0,0,0)";
            w.settings.button_text_color = "#ffffff";
            delete w.settings.border_border;
            widgets.push(w);
          }
        }
        used.add(el);
        return;
      }
    }

    for (const child of [...el.children]) {
      convertElement(child, widgets, counter, used);
    }
  }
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

function splitTopSections(document) {
  const body = document.body;
  if (!body) return [];
  const landmarks = [
    ...body.querySelectorAll(
      ":scope > section, :scope > header, :scope > footer, :scope > nav, :scope > main",
    ),
  ];
  if (landmarks.length) return landmarks;

  const pages = [...body.querySelectorAll(":scope > .page, .page")];
  if (pages.length) return pages;

  const sections = [...body.querySelectorAll(":scope > .section, section")];
  if (sections.length) return sections;

  return [body];
}

function sectionLabel(el, index) {
  const h = el.querySelector("h1, h2, h3");
  if (h) {
    const t = textOf(h);
    if (t) return t.slice(0, 48);
  }
  const id = el.getAttribute("id");
  if (id) return id;
  return `Section ${index + 1}`;
}

/**
 * @param {string} html full prototype document
 * @param {string} title
 * @returns {{ elements: object[], sections: object[], mode: string, nativeWidgets: number, htmlFallbacks: number }}
 */
export function htmlToElementorNative(html, title = "Website Design") {
  const dom = new JSDOM(String(html || ""));
  const { document } = dom.window;

  // Force multipage shells visible
  for (const p of document.querySelectorAll(".page")) {
    p.classList.add("active");
  }

  const css = extractStyles(html);
  const elements = [];
  const meta = [];
  let nativeWidgets = 0;
  let htmlFallbacks = 0;
  const counter = { n: 0 };

  if (css.trim()) {
    // Keep prototype look, but force pages visible in editor/canvas
    const styleHtml = `<style id="aiwp-prototype-css">\n${css}\n</style>
<style id="aiwp-elementor-force-visible">.page{display:block!important}.page.active{display:block!important}</style>`;
    elements.push(
      container("style", [htmlWidget("style", styleHtml)], {
        _title: "Prototype CSS",
        aiwp_platform_id: "aiwp_style",
      }),
    );
    htmlFallbacks++;
    meta.push({ id: "aiwp_style", label: "Prototype CSS", kind: "style" });
  }

  const sections = splitTopSections(document);
  if (!sections.length) {
    const w = textWidget("empty", `<p>${title}</p>`);
    elements.push(container("empty", [w], { _title: title }));
    nativeWidgets++;
  }

  sections.forEach((sectionEl, index) => {
    const widgets = [];
    const used = new Set();
    convertElement(sectionEl, widgets, counter, used);

    // Count natives
    for (const w of widgets) {
      if (w.widgetType === "html") htmlFallbacks++;
      else nativeWidgets++;
    }

    // If almost nothing converted, fall back to sanitized section HTML
    if (widgets.length < 2) {
      const clone = sectionEl.cloneNode(true);
      for (const s of clone.querySelectorAll("script")) s.remove();
      const fb = htmlWidget(`sec_fb_${index}`, clone.outerHTML);
      if (fb) {
        widgets.length = 0;
        widgets.push(fb);
        htmlFallbacks++;
      }
    }

    const label = sectionLabel(sectionEl, index);
    elements.push(
      container(`sec_${index}_${label}`, widgets, {
        _title: label,
        aiwp_platform_id: sectionEl.id || `section_${index + 1}`,
      }),
    );
    meta.push({
      id: sectionEl.id || `section_${index + 1}`,
      label,
      kind: "section",
      widgets: widgets.map((w) => w.widgetType),
    });
  });

  return {
    elements,
    sections: meta,
    mode: "elementor-native-widgets",
    nativeWidgets,
    htmlFallbacks,
  };
}

export function buildNativeElementorPayload({
  title,
  html,
  status = "publish",
  slug,
  template,
  elementorVersion,
}) {
  const converted = htmlToElementorNative(html, title);
  const payload = {
    title,
    status,
    content: "",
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
