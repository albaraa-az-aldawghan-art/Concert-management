"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { addConcertLog, cancelConcert } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Concert, PaymentMethod, CostOutgoing } from "@/types";

/** إلغاء الحفلة: السبب والاسترداد، ومصير كل ما صُرف عليها (رجع للمخزون أم تلف) */
export function CancelConcertModal({ open, onClose, concert, costOutgoing, reload }: {
  open: boolean;
  onClose: () => void;
  concert: Concert;
  costOutgoing: CostOutgoing[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [cancelReason, setCancelReason] = useState("");
  /* مصير كل عملية صرف عند الإلغاء: رجعت للمخزون أم تلفت */
  const [cancelFates, setCancelFates] = useState<Record<string, "returned" | "damaged">>({});
  const [cancelHasRefund, setCancelHasRefund] = useState(false);
  const [cancelRefundAmount, setCancelRefundAmount] = useState("");
  const [cancelRefundDate, setCancelRefundDate] = useState("");
  const [cancelRefundMethod, setCancelRefundMethod] = useState<PaymentMethod>("cash");
  const [saving, setSaving] = useState(false);
  /* عمليات الصرف التي لم تُحسم بعد — لا تُلغى الحفلة قبل حسمها */
  const openDispenses = costOutgoing.filter(
    (o) => (o.quantity ?? 0) - (o.returnedQty ?? 0) - (o.damagedQty ?? 0) > 0
  );

  async function handleCancelConcert() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      await cancelConcert(concert.id, {
        reason: cancelReason.trim(),
        refundAmount: cancelHasRefund && cancelRefundAmount ? parseFloat(cancelRefundAmount) : null,
        refundDate: cancelHasRefund && cancelRefundDate ? cancelRefundDate : null,
        refundMethod: cancelHasRefund ? cancelRefundMethod : null,
        settlements: openDispenses.map((o) => {
          const open = (o.quantity ?? 0) - (o.returnedQty ?? 0) - (o.damagedQty ?? 0);
          const fate = cancelFates[o.id] ?? "returned";
          return {
            outgoingId: o.id,
            returnedQty: fate === "returned" ? open : 0,
            damagedQty: fate === "damaged" ? open : 0,
            reason: fate === "damaged" ? "تلف بإلغاء الحفلة" : "",
          };
        }),
      });
      await addConcertLog({ concertId: concert.id, description: `تم إلغاء الحفلة${cancelReason ? ": " + cancelReason : ""}`, createdBy: appUser.uid });
      showToast("تم إلغاء الحفلة");
      onClose();
      reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Cancel Concert Modal */}
      <Modal open={open} onClose={onClose} title="إلغاء الحفلة">
        <div className="space-y-4">
          <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
            سيتم تغيير حالة الحفلة إلى &quot;ملغاة&quot; ولن تُحسب في القوائم المالية.
          </div>

          {/* ما صُرف على الحفلة لا يُترك معلّقاً: لكل عملية قرار ملزم —
              رجعت للمخزون فتعود قيمتها، أو تلفت فتُقيَّد خسارةً */}
          {openDispenses.length > 0 && (
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                مصير ما صُرف على الحفلة ({openDispenses.length})
              </label>
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {openDispenses.map((o) => {
                  const open = (o.quantity ?? 0) - (o.returnedQty ?? 0) - (o.damagedQty ?? 0);
                  const fate = cancelFates[o.id] ?? "returned";
                  return (
                    <div key={o.id} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">{o.itemName}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums-auto">
                          {open} {o.unit} · {(o.totalCost ?? 0).toLocaleString("en-US")} ريال
                        </p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        {([
                          { key: "returned" as const, label: "رجع للمخزون" },
                          { key: "damaged" as const, label: "تلف" },
                        ]).map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setCancelFates((p) => ({ ...p, [o.id]: opt.key }))}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                              fate === opt.key
                                ? opt.key === "damaged"
                                  ? "bg-red-500 text-white"
                                  : "bg-emerald-600 text-white"
                                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5">
                الافتراضي «رجع للمخزون» — غيّره لما تلف فعلاً فتُقيَّد قيمته خسارةً في التالف
              </p>
            </div>
          )}

          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">سبب الإلغاء (اختياري)</label>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="مثال: طلب العميل، ظروف طارئة..."
              rows={2}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-300 resize-none"
            />
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cancelHasRefund}
              onChange={(e) => setCancelHasRefund(e.target.checked)}
              className="w-4 h-4 rounded accent-red-600"
            />
            <span className="text-sm font-semibold text-slate-700">يوجد مبلغ مسترد للعميل</span>
          </label>
          {cancelHasRefund && (
            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-semibold text-slate-700 block mb-1.5">مبلغ الاسترداد (ريال)</label>
                  <LatinInput
                    type="number"
                    min={0}
                    step="0.01"
                    value={cancelRefundAmount}
                    onChange={(e) => setCancelRefundAmount(e.target.value)}
                    placeholder=""
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-slate-700 block mb-1.5">تاريخ الاسترداد</label>
                  <LatinInput
                    type="date"
                    value={cancelRefundDate}
                    onChange={(e) => setCancelRefundDate(e.target.value)}
                    className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
                  />
                </div>
              </div>
              <div>
                <label className="text-sm font-semibold text-slate-700 block mb-1.5">طريقة الاسترداد</label>
                <div className="flex gap-2">
                  {(["cash", "card", "bank_transfer"] as PaymentMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCancelRefundMethod(m)}
                      className={`flex-1 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                        cancelRefundMethod === m
                          ? "bg-red-600 text-white border-red-600"
                          : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {m === "cash" ? "كاش" : m === "card" ? "شبكة" : "تحويل"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={onClose}>تراجع</Button>
            <button
              onClick={handleCancelConcert}
              disabled={saving}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              {saving ? "جاري الإلغاء..." : "تأكيد الإلغاء"}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
