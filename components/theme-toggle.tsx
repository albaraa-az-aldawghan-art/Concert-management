"use client";

/* زر الوضع الداكن في الترويسة، ومزامنة الصنف dark مع الصفحة الحالية وبقية التبويبات. */
import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { THEME_KEY, applyTheme, saveTheme } from "@/lib/theme";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDarkNow = () => document.documentElement.classList.contains("dark");

/** يُركَّب مرة في المزوّدات: يطبّق الاختيار عند كل تنقّل، وعند تغييره في تبويب آخر */
export function ThemeSync() {
  const pathname = usePathname();
  useEffect(() => { applyTheme(pathname); }, [pathname]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY) applyTheme(window.location.pathname); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return null;
}

export function ThemeToggle() {
  const pathname = usePathname();
  const dark = useSyncExternalStore(subscribe, isDarkNow, () => false);
  const label = dark ? "الوضع الفاتح" : "الوضع الداكن";
  return (
    <button
      type="button"
      onClick={() => { saveTheme(!dark); applyTheme(pathname); }}
      aria-label={label}
      title={label}
      className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#1C2D50] shadow-sm hover:border-[#1C2D50]"
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  );
}
