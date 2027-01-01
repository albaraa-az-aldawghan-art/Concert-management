"use client";

import { riyadhDateString } from "@/lib/event-date";
import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcert, addConcertLog } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Input, Select } from "@/components/ui/input";
import { Concert, ConcertExpense, ExpenseType } from "@/types";
import { addConcertExpense } from "@/lib/firestore/expenses";
import { Pencil, BadgeDollarSign, Plus, Receipt } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** مبلغ القاعة ومجموع مصاريف الحفلة، ونافذتا تعديل القاعة وإضافة فاتورة مصروف */
export function CostSummaryCards({ concert, fx, expenses, expenseTypes, canAddExpense, expenseGateReason, expensesTotal, reload }: {
  concert: Concert;
  fx: ConcertFx;
  expenses: ConcertExpense[];
  expenseTypes: ExpenseType[];
  canAddExpense: boolean;
  expenseGateReason: string;
  expensesTotal: number;
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showEditHallCost, setShowEditHallCost] = useState(false);
  const [editHallCostType, setEditHallCostType] = useState<"none" | "percentage" | "fixed">("none");
  const [editHallCostValue, setEditHallCostValue] = useState("");
  const [editHallCostDate, setEditHallCostDate] = useState("");
  const [editHallCostRecipient, setEditHallCostRecipient] = useState("");
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    type: "",
    amount: "",
    vatIncluded: false,
    invoiceDate: "",
    supplierName: "",
    description: "",
  });
  const [saving, setSaving] = useState(false);
  async function handleSaveHallCost() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      const type = editHallCostType === "none" ? null : editHallCostType;
      const value = editHallCostType === "none" ? null : parseFloat(editHallCostValue);
      const oldDesc = concert.hallCostType
        ? `${concert.hallCostValue}${concert.hallCostType === "percentage" ? "%" : " ريال"}`
        : "بدون";
      const newDesc = type ? `${value}${type === "percentage" ? "%" : " ريال"}` : "بدون";
      await updateConcert(concert.id, {
        hallCostType: type,
        hallCostValue: value,
        hallCostDate: editHallCostDate || null,
        hallCostRecipient: editHallCostRecipient.trim() || null,
      });
      await addConcertLog({ concertId: concert.id, description: `تم تغيير مبلغ القاعة من ${oldDesc} إلى ${newDesc}`, createdBy: appUser.uid });
      showToast("تم تحديث مبلغ القاعة");
      setShowEditHallCost(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  function openAddExpense() {
    setExpenseForm({
      type: expenseTypes[0]?.name ?? "",
      amount: "",
      vatIncluded: false,
      invoiceDate: riyadhDateString(new Date()),
      supplierName: "",
      description: "",
    });
    setShowAddExpense(true);
  }

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!concert || !appUser) return;
    const amount = parseFloat(expenseForm.amount);
    if (!amount || amount <= 0) { showToast("أدخل مبلغاً صحيحاً", "error"); return; }
    const picked = expenseTypes.find((t) => t.name === expenseForm.type);
    if (!picked) { showToast("اختر نوع المصروف", "error"); return; }
    setSaving(true);
    try {
      await addConcertExpense({
        concertId: concert.id,
        concertNumber: concert.concertNumber ?? null,
        clientName: concert.clientName ?? null,
        type: picked.name,
        kind: picked.kind,
        description: expenseForm.description.trim() || null,
        supplierName: expenseForm.supplierName.trim() || null,
        amount,
        vatIncluded: expenseForm.vatIncluded,
        invoiceDate: expenseForm.invoiceDate,
        createdBy: appUser.uid,
      });
      await addConcertLog({
        concertId: concert.id,
        description: `أُضيفت فاتورة ${picked.name} بمبلغ ${amount.toLocaleString("en-US")} ريال`,
        createdBy: appUser.uid,
      });
      showToast("تمت إضافة الفاتورة");
      setShowAddExpense(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Hall & Transport Costs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Hall Cost */}
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <BadgeDollarSign size={15} />
              <span className="text-xs font-medium">مبلغ القاعة</span>
            </div>
            {fx.editHall && <button
              onClick={() => {
                setEditHallCostType(concert.hallCostType ?? "none");
                setEditHallCostValue((concert.hallCostValue ?? 0) === 0 ? "" : String(concert.hallCostValue));
                setEditHallCostDate(concert.hallCostDate ?? "");
                setEditHallCostRecipient(concert.hallCostRecipient ?? "");
                setShowEditHallCost(true);
              }}
              className="flex items-center gap-1 text-xs font-medium text-[#1C2D50] hover:text-[#111D35] bg-[#EEF1F7] hover:bg-[#D4DCE8] px-2 py-0.5 rounded-lg transition-colors"
            >
              <Pencil size={11} />
              تعديل
            </button>}
          </div>
          {concert.hallCostType === "percentage" ? (
            <div>
              <p className="font-bold text-slate-800 text-lg">{concert.hallCostValue}%</p>
              <p className="text-xs text-slate-400">= {((concert.price ?? 0) * (concert.hallCostValue ?? 0) / 100).toLocaleString("en-US")} ريال</p>
            </div>
          ) : concert.hallCostType === "fixed" ? (
            <p className="font-bold text-slate-800 text-lg">{concert.hallCostValue?.toLocaleString("en-US")} ريال</p>
          ) : (
            <p className="text-slate-400 text-sm">لم يُضَف بعد</p>
          )}
          {(concert.hallCostDate || concert.hallCostRecipient) && (
            <div className="mt-2 pt-2 border-t border-slate-100 space-y-0.5">
              {concert.hallCostDate && (
                <p className="text-xs text-slate-500">تاريخ التسليم: <span className="font-medium text-slate-700">{concert.hallCostDate}</span></p>
              )}
              {concert.hallCostRecipient && (
                <p className="text-xs text-slate-500">المستلم: <span className="font-medium text-slate-700">{concert.hallCostRecipient}</span></p>
              )}
            </div>
          )}
        </Card>

        {/* مصاريف الحفلة — فواتير. المجاميع مشتقّة منها ولا تُحرَّر يدوياً */}
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <Receipt size={15} />
              <span className="text-xs font-medium">مصاريف الحفلة</span>
            </div>
            {canAddExpense && (
              <button
                onClick={openAddExpense}
                className="flex items-center gap-1 text-xs font-medium text-[#1C2D50] hover:text-[#111D35] bg-[#EEF1F7] hover:bg-[#D4DCE8] px-2 py-0.5 rounded-lg transition-colors"
              >
                <Plus size={11} />
                فاتورة
              </button>
            )}
          </div>
          {expensesTotal > 0 ? (
            <div>
              <p className="font-bold text-slate-800 text-lg tabular-nums-auto">
                {expensesTotal.toLocaleString("en-US")} ريال
              </p>
              <p className="text-xs text-slate-400 mt-0.5">{expenses.length} فاتورة</p>
            </div>
          ) : (
            <p className="text-slate-400 text-sm">
              {canAddExpense ? "لم تُضَف فواتير بعد" : expenseGateReason}
            </p>
          )}
        </Card>
      </div>

      {/* Edit Hall Cost Modal */}
      <Modal open={showEditHallCost} onClose={() => setShowEditHallCost(false)} title="تعديل مبلغ القاعة">
        <div className="space-y-4">
          <div className="flex gap-2">
            {[
              { value: "none", label: "بدون" },
              { value: "percentage", label: "نسبة %" },
              { value: "fixed", label: "مبلغ ثابت" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setEditHallCostType(opt.value as typeof editHallCostType)}
                className={`flex-1 py-2 rounded-xl text-sm font-medium border-2 transition-colors ${
                  editHallCostType === opt.value
                    ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]"
                    : "border-slate-200 text-slate-600 hover:border-slate-300"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {editHallCostType !== "none" && (
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                {editHallCostType === "percentage" ? "النسبة المئوية" : "المبلغ (ريال)"}
              </label>
              <LatinInput
                type="number"
                min={0}
                step={editHallCostType === "percentage" ? "0.1" : "0.01"}
                max={editHallCostType === "percentage" ? 100 : undefined}
                value={editHallCostValue}
                onChange={(e) => setEditHallCostValue(e.target.value)}
                placeholder={editHallCostType === "percentage" ? "مثال: 10" : ""}
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
                autoFocus
              />
              {editHallCostType === "percentage" && editHallCostValue && concert && (
                <p className="text-xs text-slate-400 mt-1">
                  = {((concert.price ?? 0) * parseFloat(editHallCostValue || "0") / 100).toLocaleString("en-US")} ريال
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                تاريخ تسليم المبلغ <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <LatinInput
                type="date"
                value={editHallCostDate}
                onChange={(e) => setEditHallCostDate(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              />
            </div>
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                اسم المستلم <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <input
                type="text"
                value={editHallCostRecipient}
                onChange={(e) => setEditHallCostRecipient(e.target.value)}
                placeholder="اسم الشخص المستلم"
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              />
            </div>
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditHallCost(false)}>إلغاء</Button>
            <Button onClick={handleSaveHallCost} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>

      {/* إضافة فاتورة مصروف */}
      <Modal open={showAddExpense} onClose={() => setShowAddExpense(false)} title="إضافة فاتورة مصروف">
        <form onSubmit={handleAddExpense} className="space-y-4">
          <Select label="نوع المصروف" required value={expenseForm.type}
            onChange={(e) => setExpenseForm({ ...expenseForm, type: e.target.value })}>
            {expenseTypes.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Input label="المبلغ (ريال)" type="number" min={0} step="0.01" required autoFocus
              value={expenseForm.amount}
              onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} />
            <Input label="تاريخ الفاتورة" type="date" required
              value={expenseForm.invoiceDate}
              onChange={(e) => setExpenseForm({ ...expenseForm, invoiceDate: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={expenseForm.vatIncluded}
              onChange={(e) => setExpenseForm({ ...expenseForm, vatIncluded: e.target.checked })} />
            المبلغ شامل الضريبة
            <span className="text-xs text-slate-400">— يُطبَّع عند حساب الربح</span>
          </label>
          <Input label="المورّد (اختياري)" value={expenseForm.supplierName}
            onChange={(e) => setExpenseForm({ ...expenseForm, supplierName: e.target.value })} />
          <Input label="وصف (اختياري)" value={expenseForm.description}
            onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
            placeholder="مثال: سيارتان نقل من المستودع للقاعة" />
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowAddExpense(false)}>إلغاء</Button>
            <Button type="submit" loading={saving}>حفظ الفاتورة</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
