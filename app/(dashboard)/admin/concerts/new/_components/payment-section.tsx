"use client";

import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { PaymentMethod } from "@/types";
import { Banknote, CreditCard, Landmark } from "lucide-react";
import { METHOD_LABELS, getPaymentDetail } from "./form-helpers";
import type { NewConcertForm } from "./use-new-concert-form";

/** الدفعات المستلمة وفاتورة الحفلة */
export function PaymentSection({ f }: { f: NewConcertForm }) {
  const { form, paymentEntries, setPaymentEntries, paymentForm, setPaymentForm, addPaymentEntry } = f;
  return (
    <>
        {/* ── Payment ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2">
            <Banknote size={16} className="text-emerald-600" />
            طريقة الدفع
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </h3>
          <div className="flex gap-2 mb-4">
            {(["card", "cash", "bank_transfer"] as PaymentMethod[]).map((m) => (
              <button key={m} type="button" onClick={() => setPaymentForm({ ...paymentForm, method: m })}
                className={`flex-1 py-2 rounded-xl text-sm font-medium border-2 transition-colors flex items-center justify-center gap-1.5 ${paymentForm.method === m ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
                {m === "card" && <CreditCard size={14} />}
                {m === "cash" && <Banknote size={14} />}
                {m === "bank_transfer" && <Landmark size={14} />}
                {METHOD_LABELS[m]}
              </button>
            ))}
          </div>
          <div className="space-y-3 mb-3">
            {paymentForm.method === "card" && (
              <Select label="نوع الكارد" value={paymentForm.cardType}
                onChange={(e) => setPaymentForm({ ...paymentForm, cardType: e.target.value as "visa" | "mada" })}>
                <option value="visa">فيزا</option>
                <option value="mada">مدى</option>
              </Select>
            )}
            {paymentForm.method === "cash" && (
              <Input label="اسم المستلم" value={paymentForm.receiverName}
                onChange={(e) => setPaymentForm({ ...paymentForm, receiverName: e.target.value })}
                placeholder="اسم الشخص المستلم للمبلغ" />
            )}
            {paymentForm.method === "bank_transfer" && (
              <div className="grid grid-cols-2 gap-3">
                <Input label="اسم البنك" value={paymentForm.bankName}
                  onChange={(e) => setPaymentForm({ ...paymentForm, bankName: e.target.value })} placeholder="مثال: الراجحي" />
                <Input label="اسم المحول" value={paymentForm.senderName}
                  onChange={(e) => setPaymentForm({ ...paymentForm, senderName: e.target.value })} placeholder="اسم المحول" />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Input label="المبلغ (ريال)" type="number" min={1} step="0.01" value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} />
              <Input label="التاريخ" type="date" value={paymentForm.date}
                onChange={(e) => setPaymentForm({ ...paymentForm, date: e.target.value })} />
            </div>

          </div>
          <Button type="button" variant="outline" onClick={addPaymentEntry}
            disabled={!paymentForm.amount || !paymentForm.date} className="w-full mb-3">
            + إضافة دفعة
          </Button>
          {paymentEntries.length > 0 && (
            <div className="space-y-2">
              {paymentEntries.map((p, i) => (
                <div key={i} className="flex items-center justify-between bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-2.5">
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-semibold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">{METHOD_LABELS[p.method]}</span>
                      <span className="font-bold text-slate-800 text-sm">{p.amount.toLocaleString("en-US")} ريال</span>
                    </div>
                    <p className="text-xs text-slate-400">{p.date}{getPaymentDetail(p) ? ` — ${getPaymentDetail(p)}` : ""}</p>
                  </div>
                  <button type="button" onClick={() => setPaymentEntries((prev) => prev.filter((_, idx) => idx !== i))}
                    className="text-slate-300 hover:text-red-500 transition-colors text-lg leading-none">×</button>
                </div>
              ))}
              <div className="flex justify-between px-1 pt-1 text-sm">
                <span className="text-slate-500">إجمالي الدفعات</span>
                <span className="font-bold text-emerald-700">{paymentEntries.reduce((s, p) => s + p.amount, 0).toLocaleString("en-US")} ريال</span>
              </div>
              {form.price && parseFloat(form.price) > 0 && (
                <div className="flex justify-between px-1 text-sm">
                  <span className="text-slate-500">المتبقي</span>
                  <span className="font-bold text-orange-700">
                    {(parseFloat(form.price) - paymentEntries.reduce((s, p) => s + p.amount, 0)).toLocaleString("en-US")} ريال
                  </span>
                </div>
              )}
            </div>
          )}
        </Card>
    </>
  );
}
