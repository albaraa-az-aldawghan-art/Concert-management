import type { ConcertCustomerSummary, CustomerConcertSummary } from "@/lib/firestore/customers";
import { eventDateString } from "./event-date";
import { PEOPLE_BUCKETS, parsePeopleCount } from "./people-count";

/* ملخّص «نتيجة الفلترة»: يُحسب من العملاء بعد تطبيق الفلاتر، فكل رقم هنا
   مبني على الحفلات المطابقة وحدها — لا على كل حفلات العميل. */

export interface MatchedConcert extends CustomerConcertSummary {
  customerId: string;
  customerName: string;
  customerPhone: string;
  /** أقل رقم في نص عدد الأشخاص — null إن لم يُسجَّل */
  people: number | null;
  dateKey: string;
  active: boolean;
}

export interface ConcertInsights {
  concerts: MatchedConcert[];
  customers: number;
  count: number;
  active: number;
  cancelled: number;
  /** مجموع الأشخاص بحساب أقل رقم في كل حفلة */
  people: number;
  withPeople: number;
  withoutPeople: number;
  minPeople: number | null;
  maxPeople: number | null;
  value: number;
  collected: number;
  remaining: number;
  buckets: { label: string; count: number; people: number }[];
  unspecified: number;
  byCreator: { name: string; count: number; value: number; people: number }[];
  byMonth: { month: string; count: number; people: number }[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function buildConcertInsights(customers: ConcertCustomerSummary[]): ConcertInsights {
  const concerts: MatchedConcert[] = customers.flatMap((customer) => customer.concerts.map((concert) => ({
    ...concert,
    customerId: customer.id,
    customerName: customer.name,
    customerPhone: customer.primaryPhone,
    people: parsePeopleCount(concert.peopleCount),
    dateKey: eventDateString(concert.date),
    active: concert.status !== "cancelled",
  })));
  const live = concerts.filter((c) => c.active);

  const counted = live.filter((c) => c.people != null);
  const peopleTotal = counted.reduce((s, c) => s + (c.people ?? 0), 0);
  const buckets = PEOPLE_BUCKETS.map((b) => ({ label: b.label, count: 0, people: 0 }));
  for (const c of counted) {
    const i = PEOPLE_BUCKETS.findIndex((b) => c.people! >= b.from && c.people! < b.to);
    if (i >= 0) { buckets[i].count++; buckets[i].people += c.people!; }
  }

  const creators = new Map<string, { name: string; count: number; value: number; people: number }>();
  const months = new Map<string, { month: string; count: number; people: number }>();
  for (const c of live) {
    const name = c.createdByName && c.createdByName !== "—" ? c.createdByName : "غير معروف";
    const cr = creators.get(name) ?? { name, count: 0, value: 0, people: 0 };
    cr.count++; cr.value += c.price; cr.people += c.people ?? 0;
    creators.set(name, cr);
    const month = c.dateKey.slice(0, 7);
    if (month) {
      const m = months.get(month) ?? { month, count: 0, people: 0 };
      m.count++; m.people += c.people ?? 0;
      months.set(month, m);
    }
  }

  return {
    concerts,
    customers: customers.length,
    count: concerts.length,
    active: live.length,
    cancelled: concerts.length - live.length,
    people: peopleTotal,
    withPeople: counted.length,
    withoutPeople: live.length - counted.length,
    minPeople: counted.length ? Math.min(...counted.map((c) => c.people!)) : null,
    maxPeople: counted.length ? Math.max(...counted.map((c) => c.people!)) : null,
    value: r2(live.reduce((s, c) => s + c.price, 0)),
    collected: r2(live.reduce((s, c) => s + c.paid, 0)),
    remaining: r2(live.reduce((s, c) => s + c.remaining, 0)),
    buckets,
    unspecified: live.length - counted.length,
    byCreator: [...creators.values()].map((c) => ({ ...c, value: r2(c.value) })).sort((a, b) => b.count - a.count || b.value - a.value),
    byMonth: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  };
}

export interface PriceForPeople {
  /** عدد الأشخاص الذي يُسعَّر عليه (رقم «من» في الفلتر) */
  people: number;
  /** متوسط سعر الشخص: متوسط (قيمة الحفلة ÷ أشخاصها) */
  perPerson: number;
  /** متوسط سعر حفلة بهذا العدد = متوسط سعر الشخص × العدد */
  price: number;
  /** الحفلات الداخلة في الحساب: غير ملغاة، عددها مسجَّل، وقيمتها أكبر من صفر */
  concerts: number;
  /** حفلات مطابقة بلا قيمة (صفر) لم تدخل في الحساب */
  unpriced: number;
}

/** متوسط سعر حفلة لعدد أشخاص معيّن، من الحفلات المطابقة: لكل حفلة سعر
 *  الشخص = قيمتها ÷ أشخاصها، ثم متوسطها × العدد المطلوب. */
export function priceForPeople(insights: ConcertInsights, people: number | null): PriceForPeople | null {
  if (people == null || people <= 0) return null;
  const counted = insights.concerts.filter((c) => c.active && c.people != null && c.people > 0);
  const priced = counted.filter((c) => c.price > 0);
  if (priced.length === 0) return null;
  const perPerson = priced.reduce((s, c) => s + c.price / c.people!, 0) / priced.length;
  return { people, perPerson: r2(perPerson), price: r2(perPerson * people), concerts: priced.length, unpriced: counted.length - priced.length };
}
