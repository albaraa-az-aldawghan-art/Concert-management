import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { selectVoucherRows, voucherExportSummary } from "./vouchers-export";
import { buildVoucherWorkbook } from "./vouchers-export-workbook";
import { availableVoucherKinds, voucherExportFilters } from "./server/vouchers-export-data";
import type { Caller } from "./server/guard";
import type { ExpenseVoucher } from "./expense-vouchers";
import type { ReceiptVoucher } from "./receipt-vouchers";

const expense = [
  { id: "e1", date: "2026-12-14", department: "restaurant", createdBy: "a", state: "posted", gross: 12000 },
  { id: "e2", date: "2026-12-14", department: "concerts", createdBy: "b", state: "draft", gross: 5000 },
] as ExpenseVoucher[];
const receipt = [
  { id: "r1", date: "2026-12-14", department: "restaurant", createdBy: "a", state: "posted", gross: 15000, source: "manual" },
  { id: "r2", date: "2026-12-14", department: "concerts", createdBy: "b", state: "posted", gross: 7000, source: "concert_payment" },
  { id: "r3", date: "2026-12-14", department: "restaurant", createdBy: "a", state: "void", gross: 1000, source: "manual" },
] as ReceiptVoucher[];

test("combined export checklists filter type, department, and creator together", () => {
  const selected = selectVoucherRows(expense, receipt, ["restaurant"], ["receipt", "expense"], ["a"], false);
  assert.deepEqual(selected.map(row => row.v.id), ["e1", "r1", "r3"]);
  assert.deepEqual(selectVoucherRows(expense, receipt, ["concerts"], ["receipt"], ["b"], false).map(row => row.v.id), ["r2"]);
  assert.deepEqual(selectVoucherRows(expense, receipt, ["restaurant"], ["expense"], ["b"], false), []);
});

test("combined voucher summary counts only posted voucher once and excludes drafts and voids", () => {
  const rows = selectVoucherRows(expense, receipt, ["restaurant", "concerts"], ["receipt", "expense"], [], true);
  assert.deepEqual(voucherExportSummary(rows), { receipts: 22000, expenses: 12000, refunds: 0, receiptCount: 2, expenseCount: 1 });
});

test("voucher checklists enforce permission by kind, PDF print access, dates and creator selection", () => {
  const caller = (...features: string[]) => ({
    can: () => true,
    feat: (_page: string, feature: string) => features.includes(feature),
  } as unknown as Caller);
  const filters = { kinds: ["receipt"], departments: ["restaurant"], creators: ["a"], allCreators: false };
  const who = caller("receipts_view", "vouchers_export");
  assert.deepEqual(availableVoucherKinds(who), ["receipt"]);
  assert.throws(() => availableVoucherKinds(caller("vouchers_export")), { status: 403 });
  assert.throws(() => availableVoucherKinds(caller("receipts_view")), { status: 403 });
  assert.throws(() => voucherExportFilters(who, { ...filters, kinds: ["receipt", "expense"] }, "excel"), { status: 403 });
  assert.throws(() => voucherExportFilters(who, filters, "pdf"), { status: 403 });
  assert.deepEqual(voucherExportFilters(caller("receipts_view", "vouchers_export", "receipts_print"), filters, "pdf").kinds, ["receipt"]);
  assert.deepEqual(voucherExportFilters(who, filters, "excel").creators, ["a"]);
  for (const invalid of [{ creators: [] }, { creators: [" "] }, { departments: [] }, { kinds: [] },
    { departments: ["unknown"] }, { from: "2026-02-29" }, { from: "2026-12-02", to: "2026-12-01" }]) {
    assert.throws(() => voucherExportFilters(who, { ...filters, ...invalid }, "excel"), { status: 400 });
  }
});

test("real Excel round trip reconciles both voucher kinds, refunds and excluded voids", async () => {
  const original = { ...expense[0], refunded: 2501, allocations: [], method: "cash" as const, recipient: "مستلم" };
  const rows = selectVoucherRows([original], receipt, ["restaurant"], ["receipt", "expense"], ["a"], false);
  const output = buildVoucherWorkbook(rows, new Map([["a", "موظف"]]), "2026-12-14", "2026-12-14");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await output.xlsx.writeBuffer());
  const [totals, details] = book.worksheets;
  assert.equal(details.views[0].rightToLeft, true);
  assert.equal(details.getCell("A4").value, "سند صرف");
  assert.equal(details.getCell("A5").value, "سند قبض");
  assert.equal(details.getCell("K4").value, "موظف");
  assert.equal((details.getCell("C4").value as Date).toISOString().slice(0,10), "2026-12-14");
  assert.equal(details.getCell("H4").value, 120);
  assert.equal(details.getCell("N4").value, 25.01);
  assert.equal(details.getCell("O4").value, 94.99);
  assert.equal(details.getCell("O6").value, 0);
  assert.deepEqual([5, 7, 8, 9, 10].map(i => totals.getCell("B" + i).value), [150, 120, 25.01, 94.99, 55.01]);
  assert.throws(() => voucherExportSummary([{ kind: "expense", v: { ...original, refunded: 12001 } }]), /استرداد/);
});
