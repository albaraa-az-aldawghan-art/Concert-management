"use client";

/* مكتبة الرسوم البيانية للتحليلات — SVG مباشر بلا اعتماديات.

   المواصفات (من منهج dataviz): أعمدة بسماكة ≤ 24px وطرف دائري 4px عند
   نهاية البيانات ومربّعة عند خط الأساس، فاصل 2px بين المقاطع، خطوط 2px،
   شبكة خفيفة، طبقة تمرير (tooltip) لكل رسم، وجدول بديل لكل رسم، ومفتاح
   لما يزيد على سلسلة واحدة. النص لا يلبس لون السلسلة أبداً؛ الهوية بعلامة
   ملوّنة بجواره. */

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Table2, BarChart3 } from "lucide-react";

export const SERIES_COLORS = [
  "var(--viz-1)", "var(--viz-2)", "var(--viz-3)", "var(--viz-4)",
  "var(--viz-5)", "var(--viz-6)", "var(--viz-7)", "var(--viz-8)",
];
export const OTHER_COLOR = "var(--viz-other)";

/* ── التنسيق ── */
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

export function monthLabel(key: string, withYear = false): string {
  const m = MONTHS[+key.slice(5, 7) - 1] ?? key;
  return withYear ? `${m} ${key.slice(2, 4)}` : m;
}

/** كامل تحت 10,000، ومختصر فوقها (12.5 ألف · 1.2 مليون) */
export function compact(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const trim = (v: number) => String(Math.round(v * 10) / 10);
  if (abs >= 1_000_000) return `${sign}${trim(abs / 1_000_000)} مليون`;
  if (abs >= 10_000) return `${sign}${trim(abs / 1_000)} ألف`;
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

export function money(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: digits });
}

/** خطوة محور مستديرة (1 · 2 · 2.5 · 5 × 10ⁿ) تعطي نحو أربع فواصل */
function niceStep(range: number): number {
  const rough = (range > 0 ? range : 1) / 4;
  const exp = Math.pow(10, Math.floor(Math.log10(rough)));
  const f = rough / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * exp;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export interface Series { name: string; color?: string; values: number[] }

/* ── المفتاح ── */
export function Legend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--viz-ink-2)" }}>
      {items.map((i) => (
        <li key={i.name} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: i.color }} />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

/* ── التلميح ── */
function Tip({ x, width, title, rows }: { x: number; width: number; title: string; rows: { name: string; value: string; color: string }[] }) {
  const w = 190;
  const left = Math.min(Math.max(x - w / 2, 0), Math.max(0, width - w));
  return (
    <div role="status" className="pointer-events-none absolute top-0 z-10 rounded-xl border bg-white px-3 py-2 text-xs shadow-lg"
      style={{ left, width: w, borderColor: "rgba(11,11,11,0.10)", color: "var(--viz-ink)" }}>
      <p className="mb-1 font-semibold" style={{ color: "var(--viz-ink-2)" }}>{title}</p>
      {rows.map((r) => (
        <p key={r.name} className="flex items-center justify-between gap-3 py-0.5">
          <span className="flex min-w-0 items-center gap-1.5" style={{ color: "var(--viz-ink-2)" }}>
            <span aria-hidden className="inline-block h-[3px] w-3 shrink-0 rounded-full" style={{ background: r.color }} />
            <span className="truncate">{r.name}</span>
          </span>
          <strong className="tabular-nums" dir="ltr">{r.value}</strong>
        </p>
      ))}
    </div>
  );
}

function barPath(x: number, y: number, w: number, h: number, r: number, up: boolean): string {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  if (h <= 0) return "";
  return up
    ? `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`
    : `M${x},${y}V${y + h - rr}Q${x},${y + h} ${x + rr},${y + h}H${x + w - rr}Q${x + w},${y + h} ${x + w},${y + h - rr}V${y}Z`;
}

interface PlotBase {
  categories: string[];
  series: Series[];
  height?: number;
  format?: (n: number) => string;
  categoryLabel?: (c: string) => string;
  ariaLabel: string;
}

function usePlot(categories: string[], series: Series[], stacked: boolean, width: number, height: number, allowNegative: boolean, format: (n: number) => string = compact) {
  const pad = { l: 46, r: 8, t: 10, b: 26 };
  const plotH = height - pad.t - pad.b;
  let max = 0, min = 0;
  categories.forEach((_, i) => {
    if (stacked) {
      let pos = 0, neg = 0;
      series.forEach((s) => (s.values[i] >= 0 ? (pos += s.values[i]) : (neg += s.values[i])));
      max = Math.max(max, pos); min = Math.min(min, neg);
    } else series.forEach((s) => { max = Math.max(max, s.values[i]); min = Math.min(min, s.values[i]); });
  });
  if (!allowNegative) min = 0;
  const step = niceStep(max - min);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const bottom = min < 0 ? -Math.ceil(-min / step) * step : 0;
  const span = top - bottom || 1;
  const y = (v: number) => pad.t + plotH - ((v - bottom) / span) * plotH;
  const ticks: number[] = [];
  for (let t = bottom; t <= top + step / 1000; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  // الهامش يتسع لأطول تسمية فلا تُقطع «2.5 مليون» عند الحافة
  pad.l = Math.max(40, Math.max(...ticks.map((t) => format(t).length)) * 6.3 + 12);
  const plotW = Math.max(40, width - pad.l - pad.r);
  return { pad, plotW, plotH, y, ticks, top, bottom };
}

function Axes({ plot, width, format, categories, label, step }: {
  plot: ReturnType<typeof usePlot>; width: number; format: (n: number) => string;
  categories: string[]; label: (c: string) => string; step: number; bandX?: (i: number) => number;
}) {
  const { pad, plotW, y, ticks } = plot;
  const band = plotW / categories.length;
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "var(--viz-axis)" : "var(--viz-grid)"} strokeWidth={1} />
          <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize={10.5} fill="var(--viz-ink-2)">{format(t)}</text>
        </g>
      ))}
      {categories.map((c, i) => (i % step === 0 ? (
        <text key={c} x={pad.l + band * i + band / 2} y={plot.pad.t + plot.plotH + 17} textAnchor="middle" fontSize={10.5} fill="var(--viz-ink-2)">{label(c)}</text>
      ) : null))}
    </g>
  );
}

/* ── الأعمدة: مجمّعة أو مكدّسة، وتقبل القيم السالبة (الربح) ── */
export function ColumnChart({
  categories, series, stacked = false, height = 230, format = compact, categoryLabel = (c) => c,
  ariaLabel, signColors, tipFormat = (n: number) => money(n, 2),
}: PlotBase & { stacked?: boolean; signColors?: { pos: string; neg: string }; tipFormat?: (n: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const w = Math.max(width, 240);
  const plot = usePlot(categories, series, stacked, w, height, !!signColors || series.some((s) => s.values.some((v) => v < 0)), format);
  const { pad, plotW, y } = plot;
  const band = plotW / Math.max(1, categories.length);
  const step = Math.max(1, Math.ceil(categories.length / Math.max(1, Math.floor(plotW / 54))));
  const n = series.length;
  const gap = 2;
  const barW = stacked ? Math.min(24, band * 0.62) : Math.min(24, (band * 0.7) / n - gap);
  const zero = y(0);
  return (
    <div ref={ref} className="relative" dir="ltr">
      <svg width={w} height={height} role="img" aria-label={ariaLabel} onPointerLeave={() => setActive(null)}>
        <Axes plot={plot} width={w} format={format} categories={categories} label={categoryLabel} step={step} />
        {categories.map((c, i) => {
          const cx = pad.l + band * i + band / 2;
          let pos = 0, neg = 0;
          return (
            <g key={c}>
              {active === i && <rect x={pad.l + band * i} y={pad.t} width={band} height={plot.plotH} fill="var(--viz-ink)" opacity={0.045} />}
              {series.map((s, si) => {
                const v = s.values[i];
                if (!v) return null;
                const color = signColors ? (v >= 0 ? signColors.pos : signColors.neg) : s.color ?? SERIES_COLORS[si % 8];
                let x: number, y0: number, y1: number;
                if (stacked) {
                  x = cx - barW / 2;
                  if (v >= 0) { y0 = y(pos + v); y1 = y(pos); pos += v; } else { y0 = y(neg); y1 = y(neg + v); neg += v; }
                } else {
                  x = cx - (n * (barW + gap) - gap) / 2 + si * (barW + gap);
                  y0 = v >= 0 ? y(v) : zero; y1 = v >= 0 ? zero : y(v);
                }
                const h = Math.max(1, y1 - y0 - (stacked ? gap : 0));
                const lastPos = stacked && v >= 0 && series.slice(si + 1).every((o) => !(o.values[i] > 0));
                const lastNeg = stacked && v < 0 && series.slice(si + 1).every((o) => !(o.values[i] < 0));
                const round = stacked ? lastPos || lastNeg : true;
                const d = round ? barPath(x, y0, barW, h, 4, v >= 0) : `M${x},${y0}h${barW}v${h}h${-barW}Z`;
                return <path key={si} d={d} fill={color} />;
              })}
              <rect x={pad.l + band * i} y={pad.t} width={band} height={plot.plotH} fill="transparent" tabIndex={0}
                aria-label={`${categoryLabel(c)}: ${series.map((s) => `${s.name} ${tipFormat(s.values[i])}`).join("، ")}`}
                onPointerMove={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                style={{ outline: "none" }} />
            </g>
          );
        })}
      </svg>
      {active !== null && (
        <Tip x={pad.l + band * active + band / 2} width={w} title={categoryLabel(categories[active])}
          rows={series.map((s, si) => ({ name: s.name, value: tipFormat(s.values[active]), color: s.color ?? SERIES_COLORS[si % 8] }))} />
      )}
    </div>
  );
}

/* ── الخطوط (مع مساحة اختيارية) ── */
export function LineChart({
  categories, series, height = 230, format = compact, categoryLabel = (c) => c, ariaLabel,
  area = false, tipFormat = (n: number) => money(n, 2),
}: PlotBase & { area?: boolean; tipFormat?: (n: number) => string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const uid = useId();
  const w = Math.max(width, 240);
  const plot = usePlot(categories, series, false, w, height, false, format);
  const { pad, plotW, y } = plot;
  const band = plotW / Math.max(1, categories.length);
  const step = Math.max(1, Math.ceil(categories.length / Math.max(1, Math.floor(plotW / 54))));
  const px = (i: number) => pad.l + band * i + band / 2;
  const path = (s: Series) => s.values.map((v, i) => `${i ? "L" : "M"}${px(i)},${y(v)}`).join("");
  const last = categories.length - 1;
  return (
    <div ref={ref} className="relative" dir="ltr">
      <svg width={w} height={height} role="img" aria-label={ariaLabel} onPointerLeave={() => setActive(null)}
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          setActive(Math.min(last, Math.max(0, Math.floor((e.clientX - r.left - pad.l) / band))));
        }}>
        <Axes plot={plot} width={w} format={format} categories={categories} label={categoryLabel} step={step} />
        {series.map((s, si) => {
          const color = s.color ?? SERIES_COLORS[si % 8];
          return (
            <g key={s.name}>
              {area && series.length === 1 && (
                <path d={`${path(s)}L${px(last)},${y(0)}L${px(0)},${y(0)}Z`} fill={color} opacity={0.1} />
              )}
              <path d={path(s)} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            </g>
          );
        })}
        {active !== null && <line x1={px(active)} x2={px(active)} y1={pad.t} y2={pad.t + plot.plotH} stroke="var(--viz-axis)" strokeWidth={1} />}
        {series.map((s, si) => {
          const i = active ?? last;
          if (i < 0) return null;
          return <circle key={`${uid}${si}`} cx={px(i)} cy={y(s.values[i])} r={4} fill={s.color ?? SERIES_COLORS[si % 8]} stroke="var(--viz-surface)" strokeWidth={2} />;
        })}
        {categories.map((c, i) => (
          <rect key={c} x={pad.l + band * i} y={pad.t} width={band} height={plot.plotH} fill="transparent" tabIndex={0}
            aria-label={`${categoryLabel(c)}: ${series.map((s) => `${s.name} ${tipFormat(s.values[i])}`).join("، ")}`}
            onFocus={() => setActive(i)} onBlur={() => setActive(null)} style={{ outline: "none" }} />
        ))}
      </svg>
      {active !== null && (
        <Tip x={px(active)} width={w} title={categoryLabel(categories[active])}
          rows={series.map((s, si) => ({ name: s.name, value: tipFormat(s.values[active]), color: s.color ?? SERIES_COLORS[si % 8] }))} />
      )}
    </div>
  );
}

/* ── أشرطة مرتّبة: المقارنة الدقيقة بين أجزاء الكل ── */
export function RankedBars({
  rows, format = (n: number) => money(n), color = "var(--viz-1)", emptyText = "لا بيانات في هذه الفترة", sub,
}: {
  rows: { name: string; value: number; count?: number }[]; format?: (n: number) => string;
  color?: string; emptyText?: string; sub?: (r: { name: string; value: number; count?: number }) => string | undefined;
}) {
  if (!rows.length) return <p className="py-6 text-center text-sm" style={{ color: "var(--viz-ink-2)" }}>{emptyText}</p>;
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} title={`${r.name}: ${format(r.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-xs">
            <span className="min-w-0 truncate font-medium" style={{ color: "var(--viz-ink)" }}>
              {r.name}
              {sub?.(r) && <span className="mr-1.5 font-normal" style={{ color: "var(--viz-ink-2)" }}>{sub(r)}</span>}
            </span>
            <strong className="shrink-0 tabular-nums" style={{ color: "var(--viz-ink)" }} dir="ltr">{format(r.value)}</strong>
          </div>
          <div className="h-2 rounded-full" style={{ background: "var(--viz-grid)" }}>
            <div className="h-2 rounded-full" style={{ width: `${Math.max(1.5, (Math.abs(r.value) / max) * 100)}%`, background: r.value < 0 ? "var(--viz-8)" : color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ── شريط مقسَّم: كل واحد مجزَّأ إلى أجزاء ── */
export function SegmentedBar({
  parts, format = (n: number) => money(n), tall = true,
}: { parts: { name: string; value: number; color: string }[]; format?: (n: number) => string; tall?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const live = parts.filter((p) => p.value > 0);
  const total = live.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="py-4 text-center text-sm" style={{ color: "var(--viz-ink-2)" }}>لا بيانات في هذه الفترة</p>;
  return (
    <div>
      <div ref={ref} className="flex" dir="ltr" style={{ gap: 2, height: tall ? 28 : 8 }} role="img"
        aria-label={live.map((p) => `${p.name} ${Math.round((p.value / total) * 100)}%`).join("، ")}>
        {live.map((p) => {
          const share = (p.value / total) * 100;
          const fits = tall && (share / 100) * width >= 52;
          return (
            <div key={p.name} title={`${p.name}: ${format(p.value)} (${Math.round(share)}%)`} tabIndex={0}
              onPointerEnter={() => setHover(p.name)} onPointerLeave={() => setHover(null)}
              className="flex items-center overflow-hidden text-[11px] font-bold text-white"
              style={{ width: `${share}%`, background: p.color, borderRadius: tall ? 4 : 999, paddingInline: fits ? 8 : 0, opacity: hover && hover !== p.name ? 0.6 : 1, color: p.color === "var(--viz-4)" ? "#0b0b0b" : "#fff" }}>
              {fits && `${Math.round(share)}%`}
            </div>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs" style={{ color: "var(--viz-ink-2)" }}>
        {live.map((p) => (
          <li key={p.name} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />
            {p.name}
            <strong className="tabular-nums" style={{ color: "var(--viz-ink)" }} dir="ltr">{format(p.value)}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── مقياس نسبة واحدة ── */
export function Meter({ value, max = 100, label, color = "var(--viz-1)", format = (n: number) => `${Math.round(n)}%` }: {
  value: number; max?: number; label?: string; color?: string; format?: (n: number) => string;
}) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  return (
    <div>
      {label && (
        <div className="mb-1 flex items-baseline justify-between text-xs">
          <span style={{ color: "var(--viz-ink-2)" }}>{label}</span>
          <strong className="tabular-nums" style={{ color: "var(--viz-ink)" }} dir="ltr">{format(value)}</strong>
        </div>
      )}
      <div className="h-2.5 rounded-full" style={{ background: "var(--viz-track)" }} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
        <div className="h-2.5 rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

/* ── خط مصغّر ── */
export function Sparkline({ values, color = "var(--viz-1)" }: { values: number[]; color?: string }) {
  if (values.length < 2 || values.every((v) => v === 0)) return null;
  const w = 84, h = 26, max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (w - 6) + 3, h - 4 - ((v - min) / span) * (h - 8)]);
  return (
    <svg width={w} height={h} aria-hidden>
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join("")} fill="none" stroke="var(--viz-axis)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={3.5} fill={color} stroke="var(--viz-surface)" strokeWidth={2} />
    </svg>
  );
}

/* ── بطاقة رقم ── */
export function StatTile({ label, value, unit = "ريال", hint, trend, tone, hero = false }: {
  label: string; value: string; unit?: string; hint?: React.ReactNode; trend?: number[];
  tone?: "good" | "bad" | "warn"; hero?: boolean;
}) {
  const color = tone === "good" ? "var(--viz-good)" : tone === "bad" ? "var(--viz-bad)" : tone === "warn" ? "var(--viz-warn)" : "var(--viz-ink)";
  return (
    <div className={cn("viz-fade rounded-2xl border border-slate-200/80 bg-white p-4", hero && "sm:col-span-2")}>
      <p className="text-xs font-semibold" style={{ color: "var(--viz-ink-2)" }}>{label}</p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="font-extrabold leading-tight" style={{ color, fontSize: hero ? 36 : 22 }} dir="ltr">
          <span className="tabular-nums">{value}</span>
          {unit && <span className="mr-1 text-xs font-semibold" style={{ color: "var(--viz-ink-2)" }}> {unit}</span>}
        </p>
        {trend && <Sparkline values={trend} />}
      </div>
      {hint && <div className="mt-1.5 text-[11px] leading-5" style={{ color: "var(--viz-ink-2)" }}>{hint}</div>}
    </div>
  );
}

/* ── جدول بياناتي مرتّب مع بحث وتصفّح ── */
export interface Column<T> {
  key: string; label: string; align?: "start" | "end";
  render?: (row: T) => React.ReactNode; sort?: (row: T) => number | string;
}

export function DataTable<T>({ rows, columns, search, pageSize = 10, empty = "لا توجد بيانات", rowKey, initialSort }: {
  rows: T[]; columns: Column<T>[]; search?: (row: T) => string; pageSize?: number; empty?: string;
  rowKey: (row: T) => string; initialSort?: { key: string; desc?: boolean };
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState(initialSort ?? null);
  const [page, setPage] = useState(1);
  const shown = useMemo(() => {
    let out = rows;
    if (q.trim() && search) { const t = q.trim().toLowerCase(); out = out.filter((r) => search(r).toLowerCase().includes(t)); }
    const col = columns.find((c) => c.key === sort?.key);
    if (col?.sort) {
      const f = col.sort;
      out = [...out].sort((a, b) => {
        const x = f(a), y = f(b);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ar");
        return sort?.desc ? -c : c;
      });
    }
    return out;
  }, [rows, q, sort, columns, search]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const cur = Math.min(page, pages);
  const slice = shown.slice((cur - 1) * pageSize, cur * pageSize);
  return (
    <div>
      {search && (
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="بحث…" aria-label="بحث في الجدول"
          className="mb-3 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm sm:w-72" />
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200/80">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs" style={{ color: "var(--viz-ink-2)" }}>
              {columns.map((c) => (
                <th key={c.key} className={cn("px-3 py-2.5 font-semibold", c.align === "end" ? "text-left" : "text-right")}>
                  {c.sort ? (
                    <button type="button" className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                      onClick={() => { setSort((s) => (s?.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: true })); setPage(1); }}>
                      {c.label}{sort?.key === c.key && <span aria-hidden>{sort.desc ? "▼" : "▲"}</span>}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.length === 0 && <tr><td colSpan={columns.length} className="px-3 py-8 text-center text-slate-400">{empty}</td></tr>}
            {slice.map((r) => (
              <tr key={rowKey(r)} className="border-t border-slate-100 hover:bg-slate-50/70">
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-2.5", c.align === "end" ? "text-left tabular-nums" : "text-right")} dir={c.align === "end" ? "ltr" : undefined}>
                    {c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? "")}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-xs" style={{ color: "var(--viz-ink-2)" }}>
          <span>{shown.length.toLocaleString("en-US")} صف</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={cur <= 1} onClick={() => setPage(cur - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">السابق</button>
            <span className="tabular-nums">{cur} / {pages}</span>
            <button type="button" disabled={cur >= pages} onClick={() => setPage(cur + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">التالي</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── إطار الرسم: عنوان، مفتاح، وجدول بديل لكل رسم ── */
export function ChartCard({ title, subtitle, legend, table, children, className, note }: {
  title: string; subtitle?: string; legend?: { name: string; color: string }[];
  table?: { head: string[]; rows: (string | number)[][] }; children: React.ReactNode; className?: string; note?: React.ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={cn("viz-fade rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5", className)}>
      <header className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold" style={{ color: "var(--viz-ink)" }}>{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs" style={{ color: "var(--viz-ink-2)" }}>{subtitle}</p>}
        </div>
        {table && (
          <button type="button" onClick={() => setAsTable((v) => !v)} aria-pressed={asTable}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            {asTable ? <BarChart3 size={13} /> : <Table2 size={13} />}{asTable ? "الرسم" : "جدول"}
          </button>
        )}
      </header>
      {legend && legend.length > 1 && !asTable && <div className="mb-2"><Legend items={legend} /></div>}
      {asTable && table ? (
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200/80">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50"><tr>{table.head.map((h) => <th key={h} className="px-3 py-2 text-right font-semibold" style={{ color: "var(--viz-ink-2)" }}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => (
              <tr key={i} className="border-t border-slate-100">{r.map((c, j) => <td key={j} className={cn("px-3 py-1.5", j ? "text-left tabular-nums" : "text-right")} dir={j ? "ltr" : undefined}>{typeof c === "number" ? money(c, 2) : c}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      ) : children}
      {note && <p className="mt-3 text-[11px] leading-5" style={{ color: "var(--viz-ink-2)" }}>{note}</p>}
    </section>
  );
}

/** يبني جدول بديل لرسم زمني متعدد السلاسل */
export function seriesTable(categories: string[], series: Series[], label: (c: string) => string) {
  return { head: ["الفترة", ...series.map((s) => s.name)], rows: categories.map((c, i) => [label(c), ...series.map((s) => s.values[i])]) };
}

export function namedTable(head: [string, string], rows: { name: string; value: number }[]) {
  return { head: [...head], rows: rows.map((r) => [r.name, r.value]) };
}
