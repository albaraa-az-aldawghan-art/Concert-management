import { Timestamp, Firestore } from "firebase-admin/firestore";
import { ApiError } from "@/lib/server/guard";
import { riyadhDateString } from "@/lib/event-date";
import { syncDispenseRequest } from "@/lib/server/dispense-requests-core";
import { svcSettleOutgoing } from "@/lib/server/costs-core";
import { svcReleaseConcertStock } from "@/lib/server/stock-core";
import { concertCustomerId, normalizeCustomerPhone } from "@/lib/concert-customers";
import { normalizeClientContact } from "@/lib/customer-choices";
import { normalizePurchaseOrderNumber } from "@/lib/concert-purchase-order";
import { customerPhoneOwners, listCustomerChoices } from "./customer-choices";

/* ═══════════════════════════════════════════════════════════════
   الحفلات وفواتير مصروفاتها على الخادم.

   رقم الحفلة يُولَّد من عدّاد داخل معاملة فلا يتكرّر رقمان مهما تزامن
   الطلبان. والحقول المشتقّة (تكلفة النقل والعمالة والأخرى) تُعاد كتابتها
   من الفواتير بعد كل تغيير، فلا يكتبها أحد يدوياً ثم تنحرف بصمت.
   ═══════════════════════════════════════════════════════════════ */

const r2 = (n: number) => Math.round(n * 100) / 100;

/** التاريخ يصل عبر JSON كـ{seconds,nanoseconds} أو نصاً — يُعاد إلى
 *  Timestamp حقيقي، وإلا خُزّن كخريطة فتعطّل كل فلاتر التاريخ والترتيب */
function toTimestamp(v: unknown): Timestamp | null {
  if (!v) return null;
  if (v instanceof Timestamp) return v;
  if (typeof v === "object" && v !== null && "seconds" in v) {
    const o = v as { seconds: number; nanoseconds?: number };
    return new Timestamp(Number(o.seconds), Number(o.nanoseconds ?? 0));
  }
  if (typeof v === "string" || typeof v === "number") {
    const ms = typeof v === "number" ? v : Date.parse(v);
    if (!isNaN(ms)) return Timestamp.fromMillis(ms);
  }
  return null;
}

/* ── إنشاء وتعديل الحفلة ───────────────────────────────────── */

export async function svcCreateConcert(db: Firestore, d: Record<string, unknown>, uid: string) {
  const purchaseOrderNumber = normalizePurchaseOrderNumber(d.purchaseOrderNumber);
  d={...d,...normalizeClientContact({clientName:d.clientName??d.name,clientPhone:d.clientPhone,clientPhone2:d.clientPhone2})};
  const counterRef = db.collection("counters").doc("concerts");
  const concertRef = db.collection("concerts").doc();
  const phoneKey = normalizeCustomerPhone(d.clientPhone);
  let customerId = concertCustomerId(d.clientPhone, concertRef.id);
  const owners=await customerPhoneOwners(db,phoneKey);
  if(owners.length>1)throw new ApiError("رقم الجوال مرتبط بأكثر من عميل؛ راجع سجل العملاء قبل الحفظ");
  if(owners.length)customerId=owners[0];
  if(d.customerId){
    if(typeof d.customerId!=="string"||!/^(phone_|concert_)[A-Za-z0-9_-]+$/.test(d.customerId))throw new ApiError("معرّف العميل غير صحيح");
    const selected=await db.collection("concert_customers").doc(d.customerId).get();
    if(!selected.exists&&!(await listCustomerChoices(db)).some(c=>c.id===d.customerId))throw new ApiError("العميل المختار لم يعد موجودًا؛ حدّث قائمة العملاء");
    if(owners.some(owner=>owner!==d.customerId))throw new ApiError("رقم الجوال يخص عميلًا آخر؛ اختره من القائمة بدل دمج العميلين");
    customerId=d.customerId;
  }
  if((await customerPhoneOwners(db,normalizeCustomerPhone(d.clientPhone2))).some(owner=>owner!==customerId))throw new ApiError("رقم الجوال الثاني مرتبط بعميل آخر؛ اختر العميل الصحيح قبل الحفظ");
  const customerRef = db.collection("concert_customers").doc(customerId);
  const initialExpenses = Array.isArray(d.initialExpenses) ? d.initialExpenses as {
    type?: unknown; description?: unknown; amount?: unknown; vatIncluded?: unknown;
    invoiceDate?: unknown; supplierName?: unknown;
  }[] : [];
  const expenseRefs = initialExpenses.map(() => db.collection("concert_expenses").doc());
  let concertNumber = 1;

  await db.runTransaction(async (tx) => {
    const expenseSettingsRef = db.collection("expense_settings").doc("config");
    const [cSnap, expenseSettingsSnap, customerSnap] = await Promise.all([
      tx.get(counterRef),
      tx.get(expenseSettingsRef),
      tx.get(customerRef),
    ]);
    const configuredTypes = expenseSettingsSnap.data()?.types;
    const kindByType = new Map<string, "transport" | "labor" | "other">(
      (Array.isArray(configuredTypes) ? configuredTypes : [])
        .filter((item): item is { name: string; kind: "transport" | "labor" | "other" } =>
          !!item && typeof item.name === "string" && ["transport", "labor", "other"].includes(item.kind))
        .map((item) => [item.name.trim(), item.kind])
    );
    if (kindByType.size === 0) {
      kindByType.set("إيجار سيارات", "transport");
      kindByType.set("نقل وشحن", "transport");
      kindByType.set("إيجار عمالة", "labor");
      kindByType.set("أخرى", "other");
    }
    concertNumber = ((cSnap.data()?.lastNumber as number) ?? 0) + 1;
    tx.set(counterRef, { lastNumber: concertNumber });

    const date = toTimestamp(d.date);
    if (!date) throw new ApiError("تاريخ الحفلة غير صحيح");

    const { initialExpenses: _initialExpenses, ...concertData } = d;
    let transportExpensesCost = 0;
    let laborExpensesCost = 0;
    let otherExpensesCost = 0;
    tx.set(concertRef, {
      ...concertData,
      purchaseOrderNumber,
      date,
      concertNumber,
      customerId,
      // كل حفلة تبدأ من الصفر التشغيلي مهما أرسل العميل
      status: d.status === "confirmed" ? "confirmed" : "planned",
      /* الفريق مصفوفتان دائماً — الصفحات تقرأ length وmap عليهما،
         وحفلة بلا هذين الحقلين تُسقط صفحة الحفلات كلها */
      supervisorIds: Array.isArray(d.supervisorIds) ? d.supervisorIds : [],
      employeeIds: Array.isArray(d.employeeIds) ? d.employeeIds : [],
      deliveryApproved: false,
      deliveryApprovedBy: null,
      deliveryApprovedAt: null,
      returnApproved: false,
      returnApprovedBy: null,
      returnApprovedAt: null,
      supervisorDeliveredToWarehouse: false,
      supervisorDeliveredToWarehouseAt: null,
      warehouseReturnConfirmed: false,
      warehouseReturnConfirmedBy: null,
      warehouseReturnConfirmedAt: null,
      isPaid: false,
      paidAt: null,
      paidBy: null,
      createdAt: Timestamp.now(),
      createdBy: uid,
    });
    const oldPhoneKeys = Array.isArray(customerSnap.data()?.phoneKeys) ? customerSnap.data()!.phoneKeys as string[] : [];
    tx.set(customerRef, {
      name: typeof d.clientName === "string" && d.clientName.trim() ? d.clientName.trim() : String(d.name ?? "").trim(),
      primaryPhone: typeof d.clientPhone === "string" ? d.clientPhone.trim() : "",
      secondaryPhone: typeof d.clientPhone2 === "string" && d.clientPhone2.trim() ? d.clientPhone2.trim() : null,
      phoneKeys: [...new Set([...oldPhoneKeys, phoneKey,normalizeCustomerPhone(d.clientPhone2)].filter(Boolean))],
      ...(customerSnap.exists ? {} : {
        source: null, referralName: null, notes: null,
        createdAt: Timestamp.now(), createdBy: uid,
      }),
      updatedAt: Timestamp.now(),
      updatedBy: uid,
    }, { merge: true });
    initialExpenses.forEach((expense, index) => {
      const amount = Number(expense.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new ApiError("مبلغ المصروف يجب أن يكون أكبر من صفر");
      const vatIncluded = expense.vatIncluded === true;
      const vatRate = Number(d.vatRate) || 15;
      const type = typeof expense.type === "string" && expense.type.trim() ? expense.type.trim() : "أخرى";
      const kind = kindByType.get(type) ?? "other";
      const netAmount = vatIncluded ? r2(amount / (1 + vatRate / 100)) : amount;
      if (kind === "transport") transportExpensesCost += netAmount;
      else if (kind === "labor") laborExpensesCost += netAmount;
      else otherExpensesCost += netAmount;
      tx.set(expenseRefs[index], {
        concertId: concertRef.id,
        concertNumber,
        clientName: d.clientName ?? null,
        type,
        kind,
        description: typeof expense.description === "string" && expense.description.trim() ? expense.description.trim() : null,
        amount: r2(amount),
        vatIncluded,
        invoiceDate: typeof expense.invoiceDate === "string" ? expense.invoiceDate : "",
        supplierName: typeof expense.supplierName === "string" && expense.supplierName.trim() ? expense.supplierName.trim() : null,
        createdAt: Timestamp.now(),
        createdBy: uid,
      });
    });
    const expenseTotals: Record<string, number> = {};
    if (transportExpensesCost > 0) expenseTotals.transportCost = r2(transportExpensesCost);
    if (laborExpensesCost > 0) expenseTotals.laborCost = r2(laborExpensesCost);
    if (otherExpensesCost > 0) expenseTotals.otherExpensesCost = r2(otherExpensesCost);
    if (Object.keys(expenseTotals).length > 0) tx.update(concertRef, expenseTotals);
  });
  return { id: concertRef.id, concertNumber };
}

/** الحقول التي يُسمح للعميل بتعديلها — كل ما عداها يُتجاهل.
 *  الأرقام المشتقّة (deposit، تكاليف المواد والمصروفات) والعلامات
 *  التشغيلية لها مساراتها الخاصة فلا تُقبل هنا. */
const EDITABLE = new Set([
  "name", "date", "venueName", "peopleCount", "location", "price", "clientName",
  "clientPhone", "clientPhone2", "purchaseOrderNumber", "supervisorIds", "employeeIds", "notes",
  "hallCostType", "hallCostValue", "hallCostDate", "hallCostRecipient", "vatRate",
]);

export async function svcUpdateConcert(db: Firestore, id: string, d: Record<string, unknown>, uid = "") {
  const ref = db.collection("concerts").doc(id);
  const currentSnap = await ref.get();
  if (!currentSnap.exists) throw new ApiError("الحفلة غير موجودة", 404);

  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d)) if (EDITABLE.has(k)) patch[k] = v;
  if (Object.hasOwn(patch, "purchaseOrderNumber")) {
    patch.purchaseOrderNumber = normalizePurchaseOrderNumber(patch.purchaseOrderNumber);
  }
  // التاريخ يُعاد إلى Timestamp مهما وصل نصاً أو خريطة
  if (patch.date !== undefined) {
    const ts = toTimestamp(patch.date);
    if (!ts) throw new ApiError("تاريخ الحفلة غير صحيح");
    patch.date = ts;
  }
  if (Object.keys(patch).length === 0) throw new ApiError("لا يوجد ما يُعدَّل");
  if (patch.clientPhone !== undefined || patch.clientName !== undefined || patch.clientPhone2 !== undefined) {
    const current = currentSnap.data()!;
    const contact=normalizeClientContact({clientName:patch.clientName??current.clientName??current.name,clientPhone:patch.clientPhone??current.clientPhone,clientPhone2:Object.hasOwn(patch,"clientPhone2")?patch.clientPhone2:current.clientPhone2});
    Object.assign(patch,contact);
    const nextPhone = contact.clientPhone;
    const phoneKey = normalizeCustomerPhone(nextPhone);
    const currentOwners=await customerPhoneOwners(db,normalizeCustomerPhone(current.clientPhone));
    if(!current.customerId&&currentOwners.length>1)throw new ApiError("سجل العميل مرتبط بأكثر من ملف؛ راجع سجل العملاء أولًا");
    const customerId = typeof current.customerId === "string" && current.customerId
      ? current.customerId
      : currentOwners[0]??concertCustomerId(current.clientPhone, id);
    const owners=[...await customerPhoneOwners(db,phoneKey),...await customerPhoneOwners(db,normalizeCustomerPhone(contact.clientPhone2))];
    if(owners.some(owner=>owner!==customerId))throw new ApiError("رقم الجوال مرتبط بعميل آخر؛ لا يمكن دمج السجلات تلقائيًا");
    const customerRef = db.collection("concert_customers").doc(customerId);
    const profile = await customerRef.get();
    const oldKeys = Array.isArray(profile.data()?.phoneKeys) ? profile.data()!.phoneKeys as string[] : [];
    const batch=db.batch();
    batch.set(customerRef, {
      name: String(patch.clientName ?? current.clientName ?? current.name ?? "").trim(),
      primaryPhone: String(nextPhone ?? "").trim(),
      secondaryPhone: contact.clientPhone2,
      phoneKeys: [...new Set([...oldKeys,normalizeCustomerPhone(current.clientPhone),normalizeCustomerPhone(current.clientPhone2),phoneKey,normalizeCustomerPhone(contact.clientPhone2)].filter(Boolean))],
      ...(profile.exists ? {} : { source: null, referralName: null, notes: null, createdAt: Timestamp.now(), createdBy: current.createdBy ?? "" }),
      updatedAt: Timestamp.now(),
      updatedBy: uid || current.createdBy || "",
    }, { merge: true });
    patch.customerId = customerId;
    batch.update(ref,patch);await batch.commit();return;
  }
  await ref.update(patch);
}

export async function svcDeleteConcert(db: Firestore, id: string) {
  const vouchers=await db.collection("expense_vouchers").where("targetKeys","array-contains",`concerts:${id}`).get();
  if(vouchers.docs.some(d=>d.data().state==="posted"))throw new ApiError("الحفلة مرتبطة بسند صرف معتمد؛ استخدم الإلغاء والتسوية لحفظ السجل المالي");
  const payments=await db.collection("concert_payments").where("concertId","==",id).get();
  if(payments.docs.some(d=>d.data().receiptVoucherId))throw new ApiError("الحفلة مرتبطة بسند قبض معتمد؛ ألغِ قيد السند قبل حذفها");
  // يُفرج عن كل ما تحجزه ثم تُحذف — وإلا بقي الحجز معلّقاً للأبد
  await svcReleaseConcertStock(db, id, true);
  await db.runTransaction(async tx=>{const linked=await tx.get(db.collection("expense_vouchers").where("targetKeys","array-contains",`concerts:${id}`));if(linked.docs.some(d=>d.data().state==="posted"))throw new ApiError("الحفلة مرتبطة بسند صرف؛ لا يمكن حذفها");const receiptPayments=await tx.get(db.collection("concert_payments").where("concertId","==",id));if(receiptPayments.docs.some(d=>d.data().receiptVoucherId))throw new ApiError("الحفلة مرتبطة بسند قبض معتمد؛ لا يمكن حذفها");tx.delete(db.collection("concerts").doc(id));});
}

export async function svcCancelConcert(
  db: Firestore,
  id: string,
  d: {
    reason: string; refundAmount: number | null; refundDate: string | null; refundMethod: string | null;
    /** حسم ما صُرف على الحفلة: لكل عملية إما رجع للمخزون أو تلف.
     *  إلزامي — وإلا بقيت خسارة معلّقة لا يعرف أحد مصيرها. */
    settlements?: { outgoingId: string; returnedQty: number; damagedQty: number; reason: string }[];
  }
) {
  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  if (snap.data()!.status === "cancelled") throw new ApiError("الحفلة ملغاة أصلاً");

  const vouchers=await db.collection("expense_vouchers").where("targetKeys","array-contains",`concerts:${id}`).get();
  if(vouchers.docs.some(s=>{const v=s.data();return v.state==="posted"&&v.source==="direct"&&v.allocations.some((a:{id:string;gross:number;settlement?:string})=>a.id===id&&a.gross>0&&!a.settlement)}))throw new ApiError("حدّد مصير سندات الصرف أولًا من المالية ← المصاريف وسندات الصرف ← تسوية مصروف عند إلغاء حفلة");

  /* كل عملية صرف عليها كمية لم تُحسم تمنع الإلغاء حتى يُقرَّر مصيرها */
  const outSnap = await db.collection("cost_outgoing").where("concertId", "==", id).get();
  const open = outSnap.docs.filter((doc) => {
    const o = doc.data() as { quantity?: number; returnedQty?: number; damagedQty?: number };
    return r2((o.quantity ?? 0) - (o.returnedQty ?? 0) - (o.damagedQty ?? 0)) > 0;
  });
  const given = new Map((d.settlements ?? []).map((x) => [x.outgoingId, x]));
  const missing = open.filter((doc) => !given.has(doc.id));
  if (missing.length > 0) {
    throw new ApiError(
      `حدّد مصير ${missing.length} عملية صرف على الحفلة: رجعت للمخزون أم تلفت`
    );
  }

  /* تُحسم أولاً: لو فشل أحدها لم تُلغَ الحفلة وبقي كل شيء متسقاً */
  for (const doc of open) {
    const st = given.get(doc.id)!;
    await svcSettleOutgoing(db, doc.id, {
      returnedQty: st.returnedQty,
      damagedQty: st.damagedQty,
      reason: st.reason || d.reason || "إلغاء الحفلة",
      damageDate: riyadhDateString(new Date()), // يوم الرياض لا غرينتش
      createdBy: "system",
    });
  }

  await svcReleaseConcertStock(db, id); // الملغاة لا تحجز موارد
  await db.runTransaction(async tx=>{
  const linked=await tx.get(db.collection("expense_vouchers").where("targetKeys","array-contains",`concerts:${id}`));
  const expenseSnap = await tx.get(db.collection("concert_expenses").where("concertId", "==", id));
  if(linked.docs.some(s=>{const v=s.data();return v.state==="posted"&&v.source==="direct"&&v.allocations.some((a:{id:string;gross:number;settlement?:string})=>a.id===id&&a.gross>0&&!a.settlement)}))throw new ApiError("أضيف سند صرف قبل الإلغاء؛ حدد مصيره من صفحة المصاريف وسندات الصرف ثم أعد الإلغاء");
  expenseSnap.docs.filter(e=>!e.data().voucherId).forEach(e=>tx.delete(e.ref));
  tx.update(ref,{
    status: "cancelled",
    cancelledAt: Timestamp.now(),
    cancellationReason: d.reason || null,
    refundAmount: d.refundAmount || null,
    refundDate: d.refundDate || null,
    refundMethod: d.refundMethod || null,
    transportCost: r2(expenseSnap.docs.filter(e=>e.data().voucherId&&e.data().kind==="transport").reduce((sum,e)=>sum+(e.data().snapshotNetAmount??0),0))||null,
    laborCost: r2(expenseSnap.docs.filter(e=>e.data().voucherId&&e.data().kind==="labor").reduce((sum,e)=>sum+(e.data().snapshotNetAmount??0),0))||null,
    otherExpensesCost: r2(expenseSnap.docs.filter(e=>e.data().voucherId&&e.data().kind==="other").reduce((sum,e)=>sum+(e.data().snapshotNetAmount??0),0))||null,
  });
  });
  await syncDispenseRequest(db, id, "system"); // الطلب المعلّق يُحذف مع الإلغاء
}

export async function svcMarkPaid(db: Firestore, id: string, uid: string) {
  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  if (snap.data()!.status === "cancelled") throw new ApiError("لا يمكن إتمام حفلة ملغاة");

  await ref.update({ isPaid: true, paidAt: Timestamp.now(), paidBy: uid, status: "completed" });
}

/* ── خطوات التشغيل ─────────────────────────────────────────────
   تعريف واحد مرتّب تقرأه الخطوتان: التنفيذ والتراجع. كان لكل واحدة
   قائمة علاماتها فأمكن أن تتقدّم إحداهما على الأخرى بصمت.

   الخطوة الثانية (الموقع) ليست علامة منطقية بل قيمة حقيقية، فلا
   تُملأ استنتاجاً أبداً — لا يخترع الخادم إحداثيات لم يذكرها أحد.  */

export const WORKFLOW_ORDER = ["delivery", "location", "executing", "return", "toWarehouse"] as const;
export type WorkflowFlag = (typeof WORKFLOW_ORDER)[number];

export const WORKFLOW_LABEL: Record<WorkflowFlag, string> = {
  delivery:    "استلام المواد من الموارد",
  location:    "تحديد موقع الحفلة",
  executing:   "بدء التنفيذ",
  return:      "استلام المواد من الحفلة",
  toWarehouse: "تسليم المواد للموارد",
};

/** العلامات التشغيلية — كلٌّ يكتب علامته ووقتها وصاحبها */
const FLAGS: Record<Exclude<WorkflowFlag, "location">, {
  /** الحقل المنطقي الذي يُقرأ منه إنجاز الخطوة */
  field: string;
  set: (uid: string) => Record<string, unknown>;
  clear: () => Record<string, unknown>;
}> = {
  delivery: {
    field: "deliveryApproved",
    set: (uid) => ({ deliveryApproved: true, deliveryApprovedBy: uid, deliveryApprovedAt: Timestamp.now() }),
    clear: () => ({ deliveryApproved: false, deliveryApprovedBy: null, deliveryApprovedAt: null }),
  },
  executing: {
    field: "executingStarted",
    set: (uid) => ({ executingStarted: true, executingStartedBy: uid, executingStartedAt: Timestamp.now() }),
    clear: () => ({ executingStarted: false, executingStartedBy: null, executingStartedAt: null }),
  },
  return: {
    field: "returnApproved",
    set: (uid) => ({ returnApproved: true, returnApprovedBy: uid, returnApprovedAt: Timestamp.now() }),
    clear: () => ({ returnApproved: false, returnApprovedBy: null, returnApprovedAt: null }),
  },
  toWarehouse: {
    field: "supervisorDeliveredToWarehouse",
    set: (uid) => ({
      supervisorDeliveredToWarehouse: true, supervisorDeliveredToWarehouseBy: uid,
      supervisorDeliveredToWarehouseAt: Timestamp.now(),
    }),
    clear: () => ({
      supervisorDeliveredToWarehouse: false, supervisorDeliveredToWarehouseBy: null,
      supervisorDeliveredToWarehouseAt: null,
    }),
  },
};

function assertKnownFlag(flag: string): WorkflowFlag {
  if (!(WORKFLOW_ORDER as readonly string[]).includes(flag)) throw new ApiError("خطوة غير معروفة");
  return flag as WorkflowFlag;
}

/** تنفيذ خطوة. ما قبلها يُستكمل معها: الخطوات متسلسلة، ومن سلّم المواد
 *  للموارد فقد استلمها منها بالضرورة. بلا هذا تُخزَّن فجوة تُظهر خطوة
 *  خضراء وما قبلها رمادي. */
export async function svcSetConcertFlag(db: Firestore, id: string, flag: string, uid: string) {
  const target = assertKnownFlag(flag);
  if (target === "location") throw new ApiError("تحديد الموقع يحتاج إحداثيات");

  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  const c = snap.data() as Record<string, unknown>;
  if (c.status === "cancelled") throw new ApiError("الحفلة ملغاة — لا تُحدَّث خطواتها");

  const upTo = WORKFLOW_ORDER.indexOf(target);
  const patch: Record<string, unknown> = {};
  const filled: string[] = [];
  for (let i = 0; i <= upTo; i++) {
    const f = WORKFLOW_ORDER[i];
    if (f === "location") continue; // قيمة حقيقية لا تُستنتج
    const def = FLAGS[f as Exclude<WorkflowFlag, "location">];
    if (c[def.field]) continue;
    Object.assign(patch, def.set(uid));
    if (f !== target) filled.push(WORKFLOW_LABEL[f]);
  }
  if (Object.keys(patch).length === 0) return; // مُنجَزة أصلاً — لا يُعاد ختمها بوقت جديد

  await ref.update(patch);
  await svcAddLog(db, {
    concertId: id, createdBy: uid,
    description: `سير العمل: ${WORKFLOW_LABEL[target]}`
      + (filled.length ? ` — واستُكملت معها: ${filled.join(" · ")}` : ""),
  });
}

/** التراجع عن خطوة. ما بعدها يسقط معها للسبب نفسه معكوساً: لا يبقى
 *  «سُلّمت للموارد» بعد إلغاء «استُلمت من الحفلة». */
export async function svcClearConcertFlag(db: Firestore, id: string, flag: string, uid: string) {
  const target = assertKnownFlag(flag);

  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  const c = snap.data() as Record<string, unknown>;

  /* تأكيد الموارد أعاد المواد للمخزون فعلاً — التراجع عمّا قبله بلا
     التراجع عنه يترك المخزون يصف واقعاً لم يعد قائماً */
  if (c.warehouseReturnConfirmed) {
    throw new ApiError("تراجَع أولاً عن «تأكيد الموارد استلام المواد» فقد أُعيدت المواد للمخزون");
  }

  const from = WORKFLOW_ORDER.indexOf(target);
  const patch: Record<string, unknown> = {};
  const cleared: string[] = [];
  for (let i = WORKFLOW_ORDER.length - 1; i >= from; i--) {
    const f = WORKFLOW_ORDER[i];
    if (f === "location") {
      if (c.location) { patch.location = null; cleared.push(WORKFLOW_LABEL[f]); }
      continue;
    }
    const def = FLAGS[f as Exclude<WorkflowFlag, "location">];
    if (!c[def.field]) continue;
    Object.assign(patch, def.clear());
    cleared.push(WORKFLOW_LABEL[f]);
  }
  if (Object.keys(patch).length === 0) return;

  await ref.update(patch);
  await svcAddLog(db, {
    concertId: id, createdBy: uid,
    description: `سير العمل — تراجُع عن: ${cleared.reverse().join(" · ")}`,
  });
}

export async function svcSetLocation(
  db: Firestore, id: string, loc: { lat: number; lng: number; address: string }, uid?: string
) {
  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  if (snap.data()!.status === "cancelled") throw new ApiError("الحفلة ملغاة — لا تُحدَّث خطواتها");
  await ref.update({ location: loc });
  if (uid) {
    await svcAddLog(db, {
      concertId: id, createdBy: uid,
      description: `سير العمل: ${WORKFLOW_LABEL.location} — ${loc.address}`,
    });
  }
}

/* ── فاتورة الحفلة ────────────────────────────────────────────
   فاتورة واحدة للحفلة لا لكل دفعة. ورقمها لا يتكرّر في النظام كله:
   يُفحص على الحفلات والعقود ودفعات العقود معاً، فرقمٌ مكرّر في
   الدفاتر لا يكشفه شيء لاحقاً.                                    */
export async function svcSetConcertInvoice(
  db: Firestore,
  id: string,
  d: { hasInvoice: boolean | null; invoiceNumber: string | null; uid: string }
) {
  const ref = db.collection("concerts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الحفلة غير موجودة", 404);

  const num = d.hasInvoice === true ? (d.invoiceNumber ?? "").trim() || null : null;

  if (num) {
    const clashConcert = (await db.collection("concerts").where("invoiceNumber", "==", num).get())
      .docs.find((x) => x.id !== id);
    if (clashConcert) {
      throw new ApiError(`رقم الفاتورة ${num} مستعمل في حفلة أخرى: ${clashConcert.data().name}`);
    }
    const clashPay = await db.collection("contract_payments").where("invoiceNumber", "==", num).limit(1).get();
    if (!clashPay.empty) throw new ApiError(`رقم الفاتورة ${num} مستعمل في دفعة عقد`);
  }

  const prev = snap.data()!;
  await ref.update({
    hasInvoice: d.hasInvoice,
    invoiceNumber: num,
    invoiceSetAt: Timestamp.now(),
    invoiceSetBy: d.uid,
  });

  const before = prev.hasInvoice === false ? "بدون فاتورة" : (prev.invoiceNumber || "—");
  const after = d.hasInvoice === false ? "بدون فاتورة" : (num || "—");
  if (before !== after) {
    await svcAddLog(db, {
      concertId: id, createdBy: d.uid, field: "invoice",
      oldValue: String(before), newValue: String(after),
      description: `فاتورة الحفلة: من ${before} إلى ${after}`,
    });
  }
}

/* ── فواتير المصروفات ──────────────────────────────────────── */

/** يعيد كتابة تكاليف الحفلة من فواتيرها — تماماً كما يُشتق المدفوع
 *  من الدفعات. يُستدعى بعد كل إضافة أو حذف فاتورة. */
async function recalcExpenses(db: Firestore, concertId: string) {
  return db.runTransaction(async tx=>{
  const [snap, settings, concertSnap] = await Promise.all([
    tx.get(db.collection("concert_expenses").where("concertId", "==", concertId)),
    tx.get(db.collection("expense_settings").doc("config")),
    tx.get(db.collection("concerts").doc(concertId)),
  ]);

  const kindByName = new Map<string, string>();
  for (const t of (settings.data()?.types ?? []) as { name: string; kind: string }[]) {
    kindByName.set(t.name, t.kind);
  }
  const vatRate = (concertSnap.data()?.vatRate as number) ?? 15;

  let transport = 0, labor = 0, other = 0;
  for (const d of snap.docs) {
    const e = d.data() as { type: string; amount: number; vatIncluded?: boolean; voucherId?:string;kind?:string;snapshotNetAmount?:number };
    // القيمة شاملة الضريبة تُجرَّد منها كي تتجانس كل التكاليف
    const net = typeof e.snapshotNetAmount==="number"?e.snapshotNetAmount:e.vatIncluded ? r2((e.amount ?? 0) / (1 + vatRate / 100)) : (e.amount ?? 0);
    const kind = (e.voucherId?e.kind:kindByName.get(e.type)) ?? "other";
    if (kind === "transport") transport += net;
    else if (kind === "labor") labor += net;
    else other += net;
  }

  tx.update(db.collection("concerts").doc(concertId),{
    transportCost: transport > 0 ? r2(transport) : null,
    laborCost: labor > 0 ? r2(labor) : null,
    otherExpensesCost: other > 0 ? r2(other) : null,
  });
  });
}

export async function svcAddExpense(
  db: Firestore,
  d: {
    concertId: string; type: string; description: string | null; amount: number;
    vatIncluded: boolean; invoiceDate: string; supplierName: string | null; createdBy: string;
  }
) {
  const cSnap = await db.collection("concerts").doc(d.concertId).get();
  if (!cSnap.exists) throw new ApiError("الحفلة غير موجودة", 404);
  const status = cSnap.data()!.status;
  // فاتورة السيارة تصل بعد الحفلة كثيراً، فتُقبل على المكتملة أيضاً —
  // لكن لا على غير المؤكدة ولا الملغاة
  if (status === "planned") throw new ApiError("تُضاف الفواتير بعد تأكيد الحفلة");
  if (status === "cancelled") throw new ApiError("لا تُضاف فواتير على حفلة ملغاة");

  const ref = db.collection("concert_expenses").doc();
  await ref.set({
    ...d,
    concertNumber: cSnap.data()!.concertNumber ?? null,
    clientName: cSnap.data()!.clientName ?? null,
    createdAt: Timestamp.now(),
  });
  await recalcExpenses(db, d.concertId);
  return { id: ref.id };
}

export async function svcDeleteExpense(db: Firestore, id: string) {
  const ref = db.collection("concert_expenses").doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError("الفاتورة غير موجودة", 404);
  if(snap.data()!.voucherId)throw new ApiError("هذا المصروف مرتبط بسند صرف؛ صحّحه من صفحة المصاريف وسندات الصرف لحفظ التوزيع والسجل المالي");
  const concertId = snap.data()!.concertId as string;
  await ref.delete();
  await recalcExpenses(db, concertId);
}

/* ── أصناف الأكل في الحفلة ─────────────────────────────────── */

export async function svcAddConcertFood(
  db: Firestore,
  d: {
    concertId: string; categoryId: string; categoryName: string; selectedOption: string;
    /** باركود صنف التكاليف — به يُعرف المتوفر وتُحسب التكلفة ويُبنى طلب الصرف */
    costItemBarcode: string | null;
    packageId: string | null;
    quantity: number | null; notes: string | null; createdBy: string;
  }
) {
  if (!(await db.collection("concerts").doc(d.concertId).get()).exists) {
    throw new ApiError("الحفلة غير موجودة", 404);
  }
  const ref = db.collection("concert_food").doc();
  await ref.set({ ...d, createdAt: Timestamp.now() });
  /* الصرف يتبع أصناف الحفلة: المضاف يصير طلباً، والمحذوف يرجع للمخزون */
  await syncDispenseRequest(db, d.concertId, d.createdBy);
  return { id: ref.id };
}

export async function svcUpdateConcertFood(db: Firestore, id: string, d: { quantity?: number | null; notes?: string | null }) {
  const patch: Record<string, unknown> = {};
  if (d.quantity !== undefined) patch.quantity = d.quantity;
  if (d.notes !== undefined) patch.notes = d.notes;
  if (Object.keys(patch).length === 0) return;
  const ref = db.collection("concert_food").doc(id);
  const snap = await ref.get();
  await ref.update(patch);
  const concertId = snap.data()?.concertId as string | undefined;
  if (concertId) await syncDispenseRequest(db, concertId, "system");
}

export async function svcDeleteConcertFood(db: Firestore, id: string) {
  const ref = db.collection("concert_food").doc(id);
  const snap = await ref.get();
  const concertId = snap.data()?.concertId as string | undefined;
  await ref.delete();
  if (concertId) await syncDispenseRequest(db, concertId, "system");
}

/* ── سجل الحفلة ────────────────────────────────────────────── */

export async function svcAddLog(
  db: Firestore,
  d: { concertId: string; description: string; field?: string; oldValue?: string; newValue?: string; createdBy: string }
) {
  /* المفاتيح غير المعرَّفة تُحذف قبل الكتابة.
     Firestore يقبل غياب الحقل ويرفض قيمته undefined — والفرق بينهما
     كان يُسقط كل سطر سجل لا يحمل الحقول الثلاثة مجتمعة: إضافة صنف،
     وإضافة مواد، وإلغاء الحفلة، وتحديث الملاحظات… فيرى المستخدم خطأً
     أحمر بينما عمله تمّ، ويضيع أثره من سجل التدقيق. */
  const clean = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined));
  const ref = db.collection("concert_logs").doc();
  await ref.set({ ...clean, createdAt: Timestamp.now() });
  return { id: ref.id };
}
