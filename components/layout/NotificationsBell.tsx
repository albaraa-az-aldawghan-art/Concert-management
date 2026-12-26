"use client";

import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";
import { MATERIAL_SECTIONS, type MaterialSection } from "@/lib/material-requests";

type Notice = { id: string; kind: "material_request"; requestId: string; number: string; section: MaterialSection; createdAt: string; readAt: string | null };

export function NotificationsBell() {
  const router = useRouter();
  const { appUser } = useAuth();
  const [rows, setRows] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const staleRefresh = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!appUser) return;
    let active = true;
    async function refresh() {
      try {
        const result = await api.get<{ rows: Notice[] }>("/api/notifications");
        if (active) { setRows(result.rows); setError(""); }
      } catch { if (active) setError("تعذر تحميل الإشعارات"); }
    }
    void refresh();
    /* كل استطلاع يقرأ حتى 10 إشعارات + مستندات الصلاحيات من حصة Firestore
       المجانية؛ لذلك كل 10 دقائق، ويُحدَّث فوراً عند فتح الجرس إن مضت دقيقة. */
    let last = Date.now();
    const run = () => { last = Date.now(); void refresh(); };
    staleRefresh.current = () => { if (Date.now() - last > 60000) run(); };
    const timer = setInterval(() => { if (document.visibilityState === "visible") run(); }, 600000);
    const onFocus = () => { if (Date.now() - last > 300000) run(); };
    window.addEventListener("focus", onFocus);
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", onFocus); };
  }, [appUser?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const unread = rows.filter(row => !row.readAt).length;
  async function markRead(row: Notice) {
    setRows(current => current.map(item => item.id === row.id ? { ...item, readAt: new Date().toISOString() } : item));
    setOpen(false);
    try { await api.post("/api/notifications", { id: row.id }); } catch { /* The next refresh restores the server state. */ }
  }

  return <div ref={container} className="relative shrink-0" dir="rtl">
    <button type="button" aria-label={`الإشعارات${unread ? `: ${unread} غير مقروء` : ""}`} aria-expanded={open} onClick={() => { if (!open) staleRefresh.current?.(); setOpen(value => !value); }} className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#1C2D50] shadow-sm">
      <Bell size={18}/>{unread > 0 && <span className="absolute -left-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold text-white" dir="ltr">{unread}</span>}
    </button>
    {open && <div className="absolute left-0 top-12 z-50 w-[min(88vw,360px)] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
      <div className="border-b border-slate-100 px-4 py-3 text-sm font-bold">الإشعارات</div>
      <div className="max-h-80 overflow-y-auto">{error && <p className="p-4 text-sm text-red-700">{error}</p>}{!rows.length && !error && <p className="p-4 text-sm text-slate-500">لا توجد إشعارات.</p>}
        {rows.map(row => <a key={row.id} href={`/admin/costs/material-requests?request=${encodeURIComponent(row.requestId)}`} onClick={event => { event.preventDefault(); const destination = event.currentTarget.getAttribute("href")!; void markRead(row); if (window.location.pathname === "/admin/costs/material-requests") window.dispatchEvent(new CustomEvent("material-request-open", { detail: row.requestId })); router.push(destination); }} className={`block border-b border-slate-100 px-4 py-3 text-sm hover:bg-slate-50 ${row.readAt ? "text-slate-500" : "bg-blue-50/60 font-bold text-[#1C2D50]"}`}>
          <span className="block">طلب مواد موجّه إليك · {MATERIAL_SECTIONS[row.section] ?? "عام"}</span><span className="mt-1 block break-all text-xs" dir="ltr">{row.number}</span>
        </a>)}
      </div>
    </div>}
  </div>;
}
