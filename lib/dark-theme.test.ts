import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildDarkTheme, escapeClass } from "./dark-theme";
import { darkThemeSources, tailwindThemeCss } from "./dark-theme-sources";
import { isLightOnly, themeInitScript, wantsDark, THEME_KEY } from "./theme";

const root = join(__dirname, "..");
const theme = tailwindThemeCss(root);

test("app/theme-dark.css محدَّث، وكل لون مكتوب في الصفحات له قيمة داكنة", () => {
  const { css, unmapped } = buildDarkTheme(darkThemeSources(root), theme);
  assert.deepEqual(unmapped, [], "أضف القيم إلى BRAND_DARK في lib/dark-theme.ts");
  const committed = readFileSync(join(root, "app/theme-dark.css"), "utf8").replace(/\r\n/g, "\n");
  assert.equal(committed, css, "أعد التوليد: npx tsx scripts/build-dark-theme.ts");
});

test("الأصناف وحالاتها تتحول إلى محددات داكنة صحيحة", () => {
  const src = `
    <div className="bg-white text-[#1C2D50] hover:bg-[#EEF1F7] group-hover:text-[#1C2D50]" />
    <input className="placeholder:text-[#4A607C] focus:ring-[#1C2D50] border-[#1C2D50]/30 bg-white/15 bg-white/95" />
    <button className="bg-red-600 hover:bg-red-700 text-red-700 bg-red-50 sm:bg-white" />`;
  const { css, unmapped } = buildDarkTheme([src], theme);
  assert.deepEqual(unmapped, []);
  assert.match(css, /html\.dark \.bg-white \{ background-color: var\(--surface\); \}/);
  assert.match(css, /html\.dark \.text-\\\[\\#1C2D50\\\] \{ color: #C3D1EC; \}/);
  assert.match(css, /html\.dark \.hover\\:bg-\\\[\\#EEF1F7\\\]:hover \{/);
  assert.match(css, /html\.dark \.group:hover \.group-hover\\:text-\\\[\\#1C2D50\\\] \{/);
  assert.match(css, /\.placeholder\\:text-\\\[\\#4A607C\\\]::placeholder \{ color: #8292AD; \}/);
  assert.match(css, /\.focus\\:ring-\\\[\\#1C2D50\\\]:focus \{ --tw-ring-color: #7690C8; \}/);
  assert.match(css, /\.border-\\\[\\#1C2D50\\\]\\\/30 \{ border-color: color-mix\(in oklab, #7690C8 30%, transparent\); \}/);
  assert.match(css, /\.bg-white\\\/95 \{/);
  assert.doesNotMatch(css, /\.bg-white\\\/15/, "الأبيض الشفاف فوق الكحلي يبقى");
  // الزر الأحمر المصمت يستعيد لونه، والنص الأحمر الغامق يصير فاتحاً عبر المتغير
  assert.match(css, /html\.dark \.bg-red-600 \{ background-color: oklch\(57\.7% 0\.245 27\.325\); \}/);
  assert.match(css, /\.hover\\:bg-red-700:hover \{/);
  assert.doesNotMatch(css, /html\.dark \.text-red-700 /);
  assert.match(css, /--color-red-700: oklch\(80\.8% 0\.114 19\.571\);/);
  assert.match(css, /@media \(min-width: 40rem\) \{\n    html\.dark \.sm\\:bg-white \{/);
  // الطباعة فاتحة دائماً
  assert.ok(css.includes("@media screen {"));
});

test("لون مكتوب بلا قيمة داكنة، أو حالة غير معروفة، لا يمر بصمت", () => {
  assert.deepEqual(buildDarkTheme([`<p className="text-[#123456]" />`], theme).unmapped, ["text-[#123456]"]);
  assert.throws(() => buildDarkTheme([`<p className="peer-checked:text-[#1C2D50]" />`], theme), /peer-checked/);
});

test("هروب اسم الصنف", () => {
  assert.equal(escapeClass("hover:bg-[#EEF1F7]/30"), "hover\\:bg-\\[\\#EEF1F7\\]\\/30");
});

test("الداكن للمختار وحده، وصفحات العميل والدخول فاتحة دائماً", () => {
  assert.equal(wantsDark("dark", "/admin/concerts"), true);
  assert.equal(wantsDark(null, "/admin/concerts"), false, "الافتراضي فاتح");
  assert.equal(wantsDark("dark", "/contract/abc"), false);
  assert.equal(wantsDark("dark", "/login"), false);
  assert.equal(isLightOnly("/contracts"), false, "صفحة التعاقدات في لوحة التحكم ليست عقد العميل");
  assert.equal(isLightOnly("/admin/contracts/1"), false);
});

test("سكربت ما قبل الرسم يطابق wantsDark", () => {
  for (const [saved, path] of [["dark", "/admin"], [null, "/admin"], ["dark", "/contract/x"], ["dark", "/login"], ["light", "/kitchen"]] as const) {
    const classes = new Set<string>();
    const store = new Map<string, string>(saved ? [[THEME_KEY, saved]] : []);
    new Function("location", "localStorage", "document", themeInitScript)(
      { pathname: path },
      { getItem: (k: string) => store.get(k) ?? null },
      { documentElement: { classList: { add: (c: string) => classes.add(c) } } },
    );
    assert.equal(classes.has("dark"), wantsDark(saved, path), `${saved} ${path}`);
  }
});
