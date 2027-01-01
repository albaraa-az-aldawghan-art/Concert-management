import { Timestamp, Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";
import { OutgoingChannel } from "@/types";
import { runMaterialStockTransaction } from "@/lib/server/material-stock-transaction";
import { r2, balanceOf, avgOf, type ItemDoc } from "./shared";

/* المنصرف وتعديل عمليات الصرف — جزء من منطق التكاليف على الخادم (انظر lib/server/costs-core.ts). */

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
