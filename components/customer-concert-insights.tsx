"use client";

/* نتيجة فلترة عملاء الحفلات: ما الذي طابق الفلاتر فعلاً؟
   كل رقم هنا مبني على الحفلات المطابقة وحدها (عدد الأشخاص بأقل رقم في كل
   حفلة)، وتُحجب المبالغ وأسماء المنشئين عمّن لا يملك صلاحيتها. */

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, ChevronUp, Info, ListFilter } from "lucide-react";
import { priceForPeople, type ConcertInsights, type MatchedConcert } from "@/lib/customer-concert-insights";
import type { CustomerAccess } from "@/lib/customer-permissions";
import {
  ChartCard, ColumnChart, DataTable, RankedBars, StatTile, SERIES_COLORS, money, monthLabel,
  seriesTable, type Column,
} from "@/components/analytics/charts";

const BUCKET_FALLBACK = "غير محدد";
const STATUS_LABEL: Record<string, string> = { planned: "غير مؤكدة", confirmed: "مؤكدة", completed: "مكتملة", cancelled: "ملغاة" };
const statusLabel = (status: string) => STATUS_LABEL[status] ?? status;

export function ConcertInsightsPanel({ insights, access, canOpenConcert, chips, excludedUnspecified, onSelectCustomer, headline, pricePeople }: {
  /** جملة تلخّص الجواب، مثل: «الموظف س: 3 حفلات، 320 شخصاً من .. إلى ..» */
  headline?: string;
  /** رقم «من» في فلتر الأشخاص: يُعرض متوسط سعر حفلة بهذا العدد (لمن يملك صلاحية المبالغ) */
  pricePeople?: number | null;
  insights: ConcertInsights;
  access: CustomerAccess;
  canOpenConcert: boolean;
  chips: string[];
  /** حفلات استبعدها فلتر الأشخاص لأن عددها غير مسجَّل */
  excludedUnspecified: number;
  onSelectCustomer: (id: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const i = insights;
  const pricing = access.financial ? priceForPeople(i, pricePeople ?? null) : null;
  const showPrice = pricing != null;
  const showMonths = i.byMonth.length >= 2;
  const bucketNames = i.buckets.map((b) => b.label);
  const bucketCounts = i.buckets.map((b) => b.count);
  const anyBucket = bucketCounts.some((v) => v > 0);

  const columns: Column<MatchedConcert>[] = [
    { key: "number", label: "الحفلة", sort: (c) => c.concertNumber ?? 0, render: (c) => `#${c.concertNumber ?? "—"}` },
    {
      key: "customer", label: "العميل", sort: (c) => c.customerName,
      render: (c) => (
        <button type="button" onClick={() => onSelectCustomer(c.customerId)} className="text-right font-semibold text-slate-800 hover:text-[#1C2D50] hover:underline">
          {c.customerName}
          <span className="block text-[11px] font-normal text-slate-400" dir="ltr">{c.customerPhone}</span>
        </button>
      ),
    },
    { key: "date", label: "التاريخ", align: "end", sort: (c) => c.dateKey, render: (c) => c.dateKey || "—" },
    { key: "venue", label: "المكان", sort: (c) => c.venueName ?? "", render: (c) => c.venueName || "—" },
    {
      key: "people", label: "الأشخاص", align: "end", sort: (c) => c.people ?? -1,
      render: (c) => c.people == null ? <span className="text-slate-400">{BUCKET_FALLBACK}</span> : (
        <span><b>{money(c.people)}</b>{c.peopleCount && String(c.people) !== c.peopleCount.trim() && <span className="block text-[10px] text-slate-400" dir="ltr">{c.peopleCount}</span>}</span>
      ),
    },
    ...(access.activity ? [{ key: "creator", label: "أنشأها", sort: (c: MatchedConcert) => c.createdByName ?? "", render: (c: MatchedConcert) => c.createdByName || "—" }] : []),
    { key: "status", label: "الحالة", render: (c) => statusLabel(c.status) },
    ...(access.financial ? [
      { key: "price", label: "القيمة", align: "end" as const, sort: (c: MatchedConcert) => c.price, render: (c: MatchedConcert) => money(c.price, 2) },
      { key: "remaining", label: "المتبقي", align: "end" as const, sort: (c: MatchedConcert) => c.remaining, render: (c: MatchedConcert) => <span style={{ color: c.remaining > 0 ? "var(--viz-bad)" : "var(--viz-good)", fontWeight: 700 }}>{c.remaining > 0 ? money(c.remaining, 2) : "مسدد"}</span> },
    ] : []),
    ...(canOpenConcert ? [{ key: "open", label: "", render: (c: MatchedConcert) => <Link href={`/admin/concerts/${c.id}`} className="font-bold text-blue-600">فتح</Link> }] : []),
  ];

  return (
    <section className="viz-root space-y-4 rounded-2xl border border-[#D4DCE8] bg-[#F7F9FC] p-3 sm:p-4" aria-label="نتيجة الفلترة">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900"><ListFilter size={17} /> نتيجة الفلترة</h3>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chips.map((chip) => <span key={chip} className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C2D50] ring-1 ring-[#D4DCE8]">{chip}</span>)}
          </div>
        </div>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
          {open ? <><ChevronUp size={14} /> إخفاء التفاصيل</> : <><ChevronDown size={14} /> عرض التفاصيل</>}
        </button>
      </header>

      {headline && <p className="rounded-xl bg-[#1C2D50] px-4 py-3 text-sm font-bold leading-7 text-white">{headline}</p>}

      <div className={`grid grid-cols-2 gap-3 ${showPrice ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        <StatTile label="حفلات مطابقة" value={money(i.active)} unit="حفلة" hint={`${money(i.customers)} عميل${i.cancelled ? ` · ${i.cancelled} ملغاة لا تدخل في الأرقام` : ""}`} />
        <StatTile label="إجمالي الأشخاص" value={money(i.people)} unit="شخص" hint={i.withPeople ? `في ${money(i.withPeople)} حفلة بعدد مسجَّل` : undefined} />
        <StatTile label="أصغر وأكبر حفلة" unit="شخص"
          value={i.minPeople == null ? "—" : i.minPeople === i.maxPeople ? money(i.minPeople) : `${money(i.minPeople)} – ${money(i.maxPeople)}`}
          hint={i.minPeople == null ? "لا أعداد مسجَّلة" : undefined} />
        {showPrice && pricing && (
          <StatTile label={`متوسط سعر حفلة ${money(pricing.people)} شخص`} value={money(pricing.price)}
            hint={`سعر الشخص ${money(pricing.perPerson, 2)} · من ${money(pricing.concerts)} حفلة${pricing.unpriced ? ` · ${pricing.unpriced} بلا قيمة لم تُحسب` : ""}`} />
        )}
        {access.financial
          ? <StatTile label="قيمة الحفلات" value={money(i.value)} hint={`محصَّل ${money(i.collected)} · متبقي ${money(i.remaining)}`} tone={i.remaining > 0 ? "warn" : "good"} />
          : <StatTile label="عملاء" value={money(i.customers)} unit="عميل" />}
      </div>

      {(excludedUnspecified > 0 || (i.unspecified > 0)) && (
        <p className="flex items-start gap-2 rounded-xl bg-white px-3 py-2.5 text-xs leading-6 text-slate-600 ring-1 ring-slate-200">
          <Info size={14} className="mt-1 shrink-0 text-[#3A5490]" />
          <span>
            {excludedUnspecified > 0 && <>استُبعدت <b>{excludedUnspecified}</b> حفلة لأن عدد أشخاصها غير مسجَّل في النظام. </>}
            {i.unspecified > 0 && <><b>{i.unspecified}</b> حفلة ظاهرة بلا عدد أشخاص ولا تدخل في مجموع الأشخاص.</>}
          </span>
        </p>
      )}

      {open && (
        <>
          <div className="grid gap-3 lg:grid-cols-2">
            <ChartCard title="توزيع الحفلات حسب عدد الأشخاص" subtitle="عدد الحفلات في كل شريحة"
              table={{ head: ["الشريحة", "الحفلات", "الأشخاص"], rows: i.buckets.map((b) => [b.label, b.count, b.people]) }}>
              {anyBucket
                ? <ColumnChart categories={bucketNames} ariaLabel="توزيع الحفلات حسب عدد الأشخاص" format={(n) => String(Math.round(n))} tipFormat={(n) => `${Math.round(n)} حفلة`}
                    series={[{ name: "الحفلات", color: SERIES_COLORS[0], values: bucketCounts }]} />
                : <p className="py-10 text-center text-sm text-slate-400">لا أعداد أشخاص مسجَّلة في هذه الحفلات</p>}
            </ChartCard>
            {access.activity ? (
              <ChartCard title="الأشخاص حسب الموظف الذي أنشأ الحفلة" subtitle="مجموع الأشخاص (بأقل رقم في كل حفلة) وعدد الحفلات لكل موظف"
                table={{ head: ["الموظف", "الحفلات", "الأشخاص"], rows: i.byCreator.map((c) => [c.name, c.count, c.people]) }}>
                <RankedBars rows={[...i.byCreator].sort((a, b) => b.people - a.people || b.count - a.count).slice(0, 10).map((c) => ({ name: c.name, value: c.people }))}
                  format={(n) => `${money(n)} شخص`}
                  sub={(r) => { const c = i.byCreator.find((x) => x.name === r.name); return c ? `· ${c.count} حفلة` : undefined; }} />
              </ChartCard>
            ) : showMonths ? (
              <ChartCard title="الحفلات حسب الشهر" table={seriesTable(i.byMonth.map((m) => m.month), [{ name: "الحفلات", values: i.byMonth.map((m) => m.count) }], monthLabel)}>
                <ColumnChart categories={i.byMonth.map((m) => m.month)} categoryLabel={(m) => monthLabel(m, true)} ariaLabel="الحفلات حسب الشهر" format={(n) => String(Math.round(n))}
                  series={[{ name: "الحفلات", color: SERIES_COLORS[0], values: i.byMonth.map((m) => m.count) }]} />
              </ChartCard>
            ) : null}
            {access.activity && showMonths && (
              <ChartCard title="الحفلات والأشخاص شهرياً" className="lg:col-span-2" legend={[{ name: "الحفلات", color: SERIES_COLORS[0] }]}
                table={seriesTable(i.byMonth.map((m) => m.month), [{ name: "الحفلات", values: i.byMonth.map((m) => m.count) }, { name: "الأشخاص", values: i.byMonth.map((m) => m.people) }], (m) => monthLabel(m, true))}>
                <ColumnChart categories={i.byMonth.map((m) => m.month)} categoryLabel={(m) => monthLabel(m, true)} ariaLabel="الحفلات شهرياً" format={(n) => String(Math.round(n))} tipFormat={(n) => `${Math.round(n)} حفلة`}
                  series={[{ name: "الحفلات", color: SERIES_COLORS[0], values: i.byMonth.map((m) => m.count) }]} />
              </ChartCard>
            )}
          </div>

          <ChartCard title="الحفلات المطابقة" subtitle={`${i.count} حفلة — اضغط على اسم العميل لعرض ملفه`}>
            <DataTable rows={i.concerts} columns={columns} rowKey={(c) => c.id} pageSize={10}
              search={(c) => `${c.customerName} ${c.customerPhone} ${c.concertNumber ?? ""} ${c.venueName ?? ""} ${c.createdByName ?? ""}`}
              initialSort={{ key: "date", desc: true }} empty="لا توجد حفلات مطابقة" />
          </ChartCard>
        </>
      )}
    </section>
  );
}
