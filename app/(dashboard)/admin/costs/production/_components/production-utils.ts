/* أدوات صفحة الإنتاج: تقريب، مدة الصلاحية، نوع الصنف، تنسيق المبالغ والتواريخ */
import type { CostItem } from "@/types";

export const r2 = (n: number) => Math.round(n * 100) / 100;
export const RECIPE_PAGE_SIZE = 50;

export interface InputLine { barcode: string; itemName: string; unit: string; qty: string; }

const DAY_MS = 86400000;

/** مدة صلاحية الصنف بالأيام مأخوذة من آخر دفعة — تُعاد على الدفعة الجديدة
 *  فلا يُعاد حسابها يدوياً كل مرة. حساب بالـUTC كي لا ينزاح يوم. */
export function shelfLifeDays(item: CostItem): number | null {
  if (!item.productionDate || !item.expiryDate) return null;
  const from = Date.parse(item.productionDate + "T00:00:00Z");
  const to = Date.parse(item.expiryDate + "T00:00:00Z");
  if (isNaN(from) || isNaN(to) || to <= from) return null;
  return Math.round((to - from) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  const t = Date.parse(date + "T00:00:00Z");
  return isNaN(t) ? "" : new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

export function fmtDate(d?: string | null): string {
  if (!d) return "";
  const [y, m, day] = d.split("-");
  return y && m && day ? `${day}/${m}/${y}` : d;
}

// القائمتان تعرضان كل الأصناف افتراضياً، والبحث يضيّقها — لا يُشترط
// أن يتذكّر المستخدم الاسم قبل أن يرى ما لديه
// وسم تنظيمي فقط لا يُخفي أي صنف — منتج قد يُستهلك بدوره كمكوّن في وصفة أخرى
export const kindOf = (i: CostItem) => i.kind ?? ((i.productionRecipe?.length ?? 0) > 0 ? "produced" : "raw");
export const byKind = (first: "produced" | "raw") => (a: CostItem, b: CostItem) =>
  kindOf(a) === kindOf(b) ? 0 : kindOf(a) === first ? -1 : 1;

export const money = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
