"use client";
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { downloadBlob } from "@/lib/download-file";
import { Modal } from "./modal";
import { Button } from "./button";
import { LatinInput } from "./latin-input";
import { EXPENSE_DEPARTMENTS, type ExpenseExportRow } from "@/lib/expenses-export";

export function ExpensesExportDialog({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [department, setDepartment] = useState<"" | ExpenseExportRow["department"]>("");
  const [creatorId, setCreatorId] = useState("");
  const [creators, setCreators] = useState<{ id: string; name: string }[]>([]);
  const [creatorsLoading, setCreatorsLoading] = useState(true);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function loadCreators() {
      try {
        const user = auth.currentUser;
        if (!user) throw new Error("أعد تسجيل الدخول");
        const response = await fetch("/api/export/expenses", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "تعذر تحميل الموظفين");
        if (active) setCreators(data.creators);
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "تعذر تحميل الموظفين"); }
      finally { if (active) setCreatorsLoading(false); }
    }
    loadCreators();
    return () => { active = false; };
  }, []);
  async function download() {
    if (busy) return;
    if (from && to && from > to) { setError("تاريخ البداية يجب أن يسبق النهاية"); return; }
    setBusy(true); setError("");
    try {
      const user = auth.currentUser;
      if (!user) throw new Error("أعد تسجيل الدخول");
      const response = await fetch("/api/export/expenses", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ filters: { from, to, ...(department ? { department } : {}), ...(creatorId ? { creatorId } : {}) } }) });
      if (!response.ok) throw new Error((await response.json()).error || "تعذر التصدير");
      if (!response.headers.get("Content-Type")?.includes("spreadsheetml")) throw new Error("رد التنزيل ليس ملف Excel؛ أعد المحاولة");
      downloadBlob(await response.blob(), "جميع-المصاريف.xlsx");
      onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر التصدير"); }
    finally { setBusy(false); }
  }
  return <Modal open title="تصدير جميع المصاريف إلى Excel" onClose={() => { if (!busy) onClose(); }} confirmClose size="xl">
    <div className="space-y-5">
      <p className="text-sm leading-7 text-slate-600">ملف واحد يحتوي الملخص والسجلات المطابقة لقسم الصرف والموظف والفترة المحددة، وورقة توضح حصص الجهات المستفيدة دون احتسابها مرتين. اترك التاريخين فارغين لتصدير كامل السجل.</p>
      <div className="rounded-xl bg-amber-50 p-3 text-sm leading-7 text-amber-900">المسودات والقيود الملغاة لا تُجمع ماليًا، والخصم من التحصيل ليس دفعًا. سداد فاتورة وارد لا يضيف تكلفة المخزون مرة ثانية. لا تُفترض ضريبة أو بيانات سداد غير موثقة.</div>
      <p className="text-xs text-slate-500">فترة مستقلة حسب تاريخ فاتورة المصروف / يوم تشغيل العقد، وليست تاريخ الحفلة أو إنشائها.</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm">من تاريخ<LatinInput type="date" value={from} onChange={e => setFrom(e.target.value)} disabled={busy} className="mt-2 w-full rounded-xl border p-3" /></label>
        <label className="space-y-2 text-sm">إلى تاريخ<LatinInput type="date" value={to} onChange={e => setTo(e.target.value)} disabled={busy} className="mt-2 w-full rounded-xl border p-3" /></label>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="space-y-2 text-sm">قسم الصرف<select value={department} onChange={e => setDepartment(e.target.value as typeof department)} disabled={busy} className="mt-2 w-full rounded-xl border bg-white p-3"><option value="">جميع الأقسام</option>{Object.entries(EXPENSE_DEPARTMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="space-y-2 text-sm">الموظف الذي أنشأ سند الصرف<select value={creatorId} onChange={e => setCreatorId(e.target.value)} disabled={busy || creatorsLoading} className="mt-2 w-full rounded-xl border bg-white p-3"><option value="">جميع الموظفين</option>{creators.map(creator => <option key={creator.id} value={creator.id}>{creator.name}</option>)}</select></label>
      </div>
      {creatorId && <p className="text-xs text-slate-500">عند اختيار موظف، يشمل التصدير سندات الصرف التي أنشأها فقط. الفواتير القديمة ومصاريف أيام التعاقدات لا تُنسب إلى منشئ سند صرف.</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      <Button onClick={download} disabled={busy}>{busy ? "جارٍ إنشاء الملف…" : "تنزيل ملف جميع المصاريف"}</Button>
    </div>
  </Modal>;
}
