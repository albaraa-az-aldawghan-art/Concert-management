import type { ExpenseVoucher } from "../expense-vouchers";
import { bulkVouchersHtml, renderBulkVouchersPdf } from "./vouchers-bulk-pdf";

export function voucherPdfHtml(v: ExpenseVoucher, creatorName = v.createdBy) {
  return bulkVouchersHtml([{ kind: "expense", v }], new Map([[v.createdBy, creatorName]]));
}

export function renderVoucherPdf(v: ExpenseVoucher, creatorName = v.createdBy) {
  return renderBulkVouchersPdf([{ kind: "expense", v }], new Map([[v.createdBy, creatorName]]));
}
