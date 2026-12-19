import assert from "node:assert/strict";
import test from "node:test";
import { computeAnalytics, monthsBetween, type AnalyticsPlan, type RawAnalyticsData } from "./analytics-core";
import { needsFor } from "./analytics-data";
import type { AnalyticsSectionKey, DepartmentKey } from "../analytics-types";

const ts = (date: string) => ({ toDate: () => new Date(date + "T09:00:00+03:00") });
const range = { from: "2026-01-01", to: "2026-03-31" };
const all = new Set<AnalyticsSectionKey>(["overview", "concerts", "restaurant", "contracts", "inventory", "expenses", "profit"]);
const depts = new Set<DepartmentKey>(["concerts", "restaurant", "contracts", "general"]);
const plan = (over: Partial<AnalyticsPlan> = {}): AnalyticsPlan => ({ sections: all, profit: true, detail: true, today: "2026-03-10", ...over });

function raw(): RawAnalyticsData {
  return {
    defaultVat: 15,
    concerts: [
      // 1150 شامل الضريبة = 1000 قبلها
      { id: "c1", name: "حفلة أ", clientName: "عميل 1", concertNumber: 1, date: ts("2026-01-10"), price: 1150, deposit: 1150, status: "completed", vatRate: 15, hallCostType: "fixed", hallCostValue: 100 },
      { id: "c2", name: "حفلة ب", clientName: "عميل 2", concertNumber: 2, date: ts("2026-02-05"), price: 2300, deposit: 500, status: "confirmed", vatRate: 15 },
      { id: "c3", name: "ملغاة", clientName: "عميل 3", concertNumber: 3, date: ts("2026-02-20"), price: 9999, deposit: 0, status: "cancelled", refundAmount: 50 },
      { id: "c4", name: "خارج الفترة", clientName: "عميل 4", date: ts("2025-12-31"), price: 5000, deposit: 0, status: "confirmed" },
    ],
    payments: [
      { id: "p1", date: "2026-01-10", amount: 1150, method: "cash" },
      { id: "p2", date: "2026-02-06", amount: 500, method: "card", cardType: "mada" },
    ],
    outgoing: [
      { id: "o1", channel: "concerts", concertId: "c1", totalCost: 200, dispenseDate: "2026-01-09" },
      { id: "o2", channel: "restaurant", itemBarcode: "B1", itemName: "أرز", unit: "كيس", quantity: 10, returnedQty: 2, totalCost: 80, dispenseDate: "2026-01-15", departmentName: "المطبخ" },
      { id: "o3", channel: "restaurant", itemBarcode: "B2", itemName: "زيت", unit: "تنك", quantity: 1, totalCost: 120, dispenseDate: "2026-02-15", departmentName: "المطبخ" },
      { id: "o4", channel: "restaurant", itemBarcode: "B1", itemName: "أرز", unit: "كيس", quantity: 5, totalCost: 40, dispenseDate: "2025-11-01", departmentName: "المطبخ" },
    ],
    concertExpenses: [
      { id: "e1", concertId: "c1", amount: 115, vatIncluded: true, kind: "transport", type: "نقل", invoiceDate: "2026-01-10", supplierName: "ناقل" },
      { id: "e2", concertId: "c2", amount: 50, vatIncluded: false, kind: "labor", type: "عمالة", invoiceDate: "2026-02-05" },
    ],
    incoming: [{ id: "i1", invoiceDate: "2026-01-02", totalBeforeVat: 300, supplierName: "مورد 1", invoiceId: "inv1" }],
    damage: [{ id: "d1", damageDate: "2026-02-02", totalCost: 25, itemName: "أرز", reason: "تلف" }],
    contracts: [{ id: "k1", name: "مدرسة", status: "active", totalValue: 5000, contractNumber: 7 }],
    contractDays: [
      { id: "k1_1", contractId: "k1", date: "2026-01-12", totals: { sales: 400, collected: 380, cost: 150, expenses: 20, variance: -5 }, collections: { cash: 380 } },
      { id: "k1_2", contractId: "k1", date: "2026-04-12", totals: { sales: 999, collected: 999, cost: 1, expenses: 1 }, collections: {} },
    ],
    costItems: [
      { id: "B1", name: "أرز", unit: "كيس", totalIn: 20, totalOut: 18, totalInValue: 90, minimumStock: 5 },
      { id: "B2", name: "زيت", unit: "تنك", totalIn: 10, totalOut: 2, totalInValue: 400, minimumStock: 3 },
    ],
    vouchers: [
      { id: "v1", date: "2026-01-20", department: "restaurant", type: "صيانة", recipient: "فني", net: 5000, targetKeys: ["restaurant:restaurant"], allocations: [{ net: 5000 }] },
      { id: "v2", date: "2026-02-20", department: "general", type: "إيجار", recipient: "مالك", net: 20000, targetKeys: ["general:general"], allocations: [{ net: 20000 }] },
      { id: "v3", date: "2026-02-21", department: "concerts", type: "نقل", recipient: "ناقل", net: 9900, targetKeys: ["concerts:c1"], allocations: [{ net: 9900 }] },
    ],
  };
}

test("monthsBetween lists every month with no gaps and respects the cap", () => {
  assert.deepEqual(monthsBetween("2025-11-15", "2026-02-01"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
  assert.equal(monthsBetween("2020-01-01", "2026-12-31").length, 36);
});

test("concert totals use the profitability formula: net before VAT, cancelled excluded", () => {
  const out = computeAnalytics(raw(), range, plan(), depts);
  const c = out.concerts!;
  assert.equal(c.kpis.count, 2);
  assert.equal(c.kpis.gross, 3450);
  assert.equal(c.kpis.net, 3000);
  assert.equal(c.kpis.vat, 450);
  assert.equal(c.kpis.collected, 1650);
  assert.equal(c.kpis.remaining, 1800);
  assert.equal(c.kpis.collectionRate, 48);
  assert.equal(c.kpis.cancelledCount, 1);
  // حفلة ب (2026-02-05) متأخرة لأن تاريخها قبل اليوم وما زال عليها متبقٍ
  assert.equal(c.kpis.overdueCount, 1);
  assert.equal(c.kpis.overdueAmount, 1800);
  assert.deepEqual(c.byStatus.map((s) => s.count), [0, 1, 1, 1]);
  assert.deepEqual(c.booked.map((m) => m.value), [1150, 2300, 0]);
  assert.deepEqual(c.collections.map((m) => m.value), [1150, 500, 0]);
  assert.equal(c.byMethod.find((m) => m.name === "شبكة — مدى")?.value, 500);
});

test("profit per concert matches the profitability page and cancelled loss is separate", () => {
  const p = computeAnalytics(raw(), range, plan(), depts).profit!;
  const row = p.rows!.find((r) => r.id === "c1")!;
  // إيراد 1000 − (قاعة 100 + خامات 200 + مصروف 115 شامل الضريبة = 100) = 600
  assert.equal(row.net, 1000);
  assert.equal(row.hall, 100);
  assert.equal(row.raw, 200);
  assert.equal(row.expenses, 100);
  assert.equal(row.profit, 600);
  assert.equal(row.margin, 60);
  assert.equal(p.kpis.net, 3000);
  assert.equal(p.kpis.costs, 100 + 200 + 100 + 50);
  assert.equal(p.kpis.profit, 3000 - 450);
  assert.equal(p.kpis.cancelledLoss, 50);
  assert.equal(p.kpis.damage, 25);
});

test("restaurant counts only restaurant dispenses inside the range, net of returns, plus its vouchers", () => {
  const r = computeAnalytics(raw(), range, plan(), depts).restaurant!;
  assert.equal(r.kpis.stock, 200);
  assert.equal(r.kpis.vouchers, 50);
  assert.equal(r.kpis.total, 250);
  assert.equal(r.kpis.operations, 2);
  assert.equal(r.kpis.items, 2);
  const rice = r.topItems!.find((i) => i.barcode === "B1")!;
  assert.equal(rice.qty, 8);
  assert.equal(rice.value, 80);
  assert.deepEqual(r.monthly.map((m) => m.stock + m.vouchers), [130, 120, 0]);
});

test("contracts aggregate only days inside the range", () => {
  const c = computeAnalytics(raw(), range, plan(), depts).contracts!;
  assert.equal(c.kpis.sales, 400);
  assert.equal(c.kpis.net, 400 - 150 - 20);
  assert.equal(c.kpis.days, 1);
  assert.equal(c.rows![0].name, "مدرسة");
});

test("overview sums each department; restaurant has no revenue or profit", () => {
  const o = computeAnalytics(raw(), range, plan(), depts).overview!;
  const byKey = Object.fromEntries(o.departments.map((d) => [d.key, d]));
  assert.equal(byKey.concerts.revenue, 3000);
  assert.equal(byKey.concerts.cost, 100 + 200 + 100 + 50 + 50);
  assert.equal(byKey.restaurant.revenue, null);
  assert.equal(byKey.restaurant.profit, null);
  assert.equal(byKey.restaurant.cost, 250);
  assert.equal(byKey.contracts.revenue, 400);
  // عام: سند عام 200 + تالف 25 ؛ سند الحفلات لا يُحسب ثانية
  assert.equal(byKey.general.cost, 225);
  assert.equal(o.totals.revenue, 3400);
  assert.equal(o.totals.cost, 500 + 250 + 170 + 225);
  assert.equal(o.monthly.reduce((s, m) => s + m.cost, 0), o.totals.cost);
});

test("expenses never double-count concert vouchers and normalise VAT", () => {
  const e = computeAnalytics(raw(), range, plan(), depts).expenses!;
  assert.equal(e.kpis.concerts, 150);
  assert.equal(e.kpis.vouchers, 250);
  assert.equal(e.kpis.total, 400);
  assert.equal(e.byDepartment.find((d) => d.name === "الحفلات")?.value, 150);
});

test("inventory reports stock value, low stock and in-range purchases", () => {
  const i = computeAnalytics(raw(), range, plan(), depts).inventory!;
  assert.equal(i.kpis.stockValue, 490);
  assert.equal(i.kpis.lowStock, 1);
  assert.equal(i.low[0].name, "أرز");
  assert.equal(i.kpis.purchases, 300);
  assert.equal(i.kpis.damage, 25);
});

test("detail rows and profit columns are withheld without those permissions", () => {
  const out = computeAnalytics(raw(), range, plan({ detail: false, profit: false, sections: new Set(["concerts", "restaurant"]) }), depts);
  assert.equal(out.concerts!.rows, null);
  assert.equal(out.restaurant!.topItems, null);
  assert.equal(out.profit, undefined);
  assert.equal(out.overview, undefined);
  const withRows = computeAnalytics(raw(), range, plan({ profit: false }), depts).concerts!.rows!;
  assert.ok(withRows.every((r) => r.profit === undefined && r.costs === undefined));
});

test("data needs follow permissions so unseen collections are never read", () => {
  const onlyRestaurant = needsFor(new Set(["restaurant"]), new Set(["restaurant"]), false);
  assert.equal(onlyRestaurant.concerts, false);
  assert.equal(onlyRestaurant.incoming, false);
  assert.equal(onlyRestaurant.economics, false);
  assert.equal(onlyRestaurant.outgoing, true);
  const concertsNoProfit = needsFor(new Set(["concerts"]), new Set(["concerts"]), false);
  assert.equal(concertsNoProfit.economics, false);
  assert.equal(concertsNoProfit.outgoing, false);
  assert.equal(needsFor(new Set(["concerts"]), new Set(["concerts"]), true).economics, true);
});
