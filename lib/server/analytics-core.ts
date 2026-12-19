/* تجميع التحليلات — دوال نقية تأخذ مستندات خاماً وتُرجع أرقاماً جاهزة للرسم.

   القاعدة الحاكمة: كل رقم هنا يُحسب بالمعادلة نفسها التي تستخدمها الصفحة
   الأصلية له (ربحية الحفلات، منصرف المطعم، ملخص التعاقدات)، فلا يختلف رقم
   اللوحة عن رقم الصفحة. ولا يُجمَع مبلغ مرتين: مصروفات الحفلات تأتي من
   concert_expenses، وسندات الصرف المباشرة تُحتسب لغير الحفلات فقط. */

import type {
  AnalyticsRange, AnalyticsSectionKey, AnalyticsResponse, ConcertRow, ConcertsSection,
  ContractRow, ContractsSection, DepartmentKey, DepartmentTotals, ExpensesSection,
  InventorySection, MonthAmount, NamedAmount, OverviewSection, ProfitRow, ProfitSection,
  RestaurantSection,
} from "@/lib/analytics-types";
import { normalizeStatus } from "@/lib/concert-status";
import { eventDateString } from "@/lib/event-date";

type Doc = Record<string, unknown> & { id: string };

export interface RawAnalyticsData {
  concerts: Doc[];
  payments: Doc[];
  outgoing: Doc[];
  concertExpenses: Doc[];
  incoming: Doc[];
  damage: Doc[];
  contracts: Doc[];
  contractDays: Doc[];
  costItems: Doc[];
  vouchers: Doc[];
  defaultVat: number;
}

export interface AnalyticsPlan {
  sections: Set<AnalyticsSectionKey>;
  /** هل يرى الربح (ويحتاج حينها تكاليف الحفلات حتى داخل قسم الحفلات)؟ */
  profit: boolean;
  detail: boolean;
  today: string;
}

export const r2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function monthOf(date: string) { return /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : ""; }

/** كل أشهر الفترة بلا فجوات، حتى تظهر الأشهر الفارغة صفراً لا اختفاءً */
export function monthsBetween(from: string, to: string, cap = 36): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4), m = +from.slice(5, 7);
  const ey = +to.slice(0, 4), em = +to.slice(5, 7);
  while ((y < ey || (y === ey && m <= em)) && out.length < cap) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

function monthSeries(months: string[], pairs: [string, number][]): MonthAmount[] {
  const map = new Map<string, number>();
  for (const [month, value] of pairs) if (month) map.set(month, (map.get(month) ?? 0) + value);
  return months.map((month) => ({ month, value: r2(map.get(month) ?? 0) }));
}

function ranked(map: Map<string, { value: number; count: number }>, top: number): NamedAmount[] {
  return [...map.entries()]
    .map(([name, v]) => ({ name, value: r2(v.value), count: v.count }))
    .filter((r) => r.value !== 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, top);
}

function add(map: Map<string, { value: number; count: number }>, key: string, value: number) {
  const cur = map.get(key) ?? { value: 0, count: 0 };
  cur.value += value; cur.count += 1;
  map.set(key, cur);
}

/* ── اقتصاديات الحفلة: نفس معادلة صفحة الربحية حرفاً بحرف ── */
interface Economics {
  gross: number; net: number; vat: number; hall: number; raw: number;
  expenses: number; costs: number; profit: number; refund: number;
}

function hallCost(c: Doc): number {
  const type = c.hallCostType, value = num(c.hallCostValue);
  if (!type || !value) return 0;
  return type === "percentage" ? (num(c.price) * value) / 100 : value;
}

function expenseNet(e: Doc, vatRate: number): number {
  if (typeof e.snapshotNetAmount === "number") return e.snapshotNetAmount;
  const amount = num(e.amount);
  if (!e.vatIncluded) return amount;
  return r2(amount / (1 + vatRate / 100));
}

export function buildEconomics(raw: RawAnalyticsData) {
  const rawByConcert = new Map<string, number>();
  for (const o of raw.outgoing) {
    const id = str(o.concertId);
    if (id) rawByConcert.set(id, (rawByConcert.get(id) ?? 0) + num(o.totalCost));
  }
  const vatByConcert = new Map(raw.concerts.map((c) => [c.id, c.vatRate == null ? raw.defaultVat : num(c.vatRate)]));
  const expByConcert = new Map<string, number>();
  for (const e of raw.concertExpenses) {
    const id = str(e.concertId);
    if (!id) continue;
    expByConcert.set(id, (expByConcert.get(id) ?? 0) + expenseNet(e, vatByConcert.get(id) ?? raw.defaultVat));
  }
  const of = (c: Doc): Economics => {
    const vatRate = c.vatRate == null ? raw.defaultVat : num(c.vatRate);
    const gross = num(c.price);
    const net = r2(gross / (1 + vatRate / 100));
    const hall = hallCost(c);
    const rawCost = rawByConcert.get(c.id) ?? 0;
    // إيجار الموارد الخارجية يُحتسب ضمن مصاريف الحفلة كما في صفحة الربحية
    const expenses = (expByConcert.get(c.id) ?? 0) + num(c.externalItemsCost);
    const costs = hall + rawCost + expenses;
    return {
      gross, net, vat: r2(gross - net), hall: r2(hall), raw: r2(rawCost),
      expenses: r2(expenses), costs: r2(costs), profit: r2(net - costs), refund: num(c.refundAmount),
    };
  };
  return { of };
}

function concertDate(c: Doc) { return eventDateString(c.date); }
const inRange = (d: string, r: AnalyticsRange) => d !== "" && d >= r.from && d <= r.to;

/* ── الحفلات ── */
export function concertsSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan): ConcertsSection {
  const eco = buildEconomics(raw);
  const all = raw.concerts.filter((c) => inRange(concertDate(c), range));
  const active = all.filter((c) => normalizeStatus(str(c.status)) !== "cancelled");
  let gross = 0, net = 0, vat = 0, collected = 0, overdueAmount = 0, overdueCount = 0, people = 0;
  const byStatus = new Map<string, { count: number; gross: number }>();
  const booked: [string, number][] = [], bookedCount: [string, number][] = [];
  const clients = new Map<string, { value: number; count: number }>();
  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  const rows: ConcertRow[] = [];

  for (const c of all) {
    const status = normalizeStatus(str(c.status));
    const e = eco.of(c);
    const s = byStatus.get(status) ?? { count: 0, gross: 0 };
    s.count++; s.gross += status === "cancelled" ? 0 : e.gross;
    byStatus.set(status, s);
    if (status === "cancelled") continue;
    const date = concertDate(c);
    const paid = num(c.deposit);
    const remaining = Math.max(0, e.gross - paid);
    const overdue = remaining > 0 && date < plan.today;
    gross += e.gross; net += e.net; vat += e.vat; collected += paid;
    if (overdue) { overdueAmount += remaining; overdueCount++; }
    const count = parseInt(str(c.peopleCount).replace(/[^\d]/g, ""), 10);
    if (Number.isFinite(count) && count > 0 && count < 100000) people += count;
    booked.push([monthOf(date), e.gross]); bookedCount.push([monthOf(date), 1]);
    add(clients, str(c.clientName).trim() || "بلا عميل", e.gross);
    const wd = new Date(date + "T00:00:00Z").getUTCDay();
    if (!Number.isNaN(wd)) weekdays[wd]++;
    if (plan.detail) {
      rows.push({
        id: c.id, number: c.concertNumber == null ? null : num(c.concertNumber),
        name: str(c.name), client: str(c.clientName), date, status,
        gross: r2(e.gross), net: r2(e.net), collected: r2(paid), remaining: r2(remaining), overdue,
        ...(plan.profit ? { costs: e.costs, profit: e.profit, margin: e.net > 0 ? Math.round((e.profit / e.net) * 100) : 0 } : {}),
      });
    }
  }

  const payments = raw.payments.filter((p) => inRange(str(p.date), range));
  const methods = new Map<string, { value: number; count: number }>();
  const labels: Record<string, string> = { cash: "نقدي", bank_transfer: "تحويل بنكي", card: "شبكة" };
  for (const p of payments) {
    const m = str(p.method);
    const key = m === "card" ? (str(p.cardType) === "mada" ? "شبكة — مدى" : str(p.cardType) === "visa" ? "شبكة — فيزا" : "شبكة") : labels[m] ?? "أخرى";
    add(methods, key, num(p.amount));
  }

  rows.sort((a, b) => b.date.localeCompare(a.date));
  return {
    kpis: {
      count: active.length, gross: r2(gross), net: r2(net), vat: r2(vat),
      collected: r2(collected), remaining: r2(gross - collected),
      collectionRate: gross > 0 ? Math.round((collected / gross) * 100) : 0,
      overdueAmount: r2(overdueAmount), overdueCount,
      average: active.length ? r2(gross / active.length) : 0,
      cancelledCount: all.length - active.length, people,
    },
    byStatus: (["planned", "confirmed", "completed", "cancelled"] as const)
      .map((status) => ({ status, count: byStatus.get(status)?.count ?? 0, gross: r2(byStatus.get(status)?.gross ?? 0) })),
    booked: monthSeries(months, booked),
    bookedCount: monthSeries(months, bookedCount),
    collections: monthSeries(months, payments.map((p) => [monthOf(str(p.date)), num(p.amount)])),
    byMethod: ranked(methods, 6),
    topClients: ranked(clients, 10),
    weekdays,
    rows: plan.detail ? rows.slice(0, 400) : null,
    rowsTruncated: rows.length > 400,
  };
}

/* ── المطعم ── */
export function restaurantSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan): RestaurantSection {
  const out = raw.outgoing.filter((o) => str(o.channel) === "restaurant" && inRange(str(o.dispenseDate), range));
  const vouchers = raw.vouchers.filter((v) => inRange(str(v.date), range) && Array.isArray(v.targetKeys) && (v.targetKeys as string[]).includes("restaurant:restaurant"));
  const voucherAmount = (v: Doc) => ((v.allocations as { net?: number }[] | undefined) ?? []).reduce((s, a) => s + num(a.net), 0) / 100;

  const stockTotal = out.reduce((s, o) => s + num(o.totalCost), 0);
  const voucherTotal = vouchers.reduce((s, v) => s + voucherAmount(v), 0);
  const stockM = monthSeries(months, out.map((o) => [monthOf(str(o.dispenseDate)), num(o.totalCost)]));
  const vouM = monthSeries(months, vouchers.map((v) => [monthOf(str(v.date)), voucherAmount(v)]));

  const dept = new Map<string, { value: number; count: number }>();
  const items = new Map<string, { name: string; barcode: string; unit: string; qty: number; value: number }>();
  for (const o of out) {
    add(dept, str(o.departmentName) || "بلا قسم", num(o.totalCost));
    const barcode = str(o.itemBarcode);
    const cur = items.get(barcode) ?? { name: str(o.itemName), barcode, unit: str(o.unit), qty: 0, value: 0 };
    cur.qty += num(o.quantity) - num(o.returnedQty); cur.value += num(o.totalCost);
    items.set(barcode, cur);
  }
  const total = stockTotal + voucherTotal;
  const activeMonths = stockM.filter((m, i) => m.value + vouM[i].value > 0).length;

  // الأسبوع: أحدث 12 أسبوعاً ضمن الفترة، بيوم بداية الأسبوع (الأحد)
  const weekly = new Map<string, number>();
  for (const o of out) {
    const d = new Date(str(o.dispenseDate) + "T00:00:00Z");
    if (Number.isNaN(d.getTime())) continue;
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    const key = d.toISOString().slice(0, 10);
    weekly.set(key, (weekly.get(key) ?? 0) + num(o.totalCost));
  }
  return {
    kpis: {
      total: r2(total), stock: r2(stockTotal), vouchers: r2(voucherTotal), operations: out.length,
      items: items.size, monthlyAverage: activeMonths ? r2(total / activeMonths) : 0,
    },
    monthly: months.map((month, i) => ({ month, stock: stockM[i].value, vouchers: vouM[i].value })),
    byDepartment: ranked(dept, 8),
    topItems: plan.detail ? [...items.values()].map((i) => ({ ...i, qty: r2(i.qty), value: r2(i.value) }))
      .sort((a, b) => b.value - a.value).slice(0, 25) : null,
    weekly: [...weekly.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([month, value]) => ({ month, value: r2(value) })),
  };
}

/* ── التعاقدات ── */
export function contractsSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan): ContractsSection {
  const days = raw.contractDays.filter((d) => inRange(str(d.date), range));
  const totals = (d: Doc) => (d.totals ?? {}) as Record<string, unknown>;
  const per = new Map<string, { sales: number; collected: number; cost: number; expenses: number; days: number; variance: number }>();
  const methods = { "تحويل بنكي": 0, "مدى": 0, "فيزا": 0, "نقدي": 0 };
  for (const d of days) {
    const id = str(d.contractId);
    const t = totals(d);
    const cur = per.get(id) ?? { sales: 0, collected: 0, cost: 0, expenses: 0, days: 0, variance: 0 };
    cur.sales += num(t.sales); cur.collected += num(t.collected); cur.cost += num(t.cost);
    cur.expenses += num(t.expenses); cur.days++; cur.variance += num(t.variance);
    per.set(id, cur);
    const c = (d.collections ?? {}) as Record<string, unknown>;
    methods["تحويل بنكي"] += num(c.bank_transfer); methods["مدى"] += num(c.mada);
    methods["فيزا"] += num(c.visa); methods["نقدي"] += num(c.cash);
  }
  const rows: ContractRow[] = raw.contracts.map((c) => {
    const p = per.get(c.id) ?? { sales: 0, collected: 0, cost: 0, expenses: 0, days: 0, variance: 0 };
    return {
      id: c.id, number: c.contractNumber == null ? null : num(c.contractNumber), name: str(c.name), status: str(c.status),
      agreed: r2(num(c.totalValue)), sales: r2(p.sales), collected: r2(p.collected), cost: r2(p.cost),
      expenses: r2(p.expenses), net: r2(p.sales - p.cost - p.expenses), days: p.days, variance: r2(p.variance),
    };
  }).filter((r) => r.days > 0 || r.status === "active");

  const sum = (f: (r: ContractRow) => number) => r2(rows.reduce((s, r) => s + f(r), 0));
  const sales = monthSeries(months, days.map((d) => [monthOf(str(d.date)), num(totals(d).sales)]));
  const cost = monthSeries(months, days.map((d) => [monthOf(str(d.date)), num(totals(d).cost) + num(totals(d).expenses)]));
  return {
    kpis: {
      active: raw.contracts.filter((c) => str(c.status) === "active").length, total: raw.contracts.length,
      agreed: r2(raw.contracts.filter((c) => str(c.status) !== "cancelled").reduce((s, c) => s + num(c.totalValue), 0)),
      sales: sum((r) => r.sales), collected: sum((r) => r.collected), cost: sum((r) => r.cost),
      expenses: sum((r) => r.expenses), net: sum((r) => r.net), days: days.length, variance: sum((r) => r.variance),
    },
    monthly: months.map((month, i) => ({ month, sales: sales[i].value, cost: cost[i].value })),
    byMethod: Object.entries(methods).map(([name, value]) => ({ name, value: r2(value) })).filter((m) => m.value !== 0).sort((a, b) => b.value - a.value),
    topContracts: rows.filter((r) => r.sales > 0).sort((a, b) => b.sales - a.sales).slice(0, 10).map((r) => ({ name: r.name, value: r.sales, count: r.days })),
    rows: plan.detail ? rows.sort((a, b) => b.sales - a.sales).slice(0, 200) : null,
  };
}

/* ── المخزون والمشتريات ── */
export function inventorySection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan): InventorySection {
  const incoming = raw.incoming.filter((i) => inRange(str(i.invoiceDate), range));
  const damage = raw.damage.filter((d) => inRange(str(d.damageDate), range));
  const balance = (i: Doc) => num(i.totalIn) - num(i.totalOut);
  const stocked = raw.costItems.filter((i) => balance(i) > 0);
  const stockValue = stocked.reduce((s, i) => s + num(i.totalInValue), 0);
  const low = raw.costItems
    .filter((i) => num(i.minimumStock) > 0 && balance(i) <= num(i.minimumStock))
    .map((i) => ({ name: str(i.name), unit: str(i.unit), balance: r2(balance(i)), minimum: r2(num(i.minimumStock)) }))
    .sort((a, b) => a.balance / a.minimum - b.balance / b.minimum);
  const suppliers = new Map<string, { value: number; count: number }>();
  for (const i of incoming) add(suppliers, str(i.supplierName) || "بلا مورد", num(i.totalBeforeVat));
  const damaged = new Map<string, { value: number; count: number }>();
  const reasons = new Map<string, { value: number; count: number }>();
  for (const d of damage) {
    add(damaged, str(d.itemName), num(d.totalCost));
    add(reasons, str(d.reason).trim() || "بلا سبب", num(d.totalCost));
  }
  const invoices = new Set(incoming.map((i) => str(i.invoiceId) || str(i.invoiceNumber)).filter(Boolean));
  return {
    kpis: {
      stockValue: r2(stockValue), items: raw.costItems.length, lowStock: low.length,
      purchases: r2(incoming.reduce((s, i) => s + num(i.totalBeforeVat), 0)),
      damage: r2(damage.reduce((s, d) => s + num(d.totalCost), 0)), purchaseInvoices: invoices.size,
    },
    purchases: monthSeries(months, incoming.map((i) => [monthOf(str(i.invoiceDate)), num(i.totalBeforeVat)])),
    damage: monthSeries(months, damage.map((d) => [monthOf(str(d.damageDate)), num(d.totalCost)])),
    suppliers: ranked(suppliers, 8),
    topValue: plan.detail ? stocked.map((i) => ({ name: str(i.name), unit: str(i.unit), balance: r2(balance(i)), value: r2(num(i.totalInValue)) }))
      .sort((a, b) => b.value - a.value).slice(0, 10) : [],
    low: plan.detail ? low.slice(0, 20) : [],
    damagedItems: ranked(damaged, 8),
    damageReasons: ranked(reasons, 6),
  };
}

/* ── المصروفات ── */
export function expensesSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[]): ExpensesSection {
  const vatByConcert = new Map(raw.concerts.map((c) => [c.id, c.vatRate == null ? raw.defaultVat : num(c.vatRate)]));
  const exp = raw.concertExpenses.filter((e) => inRange(str(e.invoiceDate), range));
  // سندات الحفلات تُسجَّل أصلاً في concert_expenses، فلا تُعدّ هنا ثانية
  const vouchers = raw.vouchers.filter((v) => inRange(str(v.date), range) && str(v.department) !== "concerts");
  const voucherNet = (v: Doc) => num(v.net) / 100;
  const byKind = { transport: [] as [string, number][], labor: [] as [string, number][], other: [] as [string, number][] };
  const byType = new Map<string, { value: number; count: number }>();
  const recipients = new Map<string, { value: number; count: number }>();
  let concertTotal = 0;
  for (const e of exp) {
    const net = expenseNet(e, vatByConcert.get(str(e.concertId)) ?? raw.defaultVat);
    const kind = (["transport", "labor"].includes(str(e.kind)) ? str(e.kind) : "other") as keyof typeof byKind;
    byKind[kind].push([monthOf(str(e.invoiceDate)), net]);
    add(byType, str(e.type) || "غير محدد", net);
    if (str(e.supplierName)) add(recipients, str(e.supplierName), net);
    concertTotal += net;
  }
  const dept = new Map<string, { value: number; count: number }>();
  const names: Record<string, string> = { general: "عام", restaurant: "المطعم", contracts: "التعاقدات" };
  let voucherTotal = 0;
  for (const v of vouchers) {
    add(dept, names[str(v.department)] ?? str(v.department), voucherNet(v));
    add(byType, str(v.type) || "غير محدد", voucherNet(v));
    if (str(v.recipient)) add(recipients, str(v.recipient), voucherNet(v));
    voucherTotal += voucherNet(v);
  }
  if (concertTotal) dept.set("الحفلات", { value: concertTotal, count: exp.length });
  const t = monthSeries(months, byKind.transport), l = monthSeries(months, byKind.labor), o = monthSeries(months, byKind.other);
  const vm = monthSeries(months, vouchers.map((v) => [monthOf(str(v.date)), voucherNet(v)]));
  const count = exp.length + vouchers.length;
  return {
    kpis: { total: r2(concertTotal + voucherTotal), concerts: r2(concertTotal), vouchers: r2(voucherTotal), count, average: count ? r2((concertTotal + voucherTotal) / count) : 0 },
    monthly: months.map((month, i) => ({ month, transport: t[i].value, labor: l[i].value, other: o[i].value, vouchers: vm[i].value })),
    byType: ranked(byType, 10),
    byDepartment: ranked(dept, 6),
    topRecipients: ranked(recipients, 8),
  };
}

/* ── الربحية ── */
export function profitSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan): ProfitSection {
  const eco = buildEconomics(raw);
  const all = raw.concerts.filter((c) => inRange(concertDate(c), range));
  const active = all.filter((c) => normalizeStatus(str(c.status)) !== "cancelled");
  const cancelled = all.filter((c) => normalizeStatus(str(c.status)) === "cancelled");
  const rows: ProfitRow[] = active.map((c) => {
    const e = eco.of(c);
    return {
      id: c.id, number: c.concertNumber == null ? null : num(c.concertNumber), name: str(c.name), client: str(c.clientName), date: concertDate(c),
      net: e.net, hall: e.hall, raw: e.raw, expenses: e.expenses, costs: e.costs, profit: e.profit,
      margin: e.net > 0 ? Math.round((e.profit / e.net) * 100) : 0,
    };
  });
  const sum = (f: (r: ProfitRow) => number) => r2(rows.reduce((s, r) => s + f(r), 0));
  const net = sum((r) => r.net), costs = sum((r) => r.costs);
  const cancelledLoss = r2(cancelled.reduce((s, c) => { const e = eco.of(c); return s + e.costs + e.refund; }, 0));
  const damage = r2(raw.damage.filter((d) => inRange(str(d.damageDate), range)).reduce((s, d) => s + num(d.totalCost), 0));
  const label = (r: ProfitRow) => (r.name || r.client || "حفلة") + (r.number != null ? ` #${r.number}` : "");
  const sorted = [...rows].sort((a, b) => b.profit - a.profit);
  const nm = monthSeries(months, rows.map((r) => [monthOf(r.date), r.net]));
  const cm = monthSeries(months, rows.map((r) => [monthOf(r.date), r.costs]));
  return {
    kpis: {
      net, costs, profit: r2(net - costs), margin: net > 0 ? Math.round(((net - costs) / net) * 100) : 0,
      hall: sum((r) => r.hall), raw: sum((r) => r.raw), expenses: sum((r) => r.expenses),
      cancelledLoss, damage, losingCount: rows.filter((r) => r.profit < 0).length, count: rows.length,
    },
    monthly: months.map((month, i) => ({ month, net: nm[i].value, costs: cm[i].value, profit: r2(nm[i].value - cm[i].value) })),
    best: plan.detail ? sorted.filter((r) => r.profit > 0).slice(0, 8).map((r) => ({ name: label(r), value: r.profit })) : [],
    worst: plan.detail ? [...sorted].reverse().filter((r) => r.profit < 0).slice(0, 8).map((r) => ({ name: label(r), value: r.profit })) : [],
    rows: plan.detail ? sorted.slice(0, 400) : null,
  };
}

/* ── النظرة الشاملة: مجموع كل قسم ومجموع الأقسام ── */
export function overviewSection(raw: RawAnalyticsData, range: AnalyticsRange, months: string[], plan: AnalyticsPlan, depts: Set<DepartmentKey>): OverviewSection {
  const eco = buildEconomics(raw);
  const monthly = new Map<string, { revenue: number; cost: number }>(months.map((m) => [m, { revenue: 0, cost: 0 }]));
  const bump = (date: string, revenue: number, cost: number) => {
    const cur = monthly.get(monthOf(date));
    if (cur) { cur.revenue += revenue; cur.cost += cost; }
  };
  const list: DepartmentTotals[] = [];
  const all: DepartmentKey[] = ["concerts", "restaurant", "contracts", "general"];

  if (depts.has("concerts")) {
    let revenue = 0, cost = 0;
    for (const c of raw.concerts.filter((x) => inRange(concertDate(x), range))) {
      const e = eco.of(c);
      if (normalizeStatus(str(c.status)) === "cancelled") { cost += e.costs + e.refund; bump(concertDate(c), 0, e.costs + e.refund); continue; }
      revenue += e.net; cost += e.costs; bump(concertDate(c), e.net, e.costs);
    }
    list.push({ key: "concerts", label: "الحفلات", revenue: r2(revenue), cost: r2(cost), profit: r2(revenue - cost) });
  }
  if (depts.has("restaurant")) {
    const r = restaurantSection(raw, range, months, { ...plan, detail: false });
    r.monthly.forEach((m) => bump(m.month + "-01", 0, m.stock + m.vouchers));
    // لا مبيعات مسجَّلة للمطعم في النظام، فلا إيراد ولا ربح — تكلفة فقط
    list.push({ key: "restaurant", label: "المطعم", revenue: null, cost: r.kpis.total, profit: null });
  }
  if (depts.has("contracts")) {
    const c = contractsSection(raw, range, months, { ...plan, detail: false });
    c.monthly.forEach((m) => bump(m.month + "-01", m.sales, m.cost));
    const direct = raw.vouchers.filter((v) => inRange(str(v.date), range) && str(v.department) === "contracts")
      .reduce((s, v) => s + num(v.net) / 100, 0);
    raw.vouchers.filter((v) => inRange(str(v.date), range) && str(v.department) === "contracts").forEach((v) => bump(str(v.date), 0, num(v.net) / 100));
    const cost = r2(c.kpis.cost + c.kpis.expenses + direct);
    list.push({ key: "contracts", label: "التعاقدات", revenue: c.kpis.sales, cost, profit: r2(c.kpis.sales - cost) });
  }
  if (depts.has("general")) {
    const generalVouchers = raw.vouchers.filter((v) => inRange(str(v.date), range) && str(v.department) === "general");
    generalVouchers.forEach((v) => bump(str(v.date), 0, num(v.net) / 100));
    const damage = raw.damage.filter((d) => inRange(str(d.damageDate), range));
    damage.forEach((d) => bump(str(d.damageDate), 0, num(d.totalCost)));
    const cost = r2(generalVouchers.reduce((s, v) => s + num(v.net) / 100, 0) + damage.reduce((s, d) => s + num(d.totalCost), 0));
    list.push({ key: "general", label: "عام (مصروفات وتالف)", revenue: null, cost, profit: null });
  }
  const revenue = r2(list.reduce((s, d) => s + (d.revenue ?? 0), 0));
  const cost = r2(list.reduce((s, d) => s + d.cost, 0));
  return {
    departments: list,
    totals: { revenue, cost, profit: r2(revenue - cost) },
    monthly: months.map((month) => ({ month, revenue: r2(monthly.get(month)!.revenue), cost: r2(monthly.get(month)!.cost) })),
    excluded: all.filter((d) => !depts.has(d)),
  };
}

export function computeAnalytics(raw: RawAnalyticsData, range: AnalyticsRange, plan: AnalyticsPlan, depts: Set<DepartmentKey>): Omit<AnalyticsResponse, "generatedAt" | "cached"> {
  const months = monthsBetween(range.from, range.to);
  const s = plan.sections;
  return {
    range, detail: plan.detail, allowed: [...s],
    ...(s.has("overview") ? { overview: overviewSection(raw, range, months, plan, depts) } : {}),
    ...(s.has("concerts") ? { concerts: concertsSection(raw, range, months, plan) } : {}),
    ...(s.has("restaurant") ? { restaurant: restaurantSection(raw, range, months, plan) } : {}),
    ...(s.has("contracts") ? { contracts: contractsSection(raw, range, months, plan) } : {}),
    ...(s.has("inventory") ? { inventory: inventorySection(raw, range, months, plan) } : {}),
    ...(s.has("expenses") ? { expenses: expensesSection(raw, range, months) } : {}),
    ...(s.has("profit") ? { profit: profitSection(raw, range, months, plan) } : {}),
  };
}
