"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { CostItem, SalesSection, SALES_CHANNELS } from "@/types";
import { X, Save, AlertTriangle, Barcode } from "lucide-react";
import { r2, kindOf, money } from "./production-utils";
import type { ProductionForm } from "./use-production-form";

/** نافذة تسجيل الإنتاج وتعديله: الصنف المُنتَج، قسم البيع، المواد الخام، التكلفة والتواريخ */
export function ProductionModal({ form, items, sections, units, canView, canRecord, canRecipe }: {
  form: ProductionForm;
  items: CostItem[];
  sections: SalesSection[];
  units: string[];
  canView: boolean;
  canRecord: boolean;
  canRecipe: boolean;
}) {
  const { showAdd, editTarget, pickedSections, setPickedSections, sectionChannel, setSectionChannel, output, setOutput, outputSearch, setOutputSearch, outputQty, setOutputQty, inputs, setInputs, inputSearch, setInputSearch, prodDate, setProdDate, expiryDate, setExpiryDate, creatingOutput, newOutputUnit, setNewOutputUnit, newOutputKind, setNewOutputKind, creatingInput, newInputUnit, setNewInputUnit, notes, setNotes, saving, closeModal, availableFor, avgCostFor, pickOutput, createOutput, quickSetOutputKind, addInput, createInput, parsedInputs, estimatedCost, outQty, unitCost, shortages, handleSave, handleSaveRecipe, oq, outputChoices, iq, available, inputChoices } = form;
  return (
    <>
      {/* تسجيل إنتاج */}
      <Modal open={showAdd && (editTarget ? canView : canRecord || canRecipe)} onClose={closeModal} title={editTarget ? "تعديل عملية إنتاج" : "تسجيل إنتاج"} size="xl" className="sm:max-w-5xl">
        <form onSubmit={(event) => { event.preventDefault(); handleSave(); }} className="space-y-4">
          {editTarget && (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 text-xs text-amber-800">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" />
              <p>التعديل يعيد حساب المخزون والتكلفة فوراً. الصنف المُنتَج ثابت لا يتغيّر.</p>
            </div>
          )}
          {/* الصنف المُنتَج */}
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">الصنف المُنتَج</label>
            {output ? (
              <div className="flex items-center justify-between gap-2 border border-emerald-200 bg-emerald-50 rounded-xl px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <p className="font-bold text-slate-800 text-sm truncate min-w-0">{output.name}</p>
                    {editTarget ? (
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                        kindOf(output) === "produced" ? "bg-violet-50 text-violet-700" : kindOf(output) === "sale" ? "bg-amber-50 text-amber-700" : "bg-teal-50 text-teal-700"
                      }`}>
                        {kindOf(output) === "produced" ? "إنتاج" : kindOf(output) === "sale" ? "منتج بيع" : "خام"}
                      </span>
                    ) : (
                      <select
                        value={kindOf(output)}
                        onChange={(e) => quickSetOutputKind(e.target.value as "raw" | "produced" | "sale")}
                        title="نوع الصنف — تصنيف تنظيمي"
                        className={`text-[9px] font-bold pl-1 pr-1.5 py-0.5 rounded-full shrink-0 border-0 outline-none cursor-pointer ${
                          kindOf(output) === "produced" ? "bg-violet-50 text-violet-700" : kindOf(output) === "sale" ? "bg-amber-50 text-amber-700" : "bg-teal-50 text-teal-700"
                        }`}
                      >
                        <option value="raw">خام</option>
                        <option value="produced">إنتاج</option>
                        <option value="sale">منتج بيع</option>
                      </select>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    <span className="font-mono">{output.id}</span> · الوحدة: {output.unit}
                    {output.productionRecipe?.length && !editTarget ? " · عُبّئت خلطته القياسية" : ""}
                  </p>
                </div>
                {!editTarget && (
                  <button type="button" onClick={() => { setOutput(null); setInputs([]); setPickedSections([]); }}
                    className="text-xs text-slate-500 hover:text-red-500 shrink-0">تغيير</button>
                )}
              </div>
            ) : editTarget ? (
              <p className="text-xs text-red-600 border border-red-200 bg-red-50 rounded-xl px-3 py-2">
                الصنف المُنتَج الأصلي لم يعد موجوداً في التكاليف — لا يمكن تعديل هذه العملية من هنا.
              </p>
            ) : (
              <>
                <input type="text" value={outputSearch} onChange={(e) => setOutputSearch(e.target.value)}
                  placeholder="ابحث عن الصنف الجاهز (مثال: بطاطس جاهزة للتشغيل)..."
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
                <div className="mt-1.5 max-h-52 overflow-y-auto border border-slate-200 rounded-xl bg-white divide-y divide-slate-50">
                  {outputChoices.length === 0 ? (
                    <p className="text-xs text-slate-400 p-3 text-center">
                      {items.length === 0 ? "لا توجد أصناف مسجّلة بعد" : "لا توجد نتائج مطابقة"}
                    </p>
                  ) : outputChoices.map((i) => (
                    <button key={i.id} type="button" onClick={() => pickOutput(i)}
                      className="w-full text-right px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                          kindOf(i) === "produced" ? "bg-violet-50 text-violet-700" : kindOf(i) === "sale" ? "bg-amber-50 text-amber-700" : "bg-teal-50 text-teal-700"
                        }`}>
                          {kindOf(i) === "produced" ? "إنتاج" : kindOf(i) === "sale" ? "بيع" : "خام"}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800 truncate">{i.name}</p>
                          <p className="text-[10px] text-slate-400 font-mono">{i.id}</p>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">{i.unit}</span>
                    </button>
                  ))}
                </div>
                {oq && (
                  <>
                    {/* صنف جديد؟ يُنشأ ويُولَّد باركوده هنا — الإنتاج هو لحظة ميلاده */}
                    <div className="mt-2 border border-dashed border-emerald-300 bg-emerald-50 rounded-xl p-3">
                      <p className="text-xs font-semibold text-emerald-800 mb-2 flex items-center gap-1.5">
                        <Barcode size={13} />
                        صنف جديد؟ أنشئه هنا ويُولَّد له باركود داخلي
                      </p>
                      <div className="flex gap-2 items-end">
                        <div className="flex-1 min-w-0">
                          <label className="text-[11px] text-slate-500 block mb-1">المنتج</label>
                          <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm truncate">{oq}</div>
                        </div>
                        <div className="w-28 shrink-0">
                          <label className="text-[11px] text-slate-500 block mb-1">الوحدة</label>
                          <select value={newOutputUnit} onChange={(e) => setNewOutputUnit(e.target.value)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-sm">
                            {units.map((u) => <option key={u} value={u}>{u}</option>)}
                          </select>
                        </div>
                        <Button type="button" size="sm" variant="success" loading={creatingOutput}
                          onClick={createOutput} disabled={!newOutputUnit}>
                          إنشاء
                        </Button>
                      </div>
                      <div className="mt-2">
                        <label className="text-[11px] text-slate-500 block mb-1">هل هذا الصنف منتج بيع أم إنتاج وسيط؟</label>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setNewOutputKind("produced")}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border-2 transition-colors ${
                              newOutputKind === "produced" ? "border-violet-600 bg-violet-50 text-violet-700" : "border-slate-200 bg-white text-slate-600"
                            }`}>
                            إنتاج — يدخل في وصفة صنف آخر
                          </button>
                          <button type="button" onClick={() => setNewOutputKind("sale")}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border-2 transition-colors ${
                              newOutputKind === "sale" ? "border-amber-600 bg-amber-50 text-amber-700" : "border-slate-200 bg-white text-slate-600"
                            }`}>
                            منتج بيع — يُختار للعميل مباشرة
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          {output && (
            <>
              <Input label={`الكمية المُنتَجة (${output.unit})`} type="number" min={0} step="0.01" required
                value={outputQty} onChange={(e) => setOutputQty(e.target.value)} />

              {/* قسم البيع — هنا لا في خطوة لاحقة تُنسى، فمنتج بلا قسم
                  لا يظهر عند الصرف ولا عند اختيار أصناف الحفلة.
                  لا تُخزَّن الأقسام على عملية الإنتاج نفسها بل تُتّحد على
                  الصنف مرة عند الإنشاء، فلا سبيل لمعرفة أيّها يخصّ هذه
                  العملية بعينها — ولذلك تُعرض للقراءة فقط عند التعديل. */}
              {editTarget ? (
                <div>
                  <label className="text-sm font-semibold text-slate-700 block mb-1.5">أقسام بيع هذا الصنف حالياً</label>
                  <div className="flex flex-wrap gap-1.5">
                    {sections.filter((s) => output.salesSections?.includes(s.id)).length === 0 ? (
                      <p className="text-xs text-slate-400">لا أقسام مضمومة</p>
                    ) : sections.filter((s) => output.salesSections?.includes(s.id)).map((sec) => (
                      <span key={sec.id} className="px-3 py-1.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                        {sec.name}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1.5">
                    تابعة للصنف نفسه لا لهذه العملية — تُضاف بتسجيل إنتاج جديد له
                  </p>
                </div>
              ) : (
                <div>
                  <label className="text-sm font-semibold text-slate-700 block mb-1.5">
                    في أي قسم يُباع هذا المنتج؟
                  </label>
                  <div className="flex gap-1.5 mb-2 flex-wrap">
                    {SALES_CHANNELS.map((c) => {
                      const n = sections.filter(
                        (s) => s.channel === c.key && pickedSections.includes(s.id)
                      ).length;
                      return (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => setSectionChannel(c.key)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            sectionChannel === c.key
                              ? "bg-[#1C2D50] text-white"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          {c.label}
                          {n > 0 && (
                            <span className={`ms-1.5 tabular-nums-auto ${sectionChannel === c.key ? "text-white/70" : "text-[#1C2D50]"}`}>
                              {n}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {(() => {
                    const chanSections = sections.filter((s) => s.channel === sectionChannel);
                    if (chanSections.length === 0) {
                      return (
                        <p className="text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl px-3 py-2.5">
                          لا أقسام في هذه القناة — أنشئها من صفحة منتجات البيع
                        </p>
                      );
                    }
                    return (
                      <div className="flex flex-wrap gap-1.5">
                        {chanSections.map((sec) => {
                          const on = pickedSections.includes(sec.id);
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() => setPickedSections((prev) =>
                                on ? prev.filter((x) => x !== sec.id) : [...prev, sec.id]
                              )}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                                on
                                  ? "bg-[#EEF1F7] text-[#1C2D50] border border-[#1C2D50]"
                                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                              }`}
                            >
                              {on && "✓ "}{sec.name}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}

                  <p className="text-[11px] text-slate-400 mt-1.5">
                    {pickedSections.length === 0
                      ? "إلزامي — بدونه لن يظهر المنتج عند الصرف"
                      : `مضموم إلى ${pickedSections.length} قسم · يجوز في أكثر من قناة`}
                  </p>
                </div>
              )}

              {/* المدخلات */}
              <div>
                <label className="text-sm font-semibold text-slate-700 block mb-1.5">المواد الخام المستهلكة</label>
                {inputs.length === 0 ? (
                  <p className="text-xs text-slate-400 mb-2">لم تُضَف مواد بعد</p>
                ) : (
                  <div className="space-y-1.5 mb-2">
                    {inputs.map((l, idx) => {
                      const bal = availableFor(l.barcode);
                      const n = parseFloat(l.qty) || 0;
                      const short = n > bal;
                      const unitPrice = avgCostFor(l.barcode);
                      return (
                        <div key={l.barcode}
                          className={`flex items-center gap-2 flex-wrap border rounded-xl px-3 py-2 ${short ? "border-red-200 bg-red-50" : "border-slate-200"}`}>
                          <span className="flex-1 min-w-0 text-sm text-slate-800 truncate">{l.itemName}</span>
                          <LatinInput type="number" min={0} step="0.001" value={l.qty}
                            onChange={(e) => setInputs((prev) => prev.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x))}
                            placeholder=""
                            className="w-20 border border-slate-200 rounded-lg px-2 py-1 text-sm text-center tabular-nums-auto" />
                          <span className="text-xs text-slate-500 shrink-0 w-10">{l.unit}</span>
                          <span className="text-[10px] font-semibold text-[#1C2D50] shrink-0 tabular-nums-auto whitespace-nowrap" title={`${money(unitPrice)} ريال لكل ${l.unit}`}>
                            {money(r2(unitPrice * n))} ريال
                          </span>
                          <span className={`text-[10px] shrink-0 tabular-nums-auto ${short ? "text-red-600 font-semibold" : "text-slate-400"}`}>
                            {short ? `المتوفر ${bal}` : `متوفر ${bal}`}
                          </span>
                          <button type="button" onClick={() => setInputs((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-500 shrink-0"><X size={14} /></button>
                        </div>
                      );
                    })}
                  </div>
                )}
                <input type="text" value={inputSearch} onChange={(e) => setInputSearch(e.target.value)}
                  placeholder="أضف مادة خام..."
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
                <div className="mt-1.5 max-h-44 overflow-y-auto border border-slate-200 rounded-xl bg-white divide-y divide-slate-50">
                  {inputChoices.length === 0 ? (
                    <p className="text-xs text-slate-400 p-2.5 text-center">
                      {available.length === 0 ? "لا توجد أصناف أخرى متاحة" : "لا توجد نتائج مطابقة"}
                    </p>
                  ) : inputChoices.map((i) => {
                    const bal = availableFor(i.id);
                    const unitPrice = avgCostFor(i.id);
                    return (
                      <button key={i.id} type="button" onClick={() => addInput(i)}
                        className="w-full text-right px-3 py-2 text-sm hover:bg-slate-50 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                            kindOf(i) === "produced" ? "bg-violet-50 text-violet-700" : kindOf(i) === "sale" ? "bg-amber-50 text-amber-700" : "bg-teal-50 text-teal-700"
                          }`}>
                            {kindOf(i) === "produced" ? "إنتاج" : kindOf(i) === "sale" ? "بيع" : "خام"}
                          </span>
                          <span className="truncate">{i.name}</span>
                        </span>
                        <span className="text-[10px] shrink-0 tabular-nums-auto text-left leading-tight">
                          <span className="block font-semibold text-[#1C2D50]">{money(unitPrice)} ريال / {i.unit}</span>
                          <span className={bal <= 0 ? "text-red-600 font-semibold" : "text-slate-400"}>
                            متوفر {bal.toLocaleString("en-US")} {i.unit}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {iq && (
                  <div className="mt-2 border border-dashed border-emerald-300 bg-emerald-50 rounded-xl p-3">
                    <p className="text-xs font-semibold text-emerald-800 mb-2 flex items-center gap-1.5">
                      <Barcode size={13} />
                      مادة خام جديدة؟ أنشئها هنا ويُولَّد لها باركود داخلي
                    </p>
                    <div className="flex gap-2 items-end">
                      <div className="flex-1 min-w-0">
                        <label className="text-[11px] text-slate-500 block mb-1">المادة الخام</label>
                        <div className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm truncate">{iq}</div>
                      </div>
                      <div className="w-28 shrink-0">
                        <label className="text-[11px] text-slate-500 block mb-1">الوحدة</label>
                        <select value={newInputUnit} onChange={(e) => setNewInputUnit(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-sm">
                          <option value="" disabled>اختر</option>
                          {units.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </div>
                      <Button type="button" size="sm" variant="success" loading={creatingInput}
                        onClick={createInput} disabled={!newInputUnit}>
                        إنشاء
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {shortages.length > 0 && (
                <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <p>الكمية غير كافية من: {shortages.map((s) => s.itemName).join("، ")}</p>
                </div>
              )}

              {parsedInputs.length > 0 && (
                <div className="bg-[#EEF1F7] border border-[#D4DCE8] rounded-xl px-3 py-2.5">
                  <div className="flex justify-between text-sm">
                    <span className="font-semibold text-[#1C2D50]">تكلفة الإنتاج</span>
                    <span className="font-bold text-[#1C2D50] tabular-nums-auto">
                      {money(estimatedCost)} ريال
                      {outQty > 0 && <span className="text-xs font-normal"> · {money(unitCost)} لكل {output.unit}</span>}
                    </span>
                  </div>
                  {estimatedCost === 0 && (
                    <p className="text-[11px] text-slate-500 mt-1">
                      صفر — لم يُسجَّل وارد (شراء) لهذه المواد بعد، فلا متوسط سعر تُحسب منه التكلفة.
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Input label="تاريخ الإنتاج (من)" type="date" required value={prodDate} onChange={(e) => setProdDate(e.target.value)} />
                <Input label="تاريخ الانتهاء (إلى)" type="date" value={expiryDate} min={prodDate || undefined}
                  onChange={(e) => setExpiryDate(e.target.value)} />
              </div>
              <p className="text-[11px] text-slate-500 -mt-2">التاريخان يُطبعان على ملصق باركود هذه الدفعة.</p>
              <Input label="ملاحظة (اختياري)" value={notes} onChange={(e) => setNotes(e.target.value)} />

              <div className="flex gap-2 justify-between items-center pt-1">
                {editTarget || !canRecipe ? <span /> : (
                  <button type="button" onClick={handleSaveRecipe}
                    disabled={saving || parsedInputs.length === 0 || outQty <= 0}
                    className="flex items-center gap-1.5 text-xs font-medium text-[#1C2D50] hover:text-[#111D35] disabled:opacity-40">
                    <Save size={13} /> حفظ كخلطة قياسية لهذا الصنف
                  </button>
                )}
                <div className="flex gap-3">
                  <Button variant="secondary" type="button" onClick={closeModal}>إلغاء</Button>
                  <Button type="submit" loading={saving} disabled={shortages.length > 0}>
                    {editTarget ? "حفظ التعديل" : "تسجيل الإنتاج"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </form>
      </Modal>
    </>
  );
}
