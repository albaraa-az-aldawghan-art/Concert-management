import { Timestamp, Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";
import { expenseHalalas, exportExpenseDate } from "./expenses-export";
import { syncDispenseRequest } from "@/lib/server/dispense-requests-core";

/* دفعات الحفلات على الخادم: المدفوع مشتقّ من مجموع الدفعات لا من رقم
   يرسله العميل. والفاتورة لم تعد هنا — صارت على الحفلة نفسها، فاتورة
   واحدة للعمل كله لا لكل دفعة (svcSetConcertInvoice). */

interface PaymentInput {
  concertId: string;
  method: "card" | "cash" | "bank_transfer";
  amount: number;
  date: string;
  cardType: "visa" | "mada" | null;
  receiverName: string | null;
  bankName: string | null;
  senderName: string | null;
  createdBy: string;
}

export async function svcAddPayment(db: Firestore, d: PaymentInput, opts: { confirmConcert: boolean }) {
  const amount = expenseHalalas(d.amount, "قيمة الدفعة");
  if (amount <= 0) throw new ApiError("قيمة الدفعة يجب أن تكون أكبر من صفر");
  exportExpenseDate(d.date, "تاريخ الدفعة");
  const ref = db.collection("concert_payments").doc();
  const concertRef = db.collection("concerts").doc(d.concertId);
  const confirmed = await db.runTransaction(async tx => {
    const concert = await tx.get(concertRef);
    if (!concert.exists) throw new ApiError("الحفلة غير موجودة", 404);
    if (concert.data()?.status === "cancelled") throw new ApiError("الحفلة ملغاة — لا تُسجَّل عليها دفعات");
    const payments = await tx.get(db.collection("concert_payments").where("concertId", "==", d.concertId));
    const paid = payments.docs.reduce((sum, p) => sum + Math.round((p.data().amount ?? 0) * 100), 0);
    const price = Math.round((concert.data()?.price ?? 0) * 100);
    if (price > 0 && amount > price - paid) {
      throw new ApiError(`المبلغ أكبر من المتبقي على الحفلة (${(price - paid) / 100} ريال). عدّل سعر الحفلة أولاً إن تغيّر.`);
    }
    const confirm = opts.confirmConcert && concert.data()?.status === "planned";
    tx.set(ref, { ...d, amount: amount / 100, createdAt: Timestamp.now() });
    tx.update(concertRef, { deposit: (paid + amount) / 100, ...(confirm ? { status: "confirmed" } : {}) });
    return confirm;
  });
  if (confirmed) await syncDispenseRequest(db, d.concertId, "system");
  return { id: ref.id };
}

export async function svcDeletePayment(db: Firestore, paymentId: string) {
  const ref = db.collection("concert_payments").doc(paymentId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ApiError("الدفعة غير موجودة", 404);
    if (snap.data()?.receiptVoucherId) throw new ApiError("الدفعة مرتبطة بسند قبض. ألغِ قيد السند أولًا قبل حذف الدفعة.", 409);
    const concertId = snap.data()!.concertId as string;
    const payments = await tx.get(db.collection("concert_payments").where("concertId", "==", concertId));
    const paid = payments.docs.reduce((sum, p) => sum + (p.id === paymentId ? 0 : Math.round((p.data().amount ?? 0) * 100)), 0);
    tx.delete(ref);
    tx.update(db.collection("concerts").doc(concertId), { deposit: paid / 100 });
  });
}
