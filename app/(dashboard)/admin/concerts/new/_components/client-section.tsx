"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { CustomerPicker } from "@/components/ui/customer-picker";
import { PURCHASE_ORDER_NUMBER_MAX_LENGTH } from "@/lib/concert-purchase-order";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Plus, Trash2 } from "lucide-react";
import type { NewConcertForm } from "./use-new-concert-form";

/** معلومات العميل: الاسم والجوال والتاريخ والسعر، ومبلغ القاعة ومصاريف الحفلة الأولية */
export function ClientSection({ f }: { f: NewConcertForm }) {
  const { vatRate, form, setForm, hallCostType, setHallCostType, hallCostValue, setHallCostValue, hallCostDate, setHallCostDate, hallCostRecipient, setHallCostRecipient, initialExpenses, setInitialExpenses, expenseTypes, addInitialExpense, updateInitialExpense } = f;
  return (
    <>
        {/* ── Basic Info ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-4">معلومات العميل</h3>
          <div className="space-y-4">
            <CustomerPicker value={form.customerId} onSelect={choice=>setForm(current=>({...current,customerId:choice?.id??"",clientName:choice?.name??"",clientPhone:choice?.primaryPhone??"",clientPhone2:choice?.secondaryPhone??""}))}/>
            <Input
              label="اسم العميل"
              value={form.clientName}
              onChange={(e) => setForm({ ...form, clientName: e.target.value })}
              required
              placeholder="اسم العميل"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="رقم الجوال الأول" type="tel" value={form.clientPhone}
                onChange={(e) => setForm({ ...form, clientPhone: e.target.value })} required placeholder="05xxxxxxxx" maxLength={24} />
              <Input label="رقم الجوال الثاني" type="tel" value={form.clientPhone2}
                onChange={(e) => setForm({ ...form, clientPhone2: e.target.value })} placeholder="05xxxxxxxx (اختياري)" maxLength={24} />
            </div>
            <Input label="رقم أمر الشراء (PO Number)" value={form.purchaseOrderNumber}
              onChange={(e) => setForm({ ...form, purchaseOrderNumber: e.target.value })}
              placeholder="اختياري" dir="auto" maxLength={PURCHASE_ORDER_NUMBER_MAX_LENGTH} />
            <div>
              <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                الملاحظات <span className="text-slate-400 font-normal">(اختياري)</span>
              </label>
              <textarea
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="أي ملاحظات خاصة بالحفلة..."
                rows={3}
                className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50] resize-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="تاريخ الحفلة" type="datetime-local" value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })} required />
              <div className="flex flex-col gap-1.5">
                <Input label={`السعر الإجمالي مع الضريبة (ريال)`} type="number" min={0} step="0.01" value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })} />
                {form.price && parseFloat(form.price) > 0 && (
                  <div className="grid grid-cols-2 gap-2 mt-1">
                    <div className="bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                      <p className="text-xs text-amber-600 font-medium">الضريبة ({vatRate}%)</p>
                      <p className="font-bold text-amber-700 text-sm">
                        {(parseFloat(form.price) * vatRate / (100 + vatRate)).toLocaleString("en-US")} ريال
                      </p>
                    </div>
                    <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                      <p className="text-xs text-slate-500 font-medium">بدون ضريبة</p>
                      <p className="font-bold text-slate-700 text-sm">
                        {(parseFloat(form.price) / (1 + vatRate / 100)).toLocaleString("en-US")} ريال
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Hall Cost */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <p className="text-sm font-semibold text-slate-700">
                مبلغ القاعة <span className="text-slate-400 font-normal text-xs">(اختياري)</span>
              </p>
              <div className="flex gap-2">
                {([{ value: null, label: "بدون" }, { value: "percentage", label: "نسبة %" }, { value: "fixed", label: "مبلغ ثابت" }] as { value: "percentage" | "fixed" | null; label: string }[]).map((opt) => (
                  <button key={String(opt.value)} type="button"
                    onClick={() => { setHallCostType(opt.value); setHallCostValue(""); }}
                    className={`flex-1 py-2 rounded-xl text-sm font-medium border-2 transition-colors ${hallCostType === opt.value ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
                    {opt.label}
                  </button>
                ))}
              </div>
              {hallCostType && (
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <LatinInput type="number" min={0} step="0.01" value={hallCostValue}
                      onChange={(e) => setHallCostValue(e.target.value)}
                      placeholder={hallCostType === "percentage" ? "مثال: 15" : ""}
                      className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
                    <span className="text-sm text-slate-500 shrink-0">{hallCostType === "percentage" ? "%" : "ريال"}</span>
                    {hallCostType === "percentage" && hallCostValue && form.price && (
                      <span className="text-sm font-bold text-slate-700 shrink-0">
                        = {(parseFloat(form.price) * parseFloat(hallCostValue) / 100).toLocaleString("en-US")} ريال
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 font-medium block mb-1">تاريخ تسليم المبلغ</label>
                      <LatinInput type="date" value={hallCostDate} onChange={(e) => setHallCostDate(e.target.value)}
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 font-medium block mb-1">اسم المستلم</label>
                      <input type="text" value={hallCostRecipient} onChange={(e) => setHallCostRecipient(e.target.value)}
                        placeholder="اسم الشخص المستلم"
                        className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-sm font-bold text-slate-700">مصاريف الحفلة</p><p className="text-xs text-slate-400">اختر نوع المصروف، ويُحتسب فور تسجيل الحفلة حتى لو كانت غير مؤكدة</p></div>
                <Button type="button" size="sm" variant="outline" onClick={addInitialExpense}><Plus size={14} /> إضافة مصروف</Button>
              </div>
              {initialExpenses.length === 0 ? <p className="rounded-xl bg-slate-50 py-5 text-center text-xs text-slate-400">لا توجد مصاريف مسجلة</p> : (
                <div className="space-y-3">
                  {initialExpenses.map((expense, index) => <div key={index} className="rounded-xl border border-slate-100 bg-slate-50 p-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Select label="نوع المصروف" required value={expense.type} onChange={(e) => updateInitialExpense(index, { type: e.target.value })}>
                        {expenseTypes.map((type) => <option key={`${type.kind}-${type.name}`} value={type.name}>{type.name}</option>)}
                      </Select>
                      <Input label="المبلغ" type="number" min={0} step="0.01" required value={expense.amount} onChange={(e) => updateInitialExpense(index, { amount: e.target.value })} />
                      <Input label="تاريخ المصروف" type="date" value={expense.invoiceDate} onChange={(e) => updateInitialExpense(index, { invoiceDate: e.target.value })} />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="المورد (اختياري)" value={expense.supplierName} onChange={(e) => updateInitialExpense(index, { supplierName: e.target.value })} />
                      <Input label="البيان (اختياري)" value={expense.description} onChange={(e) => updateInitialExpense(index, { description: e.target.value })} />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={expense.vatIncluded} onChange={(e) => updateInitialExpense(index, { vatIncluded: e.target.checked })} /> المبلغ شامل الضريبة</label>
                      <button type="button" onClick={() => setInitialExpenses((current) => current.filter((_, i) => i !== index))} className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"><Trash2 size={14} /> حذف</button>
                    </div>
                  </div>)}
                  <div className="flex items-center justify-between rounded-xl bg-[#EEF1F7] px-4 py-3 text-sm"><span className="font-semibold text-slate-600">إجمالي المصاريف</span><strong className="text-[#1C2D50]">{initialExpenses.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0).toLocaleString("en-US")} ريال</strong></div>
                </div>
              )}
            </div>
          </div>
        </Card>
    </>
  );
}
