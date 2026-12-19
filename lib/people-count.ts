import { toLatinDigits } from "@/lib/utils";

/* عدد الأشخاص في الحفلة يُكتب نصاً حراً: «100» أو «100-120» أو «من 100 الى 120»
   أو «حوالي ١٥٠». للفلترة والحساب نأخذ **أقل رقم** في النص: حفلة «100-120»
   تُحسب 100 شخص (أقل ما يُضمن حضوره)، لا 120 ولا 110.

   نص بلا رقم (أو رقم لا يصلح عدد أشخاص) يعني «غير محدد» ولا يُعامَل صفراً —
   وإلا دخلت كل حفلة لم يُسجَّل عددها في فلتر «أقل من 50». */

export const MAX_PEOPLE = 100_000;

export function parsePeopleCount(value: unknown): number | null {
  const text = toLatinDigits(String(value ?? "")).replace(/(\d),(?=\d{3}\b)/g, "$1");
  const numbers = (text.match(/\d+(?:\.\d+)?/g) ?? [])
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0 && n <= MAX_PEOPLE);
  return numbers.length ? Math.floor(Math.min(...numbers)) : null;
}

/** حقل رقم في الفلتر: فارغ أو غير صالح = بلا حد */
export function parsePeopleLimit(value: unknown): number | null {
  const text = toLatinDigits(String(value ?? "")).trim();
  if (!/^\d{1,6}$/.test(text)) return null;
  const n = Number(text);
  return n <= MAX_PEOPLE ? n : null;
}

export function peopleInRange(count: number | null, min: number | null, max: number | null): boolean {
  if (min == null && max == null) return true;
  if (count == null) return false; // غير محدد لا يطابق أي نطاق
  if (min != null && count < min) return false;
  if (max != null && count > max) return false;
  return true;
}

/** شرائح عرض التوزيع — الحدود شاملة من الأسفل ومستثناة من الأعلى */
export const PEOPLE_BUCKETS: { label: string; from: number; to: number }[] = [
  { label: "أقل من 50", from: 1, to: 50 },
  { label: "50–99", from: 50, to: 100 },
  { label: "100–149", from: 100, to: 150 },
  { label: "150–199", from: 150, to: 200 },
  { label: "200–299", from: 200, to: 300 },
  { label: "300–499", from: 300, to: 500 },
  { label: "500+", from: 500, to: Infinity },
];
