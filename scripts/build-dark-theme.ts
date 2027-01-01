/* يولّد app/theme-dark.css من ألوان الصفحات — شغّله بعد إضافة لون مكتوب جديد:
   npx tsx scripts/build-dark-theme.ts */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDarkTheme } from "../lib/dark-theme";
import { darkThemeSources, tailwindThemeCss } from "../lib/dark-theme-sources";

const root = join(__dirname, "..");
const { css, unmapped } = buildDarkTheme(darkThemeSources(root), tailwindThemeCss(root));
if (unmapped.length > 0) {
  console.error("أصناف بلون مكتوب ليس لها قيمة داكنة — أضفها إلى BRAND_DARK في lib/dark-theme.ts:\n" + unmapped.join("\n"));
  process.exit(1);
}
writeFileSync(join(root, "app/theme-dark.css"), css);
console.log(`app/theme-dark.css: ${css.split("\n").length} سطر`);
