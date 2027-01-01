/* الوضع الداكن: الاختيار محفوظ على الجهاز (localStorage) بلا أي قراءة من Firebase.
   الافتراضي فاتح. صفحات العميل والدخول تبقى فاتحة دائماً لأنها تُطبع وتُرسل. */

export const THEME_KEY = "alfarij-theme";

/** صفحات فاتحة دائماً: عقد العميل، والدخول، ومرجع التصميم */
export const LIGHT_ONLY = ["/contract", "/login", "/design-system"];

export function isLightOnly(pathname: string): boolean {
  return LIGHT_ONLY.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** هل يُعرض الداكن: اختاره المستخدم والصفحة ليست من الفاتحة دائماً */
export function wantsDark(saved: string | null, pathname: string): boolean {
  return saved === "dark" && !isLightOnly(pathname);
}

/* يعمل قبل رسم الصفحة (app/layout.tsx) فلا تومض فاتحة ثم داكنة — نفس شرط wantsDark */
export const themeInitScript = `(function(){try{var p=location.pathname;var l=${JSON.stringify(LIGHT_ONLY)}.some(function(x){return p===x||p.indexOf(x+"/")===0});if(localStorage.getItem(${JSON.stringify(THEME_KEY)})==="dark"&&!l)document.documentElement.classList.add("dark")}catch(e){}})();`;

export function readSavedTheme(): string | null {
  try { return localStorage.getItem(THEME_KEY); } catch { return null; }
}

export function saveTheme(dark: boolean): void {
  try {
    if (dark) localStorage.setItem(THEME_KEY, "dark");
    else localStorage.removeItem(THEME_KEY);
  } catch { /* التخزين ممنوع (تصفح خاص): يبقى للجلسة وحدها */ }
}

/** يطبّق الصنف على <html> بحسب الاختيار المحفوظ والصفحة الحالية */
export function applyTheme(pathname: string): void {
  document.documentElement.classList.toggle("dark", wantsDark(readSavedTheme(), pathname));
}
