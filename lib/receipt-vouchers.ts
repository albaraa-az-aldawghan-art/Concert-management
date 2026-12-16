import type { VoucherDepartment } from "./expense-vouchers";

export const RECEIPT_METHODS = { cash: "نقدي", bank_transfer: "تحويل بنكي", mada: "مدى", visa: "بطاقة" } as const;
export type ReceiptMethod = keyof typeof RECEIPT_METHODS;
export type ReceiptSource = "manual" | "concert_payment" | "contract_payment";
export interface ReceiptVoucher {
  id: string; number: string | null; state: "draft" | "posted" | "void"; revision: number;
  date: string; department: VoucherDepartment; payer: string; receivedBy: string;
  method: ReceiptMethod; bankName: string; reference: string; description: string;
  gross: number; source: ReceiptSource; paymentId: string; targetId: string; targetName: string;
  createdBy: string; createdAt: string; updatedAt: string; approvedBy?: string;
  events: { at: string; by: string; action: string; reason: string }[];
}
