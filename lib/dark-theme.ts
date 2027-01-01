/* ═══════════════════════════════════════════════════════════════
   الوضع الداكن — مولّد app/theme-dark.css.

   الصفحات تكتب ألوانها مباشرة (slate و bg-white و text-[#1C2D50] ...)، فبدل تعديل
   كل صفحة تُقلب الألوان من ملف واحد حين يحمل <html> الصنف dark:
   1. متغيرات Tailwind: سلّم slate مقلوب، ودرجات الألوان الفاتحة (50–300) تصير
      صبغات داكنة، والغامقة (600–950) تصير فاتحة لتُقرأ نصوصاً على الخلفية الداكنة.
   2. الأزرار المصمتة (bg-red-600 وأمثالها) والتدرجات تستعيد ألوانها الأصلية.
   3. الأصناف ذات اللون المكتوب ([#1C2D50]) و bg-white تُقابَل بقيمة داكنة من جدول.

   المولّد يمسح ملفات الصفحات فيجد كل صنف ومعه حالاته (hover: و focus: ...)،
   والاختبار يفشل إن ظهر صنف بلون مكتوب ليس في الجدول أو لم يُعد توليد الملف.
   التوليد: npx tsx scripts/build-dark-theme.ts

   الملف لا يقرأ من القرص — المدخلات تمرَّر له فيُختبر كما هو. */

/** سطح البطاقة الداكن — تُمزج معه الصبغات */
export const DARK_SURFACE = "#141F33";
/** خلفية الصفحة الداكنة */
export const DARK_CANVAS = "#0D1626";

/** سلّم slate في الداكن: الفاتح يصير داكناً والعكس */
const SLATE_DARK: Record<string, string> = {
  "50": "#18233A",
  "100": "#1D2A43",
  "200": "#283851",
  "300": "#3A4C6B",
  "400": "#8090AA",
  "500": "#98A6BD",
  "600": "#B3BFD1",
  "700": "#C8D1DF",
  "800": "#DDE3EC",
  "900": "#EEF2F7",
  "950": "#F7F9FC",
};

export const HUES = [
  "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan",
  "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
] as const;

/** نسبة لون الدرجة 500 في صبغة الخلفية الداكنة */
const TINT: Record<string, number> = { "50": 14, "100": 22, "200": 32, "300": 45 };
/** الدرجة الغامقة تأخذ قيمة درجة فاتحة لتُقرأ على الداكن */
const LIGHTEN: Record<string, string> = { "600": "400", "700": "300", "800": "200", "900": "100", "950": "50" };

/**
 * ألوان الهوية المكتوبة في الأصناف: الخاصية ← اللون ← قيمته في الداكن.
 * null = يبقى كما هو (مثل نص فضي على خلفية كحلية تبقى كحلية).
 */
export const BRAND_DARK: Record<string, Record<string, string | null>> = {
  text: {
    "1C2D50": "#C3D1EC", "111D35": "#E3E9F4", "162544": "#E3E9F4", "3A5490": "#93A9D8",
    "4A607C": "#8292AD", "D4DCE8": null, "B0BDC9": null,
  },
  bg: {
    "1C2D50": "#2F4C86", "111D35": "#3B5C9E", "152340": "#3B5C9E", "EEF1F7": "#1C2B48",
    "D4DCE8": "#2A3D60", "F4F6FA": DARK_CANVAS, "F7F9FC": "#172239",
  },
  border: { "1C2D50": "#7690C8", "D4DCE8": "#2D3F60", "EEF1F7": "#22324F", "B8C4D8": "#3A4D70" },
  ring: { "1C2D50": "#7690C8", "EEF1F7": "#1C2B48", "D4DCE8": "#2D3F60" },
  accent: { "1C2D50": "#7690C8" },
  // التدرجات كحلية تحمل نصاً أبيض — تبقى
  from: { "1C2D50": null, "162544": null },
  via: {},
  to: { "294476": null, "223963": null },
};

const PROPERTY: Record<string, string> = {
  text: "color",
  bg: "background-color",
  border: "border-color",
  ring: "--tw-ring-color",
  accent: "accent-color",
  from: "--tw-gradient-from",
  via: "--tw-gradient-via",
  to: "--tw-gradient-to",
};

const PSEUDO: Record<string, string> = {
  hover: ":hover", focus: ":focus", "focus-visible": ":focus-visible", "focus-within": ":focus-within",
  active: ":active", disabled: ":disabled", checked: ":checked",
};
const ELEMENT: Record<string, string> = { placeholder: "::placeholder", file: "::file-selector-button" };
const GROUP: Record<string, string> = { "group-hover": ".group:hover ", "group-focus": ".group:focus " };
const MEDIA: Record<string, string> = { sm: "40rem", md: "48rem", lg: "64rem", xl: "80rem", "2xl": "96rem" };

/** هروب اسم الصنف في المحدِّد: كل حرف غير حرف أو رقم أو - أو _ */
export function escapeClass(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
}

interface Rule { media: string | null; selector: string; decl: string }

/** يحوّل صنفاً بحالاته (hover:focus:...) إلى محدِّد داكن؛ حالة غير معروفة تُرمى خطأً */
function ruleFor(token: string, variants: string[], property: string, value: string, important: boolean): Rule {
  let group = "", pseudo = "", element = "", media: string | null = null;
  for (const v of variants) {
    if (PSEUDO[v]) pseudo += PSEUDO[v];
    else if (ELEMENT[v]) element = ELEMENT[v];
    else if (GROUP[v]) group = GROUP[v];
    else if (MEDIA[v]) media = `(min-width: ${MEDIA[v]})`;
    else throw new Error(`حالة غير معروفة «${v}» في الصنف ${token}`);
  }
  return {
    media,
    selector: `html.dark ${group}.${escapeClass(token)}${pseudo}${element}`,
    decl: `${property}: ${value}${important ? " !important" : ""};`,
  };
}

const withAlpha = (color: string, alpha: string | undefined) =>
  alpha ? `color-mix(in oklab, ${color} ${alpha}%, transparent)` : color;

/** قيم ألوان Tailwind الأصلية من node_modules/tailwindcss/theme.css */
export function parsePalette(themeCss: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of themeCss.matchAll(/--color-([a-z]+-\d+):\s*([^;]+);/g)) out.set(m[1], m[2].trim());
  return out;
}

export interface DarkThemeResult { css: string; unmapped: string[] }

/**
 * sources: نصوص ملفات الصفحات والمكوّنات؛ themeCss: ملف ألوان Tailwind.
 * unmapped: أصناف بلون مكتوب ليس لها قيمة داكنة في BRAND_DARK.
 */
export function buildDarkTheme(sources: readonly string[], themeCss: string): DarkThemeResult {
  const palette = parsePalette(themeCss);
  const color = (name: string) => {
    const value = palette.get(name);
    if (!value) throw new Error(`لون غير موجود في Tailwind: ${name}`);
    return value;
  };

  const rules = new Map<string, Rule>();
  const unmapped = new Set<string>();
  const add = (rule: Rule) => rules.set(`${rule.media ?? ""}|${rule.selector}`, rule);
  const text = sources.join("\n");
  const split = (prefix: string) => (prefix ? prefix.slice(0, -1).split(":") : []);

  // 1) ألوان مكتوبة: text-[#1C2D50] ، hover:bg-[#EEF1F7] ، border-[#1C2D50]/30
  for (const m of text.matchAll(/(?<![\w\-[])((?:[a-z0-9-]+:)*)(!?)([a-z]+(?:-[a-z]+)?)-\[#([0-9A-Fa-f]{6})\](?:\/(\d+))?(?![\w\-\]])/g)) {
    const [token, prefix, bang, rawProp, hexRaw, alpha] = m;
    const hex = hexRaw.toUpperCase();
    const variants = split(prefix);
    // placeholder:text-[..] و file:bg-[..] — الحالة عنصر والخاصية بعدها
    const prop = rawProp;
    const table = BRAND_DARK[prop];
    if (!table || !PROPERTY[prop]) { unmapped.add(token); continue; }
    if (!(hex in table)) { unmapped.add(token); continue; }
    const dark = table[hex];
    if (dark === null) continue;
    add(ruleFor(token, variants, PROPERTY[prop], withAlpha(dark, alpha), bang === "!"));
  }

  // 2) bg-white: سطح داكن؛ الأبيض الشفاف (≤30%) طبقة فوق الكحلي فيبقى
  for (const m of text.matchAll(/(?<![\w\-[])((?:[a-z0-9-]+:)*)(!?)bg-white(?:\/(\d+))?(?![\w\-\]])/g)) {
    const [token, prefix, bang, alpha] = m;
    if (alpha && Number(alpha) <= 30) continue;
    add(ruleFor(token, split(prefix), "background-color", withAlpha("var(--surface)", alpha), bang === "!"));
  }

  // 3) الأزرار المصمتة والتدرجات تستعيد اللون الأصلي، والنص الفاتح على المصمت كذلك
  const hueGroup = [...HUES, "slate"].join("|");
  for (const m of text.matchAll(new RegExp(`(?<![\\w\\-[])((?:[a-z0-9-]+:)*)(!?)(bg|text|from|via|to)-(${hueGroup})-(\\d{2,3})(?:/(\\d+))?(?![\\w\\-\\]])`, "g"))) {
    const [token, prefix, bang, prop, hue, shade, alpha] = m;
    const n = Number(shade);
    const restore = hue === "slate"
      ? prop === "bg" && n >= 700
      : prop === "text" ? n <= 300 : n >= 600;
    if (!restore) continue;
    add(ruleFor(token, split(prefix), PROPERTY[prop], withAlpha(color(`${hue}-${shade}`), alpha), bang === "!"));
  }

  // المتغيرات: slate مقلوب، والألوان: صبغات داكنة للفاتح وقيم فاتحة للغامق
  const vars: string[] = [];
  for (const [shade, value] of Object.entries(SLATE_DARK)) vars.push(`--color-slate-${shade}: ${value};`);
  for (const hue of HUES) {
    for (const [shade, pct] of Object.entries(TINT)) {
      vars.push(`--color-${hue}-${shade}: color-mix(in oklab, ${color(`${hue}-500`)} ${pct}%, ${DARK_SURFACE});`);
    }
    for (const [shade, from] of Object.entries(LIGHTEN)) vars.push(`--color-${hue}-${shade}: ${color(`${hue}-${from}`)};`);
  }

  const sorted = [...rules.values()].sort((a, b) =>
    (a.media ?? "").localeCompare(b.media ?? "") || a.selector.localeCompare(b.selector));
  const plain = sorted.filter((r) => !r.media).map((r) => `  ${r.selector} { ${r.decl} }`);
  const byMedia = new Map<string, string[]>();
  for (const r of sorted.filter((x) => x.media)) {
    const list = byMedia.get(r.media!) ?? [];
    list.push(`    ${r.selector} { ${r.decl} }`);
    byMedia.set(r.media!, list);
  }

  const css = [
    "/* مولَّد — لا تعدّله يدوياً. المصدر: lib/dark-theme.ts",
    "   التوليد: npx tsx scripts/build-dark-theme.ts",
    "   داخل @media screen: الطباعة تبقى فاتحة دائماً. */",
    "@media screen {",
    "  html.dark {",
    ...vars.map((v) => `    ${v}`),
    "  }",
    ...plain,
    ...[...byMedia].map(([media, list]) => `  @media ${media} {\n${list.join("\n")}\n  }`),
    "}",
    "",
  ].join("\n");

  return { css, unmapped: [...unmapped].sort() };
}
