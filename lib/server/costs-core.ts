import { Timestamp, Firestore, FieldValue } from "firebase-admin/firestore";
import { isPurchaseRawItem, purchaseSupplierNames } from "@/lib/purchase-options";
import { ApiError } from "@/lib/server/guard";
import { OutgoingChannel } from "@/types";
import { runMaterialStockTransaction } from "@/lib/server/material-stock-transaction";

/* ═══════════════════════════════════════════════════════════════
   منطق التكاليف على الخادم — المصدر الوحيد لكل رقم يمسّ المخزون.

   كل دالة هنا تُجري معاملة واحدة: تقرأ ثم تتحقّق ثم تكتب. العميل
   يرسل ما يريد فعله لا نتيجته، فلا يستطيع كتابة رصيد أو قيمة من عنده.

   قاعدة التكلفة: totalInValue = قيمة ما في اليد. ترتفع بالوارد
   والإنتاج وتنخفض بالصرف والتالف، فالمتوسط = القيمة ÷ الرصيد.
   ═══════════════════════════════════════════════════════════════ */

const r2 = (n: number) => Math.round(n * 100) / 100;

type NamedRecipeLine = { barcode: string; itemName: string; unit: string; [key: string]: unknown };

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

async function assertUniqueItemName(db: Firestore, name: string, exceptBarcode?: string) {
  const key = costItemNameKey(name);
  // قرار كتابة: يُقرأ من Firestore مباشرة، لا من كاش الخادم
  const snap = await db.collection("cost_items").select("name").get();
  const duplicate = snap.docs.find((doc) => doc.id !== exceptBarcode && costItemNameKey(doc.data().name ?? "") === key);
  if (duplicate) {
    throw new ApiError(`الصنف «${duplicate.data().name}» مسجّل مسبقاً بالباركود ${duplicate.id} — استخدم الصنف الموجود`);
  }
  return key;
}

interface ItemDoc {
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

function balanceOf(i: ItemDoc) {
  return (i.totalIn ?? 0) - (i.totalOut ?? 0);
}
function avgOf(i: ItemDoc) {
  const b = balanceOf(i);
  return b > 0 ? (i.totalInValue ?? 0) / b : 0;
}

/* ── الوارد ────────────────────────────────────────────────── */

export async function svcAddIncoming(
  db: Firestore,
  d: { itemBarcode: string; supplierName: string; quantity: number; priceBeforeVat: number; invoiceDate: string; createdBy: string }
) {
  const itemRef = db.collection("cost_items").doc(d.itemBarcode);
  const entryRef = db.collection("cost_incoming").doc();

  await runMaterialStockTransaction(db, async (tx) => {
    const snap = await tx.get(itemRef);
    if (!snap.exists) throw new ApiError("الصنف غير مسجّل — سجّله أولاً من صفحة أصناف التكاليف");
    const item = snap.data() as ItemDoc;

    if (!isPurchaseRawItem(item)) throw new ApiError("فاتورة الشراء تقبل المواد الخام فقط");

    const purchaseUnit = item.purchaseUnit || item.unit;
    const purchaseToIssue = Number.isFinite(item.purchaseToIssue) && (item.purchaseToIssue ?? 0) > 0 ? item.purchaseToIssue! : 1;
    const stockQuantity = r2(d.quantity * purchaseToIssue);
    const totalBeforeVat = r2(d.quantity * d.priceBeforeVat);
    tx.set(entryRef, {
      itemBarcode: d.itemBarcode,
      itemName: item.name,
      unit: item.unit,
      dispenseUnit: item.unit,
      purchaseUnit,
      purchaseQuantity: d.quantity,
      purchaseToIssue,
      supplierName: d.supplierName,
      quantity: stockQuantity,
      priceBeforeVat: d.priceBeforeVat,
      totalBeforeVat,
      invoiceDate: d.invoiceDate,
      createdAt: Timestamp.now(),
      createdBy: d.createdBy,
    });
    tx.update(itemRef, {
      totalIn: r2((item.totalIn ?? 0) + stockQuantity),
      totalInValue: r2((item.totalInValue ?? 0) + totalBeforeVat),
    });
    const supplier = purchaseSupplierNames([d.supplierName])[0];
    if (supplier) tx.set(db.collection("cost_settings").doc("suppliers"), { names: FieldValue.arrayUnion(supplier) }, { merge: true });
  });
  return { id: entryRef.id };
}

export async function svcAddIncomingInvoice(
  db: Firestore,
  d: {
    supplierName: string; invoiceNumber: string; invoiceDate: string; createdBy: string;
    lines: { itemBarcode: string; quantity: number; priceBeforeVat: number }[];
  }
) {
  if (d.lines.length === 0) throw new ApiError("أضف مادة واحدة على الأقل إلى الفاتورة");
  const barcodes = d.lines.map((line) => line.itemBarcode);
  if (new Set(barcodes).size !== barcodes.length) throw new ApiError("لا يمكن تكرار المادة نفسها في الفاتورة");
  const invoiceRef = db.collection("cost_purchase_invoices").doc();
  const itemRefs = barcodes.map((barcode) => db.collection("cost_items").doc(barcode));
  const entryRefs = d.lines.map(() => db.collection("cost_incoming").doc());

  await runMaterialStockTransaction(db, async (tx) => {
    const itemSnaps = await Promise.all(itemRefs.map((ref) => tx.get(ref)));
    itemSnaps.forEach((snap) => {
      if (!snap.exists) throw new ApiError("إحدى مواد الفاتورة غير مسجلة");
      if (!isPurchaseRawItem(snap.data() as ItemDoc)) throw new ApiError("فاتورة الشراء تقبل المواد الخام فقط");
    });
    let invoiceTotal = 0;
    d.lines.forEach((line, index) => {
      const item = itemSnaps[index].data() as ItemDoc;
      const purchaseUnit = item.purchaseUnit || item.unit;
      const purchaseToIssue = Number.isFinite(item.purchaseToIssue) && (item.purchaseToIssue ?? 0) > 0 ? item.purchaseToIssue! : 1;
      const stockQuantity = r2(line.quantity * purchaseToIssue);
      const totalBeforeVat = r2(line.quantity * line.priceBeforeVat);
      invoiceTotal = r2(invoiceTotal + totalBeforeVat);
      tx.set(entryRefs[index], {
        invoiceId: invoiceRef.id,
        invoiceNumber: d.invoiceNumber,
        itemBarcode: line.itemBarcode,
        itemName: item.name,
        unit: item.unit,
        dispenseUnit: item.unit,
        purchaseUnit,
        purchaseQuantity: line.quantity,
        purchaseToIssue,
        supplierName: d.supplierName,
        quantity: stockQuantity,
        priceBeforeVat: line.priceBeforeVat,
        totalBeforeVat,
        invoiceDate: d.invoiceDate,
        createdAt: Timestamp.now(),
        createdBy: d.createdBy,
      });
      tx.update(itemRefs[index], {
        totalIn: r2((item.totalIn ?? 0) + stockQuantity),
        totalInValue: r2((item.totalInValue ?? 0) + totalBeforeVat),
      });
    });
    tx.set(invoiceRef, {
      invoiceNumber: d.invoiceNumber,
      supplierName: d.supplierName,
      invoiceDate: d.invoiceDate,
      lineCount: d.lines.length,
      totalBeforeVat: invoiceTotal,
      createdAt: Timestamp.now(),
      createdBy: d.createdBy,
    });
    const supplier = purchaseSupplierNames([d.supplierName])[0];
    if (supplier) tx.set(db.collection("cost_settings").doc("suppliers"), { names: FieldValue.arrayUnion(supplier) }, { merge: true });
  });
  return { id: invoiceRef.id };
}

export async function svcDeleteIncoming(db: Firestore, id: string) {
  const entryRef = db.collection("cost_incoming").doc(id);
  await runMaterialStockTransaction(db, async (tx) => {
    const eSnap = await tx.get(entryRef);
    if (!eSnap.exists) throw new ApiError("العملية غير موجودة", 404);
    const e = eSnap.data() as { itemBarcode: string; quantity: number; totalBeforeVat: number; materialReceiptId?: string;invoiceId?:string };
    if (e.materialReceiptId) throw new ApiError("هذا الوارد مرتبط بطلب مواد؛ صحّح دفعة الاستلام من صفحة طلبات المواد حتى تبقى الكميات متطابقة");
    if(e.invoiceId){const invoice=await tx.get(db.collection("cost_purchase_invoices").doc(e.invoiceId));if(invoice.data()?.expenseVoucherId)throw new ApiError("الوارد مرتبط بسند صرف؛ صحح السند أولًا قبل حذف الوارد");}
    const itemRef = db.collection("cost_items").doc(e.itemBarcode);
    const iSnap = await tx.get(itemRef);

    if (iSnap.exists) {
      const item = iSnap.data() as ItemDoc;
      const balance = balanceOf(item);
      if (e.quantity > balance) {
        throw new ApiError(
          `لا يمكن حذف هذا الوارد — المتبقي من "${item.name}" ${balance} ${item.unit} فقط والحذف يسحب ${e.quantity}. احذف عمليات الصرف أو التالف المرتبطة أولاً.`
        );
      }
      /* استُهلك جزء من الصنف بعد هذا الوارد؟ حذفه حينها يترك متوسطاً
         لا يمثّل أي سعر شراء حقيقي — لأن ما خرج خرج بمتوسط مخلوط لا
         يمكن فكّه. يُمنع الحذف ويُوجَّه إلى التصحيح بوارد معاكس. */
      if ((item.totalOut ?? 0) > 0) {
        throw new ApiError(
          `لا يمكن حذف هذا الوارد — صُرف من "${item.name}" بعده، وحذفه يترك متوسط تكلفة لا يمثّل سعر شراء حقيقي. صحّح بوارد معاكس أو عدّل العملية.`
        );
      }
      tx.update(itemRef, {
        totalIn: (item.totalIn ?? 0) - e.quantity,
        totalInValue: Math.max(0, r2((item.totalInValue ?? 0) - e.totalBeforeVat)),
      });
    }
    tx.delete(entryRef);
  });
}

/* ── المنصرف ───────────────────────────────────────────────── */

/** يتحقّق أن الوجهة صالحة وأن ما تستلزمه موجود.
 *  يُنادى من التسجيل ومن إعادة الإسناد معاً، فلا تنفرد إحداهما بقاعدة. */
export async function assertChannel(
  db: Firestore,
  channel: string | null | undefined,
  d: { concertId: string | null; manualConcertName: string | null; contractId: string | null }
): Promise<OutgoingChannel> {
  const known: OutgoingChannel[] = ["restaurant", "concerts", "contracts"];
  if (!channel) throw new ApiError("حدّد وجهة الصرف: مطعم أو حفلة أو عقد");
  if (!known.includes(channel as OutgoingChannel)) throw new ApiError("وجهة صرف غير معروفة");
  const ch = channel as OutgoingChannel;

  if (ch === "concerts") {
    /* الاسم اليدوي مقبول لكنه لا يُحمَّل على حفلة — تحذيره في الواجهة */
    if (!d.concertId && !d.manualConcertName) {
      throw new ApiError("اختر الحفلة التي تُحمَّل عليها التكلفة");
    }
    if (d.concertId) {
      const snap = await db.collection("concerts").doc(d.concertId).get();
      if (!snap.exists) throw new ApiError("الحفلة غير موجودة");
      if (snap.data()?.status === "cancelled") throw new ApiError("الحفلة ملغاة — لا تُحمَّل عليها تكلفة");
    }
  }

  if (ch === "contracts") {
    if (!d.contractId) throw new ApiError("اختر العقد الذي تُحمَّل عليه التكلفة");
    const snap = await db.collection("contracts").doc(d.contractId).get();
    if (!snap.exists) throw new ApiError("العقد غير موجود");
    if (snap.data()?.status !== "active") throw new ApiError("العقد غير سارٍ — لا تُحمَّل عليه تكلفة");
  }

  return ch;
}

export async function svcAddOutgoing(
  db: Firestore,
  d: {
    itemBarcode: string; quantity: number; unitPrice: number; departmentName: string;
    concertId: string | null; concertName: string | null; clientName: string | null;
    manualConcertName: string | null;
    contractId: string | null; contractName: string | null;
    channel: string | null;
    dispenseDate: string; createdBy: string;
    /** الجدول اليومي للعقود يُسجِّل ما جرى فعلاً في الميدان، والمستودع
     *  قد يتأخر توريده عنه — فيتجاوز فحص الرصيد هنا وحده دون بقية القنوات */
    allowNegativeBalance?: boolean;
  }
) {
  /* الوجهة تُتحقَّق قبل فتح المعاملة — قراءات خارجية لا تصحّ داخلها */
  const channel = await assertChannel(db, d.channel, d);

  const itemRef = db.collection("cost_items").doc(d.itemBarcode);
  const entryRef = db.collection("cost_outgoing").doc();

  await runMaterialStockTransaction(db, async (tx) => {
    const snap = await tx.get(itemRef);
    if (!snap.exists) throw new ApiError("الصنف غير مسجّل");
    const item = snap.data() as ItemDoc;

    const balance = balanceOf(item);
    if (!d.allowNegativeBalance && d.quantity > balance) {
      throw new ApiError(`الكمية المتوفرة من "${item.name}" غير كافية (المتوفر: ${balance} ${item.unit})`);
    }

    const stockValue = r2(avgOf(item) * d.quantity);
    tx.set(entryRef, {
      itemBarcode: d.itemBarcode,
      itemName: item.name,
      unit: item.unit,
      quantity: d.quantity,
      unitPrice: d.unitPrice,
      totalCost: r2(d.quantity * d.unitPrice),
      stockValue,
      departmentName: d.departmentName,
      channel,
      /* ما لا تستلزمه القناة يُفرَّغ: عملية مطعم لا تحمل بقايا حفلة
         اختيرت ثم بُدِّلت القناة قبل الحفظ */
      concertId:  channel === "concerts" ? d.concertId : null,
      concertName: channel === "concerts" ? d.concertName : null,
      clientName:  channel === "concerts" ? d.clientName : null,
      manualConcertName: channel === "concerts" ? d.manualConcertName : null,
      contractId:   channel === "contracts" ? d.contractId : null,
      contractName: channel === "contracts" ? d.contractName : null,
      dispenseDate: d.dispenseDate,
      returnedQty: 0,
      damagedQty: 0,
      createdAt: Timestamp.now(),
      createdBy: d.createdBy,
    });
    tx.update(itemRef, {
      totalOut: (item.totalOut ?? 0) + d.quantity,
      totalInValue: Math.max(0, r2((item.totalInValue ?? 0) - stockValue)),
    });
  });
  return { id: entryRef.id };
}

export async function svcDeleteOutgoing(db: Firestore, id: string) {
  const entryRef = db.collection("cost_outgoing").doc(id);
  await runMaterialStockTransaction(db, async (tx) => {
    const eSnap = await tx.get(entryRef);
    if (!eSnap.exists) throw new ApiError("العملية غير موجودة", 404);
    const e = eSnap.data() as { itemBarcode: string; quantity: number; returnedQty?: number; stockValue?: number };
    const itemRef = db.collection("cost_items").doc(e.itemBarcode);
    const iSnap = await tx.get(itemRef);

    // ما رجع سبق أن أُعيد للرصيد، فلا يُعاد مرتين
    const stillOut = e.quantity - (e.returnedQty ?? 0);
    const perUnit = e.quantity > 0 ? (e.stockValue ?? 0) / e.quantity : 0;

    if (iSnap.exists) {
      const item = iSnap.data() as ItemDoc;
      tx.update(itemRef, {
        totalOut: Math.max(0, (item.totalOut ?? 0) - stillOut),
        totalInValue: r2((item.totalInValue ?? 0) + perUnit * stillOut),
      });
    }
    tx.delete(entryRef);
  });
}

export async function svcSettleOutgoing(
  db: Firestore,
  id: string,
  d: { returnedQty: number; damagedQty: number; reason: string; damageDate: string; createdBy: string }
) {
  const entryRef = db.collection("cost_outgoing").doc(id);
  const damageRef = db.collection("cost_damage").doc();

  await runMaterialStockTransaction(db, async (tx) => {
    const eSnap = await tx.get(entryRef);
    if (!eSnap.exists) throw new ApiError("العملية غير موجودة", 404);
    const e = eSnap.data() as {
      itemBarcode: string; itemName: string; unit: string; quantity: number; unitPrice: number;
      stockValue?: number; returnedQty?: number; damagedQty?: number;
      concertId?: string | null; concertName?: string | null; clientName?: string | null;
    };
    const itemRef = db.collection("cost_items").doc(e.itemBarcode);
    const iSnap = await tx.get(itemRef);

    const returned = r2(d.returnedQty), damaged = r2(d.damagedQty);
    if (returned < 0 || damaged < 0) throw new ApiError("الكميات لا تقبل قيماً سالبة");
    if (returned + damaged <= 0) throw new ApiError("أدخل كمية مرتجعة أو تالفة");

    const already = (e.returnedQty ?? 0) + (e.damagedQty ?? 0);
    const remaining = e.quantity - already;
    if (returned + damaged > remaining + 1e-9) {
      throw new ApiError(`المتبقي من هذه العملية ${remaining} ${e.unit} فقط`);
    }

    const newReturned = (e.returnedQty ?? 0) + returned;
    const newDamaged = (e.damagedQty ?? 0) + damaged;
    const consumed = e.quantity - newReturned - newDamaged;
    const perUnit = e.quantity > 0 ? (e.stockValue ?? 0) / e.quantity : 0;

    tx.update(entryRef, {
      returnedQty: newReturned,
      damagedQty: newDamaged,
      totalCost: r2(consumed * e.unitPrice),
    });

    // المرتجع وحده يعود للرصيد بقيمته التي خرج بها
    if (returned > 0 && iSnap.exists) {
      const item = iSnap.data() as ItemDoc;
      tx.update(itemRef, {
        totalOut: Math.max(0, (item.totalOut ?? 0) - returned),
        totalInValue: r2((item.totalInValue ?? 0) + perUnit * returned),
      });
    }

    if (damaged > 0) {
      tx.set(damageRef, {
        itemBarcode: e.itemBarcode,
        itemName: e.itemName,
        unit: e.unit,
        quantity: damaged,
        unitCost: e.unitPrice,
        totalCost: r2(damaged * e.unitPrice),
        reason: d.reason,
        source: "outgoing",
        outgoingId: id,
        concertId: e.concertId ?? null,
        concertName: e.concertName ?? null,
        clientName: e.clientName ?? null,
        damageDate: d.damageDate,
        createdAt: Timestamp.now(),
        createdBy: d.createdBy,
      });
    }
  });
}

/* ── تعديل عملية صرف قائمة ─────────────────────────────────────
   الحفلة تُصرف مرة، أما عقد المقصف فيُعدَّل يومه مراراً حتى يُقفل.
   الحذف وإعادة الإنشاء يعيد التسعير بمتوسط لحظةٍ أخرى فينحرف التاريخ،
   ولذلك تُحرَّك الكمية بالفرق وحده: الزيادة تخرج بمتوسط اليوم، والنقص
   يعود بالقيمة التي خرج بها فعلاً (stockValue ÷ quantity) — فمهما
   عُدِّل الرقم صعوداً ونزولاً عاد المخزون وقيمته إلى ما كانا عليه.

   لا يستدعيها شيء من المسارات القائمة: أُضيفت للجدول اليومي وحده.  */
export async function svcAdjustOutgoingQty(db: Firestore, id: string, newQty: number, allowNegativeBalance = false) {
  if (newQty < 0) throw new ApiError("الكمية لا تقبل قيمة سالبة");
  const entryRef = db.collection("cost_outgoing").doc(id);

  await runMaterialStockTransaction(db, async (tx) => {
    const eSnap = await tx.get(entryRef);
    if (!eSnap.exists) throw new ApiError("عملية الصرف غير موجودة", 404);
    const e = eSnap.data() as {
      itemBarcode: string; itemName: string; unit: string; quantity: number;
      unitPrice: number; stockValue?: number; returnedQty?: number; damagedQty?: number;
    };
    const delta = r2(newQty - e.quantity);
    if (delta === 0) return;

    const settled = (e.returnedQty ?? 0) + (e.damagedQty ?? 0);
    if (newQty < settled) {
      throw new ApiError(`لا تُنقص الكمية دون ${settled} — هذا ما حُسم منها إرجاعاً أو تلفاً`);
    }

    const itemRef = db.collection("cost_items").doc(e.itemBarcode);
    const iSnap = await tx.get(itemRef);
    if (!iSnap.exists) throw new ApiError("الصنف غير مسجّل");
    const item = iSnap.data() as ItemDoc;

    let valueDelta: number; // ما يخرج من قيمة المخزون (+) أو يعود إليها (−)
    if (delta > 0) {
      const balance = balanceOf(item);
      if (!allowNegativeBalance && delta > balance + 1e-9) {
        throw new ApiError(`الكمية المتوفرة من "${item.name}" غير كافية (المتوفر: ${balance} ${item.unit})`);
      }
      valueDelta = r2(avgOf(item) * delta);
    } else {
      const perUnit = e.quantity > 0 ? (e.stockValue ?? 0) / e.quantity : 0;
      valueDelta = r2(perUnit * delta); // سالب — يعود للمخزون
    }

    const consumed = r2(newQty - settled);
    tx.update(entryRef, {
      quantity: newQty,
      stockValue: Math.max(0, r2((e.stockValue ?? 0) + valueDelta)),
      totalCost: r2(consumed * e.unitPrice),
    });
    tx.update(itemRef, {
      totalOut: Math.max(0, r2((item.totalOut ?? 0) + delta)),
      totalInValue: Math.max(0, r2((item.totalInValue ?? 0) - valueDelta)),
    });
  });
}

/** ضبط التالف على قيمة مطلقة لا تراكمية.
 *
 *  svcSettleOutgoing تُضيف إلى ما سبق، وهو الصواب حين يصل الإرجاع
 *  دفعات. أما الجدول اليومي فيعيد إرسال حالة اليوم كاملة كل حفظ، فلو
 *  جُمعت لتضاعف التالف بكل ضغطة حفظ. ولذلك مستند التالف هنا معرّفه
 *  مشتقّ من عملية الصرف: يُعاد كتابته لا يُكرَّر.
 *
 *  التالف لا يعود للمخزون — خرج فعلاً — ولا يُحمَّل على العقد: يُطرح
 *  من totalCost ويُسجَّل تالفاً عاماً، تماماً كما يفعل الموقع اليوم.  */
export async function svcSetOutgoingDamage(
  db: Firestore,
  id: string,
  d: { damagedQty: number; reason: string; damageDate: string; createdBy: string }
) {
  if (d.damagedQty < 0) throw new ApiError("التالف لا يقبل قيمة سالبة");
  const entryRef = db.collection("cost_outgoing").doc(id);
  const damageRef = db.collection("cost_damage").doc(`out_${id}`);

  await runMaterialStockTransaction(db, async (tx) => {
    const eSnap = await tx.get(entryRef);
    if (!eSnap.exists) throw new ApiError("عملية الصرف غير موجودة", 404);
    const e = eSnap.data() as {
      itemBarcode: string; itemName: string; unit: string; quantity: number;
      unitPrice: number; returnedQty?: number; damagedQty?: number;
      contractId?: string | null; contractName?: string | null;
    };
    const dmg = r2(d.damagedQty);
    if (dmg + (e.returnedQty ?? 0) > e.quantity + 1e-9) {
      throw new ApiError(`التالف ${dmg} أكثر من المصروف ${e.quantity} ${e.unit}`);
    }
    const consumed = r2(e.quantity - (e.returnedQty ?? 0) - dmg);
    tx.update(entryRef, { damagedQty: dmg, totalCost: r2(consumed * e.unitPrice) });

    if (dmg > 0) {
      tx.set(damageRef, {
        itemBarcode: e.itemBarcode,
        itemName: e.itemName,
        unit: e.unit,
        quantity: dmg,
        unitCost: e.unitPrice,
        totalCost: r2(dmg * e.unitPrice),
        reason: d.reason,
        source: "outgoing",
        outgoingId: id,
        concertId: null,
        concertName: null,
        clientName: null,
        contractId: e.contractId ?? null,
        contractName: e.contractName ?? null,
        damageDate: d.damageDate,
        createdAt: Timestamp.now(),
        createdBy: d.createdBy,
      });
    } else {
      tx.delete(damageRef); // عاد التالف صفراً — لا يبقى قيد بلا كمية
    }
  });
}

/* ── الإنتاج ───────────────────────────────────────────────── */

export async function svcAddProduction(
  db: Firestore,
  d: {
    outputBarcode: string; outputQty: number; inputs: { barcode: string; qty: number }[];
    /** أقسام البيع التي يُضمّ إليها المنتج — إلزامية، فمنتج بلا قسم
     *  لا يظهر عند الصرف ولا عند اختيار أصناف الحفلة */
    sectionIds: string[];
    productionDate: string; expiryDate: string | null; notes: string | null; createdBy: string;
  }
) {
  if (d.inputs.length === 0) throw new ApiError("أضف مادة خام واحدة على الأقل");

  /* الأقسام تُتحقَّق قبل المعاملة — قراءات خارجية لا تصحّ داخلها */
  const sections = [...new Set((d.sectionIds ?? []).filter(Boolean))];
  if (sections.length === 0) throw new ApiError("اختر القسم الذي يُضمّ إليه المنتج");
  for (const id of sections) {
    if (!(await db.collection("sales_sections").doc(id).get()).exists) {
      throw new ApiError("أحد الأقسام المختارة غير موجود");
    }
  }
  if (d.inputs.some((i) => i.barcode === d.outputBarcode)) {
    throw new ApiError("لا يمكن أن يكون الصنف المُنتَج أحد مدخلاته");
  }
  const seen = new Set<string>();
  for (const i of d.inputs) {
    if (seen.has(i.barcode)) throw new ApiError("تكرّرت مادة خام في المدخلات");
    seen.add(i.barcode);
  }

  const outputRef = db.collection("cost_items").doc(d.outputBarcode);
  const inputRefs = d.inputs.map((i) => db.collection("cost_items").doc(i.barcode));
  const prodRef = db.collection("cost_production").doc();

  await runMaterialStockTransaction(db, async (tx) => {
    const outSnap = await tx.get(outputRef);
    if (!outSnap.exists) throw new ApiError("الصنف المُنتَج غير مسجّل");
    const inSnaps = await Promise.all(inputRefs.map((r) => tx.get(r)));

    const output = outSnap.data() as ItemDoc;
    const lines: { barcode: string; itemName: string; unit: string; qty: number; unitCost: number; totalCost: number }[] = [];
    let totalCost = 0;

    for (let i = 0; i < d.inputs.length; i++) {
      const snap = inSnaps[i];
      if (!snap.exists) throw new ApiError("إحدى المواد الخام غير مسجّلة");
      const item = snap.data() as ItemDoc;
      const balance = balanceOf(item);
      if (d.inputs[i].qty > balance) {
        throw new ApiError(`الكمية المتوفرة من "${item.name}" غير كافية (المتوفر: ${balance} ${item.unit})`);
      }
      const unitCost = avgOf(item);
      const lineCost = r2(unitCost * d.inputs[i].qty);
      totalCost += lineCost;
      lines.push({
        barcode: d.inputs[i].barcode, itemName: item.name, unit: item.unit,
        qty: d.inputs[i].qty, unitCost: r2(unitCost), totalCost: lineCost,
      });
    }

    totalCost = r2(totalCost);
    tx.set(prodRef, {
      outputBarcode: d.outputBarcode,
      outputName: output.name,
      outputUnit: output.unit,
      outputQty: d.outputQty,
      inputs: lines,
      totalCost,
      unitCost: r2(totalCost / d.outputQty),
      productionDate: d.productionDate,
      expiryDate: d.expiryDate,
      notes: d.notes,
      createdAt: Timestamp.now(),
      createdBy: d.createdBy,
    });

    for (let i = 0; i < inputRefs.length; i++) {
      const item = inSnaps[i].data() as ItemDoc;
      tx.update(inputRefs[i], {
        totalOut: (item.totalOut ?? 0) + d.inputs[i].qty,
        totalInValue: Math.max(0, r2((item.totalInValue ?? 0) - lines[i].totalCost)),
      });
    }
    tx.update(outputRef, {
      totalIn: (output.totalIn ?? 0) + d.outputQty,
      totalInValue: r2((output.totalInValue ?? 0) + totalCost),
      productionDate: d.productionDate,
      expiryDate: d.expiryDate,
      /* يُضمّ لأقسامه هنا لا في خطوة لاحقة تُنسى — الاتحاد لا الاستبدال
         حتى لا يفقد المنتج قسماً ضُمّ إليه في إنتاج سابق */
      salesSections: [...new Set([...(output.salesSections ?? []), ...sections])],
    });
  });
  return { id: prodRef.id };
}

/** تعديل عملية إنتاج قائمة: يعكس أثرها القديم على المخزون ثم يطبّق
 *  الجديد، ذرّياً في معاملة واحدة — لا حذفاً ثم إنشاءً، فلا تنكشف
 *  حالة وسيطة ولا يفلت خطأ منتصف الطريق.
 *
 *  الصنف المُنتَج ثابت لا يُغيَّر: تصحيح كمياته وتاريخه ومدخلاته وارد،
 *  أمّا تحويل الإنتاج إلى صنف آخر فمعناه حذف هذه العملية وتسجيل غيرها.
 *  ولذلك أقسام البيع لا تُمسّ هنا أيضاً — لم تُخزَّن على العملية أصلاً
 *  بل اتُّحدت مرة على الصنف وقت الإنشاء، فلا سبيل لمعرفة أي جزء منها
 *  يخصّ هذه العملية بعينها ليُعاد أو يُستبدل.
 *
 *  كل مادة خام تُعاد إلى رصيدها ومتوسطها كأن هذه العملية لم تكن، ثم
 *  تُستهلك المدخلات الجديدة من ذلك الرصيد "المُعاد" — فتعديل كمية من
 *  40 إلى 45 لا يُرفض بحجة أن الـ40 الأولى محجوزة أصلاً بهذه العملية
 *  نفسها. ومادة أُزيلت من القائمة تُعاد فقط بلا استهلاك جديد. */
export async function svcUpdateProduction(
  db: Firestore,
  id: string,
  d: {
    outputQty: number;
    inputs: { barcode: string; qty: number }[];
    productionDate: string; expiryDate: string | null; notes: string | null;
  }
) {
  if (d.inputs.length === 0) throw new ApiError("أضف مادة خام واحدة على الأقل");
  const seen = new Set<string>();
  for (const i of d.inputs) {
    if (seen.has(i.barcode)) throw new ApiError("تكرّرت مادة خام في المدخلات");
    seen.add(i.barcode);
  }

  const prodRef = db.collection("cost_production").doc(id);

  await runMaterialStockTransaction(db, async (tx) => {
    const pSnap = await tx.get(prodRef);
    if (!pSnap.exists) throw new ApiError("عملية الإنتاج غير موجودة", 404);
    const p = pSnap.data() as {
      outputBarcode: string; outputQty: number; totalCost: number;
      inputs: { barcode: string; qty: number; totalCost: number }[];
    };
    if (d.inputs.some((i) => i.barcode === p.outputBarcode)) {
      throw new ApiError("لا يمكن أن يكون الصنف المُنتَج أحد مدخلاته");
    }

    const outputRef = db.collection("cost_items").doc(p.outputBarcode);

    // اتحاد مراجع المدخلات القديمة والجديدة — صنف ظهر في الاثنين يُقرأ مرة واحدة
    const refByBarcode = new Map<string, FirebaseFirestore.DocumentReference>();
    for (const i of p.inputs) refByBarcode.set(i.barcode, db.collection("cost_items").doc(i.barcode));
    for (const i of d.inputs) refByBarcode.set(i.barcode, db.collection("cost_items").doc(i.barcode));
    const barcodes = [...refByBarcode.keys()];

    const [outSnap, ...inSnaps] = await Promise.all([
      tx.get(outputRef),
      ...barcodes.map((b) => tx.get(refByBarcode.get(b)!)),
    ]);
    const snapByBarcode = new Map(barcodes.map((b, i) => [b, inSnaps[i]]));

    if (!outSnap.exists) throw new ApiError("الصنف المُنتَج غير مسجّل");
    const output = outSnap.data() as ItemDoc;

    // ١) عكس القديم على الصنف المُنتَج
    const outBalance = balanceOf(output);
    if (p.outputQty > outBalance) {
      throw new ApiError(
        `لا يمكن تعديل هذا الإنتاج — صُرف من المُنتَج ما يجعل المتبقي ${outBalance} ${output.unit} فقط`
      );
    }
    let outTotalIn = (output.totalIn ?? 0) - p.outputQty;
    let outTotalInValue = Math.max(0, r2((output.totalInValue ?? 0) - p.totalCost));

    // ٢) عكس القديم لكل مدخل — أرقام محلية بلا كتابة فعلية بعد
    const state = new Map<string, { totalIn: number; totalOut: number; totalInValue: number; name: string; unit: string }>();
    for (const barcode of barcodes) {
      const snap = snapByBarcode.get(barcode)!;
      if (!snap.exists) continue; // صنف حُذف من التكاليف — لا شيء يُعاد إليه
      const item = snap.data() as ItemDoc;
      let totalOut = item.totalOut ?? 0;
      let totalInValue = item.totalInValue ?? 0;
      const old = p.inputs.find((i) => i.barcode === barcode);
      if (old) {
        totalOut = Math.max(0, totalOut - old.qty);
        totalInValue = r2(totalInValue + old.totalCost);
      }
      state.set(barcode, { totalIn: item.totalIn ?? 0, totalOut, totalInValue, name: item.name, unit: item.unit });
    }

    // ٣) تطبيق الجديد: استهلاك من الرصيد "المُعاد" أعلاه
    const newLines: { barcode: string; itemName: string; unit: string; qty: number; unitCost: number; totalCost: number }[] = [];
    let newTotalCost = 0;
    for (const inp of d.inputs) {
      const s = state.get(inp.barcode);
      if (!s) throw new ApiError("إحدى المواد الخام غير مسجّلة");
      const synthetic: ItemDoc = { name: s.name, unit: s.unit, totalIn: s.totalIn, totalOut: s.totalOut, totalInValue: s.totalInValue };
      const balance = balanceOf(synthetic);
      if (inp.qty > balance) {
        throw new ApiError(`الكمية المتوفرة من "${s.name}" غير كافية (المتوفر: ${balance} ${s.unit})`);
      }
      const unitCost = avgOf(synthetic);
      const lineCost = r2(unitCost * inp.qty);
      newTotalCost += lineCost;
      newLines.push({ barcode: inp.barcode, itemName: s.name, unit: s.unit, qty: inp.qty, unitCost: r2(unitCost), totalCost: lineCost });
      state.set(inp.barcode, { ...s, totalOut: r2(s.totalOut + inp.qty), totalInValue: Math.max(0, r2(s.totalInValue - lineCost)) });
    }
    newTotalCost = r2(newTotalCost);

    for (const barcode of barcodes) {
      const s = state.get(barcode);
      if (!s) continue;
      tx.update(refByBarcode.get(barcode)!, { totalOut: s.totalOut, totalInValue: s.totalInValue });
    }

    outTotalIn = r2(outTotalIn + d.outputQty);
    outTotalInValue = r2(outTotalInValue + newTotalCost);
    tx.update(outputRef, { totalIn: outTotalIn, totalInValue: outTotalInValue });

    tx.update(prodRef, {
      outputQty: d.outputQty,
      inputs: newLines,
      totalCost: newTotalCost,
      unitCost: d.outputQty > 0 ? r2(newTotalCost / d.outputQty) : 0,
      productionDate: d.productionDate,
      expiryDate: d.expiryDate,
      notes: d.notes,
    });
  });
}

export async function svcDeleteProduction(db: Firestore, id: string) {
  const prodRef = db.collection("cost_production").doc(id);
  await runMaterialStockTransaction(db, async (tx) => {
    const pSnap = await tx.get(prodRef);
    if (!pSnap.exists) throw new ApiError("عملية الإنتاج غير موجودة", 404);
    const p = pSnap.data() as {
      outputBarcode: string; outputQty: number; totalCost: number;
      inputs: { barcode: string; qty: number; totalCost: number }[];
    };

    const outputRef = db.collection("cost_items").doc(p.outputBarcode);
    const inputRefs = p.inputs.map((i) => db.collection("cost_items").doc(i.barcode));
    const outSnap = await tx.get(outputRef);
    const inSnaps = await Promise.all(inputRefs.map((r) => tx.get(r)));

    if (outSnap.exists) {
      const o = outSnap.data() as ItemDoc;
      const balance = balanceOf(o);
      if (p.outputQty > balance) {
        throw new ApiError(
          `لا يمكن حذف هذا الإنتاج — صُرف من المُنتَج ما يجعل المتبقي ${balance} ${o.unit} فقط`
        );
      }
      tx.update(outputRef, {
        totalIn: (o.totalIn ?? 0) - p.outputQty,
        totalInValue: Math.max(0, r2((o.totalInValue ?? 0) - p.totalCost)),
      });
    }
    for (let i = 0; i < inputRefs.length; i++) {
      if (!inSnaps[i].exists) continue;
      const item = inSnaps[i].data() as ItemDoc;
      tx.update(inputRefs[i], {
        totalOut: Math.max(0, (item.totalOut ?? 0) - p.inputs[i].qty),
        totalInValue: r2((item.totalInValue ?? 0) + p.inputs[i].totalCost),
      });
    }
    tx.delete(prodRef);
  });
}

/* ── التالف ────────────────────────────────────────────────── */

export async function svcAddStoreDamage(
  db: Firestore,
  d: { itemBarcode: string; quantity: number; reason: string; damageDate: string; createdBy: string }
) {
  const itemRef = db.collection("cost_items").doc(d.itemBarcode);
  const damageRef = db.collection("cost_damage").doc();

  await runMaterialStockTransaction(db, async (tx) => {
    const snap = await tx.get(itemRef);
    if (!snap.exists) throw new ApiError("الصنف غير مسجّل");
    const item = snap.data() as ItemDoc;
    const balance = balanceOf(item);
    if (d.quantity > balance) {
      throw new ApiError(`الكمية المتوفرة من "${item.name}" غير كافية (المتوفر: ${balance} ${item.unit})`);
    }
    const unitCost = avgOf(item);
    const totalCost = r2(unitCost * d.quantity);

    tx.set(damageRef, {
      itemBarcode: d.itemBarcode,
      itemName: item.name,
      unit: item.unit,
      quantity: d.quantity,
      unitCost: r2(unitCost),
      totalCost,
      reason: d.reason,
      source: "store",
      outgoingId: null,
      concertId: null,
      concertName: null,
      clientName: null,
      damageDate: d.damageDate,
      createdAt: Timestamp.now(),
      createdBy: d.createdBy,
    });
    tx.update(itemRef, {
      totalOut: (item.totalOut ?? 0) + d.quantity,
      totalInValue: Math.max(0, r2((item.totalInValue ?? 0) - totalCost)),
    });
  });
  return { id: damageRef.id };
}

export async function svcDeleteDamage(db: Firestore, id: string) {
  const damageRef = db.collection("cost_damage").doc(id);
  await runMaterialStockTransaction(db, async (tx) => {
    const dSnap = await tx.get(damageRef);
    if (!dSnap.exists) throw new ApiError("القيد غير موجود", 404);
    const e = dSnap.data() as {
      itemBarcode: string; quantity: number; totalCost: number;
      source: "store" | "outgoing"; outgoingId?: string | null;
    };

    const itemRef = db.collection("cost_items").doc(e.itemBarcode);
    const outRef = e.outgoingId ? db.collection("cost_outgoing").doc(e.outgoingId) : null;
    const iSnap = await tx.get(itemRef);
    const oSnap = outRef ? await tx.get(outRef) : null;

    // تالف المستودع خرج بقيد التالف نفسه فيعود؛ وتالف الصرف خرج مع
    // الصرف فلا يعود للمخزون بل تعود قيمته إلى تكلفة الحفلة
    if (e.source === "store" && iSnap.exists) {
      const item = iSnap.data() as ItemDoc;
      tx.update(itemRef, {
        totalOut: Math.max(0, (item.totalOut ?? 0) - e.quantity),
        totalInValue: r2((item.totalInValue ?? 0) + e.totalCost),
      });
    }
    if (outRef && oSnap?.exists) {
      const o = oSnap.data() as { quantity: number; unitPrice: number; returnedQty?: number; damagedQty?: number };
      const newDamaged = Math.max(0, (o.damagedQty ?? 0) - e.quantity);
      const consumed = o.quantity - (o.returnedQty ?? 0) - newDamaged;
      tx.update(outRef, { damagedQty: newDamaged, totalCost: r2(consumed * o.unitPrice) });
    }
    tx.delete(damageRef);
  });
}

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
