import { Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";

/* أدوات مشتركة — جزء من منطق التكاليف على الخادم (انظر lib/server/costs-core.ts). */

export const r2 = (n: number) => Math.round(n * 100) / 100;

export type NamedRecipeLine = { barcode: string; itemName: string; unit: string; [key: string]: unknown };

export function recipeUsesItem(recipe: { barcode?: string }[] | undefined, barcode: string): boolean {
  return (recipe ?? []).some((line) => line.barcode === barcode);
}

export function renameRecipeItem(recipe: NamedRecipeLine[], barcode: string, name: string, unit: string): NamedRecipeLine[] {
  return recipe.map((line) => line.barcode === barcode ? { ...line, itemName: name, unit } : line);
}

/** مفتاح مقارنة الاسم: يوحّد فروق العربية غير المؤثرة والمسافات وعلامات الترقيم. */
export function costItemNameKey(name: string): string {
  return name.normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/ة/g, "ه").replace(/[()\-_/.,،]/g, " ")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

export async function assertUniqueItemName(db: Firestore, name: string, exceptBarcode?: string) {
  const key = costItemNameKey(name);
  // قرار كتابة: يُقرأ من Firestore مباشرة، لا من كاش الخادم
  const snap = await db.collection("cost_items").select("name").get();
  const duplicate = snap.docs.find((doc) => doc.id !== exceptBarcode && costItemNameKey(doc.data().name ?? "") === key);
  if (duplicate) {
    throw new ApiError(`الصنف «${duplicate.data().name}» مسجّل مسبقاً بالباركود ${duplicate.id} — استخدم الصنف الموجود`);
  }
  return key;
}

export interface ItemDoc {
  kind?: "raw" | "produced" | "sale";
  name: string;
  unit: string;
  purchaseUnit?: string;
  purchaseToIssue?: number;
  totalIn?: number;
  totalOut?: number;
  totalInValue?: number;
  expiryDate?: string | null;
  salesSections?: string[];
}

export function balanceOf(i: ItemDoc) {
  return (i.totalIn ?? 0) - (i.totalOut ?? 0);
}
export function avgOf(i: ItemDoc) {
  const b = balanceOf(i);
  return b > 0 ? (i.totalInValue ?? 0) / b : 0;
}
