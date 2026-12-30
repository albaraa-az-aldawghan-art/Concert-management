"use client";

/* المطعم: تكاليفه تُحسب على أساس ما صُرف له شهرياً — مجاميع كل شهر
   وتفصيل كل صنف، مع إمكانية تسجيل الصرف في أي وقت. */

import { riyadhDateString } from "@/lib/event-date";
import { useEffect, useState } from "react";
import { matchesDate, periodBounds } from "@/lib/date-period";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { auth } from "@/lib/firebase";
import { api, liveFetch } from "@/lib/api";
import { downloadBlob } from "@/lib/download-file";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Actor } from "@/components/ui/actor";
import { getCostOutgoing, getCostSettings, getCostItems } from "@/lib/firestore/costs";
import { getSectionsOfChannel } from "@/lib/firestore/sales";
import { CostOutgoing, CostSettings, CostItem, SalesSection } from "@/types";
import {
  UtensilsCrossed, ChevronRight, ChevronLeft, PackageMinus, Info,
  TrendingDown, Layers, FileSpreadsheet, Upload, CheckCircle2, AlertTriangle,
} from "lucide-react";

interface RestaurantImportResult {
  created: number;
  skippedEmpty: number;
  errors: { row: number; barcode: string; message: string }[];
}

const MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];
const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** yyyy-mm-dd ← الشهر والسنة بلا انزياح منطقة زمنية */
function ym(dateStr: string | undefined, fallback?: { seconds: number }) {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { y: +dateStr.slice(0, 4), m: +dateStr.slice(5, 7) - 1 };
  }
  if (fallback?.seconds) {
    const d = new Date(fallback.seconds * 1000);
    return { y: d.getFullYear(), m: d.getMonth() };
  }
  return null;
}

export default function RestaurantPage() {
  const { appUser, can, feat } = useAuth();
  const { showToast } = useToast();
  const isAdmin = appUser?.role === "admin";
  const pageAllowed = isAdmin || (appUser?.role === "custom" && can("restaurant"));
  const canDispense = isAdmin || feat("costs", "out_add");
  /* تفاصيل الشهر: قد يُمنح دور المجموع دون تفصيل من صرف ماذا */
  const fr = {
    byDept: isAdmin || feat("restaurant", "rf_by_dept"),
    byItem: isAdmin || feat("restaurant", "rf_by_item"),
    ops:    isAdmin || feat("restaurant", "rf_ops"),
  };

  const [outgoing, setOutgoing] = useState<CostOutgoing[]>([]);
  const [settings, setSettings] = useState<CostSettings>({ units: [], departments: [] });
  const [items, setItems] = useState<CostItem[]>([]);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importDate, setImportDate] = useState("");
  const [importDept, setImportDept] = useState("");
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<RestaurantImportResult | null>(null);
  const [sections, setSections] = useState<SalesSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [voucherRows,setVoucherRows]=useState<{date:string;net:number}[]>([]);
  const [voucherError,setVoucherError]=useState("");

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [detailPeriod, setDetailPeriod] = useState<"" | "week" | "next-week">("");

  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!pageAllowed) return;
    let active = true;
    Promise.all([
      api.get<{rows:typeof voucherRows}>("/api/expense-vouchers?restaurantCosts=1"),
      getCostOutgoing().catch(() => [] as CostOutgoing[]),
      canDispense ? getCostSettings().catch(() => ({ units: [], departments: [] } as CostSettings)) : { units: [], departments: [] },
      fr.byItem ? getCostItems().catch(() => [] as CostItem[]) : [],
      fr.byItem ? getSectionsOfChannel("restaurant").catch(() => [] as SalesSection[]) : [],
    ]).then(([vouchers, o, s, i, sec]) => {
      if (!active) return;
      setVoucherRows(vouchers.rows);
      setVoucherError("");
      setOutgoing(o);
      setSettings(s);
      setItems(i);
      setSections(sec);
      setLoading(false);
    }).catch(e => {
      if (active) setVoucherError(e instanceof Error ? e.message : "تعذر جلب سندات الصرف");
    });
    return () => { active = false; };
  }, [pageAllowed, canDispense, fr.byItem, reload]);

  async function handleDownloadTemplate() {
    setDownloadingTemplate(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("انتهت الجلسة — أعد تسجيل الدخول");
      const res = await fetch("/api/export/restaurant-template", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? "تعذّر تنزيل القالب");
      }
      const blob = await res.blob();
      downloadBlob(blob, "قالب منصرف المطعم.xlsx");
      showToast("نُزّل القالب");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "تعذّر التنزيل", "error");
    } finally {
      setDownloadingTemplate(false);
    }
  }

  function openImport() {
    setImportFile(null);
    setImportDate(riyadhDateString(new Date()));
    setImportDept(settings.departments[0]?.name ?? "");
    setImportResult(null);
    setShowImport(true);
  }

  async function handleImportSubmit() {
    if (!importFile) { showToast("أرفق الملف المُعبَّأ", "error"); return; }
    if (!importDept) { showToast("اختر القسم", "error"); return; }
    if (!importDate) { showToast("أدخل تاريخ الصرف", "error"); return; }
    setImporting(true);
    setImportResult(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("انتهت الجلسة — أعد تسجيل الدخول");
      const form = new FormData();
      form.append("file", importFile);
      form.append("dispenseDate", importDate);
      form.append("departmentName", importDept);
      const res = await liveFetch("/api/restaurant/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? "تعذّر الاستيراد");
      setImportResult(json as RestaurantImportResult);
      showToast(`سُجّلت ${json.created} عملية منصرف`);
      setLoading(true);
      setReload(n => n + 1);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "تعذّر الاستيراد", "error");
    } finally {
      setImporting(false);
    }
  }

  /** صرف المطعم: ما وُسم وجهته «المطعم» صراحةً عند التسجيل.
   *  كان يُستنتج بالنفي (لا حفلة ولا عقد وقسمه معلَّم)، فكانت العملية
   *  التي لا تنطبق عليها الحالة تسقط من كل الحسابات بلا أثر. */
  const restaurantOut = outgoing.filter((o) => o.channel === "restaurant");

  /* مجاميع السنة شهراً بشهر */
  const monthly = Array.from({ length: 12 }, () => ({ total: 0, count: 0 }));
  for (const o of restaurantOut) {
    const t = ym(o.dispenseDate, o.createdAt);
    if (!t || t.y !== year) continue;
    monthly[t.m].total += o.totalCost ?? 0;
    monthly[t.m].count++;
  }
  for(const v of voucherRows){const t=ym(v.date);if(t?.y===year)monthly[t.m].total+=v.net/100;}
  const yearTotal = r2(monthly.reduce((s, m) => s + m.total, 0));

  /* تفصيل الشهر المختار */
  const monthRows = restaurantOut.filter((o) => {
    if (detailPeriod) return matchesDate(o.dispenseDate || o.createdAt, { mode: detailPeriod, from: "", to: "" });
    const t = ym(o.dispenseDate, o.createdAt);
    return t && t.y === year && t.m === month;
  });
  const monthTotal = r2(monthRows.reduce((s, o) => s + (o.totalCost ?? 0), 0));
  const periodVoucherCost=voucherRows.filter(v=>detailPeriod?matchesDate(v.date,{mode:detailPeriod,from:"",to:""}):v.date.startsWith(`${year}-${String(month+1).padStart(2,"0")}-`)).reduce((s,v)=>s+v.net,0)/100;
  const detailLabel = detailPeriod ? `${detailPeriod === "week" ? "هذا الأسبوع" : "الأسبوع القادم"} (${periodBounds(detailPeriod).join(" - ")})` : `${MONTHS[month]} ${year}`;

  /* تجميع الشهر حسب الصنف ثم حسب القسم */
  const byItem = new Map<string, { name: string; unit: string; qty: number; total: number }>();
  const byDept = new Map<string, number>();
  for (const o of monthRows) {
    if (fr.byItem) {
      const cur = byItem.get(o.itemBarcode) ?? { name: o.itemName, unit: o.unit, qty: 0, total: 0 };
      cur.qty += (o.quantity ?? 0) - (o.returnedQty ?? 0);
      cur.total += o.totalCost ?? 0;
      byItem.set(o.itemBarcode, cur);
    }
    if (fr.byDept) byDept.set(o.departmentName, (byDept.get(o.departmentName) ?? 0) + (o.totalCost ?? 0));
  }
  const itemRows = [...byItem.entries()]
    .map(([barcode, v]) => ({ barcode, ...v }))
    .sort((a, b) => b.total - a.total);

  /* أصناف المطعم المعروضة للبيع — للربط مع منتجات البيع */
  const menuCount = items.filter((i) =>
    sections.some((s) => (i.salesSections ?? []).includes(s.id))
  ).length;

  if (!pageAllowed) {
    return <p className="text-center text-slate-400 py-12">غير مصرح لك بالوصول لهذه الصفحة</p>;
  }

  const prevMonth = () => { setDetailPeriod(""); if (month === 0) { setMonth(11); setYear(year - 1); } else setMonth(month - 1); };
  const nextMonth = () => { setDetailPeriod(""); if (month === 11) { setMonth(0); setYear(year + 1); } else setMonth(month + 1); };

  if(voucherError)return <p role="alert" className="rounded-xl bg-red-50 p-6 text-red-700">تعذر استكمال تكاليف المطعم دون سندات الصرف: {voucherError}. أعد تحميل الصفحة.</p>;
  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <UtensilsCrossed size={20} className="text-orange-500" />
            المطعم
          </h2>
          <p className="text-sm text-slate-500">
            التكاليف على أساس المنصرف الشهري{fr.byItem && <> · {menuCount} صنف في قائمة المطعم</>}
          </p>
        </div>
        {canDispense && (
          <div className="flex gap-2 flex-wrap">
            <Button variant="outline" loading={downloadingTemplate} onClick={handleDownloadTemplate}>
              <FileSpreadsheet size={16} /> تنزيل قالب الإكسل
            </Button>
            <Button onClick={openImport}>
              <Upload size={16} /> رفع الملف الممتلئ
            </Button>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2.5 bg-orange-50 border border-orange-200 rounded-xl px-4 py-3 text-xs text-orange-800 leading-relaxed">
        <Info size={15} className="shrink-0 mt-0.5" />
        <p>
          تشمل تكلفة المطعم الخامات المصروفة وسندات الصرف المباشرة.
          {canDispense && <> نزّل القالب وعبّئ الكمية المصروفة لكل صنف، ثم ارفع الملف لتسجيل الصرف.</>}
          {fr.byItem && can("food") && <> تُحدَّد أصناف قائمة المطعم من
            <Link href="/admin/food" className="underline mx-1">منتجات البيع ← مبيعات المطعم</Link>.
          </>}
        </p>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 rounded-full border-4 border-[#1C2D50] border-t-transparent animate-spin" />
        </div>
      ) : (
        <>
          {/* شريط السنة */}
          <Card>
            <div className="flex items-center justify-between mb-3">
              <p className="font-bold text-slate-800">تكاليف {year}</p>
              <div className="flex items-center gap-2">
                <button onClick={() => setYear(year - 1)} className="p-1.5 text-slate-400 hover:text-[#1C2D50]">
                  <ChevronRight size={16} />
                </button>
                <span className="text-sm font-bold text-[#1C2D50] tabular-nums-auto">{year}</span>
                <button onClick={() => setYear(year + 1)} className="p-1.5 text-slate-400 hover:text-[#1C2D50]">
                  <ChevronLeft size={16} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {monthly.map((m, i) => {
                const active = i === month;
                const max = Math.max(...monthly.map((x) => x.total), 1);
                return (
                  <button key={i} onClick={() => { setDetailPeriod(""); setMonth(i); }}
                    className={`rounded-xl px-2 py-2 text-right transition-colors border-2 ${
                      active ? "border-orange-500 bg-orange-50" : "border-slate-100 hover:border-slate-200"
                    }`}>
                    <p className={`text-xs font-semibold ${active ? "text-orange-700" : "text-slate-600"}`}>
                      {MONTHS[i]}
                    </p>
                    <p className={`text-sm font-bold tabular-nums-auto ${active ? "text-orange-800" : "text-slate-700"}`}>
                      {m.total > 0 ? money(r2(m.total)) : "—"}
                    </p>
                    {/* عمود صغير يُظهر ثقل الشهر مقارنةً بأعلى شهر */}
                    <div className="h-1 rounded-full bg-slate-100 mt-1 overflow-hidden">
                      <div className="h-full bg-orange-400" style={{ width: `${(m.total / max) * 100}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-between items-center mt-3 pt-3 border-t border-slate-100">
              <span className="text-sm text-slate-600">إجمالي تكاليف السنة</span>
              <span className="text-lg font-bold text-[#1C2D50] tabular-nums-auto">{money(yearTotal)} ريال</span>
            </div>
          </Card>

          {/* الشهر المختار */}
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-slate-800 flex items-center gap-2">
              <TrendingDown size={16} className="text-orange-500" />
              تفصيل {detailLabel}
            </h3>
            <div className="flex items-center gap-1">
              <button onClick={prevMonth} className="p-1.5 text-slate-400 hover:text-[#1C2D50]"><ChevronRight size={16} /></button>
              <button onClick={nextMonth} className="p-1.5 text-slate-400 hover:text-[#1C2D50]"><ChevronLeft size={16} /></button>
            </div>
          </div>

          <label className="flex flex-wrap items-center gap-2 text-sm text-slate-500">فترة التفصيل
            <select aria-label="فترة تفصيل المطعم" value={detailPeriod} onChange={event => setDetailPeriod(event.target.value as "" | "week" | "next-week")}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
              <option value="">الشهر المختار</option><option value="week">هذا الأسبوع</option><option value="next-week">الأسبوع القادم</option>
            </select>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card className="bg-orange-50 border-orange-100">
              <p className="text-xs text-orange-700 font-semibold">تكلفة الفترة المختارة</p>
              <p className="text-lg font-bold text-orange-800 tabular-nums-auto mt-1">{money(monthTotal+periodVoucherCost)} ريال</p>
              <p className="mt-1 text-xs text-slate-500">منها {money(periodVoucherCost)} ريال سندات صرف مباشرة، و{money(monthTotal)} ريال تكلفة مخزون.{fr.byItem && " تفاصيل الأصناف أدناه تخص المخزون فقط."}</p>
            </Card>
            {fr.ops && <Card>
              <p className="text-xs text-slate-500 font-semibold">عمليات الصرف</p>
              <p className="text-lg font-bold text-slate-700 tabular-nums-auto mt-1">{monthRows.length.toLocaleString("en-US")}</p>
            </Card>}
            {fr.byItem && <Card>
              <p className="text-xs text-slate-500 font-semibold">أصناف مختلفة</p>
              <p className="text-lg font-bold text-slate-700 tabular-nums-auto mt-1">{itemRows.length.toLocaleString("en-US")}</p>
            </Card>}
          </div>

          {/* حسب القسم */}
          {fr.byDept && byDept.size > 0 && (
            <Card>
              <p className="font-bold text-slate-800 mb-2 flex items-center gap-2">
                <Layers size={15} className="text-slate-500" /> حسب القسم
              </p>
              <div className="flex flex-wrap gap-2">
                {[...byDept.entries()].sort((a, b) => b[1] - a[1]).map(([name, total]) => (
                  <span key={name} className="text-xs bg-slate-100 text-slate-700 px-3 py-1.5 rounded-full font-medium tabular-nums-auto">
                    {name}: {money(r2(total))} ريال
                  </span>
                ))}
              </div>
            </Card>
          )}

          {/* حسب الصنف */}
          {fr.byItem && (itemRows.length === 0 ? (
            <Card className="flex flex-col items-center py-12 text-slate-400">
              <PackageMinus size={40} className="mb-3 opacity-40" />
              <p>لا يوجد منصرف على المطعم في {detailLabel}</p>
              {canDispense && <p className="text-xs mt-1">سجّله من صفحة المنصرف على أحد أقسام المطعم</p>}
            </Card>
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="data-table w-full text-sm">
                <thead>
                  <tr className="text-right text-xs text-slate-500 border-b border-slate-100">
                    <th className="px-4 py-3 font-semibold">الصنف</th>
                    <th className="px-4 py-3 font-semibold">الكمية المصروفة</th>
                    <th className="px-4 py-3 font-semibold">التكلفة</th>
                    <th className="px-4 py-3 font-semibold">النسبة من الفترة</th>
                  </tr>
                </thead>
                <tbody>
                  {itemRows.map((r) => (
                    <tr key={r.barcode} className="border-b border-slate-50 last:border-none">
                      <td className="px-4 py-3">
                        <span className="font-semibold text-slate-800">{r.name}</span>
                        <span className="block text-[10px] text-slate-400 font-mono">{r.barcode}</span>
                      </td>
                      <td className="px-4 py-3 tabular-nums-auto">
                        {r2(r.qty).toLocaleString("en-US")} {r.unit}
                      </td>
                      <td className="px-4 py-3 tabular-nums-auto font-semibold text-[#1C2D50]">
                        {money(r2(r.total))} ريال
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden min-w-[60px]">
                            <div className="h-full bg-orange-400"
                              style={{ width: `${monthTotal > 0 ? (r.total / monthTotal) * 100 : 0}%` }} />
                          </div>
                          <span className="text-[11px] text-slate-500 tabular-nums-auto w-10 shrink-0">
                            {monthTotal > 0 ? Math.round((r.total / monthTotal) * 100) : 0}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold">
                    <td className="px-4 py-3 text-[#1C2D50]">الإجمالي</td>
                    <td className="px-4 py-3"></td>
                    <td className="px-4 py-3 tabular-nums-auto text-[#1C2D50]">{money(monthTotal)} ريال</td>
                    <td className="px-4 py-3"></td>
                  </tr>
                </tbody>
              </table>
            </Card>
          ))}

          {/* آخر العمليات */}
          {fr.ops && monthRows.length > 0 && (
            <Card>
              <p className="font-bold text-slate-800 mb-2">عمليات الصرف في الفترة المختارة</p>
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {[...monthRows]
                  .sort((a, b) => (b.dispenseDate ?? "").localeCompare(a.dispenseDate ?? ""))
                  .map((o) => (
                    <div key={o.id} className="flex flex-wrap items-center gap-2 border border-slate-100 rounded-lg px-3 py-2">
                      {fr.byItem && <>
                        <span className="text-sm text-slate-800 flex-1 min-w-28 break-words">{o.itemName}</span>
                        <span className="text-xs text-slate-500 tabular-nums-auto shrink-0">
                          {o.quantity.toLocaleString("en-US")} {o.unit}
                        </span>
                      </>}
                      {fr.byDept && <span className="text-xs text-slate-400 break-words">{o.departmentName}</span>}
                      <span className="text-xs font-semibold text-[#1C2D50] tabular-nums-auto shrink-0">
                        {money(o.totalCost ?? 0)}
                      </span>
                      <span className="text-[10px] text-slate-400 tabular-nums-auto shrink-0">{o.dispenseDate}</span>
                      <Actor uid={o.createdBy} showIcon={false} className="shrink-0" />
                    </div>
                  ))}
              </div>
            </Card>
          )}
        </>
      )}

      {/* رفع ملف منصرف المطعم الممتلئ */}
      <Modal open={canDispense && showImport} onClose={() => setShowImport(false)} title="رفع ملف منصرف المطعم">
        <div className="space-y-4">
          <p className="text-xs text-slate-500 leading-relaxed">
            نزّل القالب أولاً وعبّئ عمود «الكمية المصروفة» للأصناف التي صُرفت — اترك الباقي فارغاً،
            ثم ارفع نفس الملف هنا. كل صف بكمية يصير عملية منصرف بتاريخ وقسم واحد لكل الملف.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <Input label="تاريخ الصرف" type="date" required value={importDate} onChange={(e) => setImportDate(e.target.value)} />
            <Select label="القسم" required value={importDept} onChange={(e) => setImportDept(e.target.value)}>
              {settings.departments.map((d) => <option key={d.name} value={d.name}>{d.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">الملف المُعبَّأ</label>
            <input type="file" accept=".xlsx"
              onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2 file:ml-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-[#EEF1F7] file:text-[#1C2D50] file:text-xs file:font-semibold" />
          </div>

          {importResult && (
            <div className="space-y-2 border border-slate-200 rounded-xl p-3 bg-slate-50">
              <p className="text-sm font-bold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 size={14} /> سُجّلت {importResult.created} عملية منصرف
              </p>
              {importResult.skippedEmpty > 0 && (
                <p className="text-xs text-slate-500">{importResult.skippedEmpty} صنف بلا كمية — تُجوهل بلا صرف له</p>
              )}
              {importResult.errors.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-red-700 flex items-center gap-1.5">
                    <AlertTriangle size={13} /> {importResult.errors.length} صف لم يُسجَّل
                  </p>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {importResult.errors.map((e, i) => (
                      <p key={i} className="text-[11px] text-red-600">
                        صف {e.row} ({e.barcode || "بلا باركود"}): {e.message}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex gap-3 justify-end pt-2">
            <Button variant="secondary" type="button" onClick={() => setShowImport(false)}>إغلاق</Button>
            <Button onClick={handleImportSubmit} loading={importing}>رفع وتسجيل</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
