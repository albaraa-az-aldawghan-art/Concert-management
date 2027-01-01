import { Timestamp, Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";
import { runMaterialStockTransaction } from "@/lib/server/material-stock-transaction";
import { r2, recipeUsesItem, renameRecipeItem, assertUniqueItemName, type ItemDoc } from "./shared";

/* أصناف التكاليف — جزء من منطق التكاليف على الخادم (انظر lib/server/costs-core.ts). */

/* ── أصناف التكاليف ────────────────────────────────────────── */

export async function svcCreateItem(
  db: Firestore,
  d: {
    name: string; unit: string; mode: "generate" | "supplier"; barcode?: string;
    purchaseUnit?: string; purchaseToIssue?: number;
    productionDate: string | null; expiryDate: string | null; createdBy: string;
    kind?: "raw" | "produced" | "sale";
    rawCategory?: string | null;
    salesSectionIds?: string[];
  }
) {
  if (d.kind !== undefined && d.kind !== "raw" && d.kind !== "produced" && d.kind !== "sale") {
    throw new ApiError("نوع الصنف يجب أن يكون مادة خام أو منتج مُصنَّع أو منتج بيع");
  }
  const nameKey = await assertUniqueItemName(db, d.name);
  const sectionIds = [...new Set(d.salesSectionIds ?? [])];
  if (sectionIds.some((id) => typeof id !== "string" || !id.trim() || id.includes("/"))) {
    throw new ApiError("قسم البيع غير صالح");
  }
  // Read membership targets in the same transaction as creation: no orphan item on failure.
  const validateSections = async (tx: FirebaseFirestore.Transaction) => {
    for (const id of sectionIds) {
      if (!(await tx.get(db.collection("sales_sections").doc(id))).exists) {
        throw new ApiError("قسم البيع لم يعد موجوداً — أعد تحميل الأقسام");
      }
    }
  };
  const base = {
    name: d.name,
    nameKey,
    unit: d.unit,
    purchaseUnit: d.purchaseUnit || d.unit,
    purchaseToIssue: d.purchaseToIssue && d.purchaseToIssue > 0 ? r2(d.purchaseToIssue) : 1,
    totalIn: 0,
    totalOut: 0,
    totalInValue: 0,
    productionDate: d.productionDate,
    expiryDate: d.expiryDate,
    createdAt: Timestamp.now(),
    createdBy: d.createdBy,
    ...(d.kind !== undefined ? { kind: d.kind } : {}),
    ...(d.rawCategory ? { rawCategory: d.rawCategory } : {}),
    ...(sectionIds.length ? { salesSections: sectionIds } : {}),
  };

  if (d.mode === "supplier") {
    const code = (d.barcode ?? "").trim();
    if (!code) throw new ApiError("أدخل رقم الباركود");
    const ref = db.collection("cost_items").doc(code);
    await runMaterialStockTransaction(db, async (tx) => {
      if ((await tx.get(ref)).exists) throw new ApiError("هذا الباركود مسجّل مسبقاً لصنف آخر");
      await validateSections(tx);
      tx.set(ref, { ...base, barcodeSource: "supplier" });
    });
    return { id: code };
  }

  // الباركود الداخلي يُولَّد ويُسجَّل في معاملة واحدة فلا يبقى عدّاد يتيم
  const counterRef = db.collection("counters").doc("cost_items");
  let barcode = "";
  await runMaterialStockTransaction(db, async (tx) => {
    const cSnap = await tx.get(counterRef);
    const next = (cSnap.data()?.lastNumber ?? 0) + 1;
    barcode = "FRJ" + String(next).padStart(6, "0");
    const ref = db.collection("cost_items").doc(barcode);
    if ((await tx.get(ref)).exists) throw new ApiError("تعارض في توليد الباركود، حاول مرة أخرى");
    await validateSections(tx);
    tx.set(counterRef, { lastNumber: next });
    tx.set(ref, { ...base, barcodeSource: "generated" });
  });
  return { id: barcode };
}

/** يُحدَّث اسم/وحدة الصنف أينما نُسخا وقت الإضافة — بنود العقود وأصناف
 *  البكجات نسخة محفوظة (الكمية والسعر يبقيان كما اتُّفق)، فلا يُترك
 *  فيها اسم قديم بعد إعادة تسمية الصنف من صفحة التكاليف. الأسعار
 *  ورصيد أول اليوم وسجلات الأيام المحفوظة فعلاً لا تُمسّ — لقطة مالية
 *  متعمَّدة لا تتغيّر بتغيّر الحاضر. */
async function cascadeItemRename(db: Firestore, barcode: string, name: string, unit: string) {
  const [contracts, packages, costItems, foodCategories] = await Promise.all([
    db.collection("contracts").get(),
    db.collection("packages").get(),
    db.collection("cost_items").get(),
    db.collection("food_categories").get(),
  ]);

  const batch = db.batch();
  let writes = 0;

  for (const doc of contracts.docs) {
    const terms = (doc.data().terms ?? []) as { barcode: string; itemName: string; unit: string }[];
    if (!terms.some((t) => t.barcode === barcode && (t.itemName !== name || t.unit !== unit))) continue;
    batch.update(doc.ref, {
      terms: terms.map((t) => (t.barcode === barcode ? { ...t, itemName: name, unit } : t)),
    });
    writes++;
  }

  for (const doc of packages.docs) {
    const items = (doc.data().items ?? []) as { barcode: string; itemName: string; unit: string }[];
    if (!items.some((it) => it.barcode === barcode && (it.itemName !== name || it.unit !== unit))) continue;
    batch.update(doc.ref, {
      items: items.map((it) => (it.barcode === barcode ? { ...it, itemName: name, unit } : it)),
    });
    writes++;
  }

  for (const doc of costItems.docs) {
    const recipe = (doc.data().productionRecipe ?? []) as { barcode: string; itemName: string; unit: string }[];
    if (!recipe.some((line) => line.barcode === barcode && (line.itemName !== name || line.unit !== unit))) continue;
    batch.update(doc.ref, {
      productionRecipe: renameRecipeItem(recipe, barcode, name, unit),
    });
    writes++;
  }

  for (const doc of foodCategories.docs) {
    const optionDefs = (doc.data().optionDefs ?? []) as { recipe?: { barcode: string; itemName: string; unit: string }[] }[];
    const changed = optionDefs.some((def) => (def.recipe ?? []).some((line) => line.barcode === barcode && (line.itemName !== name || line.unit !== unit)));
    if (!changed) continue;
    batch.update(doc.ref, {
      optionDefs: optionDefs.map((def) => ({
        ...def,
        recipe: renameRecipeItem(def.recipe ?? [], barcode, name, unit),
      })),
    });
    writes++;
  }

  if (writes > 0) await batch.commit();
}

export async function svcUpdateItem(
  db: Firestore,
  barcode: string,
  d: {
    name?: string; unit?: string;
    purchaseUnit?: string; purchaseToIssue?: number;
    productionDate?: string | null; expiryDate?: string | null;
    /** الخلطة القياسية — تُحفظ من صفحة الإنتاج */
    productionRecipe?: unknown;
    /** سعر البيع شامل الضريبة لكل قسم — معرّف القسم ← السعر */
    sectionPrices?: unknown;
    /** وسم تنظيمي: مادة خام أم منتج مُصنَّع أم منتج بيع — لا يؤثر على أي فلترة */
    kind?: "raw" | "produced" | "sale";
    rawCategory?: string | null;
    salesSections?: string[];
    salesChannel?: "restaurant" | "concerts" | "contracts" | null;
    minimumStock?: number;
  }
) {
  const ref = db.collection("cost_items").doc(barcode);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الصنف غير موجود", 404);
  const item = snap.data() as ItemDoc & { salesSections?: string[] };
  const nextNameKey = d.name !== undefined
    ? await assertUniqueItemName(db, d.name, barcode)
    : undefined;

  // الوحدة تُقفل بعد أول وارد: تغييرها يجعل كل وصفة خاطئة بصمت
  if (d.unit && (item.totalIn ?? 0) > 0 && item.unit !== d.unit) {
    throw new ApiError(
      `لا يمكن تغيير وحدة "${item.name}" بعد تسجيل وارد عليه — الوصفات والأرصدة محسوبة بالوحدة الحالية (${item.unit})`
    );
  }
  const patch: Record<string, unknown> = {};
  if (d.name !== undefined) {
    patch.name = d.name;
    patch.nameKey = nextNameKey;
  }
  if (d.unit !== undefined) patch.unit = d.unit;
  if (d.purchaseUnit !== undefined) patch.purchaseUnit = d.purchaseUnit;
  if (d.purchaseToIssue !== undefined) {
    if (!Number.isFinite(d.purchaseToIssue) || d.purchaseToIssue <= 0) throw new ApiError("معامل التحويل يجب أن يكون أكبر من صفر");
    patch.purchaseToIssue = r2(d.purchaseToIssue);
  }
  if (d.productionDate !== undefined) patch.productionDate = d.productionDate;
  if (d.expiryDate !== undefined) patch.expiryDate = d.expiryDate;
  if (d.productionRecipe !== undefined) patch.productionRecipe = d.productionRecipe;
  if (d.kind !== undefined) {
    if (d.kind !== "raw" && d.kind !== "produced" && d.kind !== "sale") {
      throw new ApiError("نوع الصنف يجب أن يكون مادة خام أو منتج مُصنَّع أو منتج بيع");
    }
    patch.kind = d.kind;
  }
  if (d.rawCategory !== undefined) patch.rawCategory = d.rawCategory;
  if (d.minimumStock !== undefined) {
    if (!Number.isFinite(d.minimumStock) || d.minimumStock < 0) throw new ApiError("الحد الأدنى يجب أن يكون صفراً أو أكثر");
    patch.minimumStock = r2(d.minimumStock);
  }
  if (d.salesSections !== undefined) {
    const clean = [...new Set(d.salesSections.filter((id) => typeof id === "string" && id.trim()))];
    if (clean.length) {
      const refs = clean.map((id) => db.collection("sales_sections").doc(id));
      const snaps = await Promise.all(refs.map((sectionRef) => sectionRef.get()));
      if (snaps.some((sectionSnap) => !sectionSnap.exists)) throw new ApiError("قسم البيع المحدد غير موجود");
    }
    patch.salesSections = clean;
  }
  if (d.salesChannel !== undefined) {
    if (d.salesChannel !== null && d.salesChannel !== "restaurant" && d.salesChannel !== "concerts" && d.salesChannel !== "contracts") {
      throw new ApiError("القسم الأساسي غير صحيح");
    }
    patch.salesChannel = d.salesChannel;
  }
  if (d.sectionPrices !== undefined) {
    if (typeof d.sectionPrices !== "object" || d.sectionPrices === null || Array.isArray(d.sectionPrices)) {
      throw new ApiError("صيغة الأسعار غير صحيحة");
    }
    const assigned = new Set(item.salesSections ?? []);
    const clean: Record<string, number> = {};
    for (const [sectionId, price] of Object.entries(d.sectionPrices as Record<string, unknown>)) {
      if (!assigned.has(sectionId)) throw new ApiError("لا يمكن تسعير قسم لا يضمّ هذا الصنف");
      const n = Number(price);
      if (!Number.isFinite(n) || n < 0) throw new ApiError("السعر يجب أن يكون رقماً موجباً");
      clean[sectionId] = Math.round(n * 100) / 100;
    }
    patch.sectionPrices = clean;
  }
  await runMaterialStockTransaction(db, async tx => {
    const current = await tx.get(ref);
    if (!current.exists) throw new ApiError("الصنف غير موجود", 404);
    const live = current.data()!;
    if (((live.materialOpenQuantity ?? 0) > 0 || (live.materialPendingQuantity ?? 0) > 0) &&
      ((d.unit !== undefined && d.unit !== live.unit) || (d.kind !== undefined && d.kind !== "raw"))) {
      throw new ApiError("لا يمكن تغيير نوع أو وحدة مادة مرتبطة بطلبات غير مكتملة");
    }
    if (live.materialAutoEnabled && (patch.minimumStock as number ?? live.minimumStock ?? 0) >= (live.materialTargetStock ?? 0)) throw new ApiError("عدّل الرصيد المستهدف من إعداد الطلب التلقائي قبل رفع الحد الأدنى");
    tx.update(ref, patch);
  });

  const nameChanged = d.name !== undefined && d.name !== item.name;
  const unitChanged = d.unit !== undefined && d.unit !== item.unit;
  if (nameChanged || unitChanged) {
    await cascadeItemRename(db, barcode, d.name ?? item.name, d.unit ?? item.unit);
  }
}

export async function svcDeleteItem(db: Firestore, barcode: string) {
  const [item, inc, out, dmg, prod, food, contracts, packages, costItems, orderedSections] = await Promise.all([
    db.collection("cost_items").doc(barcode).get(),
    db.collection("cost_incoming").where("itemBarcode", "==", barcode).limit(1).get(),
    db.collection("cost_outgoing").where("itemBarcode", "==", barcode).limit(1).get(),
    db.collection("cost_damage").where("itemBarcode", "==", barcode).limit(1).get(),
    db.collection("cost_production").get(),
    db.collection("food_categories").get(),
    db.collection("contracts").get(),
    db.collection("packages").get(),
    db.collection("cost_items").get(),
    db.collection("sales_sections").where("itemOrder", "array-contains", barcode).get(),
  ]);
  if (!item.exists) throw new ApiError("الصنف غير موجود", 404);

  const parts: string[] = [];
  if (item.data()?.materialReferenced) parts.push("طلبات مواد خام؛ يمكن تعطيل الطلب التلقائي بدل حذف السجل التاريخي");
  if (!inc.empty) parts.push("عمليات وارد");
  if (!out.empty) parts.push("عمليات منصرف");
  if (!dmg.empty) parts.push("قيود تالف");

  const usedInProduction = prod.docs.some((d) => {
    const p = d.data() as { outputBarcode: string; inputs?: { barcode: string }[] };
    return p.outputBarcode === barcode || (p.inputs ?? []).some((i) => i.barcode === barcode);
  });
  if (usedInProduction) parts.push("عمليات إنتاج");

  const recipes: string[] = [];
  for (const d of food.docs) {
    const c = d.data() as { name: string; optionDefs?: { name: string; recipe?: { barcode: string }[]; costItemBarcode?: string | null }[] };
    for (const def of c.optionDefs ?? []) {
      if ((def.recipe ?? []).some((l) => l.barcode === barcode) || def.costItemBarcode === barcode) {
        recipes.push(`${c.name} / ${def.name}`);
      }
    }
  }
  if (recipes.length) parts.push(`وصفات: ${recipes.slice(0, 3).join("، ")}${recipes.length > 3 ? " وغيرها" : ""}`);

  const usedInContracts = contracts.docs.some((doc) =>
    ((doc.data().terms ?? []) as { barcode?: string }[]).some((term) => term.barcode === barcode)
  );
  if (usedInContracts) parts.push("بنود تعاقدات");

  const usedInPackages = packages.docs.some((doc) =>
    ((doc.data().items ?? []) as { barcode?: string }[]).some((entry) => entry.barcode === barcode)
  );
  if (usedInPackages) parts.push("بكجات");

  const usedInOtherRecipes = costItems.docs.some((doc) =>
    doc.id !== barcode && recipeUsesItem(doc.data().productionRecipe as { barcode?: string }[] | undefined, barcode)
  );
  if (usedInOtherRecipes) parts.push("وصفات منتجات أخرى");

  if (parts.length) {
    throw new ApiError(`لا يمكن حذف هذا الصنف — مرتبط بـ ${parts.join(" · ")}. احذف ما يشير إليه أولاً أو أبقِه كما هو.`);
  }
  const batch = db.batch();
  for (const section of orderedSections.docs) {
    const itemOrder = ((section.data().itemOrder ?? []) as string[]).filter((entry) => entry !== barcode);
    batch.update(section.ref, { itemOrder });
  }
  batch.delete(item.ref);
  await batch.commit();
}
