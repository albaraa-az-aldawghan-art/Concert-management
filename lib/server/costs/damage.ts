import { Timestamp, Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";
import { runMaterialStockTransaction } from "@/lib/server/material-stock-transaction";
import { r2, balanceOf, avgOf, type ItemDoc } from "./shared";

/* التالف — جزء من منطق التكاليف على الخادم (انظر lib/server/costs-core.ts). */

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
