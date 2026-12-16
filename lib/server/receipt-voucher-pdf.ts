import type { ReceiptVoucher } from "../receipt-vouchers";
import { bulkVouchersHtml, renderBulkVouchersPdf } from "./vouchers-bulk-pdf";

export function receiptPdfHtml(v: ReceiptVoucher, creatorName = v.createdBy) {
  return bulkVouchersHtml([{ kind: "receipt", v }], new Map([[v.createdBy, creatorName]]));
}

export function renderReceiptPdf(v: ReceiptVoucher, creatorName = v.createdBy) {
  return renderBulkVouchersPdf([{ kind: "receipt", v }], new Map([[v.createdBy, creatorName]]));
}
