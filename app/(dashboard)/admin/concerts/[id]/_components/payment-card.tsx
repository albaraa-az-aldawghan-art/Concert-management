"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { addConcertPayment, deleteConcertPayment, setConcertInvoice } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmModal, Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/input";
import { ConcertInvoiceFields, invoiceLabel, InvoiceState } from "@/components/ui/payment-invoice-fields";
import { Concert, ConcertPayment, PaymentMethod } from "@/types";
import { Actor } from "@/components/ui/actor";
import { Trash2, Plus, Banknote, CreditCard, Landmark, FileText } from "lucide-react";
import { METHOD_LABELS, METHOD_COLORS, getPaymentDetail } from "./payment-labels";
import type { ConcertFx, ConcertFf } from "./permissions";

/** الدفع: المبالغ، فاتورة الحفلة، سجل الدفعات، ونوافذ الإضافة والفاتورة والحذف */
export function PaymentCard({ concert, fx, ff, payments, reload }: {
  concert: Concert;
  fx: ConcertFx;
  ff: ConcertFf;
  payments: ConcertPayment[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [deletePaymentTarget, setDeletePaymentTarget] = useState<ConcertPayment | null>(null);
  /* الفاتورة للحفلة كلها لا لكل دفعة */
  const [showInvoice, setShowInvoice] = useState(false);
  const [invoiceDraft, setInvoiceDraft] = useState<InvoiceState>({ hasInvoice: null, invoiceNumber: "" });
  const [paymentForm, setPaymentForm] = useState({
    method: "card" as PaymentMethod,
    amount: "",
    date: "",
    cardType: "visa" as "visa" | "mada",
    receiverName: "",
    bankName: "",
    senderName: "",
  });
  const [saving, setSaving] = useState(false);
  async function handleAddPayment() {
    if (!appUser || !concert || !paymentForm.amount || !paymentForm.date) return;
    const amt = parseFloat(paymentForm.amount);
    if (isNaN(amt) || amt <= 0) return;
    setSaving(true);
    try {
      await addConcertPayment({
        concertId: concert.id,
        method: paymentForm.method,
        amount: amt,
        date: paymentForm.date,
        cardType: paymentForm.method === "card" ? paymentForm.cardType : null,
        receiverName: paymentForm.method === "cash" ? paymentForm.receiverName.trim() || null : null,
        bankName: paymentForm.method === "bank_transfer" ? paymentForm.bankName.trim() || null : null,
        senderName: paymentForm.method === "bank_transfer" ? paymentForm.senderName.trim() || null : null,
        createdBy: appUser.uid,
      });
      showToast("تمت إضافة الدفعة");
      setShowPaymentForm(false);
      setPaymentForm({ method: "card", amount: "", date: "", cardType: "visa", receiverName: "", bankName: "", senderName: "" });
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  /* فاتورة الحفلة تُراجَع بعد أيام عادةً — فتُعدَّل وحدها. وهي واحدة
     للحفلة كلها مهما تعدّدت دفعاتها. */
  function openInvoiceEdit() {
    setInvoiceDraft({
      hasInvoice: concert?.hasInvoice ?? null,
      invoiceNumber: concert?.invoiceNumber ?? "",
    });
    setShowInvoice(true);
  }

  async function handleSaveInvoice() {
    if (!concert) return;
    setSaving(true);
    try {
      await setConcertInvoice(concert.id, {
        hasInvoice: invoiceDraft.hasInvoice,
        invoiceNumber: invoiceDraft.hasInvoice ? invoiceDraft.invoiceNumber.trim() || null : null,
      });
      showToast("تم تحديث فاتورة الحفلة");
      setShowInvoice(false);
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeletePayment() {
    if (!deletePaymentTarget || !concert) return;
    setSaving(true);
    try {
      await deleteConcertPayment(deletePaymentTarget.id, concert.id);
      showToast("تم حذف الدفعة");
      setDeletePaymentTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Payment */}
      <Card>
        <div className="flex items-center gap-2 text-slate-700 mb-3">
          <Banknote size={16} className="text-emerald-600" />
          <span className="font-bold">الدفع</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          <div className="bg-slate-50 rounded-xl px-4 py-3">
            <p className="text-xs text-slate-400 mb-0.5">السعر الكلي</p>
            <p className="font-bold text-slate-800 text-lg">{concert.price?.toLocaleString("en-US")} ريال</p>
          </div>
          <div className="bg-[#EEF1F7] rounded-xl px-4 py-3">
            <p className="text-xs text-slate-400 mb-0.5">إجمالي المدفوع</p>
            <p className="font-bold text-[#1C2D50] text-lg">
              {concert.deposit ? `${concert.deposit.toLocaleString("en-US")} ريال` : "—"}
            </p>
          </div>
          <div className="bg-orange-50 rounded-xl px-4 py-3">
            <p className="text-xs text-slate-400 mb-0.5">المبلغ المتبقي</p>
            <p className="font-bold text-orange-700 text-lg">
              {((concert.price ?? 0) - (concert.deposit ?? 0)).toLocaleString("en-US")} ريال
            </p>
          </div>
        </div>

        {/* فاتورة الحفلة — واحدة للحفلة كلها مهما تعدّدت دفعاتها */}
        {ff.payInvoice && (() => {
          const inv = invoiceLabel(concert);
          return (
            <div className="flex items-center justify-between gap-3 mb-4 rounded-xl border border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <FileText size={15} className="text-[#1C2D50] shrink-0" />
                <span className="text-sm font-semibold text-slate-700">فاتورة الحفلة</span>
                {inv
                  ? <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${inv.cls}`}>{inv.text}</span>
                  : <span className="text-[11px] text-slate-400">لم تُحدَّد</span>}
              </div>
              {fx.payInvoice && (
                <button onClick={openInvoiceEdit}
                  className="text-xs font-semibold text-[#1C2D50] hover:underline shrink-0">
                  {inv ? "تعديل" : "تحديد"}
                </button>
              )}
            </div>
          );
        })()}

        {fx.payAdd && (
          <Button onClick={() => setShowPaymentForm(true)} variant="outline" className="mb-4">
            <Plus size={16} /> إضافة دفعة
          </Button>
        )}

        {/* Payment Records */}
        {fx.payView && payments.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-500 mb-2">سجل الدفعات</p>
            {payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between bg-slate-50 border border-slate-100 rounded-xl px-4 py-3">
                {/* كل حقل يظهر بصلاحيته: دور قد يرى المبلغ ولا يرى البنك */}
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    {ff.payMethod && (
                      <>
                        {p.method === "card" && <CreditCard size={13} className="text-blue-500" />}
                        {p.method === "cash" && <Banknote size={13} className="text-green-500" />}
                        {p.method === "bank_transfer" && <Landmark size={13} className="text-purple-500" />}
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${METHOD_COLORS[p.method]}`}>{METHOD_LABELS[p.method]}</span>
                      </>
                    )}
                    {ff.payAmount && (
                      <span className="font-bold text-slate-800 text-sm">{p.amount.toLocaleString("en-US")} ريال</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-400 pr-5 flex flex-wrap items-center gap-x-2">
                    {(ff.payDate || ff.payBank) && (
                      <span>
                        {ff.payDate && p.date}
                        {ff.payBank && getPaymentDetail(p) && `${ff.payDate ? " — " : ""}${getPaymentDetail(p)}`}
                      </span>
                    )}
                    {ff.payActor && <Actor uid={p.createdBy} prefix="سجّلها" showIcon={false} />}
                  </p>
                </div>
                {fx.payDelete && (
                  <div className="flex items-center gap-2 shrink-0">
                    {fx.payDelete && (
                      <button
                        onClick={() => setDeletePaymentTarget(p)}
                        className="text-slate-300 hover:text-red-500 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Add Payment Modal */}
      <Modal open={showPaymentForm} onClose={() => setShowPaymentForm(false)} title="إضافة دفعة">
        <div className="space-y-4">
          {/* Method Tabs */}
          <div className="flex gap-2">
            {(["card", "cash", "bank_transfer"] as PaymentMethod[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentForm({ ...paymentForm, method: m })}
                className={`flex-1 py-2 rounded-xl text-sm font-medium border-2 transition-colors flex items-center justify-center gap-1.5 ${
                  paymentForm.method === m
                    ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]"
                    : "border-slate-200 text-slate-600 hover:border-slate-300"
                }`}
              >
                {m === "card" && <CreditCard size={14} />}
                {m === "cash" && <Banknote size={14} />}
                {m === "bank_transfer" && <Landmark size={14} />}
                {METHOD_LABELS[m]}
              </button>
            ))}
          </div>

          {paymentForm.method === "card" && (
            <Select label="نوع الكارد" value={paymentForm.cardType} onChange={(e) => setPaymentForm({ ...paymentForm, cardType: e.target.value as "visa" | "mada" })}>
              <option value="visa">فيزا</option>
              <option value="mada">مدى</option>
            </Select>
          )}
          {paymentForm.method === "cash" && (
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">اسم المستلم</label>
              <input type="text" value={paymentForm.receiverName} onChange={(e) => setPaymentForm({ ...paymentForm, receiverName: e.target.value })} placeholder="اسم الشخص المستلم" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
            </div>
          )}
          {paymentForm.method === "bank_transfer" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-semibold text-slate-700 block mb-1.5">اسم البنك</label>
                <input type="text" value={paymentForm.bankName} onChange={(e) => setPaymentForm({ ...paymentForm, bankName: e.target.value })} placeholder="مثال: الراجحي" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
              </div>
              <div>
                <label className="text-sm font-semibold text-slate-700 block mb-1.5">اسم المحول</label>
                <input type="text" value={paymentForm.senderName} onChange={(e) => setPaymentForm({ ...paymentForm, senderName: e.target.value })} placeholder="اسم المحول" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">المبلغ (ريال)</label>
              <LatinInput type="number" min={1} step="0.01" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
            </div>
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">التاريخ</label>
              <LatinInput type="date" value={paymentForm.date} onChange={(e) => setPaymentForm({ ...paymentForm, date: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
            </div>
          </div>

          <p className="text-[11px] text-slate-400 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
            الفاتورة للحفلة كلها لا لكل دفعة — تُسجَّل من بطاقة «فاتورة الحفلة».
          </p>

          {paymentForm.amount && concert && (
            <div className="bg-[#EEF1F7] border border-[#EEF1F7] rounded-xl px-4 py-3 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">المتبقي بعد الدفعة</span>
                <span className="font-bold text-orange-700">
                  {((concert.price ?? 0) - (concert.deposit ?? 0) - parseFloat(paymentForm.amount || "0")).toLocaleString("en-US")} ريال
                </span>
              </div>
            </div>
          )}

          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowPaymentForm(false)}>إلغاء</Button>
            <Button onClick={handleAddPayment} loading={saving} disabled={!paymentForm.amount || !paymentForm.date}>تأكيد الدفعة</Button>
          </div>
        </div>
      </Modal>

      {/* فاتورة الحفلة — واحدة للحفلة كلها */}
      <Modal open={showInvoice} onClose={() => setShowInvoice(false)} title="فاتورة الحفلة" size="sm">
        <div className="space-y-4">
          <div className="border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50">
            <p className="font-bold text-slate-800 text-sm">{concert.name}</p>
            <p className="text-[11px] text-slate-500 tabular-nums-auto mt-0.5">
              {payments.length} دفعة · {(concert.deposit ?? 0).toLocaleString("en-US")} ريال محصَّل
            </p>
          </div>

          <ConcertInvoiceFields
            value={invoiceDraft}
            onChange={setInvoiceDraft}
            hasCardPayment={payments.some((p) => p.method === "card")}
          />

          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowInvoice(false)}>إلغاء</Button>
            <Button onClick={handleSaveInvoice} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deletePaymentTarget}
        onClose={() => setDeletePaymentTarget(null)}
        onConfirm={handleDeletePayment}
        title="حذف الدفعة"
        message={`هل أنت متأكد من حذف دفعة بمبلغ ${deletePaymentTarget?.amount.toLocaleString("en-US")} ريال؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </>
  );
}
