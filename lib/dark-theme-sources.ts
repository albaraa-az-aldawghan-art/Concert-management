/* ملفات الصفحات التي يمسحها مولّد الوضع الداكن — مشتركة بين سكربت التوليد والاختبار. */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** صفحات تبقى فاتحة دائماً (lib/theme.ts LIGHT_ONLY) فلا تُمسح */
const SKIP = ["app/contract/", "app/design-system/", "app/(auth)/"];

export function darkThemeSources(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).split(sep).join("/");
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || SKIP.some((s) => `${rel}/`.startsWith(s))) continue;
        walk(full);
      } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
        out.push(rel);
      }
    }
  };
  for (const top of ["app", "components", "lib", "contexts"]) walk(join(root, top));
  return out.sort().map((rel) => readFileSync(join(root, rel), "utf8"));
}

export function tailwindThemeCss(root: string): string {
  return readFileSync(join(root, "node_modules/tailwindcss/theme.css"), "utf8");
}
