import assert from "node:assert/strict";
import test from "node:test";
import { svcDeleteConcert } from "./concerts-core";
import { svcPostMonthCollections, svcUnpostMonthCollections } from "./contract-ledger-core";
import { svcAddContractPayment, svcDeleteContract, svcDeleteContractPayment } from "./contracts-core";
import { svcAddPayment, svcDeletePayment } from "./payments-core";
import { approveReceipt, receiptList, saveReceipt, voidReceipt } from "./receipt-vouchers-core";
import { voucherFixture } from "./voucher-test-fixture";
import { readVouchers, voucherCreators } from "./vouchers-export-data";
import type { Caller } from "./guard";

const payment = {
  date: "2026-12-10", method: "cash" as const, amount: 50, cardType: null,
  receiverName: null, bankName: null, senderName: null, createdBy: "collector",
};
const receipt = { date: payment.date, amount: payment.amount, method: payment.method, receivedBy: "خالد", payer: "سعيد" };

test("monthly collections cannot be posted twice or partly undone with a linked receipt", async () => {
  const { db, records } = voucherFixture();
  const day = "contract_days/contract_2026-12-10";
  records.set(day, { contractId: "contract", date: payment.date, collections: { cash: 50, mada: 100 } });
  await svcAddContractPayment(db, {
    ...payment, amount: 5, contractId: "contract", hasInvoice: null, invoiceRegistered: null, invoiceNumber: null,
  });
  const post = () => svcPostMonthCollections(db, "contract", "2026-12", "collector");
  const results = await Promise.allSettled([post(), post()]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const ids = records.get(day)!.postedPaymentIds as string[];
  assert.equal(ids.length, 2);
  assert.equal(records.get("contracts/contract")!.paid, 155);
  const cash = ids.find(id => records.get("contract_payments/" + id)!.method === "cash")!;
  const draft = await saveReceipt(db, "maker", "voucher", { ...receipt, department: "contracts", paymentId: cash }, null);
  const posted = await approveReceipt(db, "supervisor", draft.id, draft.revision);
  await assert.rejects(svcUnpostMonthCollections(db, "contract", "2026-12"), /سند قبض/);
  assert.deepEqual(records.get(day)!.postedPaymentIds, ids);
  assert.equal(records.get("contracts/contract")!.paid, 155);
  assert.ok(ids.every(id => records.has("contract_payments/" + id)));
  await voidReceipt(db, "supervisor", posted.id, posted.revision, "إلغاء الترحيل");
  await assert.rejects(svcDeleteContractPayment(db, cash), /شهري/);
  assert.deepEqual(await svcUnpostMonthCollections(db, "contract", "2026-12"), { removed: 2 });
  assert.equal(records.get("contracts/contract")!.paid, 5);
  assert.equal(records.get(day)!.postedPaymentIds, null);
});

test("contract deletion protects posted expenses and receipted payments", async () => {
  const { db, records } = voucherFixture();
  records.set("expense_vouchers/paid", { targetKeys: ["contracts:contract"], state: "posted" });
  await assert.rejects(svcDeleteContract(db, "contract"), /سند صرف/);
  records.delete("expense_vouchers/paid");
  records.set("contract_payments/p", { ...payment, contractId: "contract", receiptVoucherId: "voucher" });
  await assert.rejects(svcDeleteContract(db, "contract"), /سند قبض/);
  await assert.rejects(svcDeleteContractPayment(db, "p"), /سند قبض/);
  assert.ok(records.has("contracts/contract") && records.has("contract_payments/p"));
});

test("creator list scans all authorized receipts and ignores expense-only authors", async () => {
  const { db, records } = voucherFixture();
  for (let i = 0; i <= 500; i++) {
    records.set("receipt_vouchers/r" + String(i).padStart(3, "0"), { date: payment.date, createdBy: i === 500 ? "b" : "a" });
  }
  records.set("expense_vouchers/e", { date: payment.date, createdBy: "c" });
  records.set("users/a", { name: "عماد" });
  const caller = {
    db, can: () => true,
    feat: (_page: string, key: string) => ["vouchers_export", "receipts_view"].includes(key),
  } as unknown as Caller;
  const creators = await voucherCreators(caller);
  assert.deepEqual(creators.map(c => c.id).sort(), ["a", "b"]);
  assert.equal(creators.find(c => c.id === "a")?.name, "عماد");
  assert.equal(creators.find(c => c.id === "b")?.name, "موظف غير مسجل");
  const data = await readVouchers(db, payment.date, payment.date, ["expense"], 1);
  assert.deepEqual(data.receipt, []);
  assert.deepEqual(data.expense.map(v => v.id), ["e"]);
});

test("a concert payment permits one approved receipt, guarded deletion and exact halalas", async () => {
  const { db, records } = voucherFixture();
  records.set("concerts/a", { status: "confirmed", price: 50.01 });
  const add = (amount: number) => svcAddPayment(db, { ...payment, concertId: "a", amount }, { confirmConcert: false });
  const { id } = await add(50);
  await assert.rejects(add(0.02), /المتبقي/);
  const attempts = await Promise.allSettled([add(0.01), add(0.01)]);
  assert.equal(attempts.filter(r => r.status === "fulfilled").length, 1);
  assert.equal(records.get("concerts/a")!.deposit, 50.01);
  const save = (key: string) => saveReceipt(db, "maker", key, { ...receipt, department: "concerts", paymentId: id }, null);
  const [one, two] = await Promise.all([save("one"), save("two")]);
  const posted = await approveReceipt(db, "supervisor", one.id, one.revision);
  assert.equal(posted.createdBy, "maker");
  assert.equal(posted.approvedBy, "supervisor");
  assert.equal(posted.number, "RV-2026-000001");
  assert.deepEqual(await approveReceipt(db, "supervisor", one.id, one.revision), posted);
  await assert.rejects(approveReceipt(db, "supervisor", two.id, two.revision), /سند قبض آخر/);
  await assert.rejects(svcDeletePayment(db, id), /سند قبض/);
  await assert.rejects(svcDeleteConcert(db, "a"), /سند قبض/);
  assert.equal(records.get("counters/receipt_vouchers_2026")!.value, 1);
  await voidReceipt(db, "supervisor", posted.id, posted.revision, "خطأ في البيانات");
  await svcDeletePayment(db, id);
  assert.equal(records.get("concerts/a")!.deposit, 0.01);
  await assert.rejects(approveReceipt(db, "supervisor", two.id, two.revision), /حُذفت/);
});

test("receipt approval checks the original payment target again before numbering", async () => {
  const { db, records } = voucherFixture();
  records.set("concert_payments/p", { ...payment, concertId: "a" });
  const draft = await saveReceipt(db, "maker", "voucher", { ...receipt, department: "concerts", paymentId: "p" }, null);
  records.set("concert_payments/p", { ...payment, concertId: "b" });
  await assert.rejects(approveReceipt(db, "manager", draft.id, draft.revision), /جهة الدفعة/);
  records.set("concert_payments/p", { ...payment, concertId: "a" });
  records.delete("concerts/a");
  await assert.rejects(approveReceipt(db, "manager", draft.id, draft.revision), /حُذف سجل/);
  assert.ok(!records.has("counters/receipt_vouchers_2026"));
});

test("receipt pagination scans more than 500 rows without losing ties or ignoring date and department", async () => {
  const { db, records } = voucherFixture();
  for (let i = 0; i < 531; i++) {
    records.set("receipt_vouchers/r" + String(i).padStart(3, "0"), {
      date: payment.date, department: i % 25 === 0 ? "restaurant" : "general",
    });
  }
  records.set("receipt_vouchers/old", { date: "2026-12-01", department: "restaurant" });
  const params = new URLSearchParams({ department: "restaurant", from: payment.date, to: payment.date, pageSize: "20" });
  const first = await receiptList(db, params);
  assert.equal(first.rows.length, 20);
  assert.ok(first.nextCursor);
  params.set("cursor", first.nextCursor);
  const second = await receiptList(db, params);
  assert.deepEqual(second.rows.map(row => row.id), ["r025", "r000"]);
  assert.equal(second.nextCursor, null);
  params.set("cursor", "not-a-cursor");
  await assert.rejects(receiptList(db, params), /فهرس/);
});
