/* تسميات طرق الدفع وألوانها، وتفصيل الدفعة كما يظهر في سجلها */
import type { ConcertPayment, PaymentMethod } from "@/types";

export const METHOD_LABELS: Record<PaymentMethod, string> = { card: "شبكة", cash: "كاش", bank_transfer: "تحويل بنكي" };
export const METHOD_COLORS: Record<PaymentMethod, string> = {
  card: "bg-[#D4DCE8] text-[#1C2D50]",
  cash: "bg-green-100 text-green-700",
  bank_transfer: "bg-purple-100 text-purple-700",
};
export function getPaymentDetail(p: ConcertPayment): string {
  if (p.method === "card") return p.cardType === "visa" ? "فيزا" : "مدى";
  if (p.method === "cash") return p.receiverName || "";
  return [p.bankName, p.senderName].filter(Boolean).join(" — ");
}
