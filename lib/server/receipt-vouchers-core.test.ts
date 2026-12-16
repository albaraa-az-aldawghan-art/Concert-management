import assert from "node:assert/strict";
import test from "node:test";
import { cleanReceipt, paymentMethod } from "./receipt-vouchers-core";

const base = { date: "2026-12-14", department: "general", payer: "عميل", receivedBy: "خالد", method: "bank_transfer", amount: 500.25, bankName: "الأهلي", reference: "TR-001", description: "دفعة مقدمة" };

test("receipt amount uses exact halalas and manual receipt has no linked payment", () => {
  const receipt = cleanReceipt(base);
  assert.equal(receipt.gross, 50025);
  assert.equal(receipt.source, "manual");
  assert.equal(receipt.paymentId, "");
  assert.equal(receipt.reference, "TR-001");
});

test("concert and contract receipts require an existing payment id", () => {
  assert.throws(() => cleanReceipt({ ...base, department: "concerts" }), /معرف|غير صحيح/);
  assert.equal(cleanReceipt({ ...base, department: "concerts", paymentId: "payment-1" }).source, "concert_payment");
  assert.equal(cleanReceipt({ ...base, department: "contracts", paymentId: "payment-2" }).source, "contract_payment");
});

test("receipt rejects invalid money, dates, and unknown payment methods", () => {
  assert.throws(() => cleanReceipt({ ...base, amount: 500.001 }), /الهللة/);
  assert.throws(() => cleanReceipt({ ...base, amount: 0 }), /أكبر من صفر/);
  assert.throws(() => cleanReceipt({ ...base, date: "2026-02-30" }), /تاريخ/);
  assert.equal(paymentMethod("card", "mada"), "mada");
  assert.equal(paymentMethod("card", "visa"), "visa");
  assert.throws(() => paymentMethod("card", null), /غير معروفة/);
});
