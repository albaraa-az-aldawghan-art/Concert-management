import type { ReceiptVoucher } from "../receipt-vouchers";
import { renderBulkVouchersPdf } from "./vouchers-bulk-pdf";

export function renderReceiptPdf(v: ReceiptVoucher, creatorName = v.createdBy) {
  return renderBulkVouchersPdf([{ kind: "receipt", v }], new Map([[v.createdBy, creatorName]]));
}
