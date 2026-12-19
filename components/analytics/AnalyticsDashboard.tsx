"use client";

/* التحليلات التفصيلية في لوحة التحكم.

   • الصلاحيات تُفحص على الخادم: القسم غير المسموح لا يصل بياناته أصلاً.
   • قراءة واحدة مجمَّعة تُحفظ في ذاكرة الخادم عشر دقائق، ولا استطلاع
     تلقائياً — التحديث يدوي حفاظاً على الحصة المجانية لقاعدة البيانات.
   • كل رسم له جدول بديل، وكل قسم فيه: مؤشرات، رسوم، وجدول تفصيلي. */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw, Info, CircleAlert } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { LatinInput } from "@/components/ui/latin-input";
import { api } from "@/lib/api";
import { riyadhDateString } from "@/lib/event-date";
import { statusLabel } from "@/lib/concert-status";
import {
  ANALYTICS_SECTIONS, type AnalyticsResponse, type AnalyticsSectionKey, type ConcertRow, type ContractRow, type ProfitRow,
} from "@/lib/analytics-types";
import {
  ChartCard, ColumnChart, DataTable, LineChart, Meter, RankedBars, SegmentedBar, StatTile,
  SERIES_COLORS, OTHER_COLOR, money, monthLabel, namedTable, seriesTable, type Column,
} from "@/components/analytics/charts";

/* ── الفترات ── */
type PresetKey = "month" | "lastMonth" | "quarter" | "year" | "lastYear" | "last12" | "custom";
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "month", label: "هذا الشهر" }, { key: "lastMonth", label: "الشهر الماضي" },
  { key: "quarter", label: "هذا الربع" }, { key: "year", label: "هذه السنة" },
  { key: "lastYear", label: "السنة الماضية" }, { key: "last12", label: "آخر 12 شهراً" },
  { key: "custom", label: "فترة مخصصة" },
];

function lastDay(y: number, m: number) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function presetRange(key: PresetKey, today: string): { from: string; to: string } {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  switch (key) {
    case "month": return { from: ymd(y, m, 1), to: ymd(y, m, lastDay(y, m)) };
    case "lastMonth": { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { from: ymd(py, pm, 1), to: ymd(py, pm, lastDay(py, pm)) }; }
    case "quarter": { const q = Math.floor((m - 1) / 3) * 3 + 1; return { from: ymd(y, q, 1), to: ymd(y, q + 2, lastDay(y, q + 2)) }; }
    case "lastYear": return { from: ymd(y - 1, 1, 1), to: ymd(y - 1, 12, 31) };
    case "last12": { const sm = m === 12 ? 1 : m + 1, sy = m === 12 ? y : y - 1; return { from: ymd(sy, sm, 1), to: ymd(y, m, lastDay(y, m)) }; }
    default: return { from: ymd(y, 1, 1), to: ymd(y, 12, 31) };
  }
}

const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const DEPT_COLOR: Record<string, string> = { concerts: SERIES_COLORS[0], restaurant: SERIES_COLORS[1], contracts: SERIES_COLORS[2], general: OTHER_COLOR };

const hasData = (...lists: number[][]) => lists.some((l) => l.some((v) => v !== 0));

function Empty({ text = "لا بيانات في هذه الفترة" }: { text?: string }) {
  return <p className="py-10 text-center text-sm" style={{ color: "var(--viz-ink-2)" }}>{text}</p>;
}

function Grid({ children, cols = 4 }: { children: React.ReactNode; cols?: 2 | 3 | 4 }) {
  const c = cols === 4 ? "sm:grid-cols-2 xl:grid-cols-4" : cols === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "lg:grid-cols-2";
  return <div className={`grid grid-cols-1 gap-3 sm:gap-4 ${c}`}>{children}</div>;
}

function Heading({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="pt-1">
      <h2 className="text-base font-extrabold text-slate-900">{children}</h2>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Callout({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "warn" }) {
  const Icon = tone === "warn" ? CircleAlert : Info;
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-6 ${tone === "warn" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-[#D4DCE8] bg-[#EEF1F7] text-[#1C2D50]"}`}>
      <Icon size={15} className="mt-1 shrink-0" /><p>{children}</p>
    </div>
  );
}

interface PanelProps { data: AnalyticsResponse; ml: (m: string) => string }

/* ═══════════════ نظرة شاملة ═══════════════ */
function Overview({ data, ml }: PanelProps) {
  const o = data.overview!;
  const showProfit = o.totals.profit != null;
  const months = o.monthly.map((m) => m.month);
  const rev = o.monthly.map((m) => m.revenue), cost = o.monthly.map((m) => m.cost);
  const margin = o.totals.revenue > 0 && o.totals.profit != null ? Math.round((o.totals.profit / o.totals.revenue) * 100) : 0;
  const deptSeries = [
    { name: "الإيراد", color: SERIES_COLORS[0], values: o.departments.map((d) => d.revenue ?? 0) },
    { name: "التكلفة", color: SERIES_COLORS[1], values: o.departments.map((d) => d.cost) },
  ];
  const deptNames = o.departments.map((d) => d.label);
  const hasRestaurant = o.departments.some((d) => d.key === "restaurant");
  return (
    <div className="space-y-5">
      <Grid>
        {showProfit
          ? <StatTile hero label="صافي الربح (الإيراد − التكلفة)" value={money(o.totals.profit)} tone={(o.totals.profit ?? 0) >= 0 ? "good" : "bad"} trend={o.monthly.map((m) => m.revenue - m.cost)}
              hint={`هامش ${margin}% من الإيراد · الأقسام ذات الإيراد المسجَّل فقط تُحتسب في الإيراد`} />
          : <StatTile hero label="إجمالي الإيراد" value={money(o.totals.revenue)} trend={rev} />}
        <StatTile label="إجمالي الإيراد" value={money(o.totals.revenue)} trend={rev} hint="قبل الضريبة" />
        <StatTile label="إجمالي التكلفة" value={money(o.totals.cost)} trend={cost} hint="كل التكاليف في كل الأقسام" />
      </Grid>

      {hasRestaurant && (
        <Callout>المطعم يظهر هنا بالتكلفة فقط: النظام لا يسجّل مبيعات المطعم، فلا يُحسب له إيراد ولا ربح حتى لا يظهر رقم مضلِّل.</Callout>
      )}
      {o.excluded.length > 0 && (
        <Callout>
          المجاميع تشمل الأقسام المسموح لك بها فقط ({o.departments.map((d) => d.label).join("، ")}).
        </Callout>
      )}

      <Heading hint="مجموع كل قسم على حدة، ثم مقارنتها ببعضها">مجموع كل قسم</Heading>
      <Grid cols={4}>
        {o.departments.map((d) => (
          <div key={d.key} className="viz-fade rounded-2xl border border-slate-200/80 bg-white p-4">
            <div className="flex items-center gap-2">
              <span aria-hidden className="inline-block h-3 w-3 rounded-[4px]" style={{ background: DEPT_COLOR[d.key] }} />
              <h3 className="text-sm font-bold text-slate-900">{d.label}</h3>
            </div>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between"><dt className="text-slate-500">الإيراد</dt><dd className="font-bold tabular-nums" dir="ltr">{d.revenue == null ? "غير مسجَّل" : money(d.revenue)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-500">التكلفة</dt><dd className="font-bold tabular-nums" dir="ltr">{money(d.cost)}</dd></div>
              {showProfit && d.profit != null && (
                <div className="flex justify-between"><dt className="text-slate-500">الربح</dt>
                  <dd className="font-bold tabular-nums" dir="ltr" style={{ color: d.profit >= 0 ? "var(--viz-good)" : "var(--viz-bad)" }}>{money(d.profit)}</dd></div>
              )}
            </dl>
            <div className="mt-3"><Meter value={d.cost} max={o.totals.cost || 1} label="حصته من التكلفة" color={DEPT_COLOR[d.key]} format={(v) => `${o.totals.cost > 0 ? Math.round((v / o.totals.cost) * 100) : 0}%`} /></div>
          </div>
        ))}
      </Grid>

      <Grid cols={2}>
        <ChartCard title="الإيراد والتكلفة حسب القسم" legend={deptSeries.map((s) => ({ name: s.name, color: s.color }))}
          table={seriesTable(deptNames, deptSeries, (c) => c)}>
          {hasData(deptSeries[0].values, deptSeries[1].values)
            ? <ColumnChart categories={deptNames} series={deptSeries} ariaLabel="الإيراد والتكلفة حسب القسم" /> : <Empty />}
        </ChartCard>
        <ChartCard title="الاتجاه الشهري" subtitle="الإيراد مقابل التكلفة" legend={[{ name: "الإيراد", color: SERIES_COLORS[0] }, { name: "التكلفة", color: SERIES_COLORS[1] }]}
          table={seriesTable(months, [{ name: "الإيراد", values: rev }, { name: "التكلفة", values: cost }], ml)}>
          {hasData(rev, cost)
            ? <LineChart categories={months} categoryLabel={ml} ariaLabel="الإيراد والتكلفة شهرياً" series={[{ name: "الإيراد", color: SERIES_COLORS[0], values: rev }, { name: "التكلفة", color: SERIES_COLORS[1], values: cost }]} /> : <Empty />}
        </ChartCard>
      </Grid>
      <ChartCard title="توزيع التكلفة بين الأقسام" table={namedTable(["القسم", "التكلفة"], o.departments.map((d) => ({ name: d.label, value: d.cost })))}>
        <SegmentedBar parts={o.departments.map((d) => ({ name: d.label, value: d.cost, color: DEPT_COLOR[d.key] }))} />
      </ChartCard>
    </div>
  );
}

/* ═══════════════ الحفلات ═══════════════ */
function Concerts({ data, ml }: PanelProps) {
  const c = data.concerts!;
  const k = c.kpis;
  const months = c.booked.map((m) => m.month);
  const booked = c.booked.map((m) => m.value), coll = c.collections.map((m) => m.value);
  const cnt = c.bookedCount.map((m) => m.value);
  const withProfit = c.rows?.some((r) => r.profit !== undefined);
  const statusColors = [SERIES_COLORS[3], SERIES_COLORS[0], SERIES_COLORS[2], SERIES_COLORS[7]];
  const cols: Column<ConcertRow>[] = [
    { key: "number", label: "#", sort: (r) => r.number ?? 0, render: (r) => r.number ?? "—" },
    { key: "name", label: "الحفلة", sort: (r) => r.name, render: (r) => <span className="font-semibold text-slate-800">{r.name}</span> },
    { key: "client", label: "العميل", sort: (r) => r.client },
    { key: "date", label: "التاريخ", sort: (r) => r.date, align: "end" },
    { key: "status", label: "الحالة", render: (r) => statusLabel(r.status) },
    { key: "gross", label: "القيمة", align: "end", sort: (r) => r.gross, render: (r) => money(r.gross) },
    { key: "collected", label: "المحصَّل", align: "end", sort: (r) => r.collected, render: (r) => money(r.collected) },
    { key: "remaining", label: "المتبقي", align: "end", sort: (r) => r.remaining, render: (r) => <span style={{ color: r.overdue ? "var(--viz-bad)" : undefined, fontWeight: r.overdue ? 700 : 400 }}>{money(r.remaining)}{r.overdue ? " · متأخر" : ""}</span> },
    ...(withProfit ? [
      { key: "costs", label: "التكلفة", align: "end" as const, sort: (r: ConcertRow) => r.costs ?? 0, render: (r: ConcertRow) => money(r.costs) },
      { key: "profit", label: "الربح", align: "end" as const, sort: (r: ConcertRow) => r.profit ?? 0, render: (r: ConcertRow) => <span style={{ color: (r.profit ?? 0) >= 0 ? "var(--viz-good)" : "var(--viz-bad)", fontWeight: 700 }}>{money(r.profit)}</span> },
    ] : []),
  ];
  return (
    <div className="space-y-5">
      <Grid>
        <StatTile hero label="إجمالي قيمة الحفلات" value={money(k.gross)} trend={booked} hint={`${k.count} حفلة غير ملغاة في الفترة`} />
        <StatTile label="المحصَّل" value={money(k.collected)} tone="good" hint={<Meter value={k.collectionRate} label="نسبة التحصيل" color={k.collectionRate >= 75 ? "var(--viz-6)" : k.collectionRate >= 40 ? "var(--viz-4)" : "var(--viz-8)"} />} />
        <StatTile label="المتبقي" value={money(k.remaining)} tone="warn" hint="من قيمة الحفلات غير الملغاة" />
      </Grid>
      <Grid>
        <StatTile label="المتأخرات" value={money(k.overdueAmount)} tone={k.overdueCount ? "bad" : undefined} hint={`${k.overdueCount} حفلة تجاوزت تاريخها ولم تُسدَّد`} />
        <StatTile label="عدد الحفلات" value={String(k.count)} unit="حفلة" hint={`${k.cancelledCount} ملغاة${k.people ? ` · ${money(k.people)} شخص` : ""}`} trend={cnt} />
        <StatTile label="متوسط قيمة الحفلة" value={money(k.average)} />
        <StatTile label="ضريبة القيمة المضافة" value={money(k.vat)} hint={`الصافي قبل الضريبة ${money(k.net)} ريال`} />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="المحجوز والمحصَّل شهرياً" subtitle="المحجوز بشهر الحفلة، والمحصَّل بشهر الدفع"
          legend={[{ name: "المحجوز", color: SERIES_COLORS[0] }, { name: "المحصَّل", color: SERIES_COLORS[2] }]}
          table={seriesTable(months, [{ name: "المحجوز", values: booked }, { name: "المحصَّل", values: coll }], ml)}>
          {hasData(booked, coll) ? <ColumnChart categories={months} categoryLabel={ml} ariaLabel="المحجوز والمحصل شهرياً"
            series={[{ name: "المحجوز", color: SERIES_COLORS[0], values: booked }, { name: "المحصَّل", color: SERIES_COLORS[2], values: coll }]} /> : <Empty />}
        </ChartCard>
        <ChartCard title="عدد الحفلات شهرياً" table={seriesTable(months, [{ name: "الحفلات", values: cnt }], ml)}>
          {hasData(cnt) ? <ColumnChart categories={months} categoryLabel={ml} ariaLabel="عدد الحفلات شهرياً" format={(n) => String(Math.round(n))} tipFormat={(n) => `${n} حفلة`}
            series={[{ name: "الحفلات", color: SERIES_COLORS[0], values: cnt }]} /> : <Empty />}
        </ChartCard>
        <ChartCard title="حالة الحفلات" subtitle="العدد في الفترة" table={namedTable(["الحالة", "العدد"], c.byStatus.map((s) => ({ name: statusLabel(s.status), value: s.count })))}>
          <SegmentedBar format={(n) => `${n}`} parts={c.byStatus.map((s, i) => ({ name: statusLabel(s.status), value: s.count, color: statusColors[i] }))} />
        </ChartCard>
        <ChartCard title="طرق السداد" subtitle="المبالغ المستلمة في الفترة" table={namedTable(["الطريقة", "المبلغ"], c.byMethod)}>
          <SegmentedBar parts={c.byMethod.map((m, i) => ({ name: m.name, value: m.value, color: SERIES_COLORS[i % 8] }))} />
        </ChartCard>
        {data.detail && (
          <ChartCard title="أعلى العملاء قيمةً" subtitle="أول 10 عملاء" table={namedTable(["العميل", "القيمة"], c.topClients)}>
            <RankedBars rows={c.topClients} sub={(r) => (r.count && r.count > 1 ? `${r.count} حفلات` : undefined)} />
          </ChartCard>
        )}
        <ChartCard title="الحفلات حسب يوم الأسبوع" subtitle="أيّ الأيام أكثر ازدحاماً" table={{ head: ["اليوم", "العدد"], rows: WEEKDAYS.map((d, i) => [d, c.weekdays[i]]) }}>
          {hasData(c.weekdays) ? <ColumnChart categories={WEEKDAYS} ariaLabel="الحفلات حسب يوم الأسبوع" format={(n) => String(Math.round(n))} tipFormat={(n) => `${n} حفلة`}
            series={[{ name: "الحفلات", color: SERIES_COLORS[0], values: c.weekdays }]} /> : <Empty />}
        </ChartCard>
      </Grid>
      {c.rows && (
        <ChartCard title="تفصيل كل حفلة" subtitle={c.rowsTruncated ? "أحدث 400 حفلة في الفترة" : undefined}>
          <DataTable rows={c.rows} columns={cols} rowKey={(r) => r.id} search={(r) => `${r.name} ${r.client} ${r.number ?? ""}`} initialSort={{ key: "date", desc: true }} />
        </ChartCard>
      )}
    </div>
  );
}

/* ═══════════════ المطعم ═══════════════ */
function Restaurant({ data, ml }: PanelProps) {
  const r = data.restaurant!;
  const k = r.kpis;
  const months = r.monthly.map((m) => m.month);
  const stock = r.monthly.map((m) => m.stock), vou = r.monthly.map((m) => m.vouchers);
  const series = [{ name: "تكلفة المخزون المصروف", color: SERIES_COLORS[1], values: stock }, { name: "سندات الصرف المباشرة", color: SERIES_COLORS[0], values: vou }];
  return (
    <div className="space-y-5">
      <Callout>تكلفة المطعم فقط — لا يوجد في النظام تسجيل لمبيعات المطعم، لذلك لا إيراد ولا ربح هنا.</Callout>
      <Grid>
        <StatTile hero label="إجمالي تكلفة المطعم" value={money(k.total)} trend={r.monthly.map((m) => m.stock + m.vouchers)} hint={`متوسط الشهر النشط ${money(k.monthlyAverage)} ريال`} />
        <StatTile label="مخزون مصروف" value={money(k.stock)} hint={`${k.operations} عملية صرف · ${k.items} صنف`} />
        <StatTile label="سندات صرف مباشرة" value={money(k.vouchers)} hint="معتمدة ومباشرة فقط" />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="التكلفة الشهرية" legend={series.map((s) => ({ name: s.name, color: s.color }))} table={seriesTable(months, series, ml)}>
          {hasData(stock, vou) ? <ColumnChart stacked categories={months} categoryLabel={ml} series={series} ariaLabel="تكلفة المطعم شهرياً" /> : <Empty />}
        </ChartCard>
        <ChartCard title="التكلفة الأسبوعية" subtitle="آخر 12 أسبوعاً من الفترة (بداية الأسبوع الأحد)" table={namedTable(["بداية الأسبوع", "التكلفة"], r.weekly.map((w) => ({ name: w.month, value: w.value })))}>
          {r.weekly.length > 1 ? <LineChart area categories={r.weekly.map((w) => w.month)} categoryLabel={(c) => `${+c.slice(8)}/${+c.slice(5, 7)}`} ariaLabel="التكلفة الأسبوعية"
            series={[{ name: "التكلفة", color: SERIES_COLORS[1], values: r.weekly.map((w) => w.value) }]} /> : <Empty text="لا بيانات أسبوعية كافية" />}
        </ChartCard>
        <ChartCard title="التكلفة حسب القسم" table={namedTable(["القسم", "التكلفة"], r.byDepartment)}>
          <RankedBars rows={r.byDepartment} color={SERIES_COLORS[1]} sub={(x) => (x.count ? `${x.count} عملية` : undefined)} />
        </ChartCard>
        {r.topItems && (
          <ChartCard title="أعلى الأصناف تكلفةً" subtitle="أول 10 أصناف" table={namedTable(["الصنف", "التكلفة"], r.topItems.slice(0, 10).map((i) => ({ name: i.name, value: i.value })))}>
            <RankedBars rows={r.topItems.slice(0, 10).map((i) => ({ name: i.name, value: i.value }))} color={SERIES_COLORS[1]} sub={(x) => { const i = r.topItems!.find((t) => t.name === x.name); return i ? `${money(i.qty, 2)} ${i.unit}` : undefined; }} />
          </ChartCard>
        )}
      </Grid>
      {r.topItems && (
        <ChartCard title="تفصيل كل صنف مصروف">
          <DataTable rowKey={(i) => i.barcode} rows={r.topItems} search={(i) => `${i.name} ${i.barcode}`} initialSort={{ key: "value", desc: true }}
            columns={[
              { key: "name", label: "الصنف", sort: (i) => i.name, render: (i) => <span><b className="text-slate-800">{i.name}</b><span className="block font-mono text-[10px] text-slate-400" dir="ltr">{i.barcode}</span></span> },
              { key: "qty", label: "الكمية (بعد المرتجع)", align: "end", sort: (i) => i.qty, render: (i) => `${money(i.qty, 2)} ${i.unit}` },
              { key: "value", label: "التكلفة", align: "end", sort: (i) => i.value, render: (i) => money(i.value, 2) },
              { key: "share", label: "النسبة", align: "end", sort: (i) => i.value, render: (i) => `${k.stock > 0 ? Math.round((i.value / k.stock) * 100) : 0}%` },
            ]} />
        </ChartCard>
      )}
    </div>
  );
}

/* ═══════════════ التعاقدات ═══════════════ */
function Contracts({ data, ml }: PanelProps) {
  const c = data.contracts!;
  const k = c.kpis;
  const months = c.monthly.map((m) => m.month);
  const sales = c.monthly.map((m) => m.sales), cost = c.monthly.map((m) => m.cost);
  const series = [{ name: "المبيعات", color: SERIES_COLORS[0], values: sales }, { name: "التكلفة والمصروفات", color: SERIES_COLORS[1], values: cost }];
  const cols: Column<ContractRow>[] = [
    { key: "name", label: "العقد", sort: (r) => r.name, render: (r) => <span className="font-semibold text-slate-800">{r.name}</span> },
    { key: "status", label: "الحالة", render: (r) => ({ active: "ساري", completed: "منتهٍ", cancelled: "ملغى" } as Record<string, string>)[r.status] ?? r.status },
    { key: "days", label: "أيام مسجَّلة", align: "end", sort: (r) => r.days },
    { key: "agreed", label: "قيمة الاتفاق", align: "end", sort: (r) => r.agreed, render: (r) => money(r.agreed) },
    { key: "sales", label: "المبيعات", align: "end", sort: (r) => r.sales, render: (r) => money(r.sales) },
    { key: "collected", label: "المحصَّل", align: "end", sort: (r) => r.collected, render: (r) => money(r.collected) },
    { key: "cost", label: "التكلفة", align: "end", sort: (r) => r.cost, render: (r) => money(r.cost) },
    { key: "expenses", label: "المصروفات", align: "end", sort: (r) => r.expenses, render: (r) => money(r.expenses) },
    { key: "net", label: "الصافي", align: "end", sort: (r) => r.net, render: (r) => <b style={{ color: r.net >= 0 ? "var(--viz-good)" : "var(--viz-bad)" }}>{money(r.net)}</b> },
    { key: "variance", label: "فرق المطابقة", align: "end", sort: (r) => r.variance, render: (r) => money(r.variance, 2) },
  ];
  return (
    <div className="space-y-5">
      <Grid>
        <StatTile hero label="مبيعات التعاقدات الفعلية" value={money(k.sales)} trend={sales} hint={`${k.days} يوم مسجَّل · ${k.active} عقد ساري من ${k.total}`} />
        <StatTile label="صافي التشغيل" value={money(k.net)} tone={k.net >= 0 ? "good" : "bad"} hint="المبيعات − التكلفة − المصروفات" />
        <StatTile label="المحصَّل" value={money(k.collected)} />
      </Grid>
      <Grid>
        <StatTile label="تكلفة المنصرف" value={money(k.cost)} hint="خامات صُرفت للعقود" />
        <StatTile label="مصروفات الأيام" value={money(k.expenses)} hint="من الجدول اليومي" />
        <StatTile label="قيمة الاتفاقات" value={money(k.agreed)} hint="العقود غير الملغاة" />
        <StatTile label="فرق مطابقة الصندوق" value={money(k.variance, 2)} tone={Math.abs(k.variance) > 0.5 ? "warn" : undefined} hint="مجموع فروق الأيام (المتوقع مقابل الفعلي)" />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="المبيعات والتكلفة شهرياً" legend={series.map((s) => ({ name: s.name, color: s.color }))} table={seriesTable(months, series, ml)}>
          {hasData(sales, cost) ? <LineChart categories={months} categoryLabel={ml} series={series} ariaLabel="مبيعات وتكلفة التعاقدات شهرياً" /> : <Empty />}
        </ChartCard>
        <ChartCard title="طرق التحصيل" subtitle="من الجدول اليومي" table={namedTable(["الطريقة", "المبلغ"], c.byMethod)}>
          <SegmentedBar parts={c.byMethod.map((m, i) => ({ name: m.name, value: m.value, color: SERIES_COLORS[i % 8] }))} />
        </ChartCard>
        {data.detail && (
          <ChartCard title="أعلى العقود مبيعاً" table={namedTable(["العقد", "المبيعات"], c.topContracts)} className="lg:col-span-2">
            <RankedBars rows={c.topContracts} sub={(x) => (x.count ? `${x.count} يوم` : undefined)} />
          </ChartCard>
        )}
      </Grid>
      {c.rows && <ChartCard title="تفصيل كل عقد"><DataTable rows={c.rows} columns={cols} rowKey={(r) => r.id} search={(r) => r.name} initialSort={{ key: "sales", desc: true }} /></ChartCard>}
    </div>
  );
}

/* ═══════════════ المخزون والمشتريات ═══════════════ */
function Inventory({ data, ml }: PanelProps) {
  const v = data.inventory!;
  const k = v.kpis;
  const months = v.purchases.map((m) => m.month);
  const pur = v.purchases.map((m) => m.value), dam = v.damage.map((m) => m.value);
  return (
    <div className="space-y-5">
      <Grid>
        <StatTile hero label="قيمة المخزون الحالي" value={money(k.stockValue)} hint={`${k.items} صنف مسجَّل · بمتوسط التكلفة المتحرك`} />
        <StatTile label="مشتريات الفترة" value={money(k.purchases)} hint={`${k.purchaseInvoices} فاتورة · قبل الضريبة`} trend={pur} />
        <StatTile label="أصناف تحت الحد الأدنى" value={String(k.lowStock)} unit="صنف" tone={k.lowStock ? "bad" : "good"} hint="يلزمها طلب شراء" />
      </Grid>
      <Grid>
        <StatTile label="التالف" value={money(k.damage)} tone={k.damage ? "warn" : undefined} hint="خسارة عامة لا تُحمَّل على حفلة" trend={dam} />
        <StatTile label="فواتير الشراء" value={String(k.purchaseInvoices)} unit="فاتورة" />
        <StatTile label="متوسط الفاتورة" value={money(k.purchaseInvoices ? k.purchases / k.purchaseInvoices : 0)} hint="قبل الضريبة" />
        <StatTile label="أصناف مسجَّلة" value={String(k.items)} unit="صنف" />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="المشتريات الشهرية" table={seriesTable(months, [{ name: "المشتريات", values: pur }], ml)}>
          {hasData(pur) ? <ColumnChart categories={months} categoryLabel={ml} ariaLabel="المشتريات شهرياً" series={[{ name: "المشتريات", color: SERIES_COLORS[0], values: pur }]} /> : <Empty />}
        </ChartCard>
        <ChartCard title="التالف الشهري" table={seriesTable(months, [{ name: "التالف", values: dam }], ml)}>
          {hasData(dam) ? <ColumnChart categories={months} categoryLabel={ml} ariaLabel="التالف شهرياً" series={[{ name: "التالف", color: SERIES_COLORS[1], values: dam }]} /> : <Empty text="لا تالف مسجَّل في هذه الفترة" />}
        </ChartCard>
        <ChartCard title="أكبر الموردين" subtitle="حسب قيمة المشتريات" table={namedTable(["المورد", "المشتريات"], v.suppliers)}>
          <RankedBars rows={v.suppliers} sub={(x) => (x.count ? `${x.count} بند` : undefined)} />
        </ChartCard>
        <ChartCard title="أسباب التالف" table={namedTable(["السبب", "القيمة"], v.damageReasons)}>
          <SegmentedBar parts={v.damageReasons.map((m, i) => ({ name: m.name, value: m.value, color: SERIES_COLORS[i % 8] }))} />
        </ChartCard>
        <ChartCard title="أكثر الأصناف تلفاً" table={namedTable(["الصنف", "القيمة"], v.damagedItems)}>
          <RankedBars rows={v.damagedItems} color={SERIES_COLORS[1]} emptyText="لا تالف مسجَّل في هذه الفترة" />
        </ChartCard>
        {data.detail && (
          <ChartCard title="أعلى الأصناف قيمةً في المخزن" table={namedTable(["الصنف", "القيمة"], v.topValue)}>
            <RankedBars rows={v.topValue.map((i) => ({ name: i.name, value: i.value }))} sub={(x) => { const i = v.topValue.find((t) => t.name === x.name); return i ? `${money(i.balance, 2)} ${i.unit}` : undefined; }} />
          </ChartCard>
        )}
      </Grid>
      {data.detail && (
        <ChartCard title="أصناف تحت الحد الأدنى" subtitle="الرصيد الحالي مقابل الحد الأدنى — الأقرب للنفاد أولاً">
          {v.low.length === 0 ? <Empty text="لا أصناف تحت الحد الأدنى" /> : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {v.low.map((i) => (
                <li key={i.name}><Meter value={i.balance} max={i.minimum} color="var(--viz-8)" label={i.name} format={() => `${money(i.balance, 2)} / ${money(i.minimum, 2)} ${i.unit}`} /></li>
              ))}
            </ul>
          )}
        </ChartCard>
      )}
    </div>
  );
}

/* ═══════════════ المصروفات ═══════════════ */
function Expenses({ data, ml }: PanelProps) {
  const e = data.expenses!;
  const k = e.kpis;
  const months = e.monthly.map((m) => m.month);
  const series = [
    { name: "نقل", color: SERIES_COLORS[0], values: e.monthly.map((m) => m.transport) },
    { name: "عمالة", color: SERIES_COLORS[1], values: e.monthly.map((m) => m.labor) },
    { name: "أخرى", color: SERIES_COLORS[2], values: e.monthly.map((m) => m.other) },
    { name: "سندات الأقسام الأخرى", color: SERIES_COLORS[3], values: e.monthly.map((m) => m.vouchers) },
  ];
  return (
    <div className="space-y-5">
      <Grid>
        <StatTile hero label="إجمالي المصروفات" value={money(k.total)} trend={e.monthly.map((m) => m.transport + m.labor + m.other + m.vouchers)} hint={`قبل الضريبة · ${k.count} قيد · متوسط القيد ${money(k.average)} ريال`} />
        <StatTile label="مصروفات الحفلات" value={money(k.concerts)} hint="نقل وعمالة وأخرى" />
        <StatTile label="سندات الأقسام الأخرى" value={money(k.vouchers)} hint="مطعم · تعاقدات · عام" />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="المصروفات شهرياً حسب النوع" legend={series.map((s) => ({ name: s.name, color: s.color }))} table={seriesTable(months, series, ml)}>
          {hasData(...series.map((s) => s.values)) ? <ColumnChart stacked categories={months} categoryLabel={ml} series={series} ariaLabel="المصروفات شهرياً" /> : <Empty />}
        </ChartCard>
        <ChartCard title="المصروفات حسب القسم" table={namedTable(["القسم", "المبلغ"], e.byDepartment)}>
          <SegmentedBar parts={e.byDepartment.map((d, i) => ({ name: d.name, value: d.value, color: SERIES_COLORS[i % 8] }))} />
        </ChartCard>
        <ChartCard title="حسب نوع المصروف" subtitle="أعلى 10 أنواع" table={namedTable(["النوع", "المبلغ"], e.byType)}>
          <RankedBars rows={e.byType} sub={(x) => (x.count ? `${x.count} قيد` : undefined)} />
        </ChartCard>
        {data.detail && (
          <ChartCard title="أكثر الجهات استلاماً" subtitle="موردون ومستفيدون" table={namedTable(["الجهة", "المبلغ"], e.topRecipients)}>
            <RankedBars rows={e.topRecipients} color={SERIES_COLORS[1]} />
          </ChartCard>
        )}
      </Grid>
    </div>
  );
}

/* ═══════════════ الربحية ═══════════════ */
function Profit({ data, ml }: PanelProps) {
  const p = data.profit!;
  const k = p.kpis;
  const months = p.monthly.map((m) => m.month);
  const profit = p.monthly.map((m) => m.profit), net = p.monthly.map((m) => m.net), costs = p.monthly.map((m) => m.costs);
  const cols: Column<ProfitRow>[] = [
    { key: "number", label: "#", sort: (r) => r.number ?? 0, render: (r) => r.number ?? "—" },
    { key: "name", label: "الحفلة", sort: (r) => r.name, render: (r) => <span><b className="text-slate-800">{r.name}</b><span className="block text-[11px] text-slate-400">{r.client}</span></span> },
    { key: "date", label: "التاريخ", align: "end", sort: (r) => r.date },
    { key: "net", label: "الإيراد قبل الضريبة", align: "end", sort: (r) => r.net, render: (r) => money(r.net) },
    { key: "hall", label: "القاعة", align: "end", sort: (r) => r.hall, render: (r) => money(r.hall) },
    { key: "raw", label: "الخامات", align: "end", sort: (r) => r.raw, render: (r) => money(r.raw) },
    { key: "expenses", label: "المصروفات", align: "end", sort: (r) => r.expenses, render: (r) => money(r.expenses) },
    { key: "profit", label: "الربح", align: "end", sort: (r) => r.profit, render: (r) => <b style={{ color: r.profit >= 0 ? "var(--viz-good)" : "var(--viz-bad)" }}>{money(r.profit)}</b> },
    { key: "margin", label: "الهامش", align: "end", sort: (r) => r.margin, render: (r) => `${r.margin}%` },
  ];
  return (
    <div className="space-y-5">
      <Callout>الربح محسوب على الإيراد <b>قبل الضريبة</b> ناقص التكاليف الفعلية (قاعة + خامات + مصروفات)، بالمعادلة نفسها في صفحة «ربحية الحفلات». الحفلات الملغاة خارج الربح وتُعرض خسارتها منفصلة.</Callout>
      <Grid>
        <StatTile hero label="صافي ربح الحفلات" value={money(k.profit)} tone={k.profit >= 0 ? "good" : "bad"} trend={profit} hint="الإيراد قبل الضريبة − (قاعة + خامات + مصروفات)" />
        <StatTile label="الإيراد قبل الضريبة" value={money(k.net)} trend={net} />
        <StatTile label="إجمالي التكاليف" value={money(k.costs)} trend={costs} />
      </Grid>
      <Grid>
        <StatTile label="هامش الربح" value={String(k.margin)} unit="%" tone={k.margin >= 0 ? "good" : "bad"} hint="من الإيراد قبل الضريبة" />
        <StatTile label="حفلات خاسرة" value={String(k.losingCount)} unit="حفلة" tone={k.losingCount ? "bad" : "good"} hint={`من ${k.count} حفلة`} />
        <StatTile label="خسارة الملغاة" value={money(k.cancelledLoss)} tone={k.cancelledLoss ? "warn" : undefined} hint="تكاليف مصروفة + مبالغ مستردة" />
        <StatTile label="التالف العام" value={money(k.damage)} tone={k.damage ? "warn" : undefined} hint="خارج ربح الحفلات" />
      </Grid>
      <Grid cols={2}>
        <ChartCard title="الربح الشهري" subtitle="أزرق = ربح · أحمر = خسارة" table={seriesTable(months, [{ name: "الربح", values: profit }], ml)}>
          {hasData(profit) ? <ColumnChart categories={months} categoryLabel={ml} ariaLabel="الربح شهرياً" signColors={{ pos: "var(--viz-1)", neg: "var(--viz-8)" }} series={[{ name: "الربح", values: profit }]} /> : <Empty />}
        </ChartCard>
        <ChartCard title="الإيراد مقابل التكلفة" legend={[{ name: "الإيراد", color: SERIES_COLORS[0] }, { name: "التكلفة", color: SERIES_COLORS[1] }]}
          table={seriesTable(months, [{ name: "الإيراد", values: net }, { name: "التكلفة", values: costs }], ml)}>
          {hasData(net, costs) ? <LineChart categories={months} categoryLabel={ml} ariaLabel="الإيراد مقابل التكلفة"
            series={[{ name: "الإيراد", color: SERIES_COLORS[0], values: net }, { name: "التكلفة", color: SERIES_COLORS[1], values: costs }]} /> : <Empty />}
        </ChartCard>
        <ChartCard title="هيكل التكاليف" table={namedTable(["البند", "المبلغ"], [{ name: "القاعات", value: k.hall }, { name: "الخامات", value: k.raw }, { name: "المصروفات", value: k.expenses }])}>
          <SegmentedBar parts={[{ name: "القاعات", value: k.hall, color: SERIES_COLORS[0] }, { name: "الخامات", value: k.raw, color: SERIES_COLORS[1] }, { name: "المصروفات", value: k.expenses, color: SERIES_COLORS[2] }]} />
        </ChartCard>
        {data.detail && (
          <ChartCard title="أعلى الحفلات ربحاً" table={namedTable(["الحفلة", "الربح"], p.best)}>
            <RankedBars rows={p.best} color={SERIES_COLORS[0]} emptyText="لا حفلات رابحة في الفترة" />
          </ChartCard>
        )}
        {data.detail && p.worst.length > 0 && (
          <ChartCard title="الحفلات الخاسرة" subtitle="تستحق المراجعة" table={namedTable(["الحفلة", "الخسارة"], p.worst)}>
            <RankedBars rows={p.worst} />
          </ChartCard>
        )}
      </Grid>
      {p.rows && <ChartCard title="ربحية كل حفلة" subtitle="أعلى ربحاً أولاً"><DataTable rows={p.rows} columns={cols} rowKey={(r) => r.id} search={(r) => `${r.name} ${r.client} ${r.number ?? ""}`} initialSort={{ key: "profit", desc: true }} /></ChartCard>}
    </div>
  );
}

/* ═══════════════ الإطار العام ═══════════════ */
const PANELS = { overview: Overview, concerts: Concerts, restaurant: Restaurant, contracts: Contracts, inventory: Inventory, expenses: Expenses, profit: Profit };

export function AnalyticsPanel({ data, tab, ml }: PanelProps & { tab: AnalyticsSectionKey }) {
  const Panel = PANELS[tab];
  return <Panel data={data} ml={ml} />;
}

export default function AnalyticsDashboard() {
  const { feat } = useAuth();
  const today = useMemo(() => riyadhDateString(new Date()), []);
  const mine = ANALYTICS_SECTIONS.filter((s) => feat("dashboard", s.feature));
  const [tab, setTab] = useState<AnalyticsSectionKey>(mine[0]?.key ?? "overview");
  const [preset, setPreset] = useState<PresetKey>("year");
  const [custom, setCustom] = useState(() => presetRange("year", today));
  const range = preset === "custom" ? custom : presetRange(preset, today);
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const [force, setForce] = useState(false);

  const valid = range.from && range.to && range.from <= range.to;
  const load = useCallback(async (refresh: boolean) => {
    setLoading(true); setError("");
    try {
      const q = new URLSearchParams({ from: range.from, to: range.to, ...(refresh ? { refresh: "1" } : {}) });
      setData(await api.get<AnalyticsResponse>(`/api/analytics?${q}`));
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر تحميل التحليلات"); }
    finally { setLoading(false); }
  }, [range.from, range.to]);

  useEffect(() => {
    if (!valid) return;
    const t = setTimeout(() => { void load(force); setForce(false); }, 0);
    return () => clearTimeout(t);
  }, [load, valid, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowed = data?.allowed ?? mine.map((s) => s.key);
  const tabs = ANALYTICS_SECTIONS.filter((s) => allowed.includes(s.key));
  const active = tabs.some((t) => t.key === tab) ? tab : tabs[0]?.key;
  const spansYears = range.from.slice(0, 4) !== range.to.slice(0, 4);
  const ml = useCallback((m: string) => monthLabel(m, spansYears), [spansYears]);

  if (!mine.length) return null;
  const has = data && active && data[active];
  const stamp = data ? new Date(data.generatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" }) : "";

  return (
    <div className="viz-root space-y-4">
      {/* صف المرشّحات: فوق كل الرسوم، ويحكم كل ما تحته */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 sm:p-4">
        <label className="text-xs font-semibold text-slate-500">
          الفترة
          <select value={preset} onChange={(e) => setPreset(e.target.value as PresetKey)} aria-label="الفترة الزمنية"
            className="mt-1 block rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800">
            {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
        {preset === "custom" && (
          <>
            <label className="text-xs font-semibold text-slate-500">من
              <LatinInput type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
            <label className="text-xs font-semibold text-slate-500">إلى
              <LatinInput type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="mt-1 block rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
          </>
        )}
        <p className="pb-2 text-xs text-slate-500" dir="ltr">{range.from} → {range.to}</p>
        <div className="mr-auto flex items-center gap-3">
          {data && <span className="text-[11px] text-slate-400">آخر تحديث {stamp}{data.cached ? " · من الذاكرة" : ""}</span>}
          <button type="button" disabled={loading || !valid} onClick={() => { setForce(true); setTick((n) => n + 1); }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> تحديث
          </button>
        </div>
      </div>
      {!valid && <Callout tone="warn">اختر فترة صحيحة: تاريخ البداية قبل النهاية.</Callout>}

      <div role="tablist" aria-label="أقسام التحليلات" className="flex gap-1 overflow-x-auto rounded-2xl bg-slate-100/80 p-1">
        {tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={active === t.key} type="button" onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${active === t.key ? "bg-white text-[#1C2D50] shadow-sm" : "text-slate-500 hover:text-slate-800"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
          <button type="button" className="mr-3 font-bold underline" onClick={() => setTick((n) => n + 1)}>إعادة المحاولة</button>
        </div>
      )}
      {!data && loading && !error && <p className="py-16 text-center text-sm text-slate-400">جارٍ تجهيز التحليلات…</p>}
      {/* إعادة التحميل تُبقي الإطار السابق بشفافية أقل — بلا وميض ولا قفزة */}
      {has && <div className={loading ? "viz-fade viz-loading" : "viz-fade"}><AnalyticsPanel data={data!} tab={active!} ml={ml} /></div>}
    </div>
  );
}


