import assert from "node:assert/strict";
import test from "node:test";
import type { ConcertCustomerSummary, CustomerConcertSummary } from "@/lib/firestore/customers";
import { filterConcertCustomers, hasConcertScope, type CustomerFilters } from "./customer-list";
import { buildConcertInsights, priceForPeople } from "./customer-concert-insights";
import { parsePeopleCount, parsePeopleLimit, peopleInRange } from "./people-count";

const none: CustomerFilters = { search: "", period: "", frequency: "", financial: "", recorder: "" };
const concert = (id: string, over: Partial<CustomerConcertSummary> = {}): CustomerConcertSummary => ({
  id, concertNumber: Number(id.replace(/\D/g, "")) || null, date: "2026-10-05", createdAt: null, venueName: "قاعة",
  peopleCount: null, createdBy: "u1", createdByName: "سعد", status: "confirmed", price: 1000, paid: 400, remaining: 600,
  refundAmount: 0, invoiceNumber: null, ...over,
});
const customer = (id: string, concerts: CustomerConcertSummary[]): ConcertCustomerSummary => ({
  id, name: `عميل ${id}`, primaryPhone: "0500000000", secondaryPhone: null, source: null, referralName: null, notes: null,
  firstRegisteredAt: null, firstCreatedBy: "u9", firstCreatedByName: "المدير", lastConcertAt: "2026-10-05T00:00:00.000Z",
  concertCount: concerts.length, completedCount: 0, cancelledCount: 0, upcomingCount: concerts.length,
  totalValue: concerts.reduce((s, c) => s + c.price, 0), totalCollected: concerts.reduce((s, c) => s + c.paid, 0),
  totalRemaining: concerts.reduce((s, c) => s + c.remaining, 0), totalRefunded: 0, concerts, payments: [],
});

test("نص عدد الأشخاص: أقل رقم في النص هو المعتمد", () => {
  assert.equal(parsePeopleCount("100"), 100);
  assert.equal(parsePeopleCount("100-120"), 100);
  assert.equal(parsePeopleCount("من 120 الى 100"), 100);
  assert.equal(parsePeopleCount("حوالي ١٥٠ شخص"), 150);
  assert.equal(parsePeopleCount("1,200"), 1200);
  assert.equal(parsePeopleCount("كثير"), null);
  assert.equal(parsePeopleCount(""), null);
  assert.equal(parsePeopleCount(null), null);
  assert.equal(parsePeopleCount("0"), null);
  assert.equal(parsePeopleCount("0555241841"), null); // رقم جوال ليس عدد أشخاص
});

test("حدود الفلتر: فارغ أو غير صالح = بلا حد، وغير المحدد لا يطابق أي نطاق", () => {
  assert.equal(parsePeopleLimit(""), null);
  assert.equal(parsePeopleLimit("abc"), null);
  assert.equal(parsePeopleLimit("١٠٠"), 100);
  assert.equal(peopleInRange(null, null, null), true);
  assert.equal(peopleInRange(null, 100, null), false);
  assert.equal(peopleInRange(100, 100, 120), true);
  assert.equal(peopleInRange(120, 100, 120), true);
  assert.equal(peopleInRange(99, 100, 120), false);
  assert.equal(peopleInRange(121, 100, 120), false);
  assert.equal(peopleInRange(500, 300, null), true);
  assert.equal(peopleInRange(50, null, 100), true);
});

test("فلتر الأشخاص 100–120 يُبقي الحفلات المطابقة فقط ويعيد حساب أرقام العميل منها", () => {
  const c = customer("a", [
    concert("c1", { peopleCount: "100-120", price: 1000 }),
    concert("c2", { peopleCount: "110", price: 2000 }),
    concert("c3", { peopleCount: "99", price: 4000 }),
    concert("c4", { peopleCount: "121", price: 8000 }),
    concert("c5", { peopleCount: null, price: 16000 }),
  ]);
  const [result] = filterConcertCustomers([c], { ...none, peopleMin: 100, peopleMax: 120 });
  assert.deepEqual(result.concerts.map((x) => x.id), ["c1", "c2"]);
  assert.equal(result.concertCount, 2);
  assert.equal(result.totalValue, 3000);
  assert.equal(filterConcertCustomers([c], { ...none, peopleMin: 1000 }).length, 0);
  assert.equal(filterConcertCustomers([c], none)[0].concerts.length, 5);
});

test("فلتر من أنشأ الحفلة يعمل على كل حفلة وليس على أول حفلة للعميل", () => {
  const c = customer("a", [
    concert("c1", { createdByName: "سعد" }),
    concert("c2", { createdByName: "ليلى", price: 500, paid: 100, remaining: 400 }),
  ]);
  const [result] = filterConcertCustomers([c], { ...none, recorder: "ليلى" });
  assert.deepEqual(result.concerts.map((x) => x.id), ["c2"]);
  assert.equal(result.totalRemaining, 400);
  assert.equal(filterConcertCustomers([c], { ...none, recorder: "غائب" }).length, 0);
});

test("الشروط الثلاثة تجتمع على الحفلة نفسها: تاريخ + أشخاص + منشئ", () => {
  const c = customer("a", [
    concert("c1", { date: "2026-10-05", peopleCount: "100", createdByName: "سعد" }),
    concert("c2", { date: "2026-11-05", peopleCount: "100", createdByName: "سعد" }),
    concert("c3", { date: "2026-10-06", peopleCount: "300", createdByName: "سعد" }),
    concert("c4", { date: "2026-10-07", peopleCount: "100", createdByName: "ليلى" }),
  ]);
  const filters = { ...none, dateFrom: "2026-10-01", dateTo: "2026-10-31", peopleMin: 100, peopleMax: 120, recorder: "سعد" };
  assert.equal(hasConcertScope(filters), true);
  assert.equal(hasConcertScope(none), false);
  const [result] = filterConcertCustomers([c], filters);
  assert.deepEqual(result.concerts.map((x) => x.id), ["c1"]);
});

test("ملخص النتيجة يحسب الأشخاص بأقل رقم ويفصل غير المحدد والملغاة", () => {
  const rows = [
    customer("a", [
      concert("c1", { peopleCount: "100-120", createdByName: "سعد" }),
      concert("c2", { peopleCount: "250", createdByName: "ليلى", price: 3000, paid: 3000, remaining: 0 }),
      concert("c3", { peopleCount: null, createdByName: "سعد" }),
      concert("c4", { peopleCount: "500", status: "cancelled", createdByName: "سعد" }),
    ]),
  ];
  const i = buildConcertInsights(rows);
  assert.equal(i.count, 4);
  assert.equal(i.active, 3);
  assert.equal(i.cancelled, 1);
  assert.equal(i.people, 350);
  assert.equal(i.minPeople, 100);
  assert.equal(i.maxPeople, 250);
  assert.equal(i.unspecified, 1);
  assert.equal(i.value, 5000);
  assert.equal(i.buckets.find((b) => b.label === "100–149")!.count, 1);
  assert.equal(i.buckets.find((b) => b.label === "200–299")!.count, 1);
  assert.equal(i.byCreator[0].name, "سعد");
  assert.equal(i.byCreator[0].count, 2);
});

test("الحفلة الملغاة لا تظهر في نتيجة أي فلتر حفلات ولا تُحسب", () => {
  const c = customer("a", [
    concert("c1", { peopleCount: "25", price: 5000 }),
    concert("c2", { peopleCount: "25", status: "cancelled", price: 9000, refundAmount: 100 }),
  ]);
  const only = customer("b", [concert("c3", { peopleCount: "22", status: "cancelled" })]);
  const result = filterConcertCustomers([c, only], { ...none, peopleMin: 20, peopleMax: 30 });
  assert.deepEqual(result.map((x) => x.id), ["a"]);
  assert.deepEqual(result[0].concerts.map((x) => x.id), ["c1"]);
  assert.equal(result[0].cancelledCount, 0);
  assert.equal(filterConcertCustomers([c], { ...none, recorder: "سعد" })[0].concerts.length, 1);
  // بلا فلتر حفلات تبقى الملغاة في ملف العميل كما هي
  assert.equal(filterConcertCustomers([c], none)[0].concerts.length, 2);
});

test("متوسط سعر حفلة بعدد «من»: متوسط سعر الشخص × العدد", () => {
  const rows = [customer("a", [
    concert("c1", { peopleCount: "20", price: 4000 }),
    concert("c2", { peopleCount: "25-30", price: 4750 }),
    concert("c3", { peopleCount: "30", price: 5400 }),
    concert("c4", { peopleCount: "24", price: 0 }),
    concert("c5", { peopleCount: null, price: 9999 }),
    concert("c6", { peopleCount: "20", price: 99999, status: "cancelled" }),
  ])];
  const p = priceForPeople(buildConcertInsights(rows), 20)!;
  assert.equal(p.perPerson, 190); // (200 + 190 + 180) ÷ 3
  assert.equal(p.price, 3800);
  assert.equal(p.concerts, 3);
  assert.equal(p.unpriced, 1);
  assert.equal(priceForPeople(buildConcertInsights(rows), null), null);
  assert.equal(priceForPeople(buildConcertInsights([customer("b", [concert("x", { peopleCount: "20", price: 0 })])]), 20), null);
});
