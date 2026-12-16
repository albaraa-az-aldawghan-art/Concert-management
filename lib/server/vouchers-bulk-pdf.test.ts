import assert from "node:assert/strict";
import test from "node:test";
import type { ExpenseVoucher } from "../expense-vouchers";
import type { ReceiptVoucher } from "../receipt-vouchers";
import type { VoucherExportRow } from "../vouchers-export";
import { bulkVouchersHtml, renderBulkVouchersPdf } from "./vouchers-bulk-pdf";

const expense: ExpenseVoucher = {
  id: "e1", number: "PV-2026-000001", date: "2026-12-14", department: "restaurant", state: "posted",
  recipient: "خالد", method: "cash", type: "عمالة", gross: 5000, net: 5000, tax: 0,
  description: "مصاريف عمل", allocations: [], createdBy: "u1", events: [],
  revision: 1, kind: "labor", source: "direct", invoiceId: "", amount: 5000, vatMode: "none", vatRate: 0,
  refunded: 0, targetKeys: [], createdAt: "", updatedAt: "",
};
const receipt: ReceiptVoucher = {
  id: "r1", number: "RV-2026-000001", date: "2026-12-14", department: "concerts", state: "void",
  payer: "عميل <خاص>", receivedBy: "مروان", method: "bank_transfer", bankName: "الأهلي", reference: "TR-1",
  gross: 10000, description: "دفعة", targetName: "حفلة", source: "concert_payment", createdBy: "u2",
  events: [{ action: "void", reason: "تصحيح القيد", at: "", by: "u2" }],
  revision: 1, paymentId: "payment", targetId: "concert", createdAt: "", updatedAt: "",
};
const rows: VoucherExportRow[] = [{ kind: "expense", v: expense }, { kind: "receipt", v: receipt }];

test("bulk voucher PDF separates expense and receipt, marks void, and escapes user text", async () => {
  const html = await bulkVouchersHtml(rows, new Map([["u1", "خالد"], ["u2", "مروان"]]));
  assert.equal((html.match(/class="sheet"/g) || []).length, 2);
  assert.match(html, /سند صرف/);
  assert.match(html, /سند قبض/);
  assert.match(html, /سبب الإلغاء: تصحيح القيد/);
  assert.match(html, /عميل &lt;خاص&gt;/);
  assert.ok(!html.includes("عميل <خاص>"));
});

test("each voucher fits a single printed sheet with long Arabic statements, references and cancellation reasons", async () => {
  const long = (length: number) => "تفاصيل العملية والجهة المتعاقدة ".repeat(25).slice(0, length);
  const samples: VoucherExportRow[] = [
    ...rows,
    { kind: "receipt", v: {
      ...receipt, payer: long(160), receivedBy: long(160), bankName: long(120), reference: "9".repeat(120),
      targetName: long(120), description: long(500), events: [{ ...receipt.events[0], reason: long(500) }],
    }},
    { kind: "expense", v: {
      ...expense, recipient: long(120), type: long(120), description: long(500), refunded: 1250,
      allocations: Array.from({ length: 40 }, (_, i) => ({ id: String(i), name: long(120), number: "", gross: 100, net: 100, tax: 0 })),
    }},
  ];
  const names = new Map([["u1", "خالد"], ["u2", "مروان"]]);
  const html = await bulkVouchersHtml(samples, names);
  assert.ok(html.includes("سبب الإلغاء: " + long(500)));
  assert.ok(html.includes("استُرد لاحقًا 12.50 ريال"));
  assert.ok(html.includes(long(500)));
  const pdf = await renderBulkVouchersPdf(samples, names);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  assert.ok(pdf.length > 10000);
  assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, samples.length);
});
