import type { ExpenseVoucher } from "./expense-vouchers";
import type { ReceiptVoucher } from "./receipt-vouchers";

export type VoucherExportRow = { kind: "expense"; v: ExpenseVoucher } | { kind: "receipt"; v: ReceiptVoucher };

export function selectVoucherRows(expense: ExpenseVoucher[], receipt: ReceiptVoucher[], departments: string[], kinds: string[], creators: string[], allCreators: boolean): VoucherExportRow[] {
  const selectedCreators = new Set(creators);
  const rows: VoucherExportRow[] = [
    ...(kinds.includes("expense") ? expense.map(v => ({ kind: "expense" as const, v })) : []),
    ...(kinds.includes("receipt") ? receipt.map(v => ({ kind: "receipt" as const, v })) : []),
  ];
  return rows.filter(({ v }) => departments.includes(v.department) && (allCreators || selectedCreators.has(v.createdBy)))
    .sort((a, b) => a.v.date.localeCompare(b.v.date) || a.v.id.localeCompare(b.v.id));
}

export function voucherExportSummary(rows: VoucherExportRow[]) {
  let receipts = 0, expenses = 0, refunds = 0, receiptCount = 0, expenseCount = 0;
  for (const { kind, v } of rows) {
    if (v.state !== "posted") continue;
    if (!Number.isSafeInteger(v.gross) || v.gross <= 0) throw new Error("مبلغ السند غير صحيح");
    if (kind === "receipt") { receipts += v.gross; receiptCount++; }
    else {
      const refund = v.refunded ?? 0;
      if (!Number.isSafeInteger(refund) || refund < 0 || refund > v.gross) throw new Error("استرداد غير صحيح");
      refunds += refund;
      expenses += v.gross - refund;
      expenseCount++;
    }
  }
  return { receipts, expenses, refunds, receiptCount, expenseCount };
}
