/**
 * Layout-preserving HTML → native Elementor widgets.
 * - Buttons/headings/images/text are real Elementor widgets (not HTML code)
 * - Structure uses nested containers (row/column, backgrounds, gaps, cards)
 * - Only a tiny fonts HTML widget (non-content) is allowed
 */
import { createRequire } from "node:module";

function loadJsdom() {
  const require = createRequire("D:/Projects/AIwebsite/package.json");
  return require("jsdom");
}
const { JSDOM } = loadJsdom();

const C = {
  green: "#39FF14",
  gold: "#D4AF37",
  black: "#0A0A0A",
  surface: "#141414",
  line: "#262626",
  text: "#E5E5E5",
  muted: "#999999",
};

let seq = 0;
const usedIds = new Set();
/** Elementor element ids are 7 lowercase alphanumeric chars and must be unique per page. */
function eid(_seed = "x") {
  seq += 1;
  // Prefer high-entropy ids — short hashes collided and merged Header/Hero CSS.
  for (let attempt = 0; attempt < 50; attempt++) {
    const n = (Date.now() + seq * 9973 + attempt * 7919) >>> 0;
    const id = (n.toString(36) + Math.random().toString(36).slice(2) + "element").slice(0, 7);
    if (!usedIds.has(id)) {
      usedIds.add(id);
      return id;
    }
  }
  const fallback = `e${seq.toString(36)}00000`.slice(0, 7);
  usedIds.add(fallback);
  return fallback;
}

function textOf(el) {
  return String(el?.textContent || "")
    .replace(/\s+/g, " ")
    .trim();
}

function spacing(top, right, bottom, left, unit = "px") {
  return { unit, top: String(top), right: String(right), bottom: String(bottom), left: String(left), isLinked: false };
}

function gap(size) {
  // Elementor 3.16+ / 4.x flex gap shape (column + row).
  return {
    unit: "px",
    size,
    column: String(size),
    row: String(size),
    isLinked: true,
  };
}

/**
 * Elementor Flex Container group uses: direction, justify_content, align_items, gap, wrap
 * (NOT flex_direction / flex_justify_content — those are ignored and CSS defaults to row).
 */
/**
 * Elementor registers Group_Control_Flex_Container with name "flex", so stored
 * keys are flex_direction / flex_justify_content / flex_align_items / flex_gap / flex_wrap.
 * (Bare "direction" is ignored by CSS generation.)
 */
function normalizeContainerSettings(settings = {}) {
  const s = { ...settings };
  // Accept either Elementor keys or short Hostinger-style aliases.
  if (s.direction != null && s.flex_direction == null) s.flex_direction = s.direction;
  if (s.justify_content != null && s.flex_justify_content == null) {
    s.flex_justify_content = s.justify_content;
  }
  if (s.align_items != null && s.flex_align_items == null) s.flex_align_items = s.align_items;
  if (s.gap != null && s.flex_gap == null) s.flex_gap = s.gap;
  if (s.wrap != null && s.flex_wrap == null) s.flex_wrap = s.wrap;
  // Flex item group uses name "_flex" → _flex_size / _flex_grow / _flex_shrink.
  if (s.size != null && s._flex_size == null) s._flex_size = s.size;
  if (s.grow != null && s._flex_grow == null) s._flex_grow = s.grow;
  if (s.shrink != null && s._flex_shrink == null) s._flex_shrink = s.shrink;
  delete s.direction;
  delete s.justify_content;
  delete s.align_items;
  delete s.gap;
  delete s.wrap;
  delete s.size;
  delete s.grow;
  delete s.shrink;
  delete s.flex_align_self;
  return s;
}

function container(children, settings = {}) {
  const isInner = Boolean(settings.isInner);
  // Defaults first; caller settings override (aliases normalized to flex_*).
  const merged = {
    container_type: "flex",
    flex_direction: "column",
    content_width: "full",
    // Critical: stretch keeps children full-width. "center" shrink-wraps
    // widgets into a skinny left column in Elementor.
    flex_align_items: "stretch",
    flex_gap: gap(0),
    width: { size: 100, unit: "%" },
    ...normalizeContainerSettings(settings),
  };
  delete merged.isInner;
  // Mirror flex direction onto a class so layout still works if post CSS omits --flex-direction.
  const dir = merged.flex_direction || "column";
  const dirClass = dir.startsWith("row") ? "aiwp-row" : "aiwp-col";
  const existing = String(merged.css_classes || "").trim();
  merged.css_classes = [existing, dirClass, "aiwp-con"].filter(Boolean).join(" ");
  return {
    id: eid("c"),
    elType: "container",
    isInner,
    settings: merged,
    elements: (children || []).filter(Boolean),
  };
}

/** Full-bleed section — never use fixed boxed px widths (they stick left in editor). */
function sectionWrap(children, settings = {}) {
  return container(children, {
    content_width: "full",
    width: { size: 100, unit: "%" },
    flex_direction: "column",
    flex_align_items: "stretch",
    padding: spacing(64, 40, 64, 40),
    ...settings,
  });
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

function heading(title, level = 2, extra = {}) {
  return {
    id: eid("h"),
    elType: "widget",
    widgetType: "heading",
    settings: {
      title: String(title || ""),
      header_size: `h${Math.min(6, Math.max(1, level))}`,
      title_color: "#FFFFFF",
      typography_typography: "custom",
      typography_font_family: "Playfair Display",
      typography_font_weight: "600",
      ...extra,
    },
    elements: [],
  };
}

function text(html, extra = {}) {
  const editor = String(html || "").trim();
  if (!editor) return null;
  return {
    id: eid("t"),
    elType: "widget",
    widgetType: "text-editor",
    settings: {
      editor,
      text_color: C.text,
      typography_typography: "custom",
      typography_font_family: "Inter",
      ...extra,
    },
    elements: [],
  };
}

function image(url, alt = "", extra = {}) {
  if (!url) return null;
  return {
    id: eid("i"),
    elType: "widget",
    widgetType: "image",
    settings: {
      image: { url, id: "", alt },
      image_size: "full",
      align: "center",
      width: { unit: "%", size: 100 },
      ...extra,
    },
    elements: [],
  };
}

function button(label, url, variant = "solid") {
  const settings = {
    text: label || "Button",
    link: { url: url || "#", is_external: "", nofollow: "", custom_attributes: "" },
    align: "center",
    size: "md",
    typography_typography: "custom",
    typography_font_family: "Inter",
    typography_font_weight: "700",
    border_radius: spacing(8, 8, 8, 8),
    button_text_padding: spacing(12, 26, 12, 26),
  };
  if (variant === "ghost") {
    settings.background_color = "rgba(0,0,0,0)";
    settings.button_text_color = C.green;
    settings.border_border = "solid";
    settings.border_width = spacing(2, 2, 2, 2);
    settings.border_color = C.green;
  } else if (variant === "link") {
    settings.background_color = "rgba(0,0,0,0)";
    settings.button_text_color = "#DDDDDD";
    settings.button_text_padding = spacing(10, 16, 10, 16);
  } else if (variant === "gold") {
    settings.background_color = C.gold;
    settings.button_text_color = "#000000";
    settings.border_border = "solid";
    settings.border_width = spacing(2, 2, 2, 2);
    settings.border_color = C.gold;
  } else {
    settings.background_color = C.green;
    settings.button_text_color = "#000000";
    settings.border_border = "solid";
    settings.border_width = spacing(2, 2, 2, 2);
    settings.border_color = C.green;
  }
  return {
    id: eid("b"),
    elType: "widget",
    widgetType: "button",
    settings,
    elements: [],
  };
}

function fontsHtml() {
  return {
    id: eid("fonts"),
    elType: "widget",
    widgetType: "html",
    settings: {
      html: `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&display=swap" rel="stylesheet"><style>
body.elementor-page{background:${C.black}!important}
.elementor-10 .aiwp-col.e-con,.elementor-10 .aiwp-col.e-con>.e-con-inner{--flex-direction:column!important;flex-direction:column!important}
.elementor-10 .aiwp-row.e-con,.elementor-10 .aiwp-row.e-con>.e-con-inner{--flex-direction:row!important;flex-direction:row!important}
.elementor-10>.e-con.e-parent{width:100%!important}
.elementor-10>.e-con.e-parent>.e-con.e-child{width:100%!important;max-width:100%;--width:100%}
.elementor-10 .aiwp-card.e-con{max-width:100%}
</style>`,
      aiwp_platform_id: "fonts_only",
    },
    elements: [],
  };
}

function bgImageUrl(el) {
  const style = String(el.getAttribute("style") || "");
  const fromStyle = style.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i);
  if (fromStyle) return fromStyle[1];
  // From class="hero" known CSS in Prestige — parse linked stylesheet in document
  return null;
}

function extractBgFromCss(document, selectorHint) {
  const css = [...document.querySelectorAll("style")]
    .map((s) => s.textContent || "")
    .join("\n");
  // .hero{... background:url('...') ...}
  const re = new RegExp(
    `\\.${selectorHint}\\s*\\{[^}]*background(?:-image)?\\s*:\\s*[^;]*url\\(['"]?([^'")]+)['"]?\\)`,
    "i",
  );
  const m = css.match(re);
  return m?.[1] || null;
}

function mapHeader(header) {
  const logoText = textOf(header.querySelector(".logo-text")) || "Prestige Estates";
  const links = [...header.querySelectorAll(".nav-links a")];
  const navButtons = links.map((a) => {
    const cls = String(a.getAttribute("class") || "");
    const variant = /nav-cta/.test(cls) ? "solid" : "link";
    return button(textOf(a), a.getAttribute("href") || "#", variant);
  });

  return sectionWrap(
    [
      container(
        [
          heading(logoText.replace(/\s+/g, " "), 3, {
            title_color: "#FFFFFF",
            typography_font_size: { unit: "px", size: 22 },
          }),
          container(navButtons, {
            isInner: true,
            flex_direction: "row",
            flex_wrap: "wrap",
            flex_justify_content: "flex-end",
            flex_align_items: "center",
            flex_gap: gap(6),
            width: { size: 100, unit: "%" },
          }),
        ],
        {
          isInner: true,
          flex_direction: "row",
          flex_justify_content: "space-between",
          flex_align_items: "center",
          flex_wrap: "wrap",
          flex_gap: gap(16),
          width: { size: 100, unit: "%" },
        },
      ),
    ],
    {
      background_background: "classic",
      background_color: "rgba(10,10,10,0.95)",
      border_border: "solid",
      border_width: spacing(0, 0, 1, 0),
      border_color: "rgba(212,175,55,0.25)",
      padding: spacing(8, 20, 8, 20),
      _title: "Header",
    },
  );
}

function mapHero(hero, document) {
  const bg =
    bgImageUrl(hero) ||
    extractBgFromCss(document, "hero") ||
    "https://images.unsplash.com/photo-1613490493576-7fde63acd811?auto=format&fit=crop&w=1920&q=80";
  const label = textOf(hero.querySelector(".label"));
  const h1 = hero.querySelector("h1");
  const p = hero.querySelector("p");
  const btns = [...hero.querySelectorAll(".btns a, a.btn")];

  const kids = [];
  if (label) {
    kids.push(
      text(`<p style="letter-spacing:3px;text-transform:uppercase;font-size:12px;font-weight:600;color:${C.gold};margin:0">${label}</p>`, {
        align: "center",
      }),
    );
  }
  if (h1) {
    kids.push(
      heading(textOf(h1).replace(/\s+/g, " "), 1, {
        align: "center",
        title_color: "#FFFFFF",
        typography_font_size: { unit: "px", size: 52 },
      }),
    );
  }
  if (p) {
    kids.push(
      text(`<p style="text-align:center;color:#dddddd;font-size:18px;max-width:640px;margin:0 auto">${p.innerHTML}</p>`, {
        align: "center",
      }),
    );
  }
  if (btns.length) {
    kids.push(
      container(
        btns.map((a) => {
          const ghost = /\bghost\b/.test(a.getAttribute("class") || "");
          return button(textOf(a), a.getAttribute("href") || "#", ghost ? "ghost" : "solid");
        }),
        {
          isInner: true,
          flex_direction: "row",
          flex_justify_content: "center",
          flex_wrap: "wrap",
          flex_gap: gap(12),
          content_width: "full",
          padding: spacing(12, 0, 0, 0),
        },
      ),
    );
  }

  return container(kids, {
    flex_direction: "column",
    flex_justify_content: "center",
    flex_align_items: "stretch",
    content_width: "full",
    width: { size: 100, unit: "%" },
    min_height: { unit: "vh", size: 88 },
    padding: spacing(80, 40, 80, 40),
    background_background: "classic",
    background_image: {
      url: bg,
      id: "",
      alt: "",
      source: "url",
      size: "",
    },
    background_position: "center center",
    background_repeat: "no-repeat",
    background_size: "cover",
    background_overlay_background: "classic",
    background_overlay_color: "#000000",
    // 0–1 opacity; keep readable white text without crushing the photo.
    background_overlay_opacity: { unit: "px", size: 0.45 },
    _title: "Hero",
  });
}

function mapCard(article) {
  const img = article.querySelector("img");
  const badge = textOf(article.querySelector(".badge"));
  const title = textOf(article.querySelector("h3"));
  const loc = textOf(article.querySelector(".loc"));
  const specs = textOf(article.querySelector(".specs"));
  const price = textOf(article.querySelector(".price"));
  const btns = [...article.querySelectorAll(".btns a, a.btn")];

  const body = [];
  if (img) {
    body.push(image(img.getAttribute("src") || "", img.getAttribute("alt") || title));
  }
  if (badge) {
    body.push(
      text(
        `<p style="display:inline-block;background:${C.gold};color:#000;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;padding:5px 11px;border-radius:4px;margin:0">${badge}</p>`,
      ),
    );
  }
  if (title) body.push(heading(title, 3, { title_color: "#FFFFFF", typography_font_size: { unit: "px", size: 22 } }));
  if (loc) body.push(text(`<p style="color:${C.muted};font-size:13px;margin:0">${loc}</p>`));
  if (specs) body.push(text(`<p style="color:#bbbbbb;font-size:13px;margin:0;padding:8px 0;border-top:1px solid ${C.line};border-bottom:1px solid ${C.line}">${specs}</p>`));
  if (price) {
    body.push(
      heading(price, 4, {
        title_color: C.green,
        typography_font_family: "Playfair Display",
        typography_font_size: { unit: "px", size: 24 },
      }),
    );
  }
  if (btns.length) {
    body.push(
      container(
        btns.map((a) => {
          const ghost = /\bghost\b/.test(a.getAttribute("class") || "");
          return button(textOf(a), a.getAttribute("href") || "#", ghost ? "ghost" : "solid");
        }),
        {
          isInner: true,
          flex_direction: "row",
          flex_gap: gap(10),
          content_width: "full",
          padding: spacing(6, 0, 0, 0),
        },
      ),
    );
  }

  return container(body, {
    isInner: true,
    flex_direction: "column",
    content_width: "full",
    flex_gap: gap(10),
    background_background: "classic",
    background_color: C.surface,
    border_border: "solid",
    border_width: spacing(1, 1, 1, 1),
    border_color: C.line,
    border_radius: spacing(14, 14, 14, 14),
    padding: spacing(0, 0, 18, 0),
    content_width: "full",
    // Keep under ~32% so 3 cards + gap still fit one row.
    width: { size: 31, unit: "%" },
    _flex_size: "custom",
    _flex_grow: 1,
    _flex_shrink: 1,
    css_classes: "aiwp-card",
    _title: title || "Property card",
  });
}

function mapFeaturedGrid(section) {
  const label = textOf(section.querySelector(".sec-head .label"));
  const h2 = textOf(section.querySelector(".sec-head h2"));
  const desc = section.querySelector(".sec-head p");
  const cards = [...section.querySelectorAll("article.card")].map(mapCard);
  const more = section.querySelector(".center a.btn");

  const head = [];
  if (label) {
    head.push(
      text(
        `<p style="text-align:center;letter-spacing:3px;text-transform:uppercase;font-size:12px;font-weight:600;color:${C.gold};margin:0">${label}</p>`,
        { align: "center" },
      ),
    );
  }
  if (h2) {
    head.push(
      heading(h2, 2, {
        align: "center",
        typography_font_size: { unit: "px", size: 42 },
      }),
    );
  }
  // Gold rule as centered text/spacer — NOT a 70px-wide flex child (that collapses layout).
  head.push(
    text(
      `<p style="text-align:center;margin:8px 0 0"><span style="display:inline-block;width:70px;height:2px;background:${C.gold}"></span></p>`,
      { align: "center" },
    ),
  );
  if (desc) {
    head.push(
      text(`<p style="text-align:center;color:#aaaaaa;max-width:580px;margin:0 auto">${desc.innerHTML}</p>`, {
        align: "center",
      }),
    );
  }

  // Rows of 3 cards — more reliable in Elementor than one wrapping flex row.
  const cardRows = chunk(cards, 3).map((row) =>
    container(row, {
      isInner: true,
      flex_direction: "row",
      flex_wrap: "nowrap",
      flex_gap: gap(20),
      flex_justify_content: "space-between",
      flex_align_items: "stretch",
      content_width: "full",
      width: { size: 100, unit: "%" },
    }),
  );

  const kids = [
    container(head, {
      isInner: true,
      flex_direction: "column",
      flex_align_items: "stretch",
      flex_gap: gap(14),
      width: { size: 100, unit: "%" },
      padding: spacing(0, 0, 36, 0),
    }),
    ...cardRows,
  ];
  if (more) {
    kids.push(
      container([button(textOf(more), more.getAttribute("href") || "#", "ghost")], {
        isInner: true,
        flex_direction: "row",
        flex_justify_content: "center",
        width: { size: 100, unit: "%" },
        padding: spacing(36, 0, 0, 0),
      }),
    );
  }

  return sectionWrap(kids, {
    padding: spacing(72, 40, 72, 40),
    background_background: "classic",
    background_color: C.black,
    _title: h2 || "Featured",
  });
}

function mapFaq(section) {
  const label = textOf(section.querySelector(".sec-head .label"));
  const h2 = textOf(section.querySelector(".sec-head h2"));
  const desc = section.querySelector(".sec-head p");
  const items = [...section.querySelectorAll(".acc-item")];

  const kids = [];
  if (label) {
    kids.push(
      text(
        `<p style="text-align:center;letter-spacing:3px;text-transform:uppercase;font-size:12px;font-weight:600;color:#0A0A0A;margin:0">${label}</p>`,
        { align: "center" },
      ),
    );
  }
  if (h2) {
    kids.push(
      heading(h2, 2, {
        align: "center",
        title_color: "#0A0A0A",
        typography_font_size: { unit: "px", size: 42 },
      }),
    );
  }
  if (desc) {
    kids.push(
      text(`<p style="text-align:center;color:#2b2410;margin:0 auto;max-width:580px">${desc.innerHTML}</p>`, {
        align: "center",
        text_color: "#2b2410",
      }),
    );
  }

  for (const item of items) {
    const q = textOf(item.querySelector(".acc-q"));
    const a = item.querySelector(".acc-a p");
    if (q) {
      kids.push(
        heading(q, 4, {
          title_color: "#0A0A0A",
          typography_font_size: { unit: "px", size: 20 },
          typography_font_family: "Playfair Display",
        }),
      );
    }
    if (a) {
      kids.push(
        text(`<p style="color:#1d1808;margin:0 0 12px">${a.innerHTML}</p>`, {
          text_color: "#1d1808",
        }),
      );
    }
  }

  return sectionWrap(kids, {
    flex_gap: gap(10),
    padding: spacing(72, 20, 72, 20),
    background_background: "classic",
    background_color: C.gold,
    _title: "FAQ",
  });
}

function mapFooter(footer) {
  const headings = [...footer.querySelectorAll("h4")].map((h) => textOf(h));
  const brand = textOf(footer.querySelector(".logo-text")) || "Prestige Estates";
  const kids = [
    heading(brand, 3, { title_color: "#FFFFFF" }),
    text(
      `<p style="color:#999999">Premium property listings concept. Replace placeholder content with client data.</p>`,
      { text_color: "#999999" },
    ),
  ];
  for (const h of headings.slice(0, 4)) {
    kids.push(heading(h, 5, { title_color: C.gold, typography_font_family: "Inter", typography_font_size: { unit: "px", size: 13 } }));
  }
  const links = [...footer.querySelectorAll("ul a")].slice(0, 12);
  if (links.length) {
    kids.push(
      container(
        links.map((a) => button(textOf(a), a.getAttribute("href") || "#", "link")),
        {
          isInner: true,
          flex_direction: "row",
          flex_wrap: "wrap",
          flex_gap: gap(8),
          content_width: "full",
        },
      ),
    );
  }
  return sectionWrap(kids, {
    flex_gap: gap(12),
    padding: spacing(56, 20, 40, 20),
    background_background: "classic",
    background_color: "#0A0A0A",
    border_border: "solid",
    border_width: spacing(1, 0, 0, 0),
    border_color: C.line,
    _title: "Footer",
  });
}

/**
 * Convert Prestige-like prototype into layout-aware native Elementor tree.
 * Focuses on home experience (header + home page + faq + footer).
 */
export function htmlToElementorLayout(html) {
  seq = 0;
  usedIds.clear();
  const dom = new JSDOM(String(html || ""));
  const { document } = dom.window;
  const elements = [];
  let native = 0;
  let htmlWidgets = 0;

  elements.push(
    container([fontsHtml()], {
      content_width: "full",
      _title: "Fonts",
    }),
  );
  htmlWidgets += 1;

  const header = document.querySelector("header");
  if (header) {
    elements.push(mapHeader(header));
    native += 5;
  }

  const home = document.querySelector("#page-home") || document.querySelector(".page");
  if (home) {
    const hero = home.querySelector(".hero");
    if (hero) {
      elements.push(mapHero(hero, document));
      native += 6;
    }
    const featured = home.querySelector("#featured") || home.querySelector("section");
    if (featured && featured.querySelector("article.card")) {
      elements.push(mapFeaturedGrid(featured));
      native += 20;
    }
    const faq = home.querySelector("#faq, section.faq");
    if (faq) {
      elements.push(mapFaq(faq));
      native += 10;
    }
  }

  const footer = document.querySelector("footer");
  if (footer) {
    elements.push(mapFooter(footer));
    native += 4;
  }

  return {
    elements,
    mode: "elementor-native-layout",
    nativeWidgets: native,
    htmlFallbacks: htmlWidgets,
    sections: elements.map((e, i) => ({
      id: e.settings?.aiwp_platform_id || `sec_${i}`,
      label: e.settings?._title || `Section ${i + 1}`,
      kind: "section",
    })),
  };
}

export function buildLayoutElementorPayload({
  title,
  html,
  status = "publish",
  slug,
  template,
  elementorVersion,
}) {
  const converted = htmlToElementorLayout(html);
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
