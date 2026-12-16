import { FieldPath, type Firestore, type Query } from "firebase-admin/firestore";
import { ApiError, requirePage, require_, type Caller } from "./guard";
import { VOUCHER_DEPARTMENTS, type ExpenseVoucher } from "../expense-vouchers";
import type { ReceiptVoucher } from "../receipt-vouchers";
import { exportExpenseDate } from "./expenses-export";

const kinds = ["expense", "receipt"] as const;

export function availableVoucherKinds(caller: Caller) {
  requirePage(caller, "finances", "المالية");
  require_(caller, "finances", "vouchers_export", "تصدير السندات");
  const allowed = kinds.filter(kind => caller.feat("finances", kind === "expense" ? "expenses_view" : "receipts_view"));
  if (!allowed.length) throw new ApiError("تحتاج صلاحية عرض سندات القبض أو الصرف", 403);
  return allowed;
}

function selection(value: unknown, allowed: readonly string[], label: string): string[] {
  if (!Array.isArray(value) || !value.length || value.length > 500 || value.some(x => typeof x !== "string" || !allowed.includes(x))) {
    throw new ApiError(`${label} غير صحيحة`);
  }
  return [...new Set<string>(value)];
}

export function voucherExportFilters(caller: Caller, filter: unknown, format: "pdf" | "excel") {
  const allowed = availableVoucherKinds(caller);
  if (!filter || typeof filter !== "object" || Array.isArray(filter)) throw new ApiError("اختر فلاتر التصدير");
  const f = filter as Record<string, unknown>;
  const selected = selection(f.kinds, kinds, "أنواع السندات");
  for (const kind of selected) {
    if (!allowed.some(k => k === kind)) throw new ApiError("لا تملك صلاحية عرض نوع السند المختار", 403);
    if (format === "pdf") require_(caller, "finances", kind === "expense" ? "expenses_print" : "receipts_print", "طباعة نوع السند المختار");
  }
  const departments = selection(f.departments, Object.keys(VOUCHER_DEPARTMENTS), "الأقسام");
  const from = f.from === undefined || f.from === "" ? "" : exportExpenseDate(f.from, "من تاريخ");
  const to = f.to === undefined || f.to === "" ? "" : exportExpenseDate(f.to, "إلى تاريخ");
  if (from && to && from > to) throw new ApiError("نهاية الفترة تسبق بدايتها");
  const allCreators = f.allCreators === true;
  if (!Array.isArray(f.creators) || (!allCreators && !f.creators.length) || f.creators.length > 500 ||
      f.creators.some(id => typeof id !== "string" || !id.trim() || id.length > 128 || id.includes("/"))) {
    throw new ApiError("اختر موظفًا واحدًا على الأقل أو جميع الموظفين");
  }
  return { from, to, departments, kinds: selected, creators: [...new Set<string>(f.creators)], allCreators };
}

export async function readVouchers(db: Firestore, from: string, to: string, selected: readonly string[] = kinds, limit = 5000) {
  const read = async (name: string) => {
    let query: Query = db.collection(name);
    if (from) query = query.where("date", ">=", from);
    if (to) query = query.where("date", "<=", to);
    const snap = await query.limit(limit + 1).get();
    if (snap.size > limit) throw new ApiError(`عدد السندات كبير؛ اختر فترة أقصر (الحد ${limit})`);
    return snap.docs.map(doc => ({ ...doc.data(), id: doc.id }));
  };
  const [expense, receipt] = await Promise.all([
    selected.includes("expense") ? read("expense_vouchers") : [],
    selected.includes("receipt") ? read("receipt_vouchers") : [],
  ]);
  return { expense: expense as ExpenseVoucher[], receipt: receipt as ReceiptVoucher[] };
}

export async function voucherCreators(caller: Caller) {
  const allowed = availableVoucherKinds(caller);
  const ids = new Set<string>();
  await Promise.all(allowed.map(async kind => {
    let query = caller.db.collection(`${kind}_vouchers`).select("createdBy").orderBy(FieldPath.documentId()).limit(500);
    for (;;) {
      const batch = await query.get();
      for (const doc of batch.docs) {
        const id = doc.data().createdBy;
        if (typeof id === "string" && id) ids.add(id);
      }
      if (batch.size < 500) break;
      query = query.startAfter(batch.docs.at(-1)!.id);
    }
  }));
  const names = await voucherCreatorNames(caller.db, [...ids]);
  return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

export async function voucherCreatorNames(db: Firestore, ids: string[]) {
  const names = new Map<string, string>();
  for (let offset = 0; offset < ids.length; offset += 100) {
    const refs = ids.slice(offset, offset + 100).map(id => db.collection("users").doc(id));
    const docs = await db.getAll(...refs);
    docs.forEach((doc, index) => names.set(ids[offset + index], String(doc.data()?.name || "موظف غير مسجل")));
  }
  return names;
}
