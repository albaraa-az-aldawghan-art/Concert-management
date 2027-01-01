import { FoodCategory, FoodOptionDef, RecipeLine, CostItem } from "@/types";

/* ═══════════════════════════════════════════════════════════════
   وصفات أصناف الأكل — الربط بين صنف الأكل وخامات التكاليف.

   أصناف الأكل كانت نصوصاً بلا معرّفات، ولا يوجد «تعديل اسم» أصلاً
   (تغيير الاسم = حذف وإضافة)، فربط الوصفة بالاسم كان سيُضيّعها بصمت.
   لذلك أُضيف optionDefs بمعرّفات ثابتة، وتبقى options كما هي ليقرأها
   العقد والمطبخ والموظفون بلا تغيير.
   ═══════════════════════════════════════════════════════════════ */

/** يُرجع تعريفات الأصناف، مشتقّة من options للأقسام التي لم تُحدَّث بعد */
export function optionDefsOf(cat: FoodCategory): FoodOptionDef[] {
  if (cat.optionDefs?.length) return cat.optionDefs;
  if (cat.options.length > 0) return cat.options.map((name) => ({ id: name, name }));
  // قسم بلا أصناف — الوصفة تُعلَّق على القسم نفسه
  return [{ id: "", name: cat.name }];
}

export function findOptionDef(cat: FoodCategory, optionName: string): FoodOptionDef | null {
  const defs = optionDefsOf(cat);
  return defs.find((d) => d.name === optionName) ?? defs.find((d) => d.id === optionName) ?? null;
}

/** الكمية المطلوبة من خام واحد لعدد معيّن من الأصناف */
export function lineRequirement(line: RecipeLine, quantity: number): number {
  const per = line.perQty > 0 ? line.perQty : 1;
  return (line.qty / per) * quantity;
}

/** متوسط سعر التكلفة = قيمة ما في اليد ÷ الرصيد (متوسط متحرك).
 *  القسمة على مجموع الوارد كانت تُبقي متوسط عمر الصنف كله، فيظل سعر
 *  شراء قديم مؤثراً بعد استهلاكه بالكامل. */
export function averageCost(item: CostItem | undefined): number {
  if (!item) return 0;
  const balance = itemBalance(item);
  if (balance <= 0) return 0;
  return (item.totalInValue ?? 0) / balance;
}

export function itemBalance(item: CostItem | undefined): number {
  if (!item) return 0;
  return (item.totalIn ?? 0) - (item.totalOut ?? 0);
}

export interface RequirementRow {
  barcode: string;
  itemName: string;
  unit: string;
  required: number;
  available: number;
  short: boolean;
  estimatedCost: number;
}

export interface SelectedFoodLine {
  categoryId: string;
  selectedOption: string;
  quantity: number;
}

/* ═══════════════════════════════════════════════════════════════
   المرتبط بالحفلات القادمة.

   اختيار أصناف الأكل في الحفلة لا يحجز شيئاً من المخزون — الخصم لا
   يقع إلا بتسجيل منصرف فعلي. فحفلتان تريان الرصيد نفسه وكلتاهما
   صادقة لحظتها، ولا يظهر النقص إلا يوم التنفيذ.

   الحل هنا حسابي لا تخزيني: نجمع ما تحتاجه الحفلات المؤكدة القادمة
   من وصفاتها، ونطرح ما صُرف لها فعلاً، فيبقى «المرتبط». لا يُكتب شيء
   في قاعدة البيانات، فلا يمكن أن تعلق كمية محجوزة بالخطأ.
   ═══════════════════════════════════════════════════════════════ */

export interface CommitmentInput {
  concertId: string;
  categoryId: string;
  selectedOption: string;
  quantity: number | null;
}

/** المرتبط بحفلات قادمة بعد هيكل منتجات البيع: صنف الأكل صار هو صنف
 *  التكاليف نفسه بباركوده، فالاحتياج = الكمية المطلوبة مباشرةً. */
export function committedByBarcode(
  lines: { concertId: string; costItemBarcode?: string | null; quantity: number | null }[],
  dispensedByConcertItem: Map<string, number>
): Map<string, number> {
  const need = new Map<string, number>();
  for (const l of lines) {
    if (!l.costItemBarcode || !l.quantity || l.quantity <= 0) continue;
    const k = `${l.concertId}|${l.costItemBarcode}`;
    need.set(k, (need.get(k) ?? 0) + l.quantity);
  }
  const out = new Map<string, number>();
  for (const [k, required] of need) {
    const [, barcode] = k.split("|");
    const remaining = Math.max(0, required - (dispensedByConcertItem.get(k) ?? 0));
    if (remaining > 0) out.set(barcode, (out.get(barcode) ?? 0) + remaining);
  }
  return out;
}

/** ما صُرف فعلاً لكل (حفلة، صنف) — مفتاحه نفس مفتاح الاحتياج */
export function dispensedMap(
  outgoing: { concertId: string | null; itemBarcode: string; quantity: number; returnedQty?: number; damagedQty?: number }[]
): Map<string, number> {
  const m = new Map<string, number>();
  for (const o of outgoing) {
    if (!o.concertId) continue;
    // المرتجع عاد للمخزون فلا يُحتسب مصروفاً؛ والتالف خرج ولا يعود
    const net = o.quantity - (o.returnedQty ?? 0);
    if (net <= 0) continue;
    const k = `${o.concertId}|${o.itemBarcode}`;
    m.set(k, (m.get(k) ?? 0) + net);
  }
  return m;
}
