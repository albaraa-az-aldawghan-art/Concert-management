import { Timestamp, Firestore, FieldValue } from "firebase-admin/firestore";
import { isPurchaseRawItem, purchaseSupplierNames } from "@/lib/purchase-options";
import { ApiError } from "@/lib/server/guard";
import { runMaterialStockTransaction } from "@/lib/server/material-stock-transaction";
import { r2, balanceOf, type ItemDoc } from "./shared";

/* الوارد — جزء من منطق التكاليف على الخادم (انظر lib/server/costs-core.ts). */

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
