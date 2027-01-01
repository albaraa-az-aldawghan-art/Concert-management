"use client";

/* أنواع نموذج إنشاء الحفلة وثوابته: الدفعة، المصروف الأولي، تسميات طرق الدفع، ومربع الاختيار */
import type { PaymentMethod } from "@/types";

export interface PaymentEntry {
  method: PaymentMethod;
  amount: number;
  date: string;
  cardType: "visa" | "mada" | null;
  receiverName: string | null;
  bankName: string | null;
  senderName: string | null;
}

export interface InitialExpense {
  type: string; description: string; amount: string; vatIncluded: boolean;
  invoiceDate: string; supplierName: string;
}

export const METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "شبكة",
  cash: "كاش",
  bank_transfer: "تحويل بنكي",
};

export function getPaymentDetail(p: PaymentEntry): string {
  if (p.method === "card") return p.cardType === "visa" ? "فيزا" : "مدى";
  if (p.method === "cash") return p.receiverName || "";
  return [p.bankName, p.senderName].filter(Boolean).join(" — ");
}

export interface Location { lat: number; lng: number; address: string; }

export interface CheckState { checked: boolean; quantity: string; }

export const EMPTY_PAYMENT_FORM = {
  method: "card" as PaymentMethod, amount: "", date: "", cardType: "visa" as "visa" | "mada",
  receiverName: "", bankName: "", senderName: "",
};

/* ── Checklist checkbox component ── */
export function Checkbox({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${
        checked ? "bg-[#1C2D50] border-[#1C2D50]" : "border-slate-300 hover:border-[#1C2D50]"
      }`}
    >
      {checked && (
        <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
          <path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
    </button>
  );
}
