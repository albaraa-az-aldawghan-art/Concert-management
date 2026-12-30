/* قراءة بيانات التحليلات من Firestore بأقل عدد ممكن من القراءات.

   الحصة المجانية 50,000 قراءة يومياً، فهذا الملف يحكمه ثلاثة قيود:
   ١. لا تُقرأ مجموعة لا يحتاجها قسم مسموح للمستخدم.
   ٢. كل استعلام مقيَّد بالفترة المختارة، لا مجموعة كاملة (عدا العقود
      والأصناف وهما صغيرتان). ونتيجته تبقى في كاش الخادم (lib/server/shared-reads.ts)
      ما دامت مجموعتها لم تُكتب.
   ٣. النتيجة تُحفظ في ذاكرة الخادم عشر دقائق ويشاركها كل من له الصلاحيات
      نفسها، فعشرة مستخدمين يفتحون اللوحة = قراءة واحدة. */

import { Timestamp, type DocumentData, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import type { AnalyticsRange, AnalyticsResponse, AnalyticsSectionKey, DepartmentKey } from "@/lib/analytics-types";
import { ApiError } from "@/lib/server/guard";
import { computeAnalytics, type AnalyticsPlan, type RawAnalyticsData } from "@/lib/server/analytics-core";
import { sharedCollection, sharedQuery } from "@/lib/server/shared-reads";

type Doc = Record<string, unknown> & { id: string };

const MAX_DOCS = 20000;
const WIDEN_DAYS = 60;
const MAX_SPAN_DAYS = 800;
export const CACHE_TTL_MS = 10 * 60 * 1000;
export const MIN_REFRESH_MS = 60 * 1000;

const DAY = 86400000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const parse = (d: string) => Date.parse(d + "T00:00:00Z");

export function parseRange(from: string | null, to: string | null, today: string): AnalyticsRange {
  const year = today.slice(0, 4);
  const range = { from: from || `${year}-01-01`, to: to || `${year}-12-31` };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(range.from) || !/^\d{4}-\d{2}-\d{2}$/.test(range.to) || Number.isNaN(parse(range.from)) || Number.isNaN(parse(range.to))) {
    throw new ApiError("التاريخ غير صحيح");
  }
  if (range.from > range.to) throw new ApiError("تاريخ البداية يجب أن يسبق النهاية");
  if ((parse(range.to) - parse(range.from)) / DAY > MAX_SPAN_DAYS) throw new ApiError("الفترة أطول من المسموح (حتى سنتين)؛ اختر فترة أقصر");
  return range;
}

function toDocs(docs: readonly QueryDocumentSnapshot<DocumentData>[]): Doc[] {
  if (docs.length > MAX_DOCS) throw new ApiError("بيانات الفترة كبيرة جداً للتحليل؛ اختر فترة أقصر");
  return docs.map((d) => ({ ...d.data(), id: d.id }));
}

/** المجموعة كاملة — كما كان db.collection(name).limit(MAX_DOCS + 1).get() */
async function fetchCollection(db: Firestore, collection: string): Promise<Doc[]> {
  return toDocs((await sharedCollection(db, collection)).docs);
}

/** استعلام الفترة نفسه (where >= و <= أو <) — يُقرأ من Firestore ويُحفظ حتى تُكتب مجموعته */
async function fetchRange(db: Firestore, collection: string, field: string, from: string | Timestamp, to: string | Timestamp, toInclusive: boolean): Promise<Doc[]> {
  const bound = (value: string | Timestamp) => (value instanceof Timestamp ? `t${value.toMillis()}` : `s${value}`);
  const key = `analytics:${collection}:${field}:${bound(from)}:${toInclusive ? "<=" : "<"}${bound(to)}`;
  const snap = await sharedQuery(db, key, collection, (d) =>
    d.collection(collection).where(field, ">=", from).where(field, toInclusive ? "<=" : "<", to).limit(MAX_DOCS + 1));
  return toDocs(snap.docs);
}

/** مثل select(...fields): الحقول المطلوبة الموجودة في المستند فقط */
async function fetchFields(db: Firestore, collection: string, fields: readonly string[]): Promise<Doc[]> {
  const docs = (await sharedCollection(db, collection)).docs;
  if (docs.length > MAX_DOCS) throw new ApiError("بيانات الفترة كبيرة جداً للتحليل؛ اختر فترة أقصر");
  return docs.map((d) => {
    const data = d.data();
    const picked: Record<string, unknown> = {};
    for (const field of fields) if (Object.prototype.hasOwnProperty.call(data, field)) picked[field] = data[field];
    return { ...picked, id: d.id };
  });
}

export interface Needs {
  concerts: boolean; payments: boolean; economics: boolean; outgoing: boolean;
  concertExpenses: boolean; incoming: boolean; damage: boolean;
  contracts: boolean; costItems: boolean; vouchers: boolean;
}

/** أي المجموعات يحتاجها هذا الطلب؟ لا قراءة لما لا يظهر للمستخدم */
export function needsFor(sections: Set<AnalyticsSectionKey>, depts: Set<DepartmentKey>, profit: boolean): Needs {
  const has = (k: AnalyticsSectionKey) => sections.has(k);
  const overview = has("overview");
  const economics = has("profit") || (has("concerts") && profit) || (overview && depts.has("concerts"));
  return {
    concerts: has("concerts") || has("profit") || has("expenses") || (overview && depts.has("concerts")),
    payments: has("concerts"),
    economics,
    outgoing: economics || has("restaurant") || (overview && depts.has("restaurant")),
    concertExpenses: economics || has("expenses"),
    incoming: has("inventory"),
    damage: has("inventory") || has("profit") || (overview && depts.has("general")),
    contracts: has("contracts") || (overview && depts.has("contracts")),
    costItems: has("inventory"),
    vouchers: has("restaurant") || has("expenses") || (overview && (depts.has("restaurant") || depts.has("contracts") || depts.has("general"))),
  };
}

export async function loadRaw(db: Firestore, need: Needs, range: AnalyticsRange): Promise<RawAnalyticsData> {
  const from = range.from, to = range.to;
  // تكاليف الحفلة تُصرف قبلها وبعدها بقليل، فتُوسَّع نافذة المنصرف والمصروفات
  const wFrom = need.economics ? iso(parse(from) - WIDEN_DAYS * DAY) : from;
  const wTo = need.economics ? iso(parse(to) + WIDEN_DAYS * DAY) : to;
  const between = (collection: string, field: string, a: string, b: string) => fetchRange(db, collection, field, a, b, true);

  const [concerts, payments, outgoing, concertExpenses, incoming, damage, contractDays, contracts, costItems, vouchers, settings] = await Promise.all([
    need.concerts ? fetchRange(db, "concerts", "date",
      Timestamp.fromDate(new Date(from + "T00:00:00+03:00")),
      Timestamp.fromDate(new Date(parse(to) + DAY - 3 * 3600000)), false) : [],
    need.payments ? between("concert_payments", "date", from, to) : [],
    need.outgoing ? between("cost_outgoing", "dispenseDate", wFrom, wTo) : [],
    need.concertExpenses ? between("concert_expenses", "invoiceDate", wFrom, wTo) : [],
    need.incoming ? between("cost_incoming", "invoiceDate", from, to) : [],
    need.damage ? between("cost_damage", "damageDate", from, to) : [],
    need.contracts ? between("contract_days", "date", from, to) : [],
    need.contracts ? fetchCollection(db, "contracts") : [],
    need.costItems ? fetchFields(db, "cost_items", ["name", "unit", "totalIn", "totalOut", "totalInValue", "minimumStock"]) : [],
    need.vouchers ? between("expense_vouchers", "date", from, to) : [],
    need.concerts ? db.collection("settings").doc("global").get() : null,
  ]);
  const vat = Number(settings?.data()?.vatRate);
  return {
    concerts, payments, outgoing, concertExpenses, incoming, damage, contracts, contractDays, costItems,
    // سندات معتمدة ومباشرة فقط — نفس شرط voucherCosts في صفحة المطعم
    vouchers: vouchers.filter((v) => v.state === "posted" && v.source === "direct"),
    defaultVat: Number.isFinite(vat) ? vat : 15,
  };
}

/* ذاكرة الخادم: مفتاحها الصلاحيات والفترة، لا هوية المستخدم */
const cache = new Map<string, { at: number; value: Omit<AnalyticsResponse, "generatedAt" | "cached"> }>();

export async function getAnalytics(
  db: Firestore, range: AnalyticsRange, plan: AnalyticsPlan, depts: Set<DepartmentKey>, refresh: boolean,
): Promise<AnalyticsResponse> {
  const key = JSON.stringify([range, [...plan.sections].sort(), plan.profit, plan.detail, [...depts].sort(), plan.today]);
  const hit = cache.get(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && (age < CACHE_TTL_MS && (!refresh || age < MIN_REFRESH_MS))) {
    return { ...hit.value, generatedAt: new Date(hit.at).toISOString(), cached: true };
  }
  const raw = await loadRaw(db, needsFor(plan.sections, depts, plan.profit), range);
  const value = computeAnalytics(raw, range, plan, depts);
  if (cache.size >= 50) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), value });
  return { ...value, generatedAt: new Date().toISOString(), cached: false };
}
