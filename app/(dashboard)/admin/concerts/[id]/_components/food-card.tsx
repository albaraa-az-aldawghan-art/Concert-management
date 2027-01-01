"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { addConcertLog } from "@/lib/firestore/concerts";
import { addConcertFood, updateConcertFood, deleteConcertFood } from "@/lib/firestore/food";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmModal, Modal } from "@/components/ui/modal";
import { Concert, SalesSection, ConcertPackage, ConcertFood, CostOutgoing, CostItem } from "@/types";
import { committedByBarcode, dispensedMap, itemBalance, averageCost } from "@/lib/recipes";
import { sortConcertFoodByCurrentOrder } from "@/lib/concert-food-order";
import { SalesFoodPicker, foodPickKey } from "@/components/ui/sales-food-picker";
import { normalizeStatus } from "@/lib/concert-status";
import { AlertTriangle, Pencil, Trash2, UtensilsCrossed, Plus, Check, X } from "lucide-react";
import Link from "next/link";
import type { ConcertFx } from "./permissions";

/** أصناف أكل الحفلة: تنبيه الصرف المنسي، تعديل الكمية والحذف، ونافذة الإضافة باحتياج خاماتها */
export function FoodCard({ concert, fx, concertFood, sections, packages, costItems, setCostItems, costUnits, costOutgoing, allConcerts, allFood, allOutgoing, reload }: {
  concert: Concert;
  fx: ConcertFx;
  concertFood: ConcertFood[];
  sections: SalesSection[];
  packages: ConcertPackage[];
  costItems: CostItem[];
  setCostItems: React.Dispatch<React.SetStateAction<CostItem[]>>;
  costUnits: string[];
  costOutgoing: CostOutgoing[];
  allConcerts: Concert[];
  allFood: ConcertFood[];
  allOutgoing: CostOutgoing[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  /* بيانات كل سطر مختار في نافذة الإضافة */
  const [addFoodMeta, setAddFoodMeta] = useState<Record<string, { sectionId: string; sectionName: string; item: CostItem }>>({});
  const [showFoodForm, setShowFoodForm] = useState(false);
  const [deleteFoodTarget, setDeleteFoodTarget] = useState<ConcertFood | null>(null);
  const [editFoodQtyTarget, setEditFoodQtyTarget] = useState<ConcertFood | null>(null);
  const [editFoodQtyValue, setEditFoodQtyValue] = useState("");
  const [addFoodCheck, setAddFoodCheck] = useState<Record<string, { checked: boolean; quantity: string }>>({});
  const [saving, setSaving] = useState(false);
  async function handleAddFoodBatch() {
    if (!appUser) return;
    const entries = Object.entries(addFoodCheck).filter(([, s]) => s.checked);
    if (entries.length === 0) return;
    setSaving(true);
    try {
      // كل سطر يحمل باركود صنفه، فتُقرأ تكلفته ورصيده مباشرةً بعد الحفظ
      await Promise.all(entries.map(([k, s]) => {
        const meta = addFoodMeta[k];
        if (!meta) return Promise.resolve();
        return addConcertFood({
          concertId: concert.id,
          categoryId: meta.sectionId,
          categoryName: meta.sectionName,
          selectedOption: meta.item.name,
          costItemBarcode: meta.item.id,
          quantity: s.quantity ? parseInt(s.quantity) : null,
          notes: null,
          createdBy: appUser.uid,
        });
      }));
      await Promise.all(entries.map(([k, s]) => {
        const meta = addFoodMeta[k];
        if (!meta) return Promise.resolve();
        return addConcertLog({
          concertId: concert.id,
          description: `تمت إضافة صنف: ${meta.sectionName} — ${meta.item.name}`,
          createdBy: appUser.uid,
          field: "foodAdded",
          newValue: `${meta.sectionName}:::${meta.item.name}:::${s.quantity || "0"}`,
        });
      }));
      showToast("تم إضافة الأصناف");
      setShowFoodForm(false);
      setAddFoodCheck({});
      setAddFoodMeta({});
      reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  /* ── منتقي الأصناف: اختيار وكمية وبكج ── */
  function toggleAddFood(sectionId: string, sectionName: string, item: CostItem) {
    const k = foodPickKey(sectionId, item.id);
    setAddFoodCheck((prev) => ({
      ...prev,
      /* الاختيار يعني «واحد على الأقل»: تركُها فارغة كان يُظهر صفراً
         فيُحفظ الصنف بكمية لا تعني شيئاً */
      [k]: { checked: !prev[k]?.checked, quantity: prev[k]?.quantity || "1" },
    }));
    setAddFoodMeta((prev) => ({ ...prev, [k]: { sectionId, sectionName, item } }));
  }

  function setAddFoodQty(sectionId: string, barcode: string, qty: string) {
    const k = foodPickKey(sectionId, barcode);
    setAddFoodCheck((prev) => ({ ...prev, [k]: { checked: prev[k]?.checked ?? true, quantity: qty } }));
  }

  /** البكج يملأ الاختيار بأصنافه، ومواده تُضاف للحفلة مباشرةً */
  async function applyPackageHere(p: ConcertPackage) {
    const nextCheck = { ...addFoodCheck };
    const nextMeta = { ...addFoodMeta };
    let added = 0;
    for (const line of p.items) {
      const item = costItems.find((c) => c.id === line.barcode);
      if (!item) continue;
      const sectionId = line.sectionId ?? sections[0]?.id;
      if (!sectionId) continue;
      const sectionName = line.sectionName ?? sections.find((x) => x.id === sectionId)?.name ?? "";
      const k = foodPickKey(sectionId, line.barcode);
      nextCheck[k] = { checked: true, quantity: String(line.quantity) };
      nextMeta[k] = { sectionId, sectionName, item };
      added++;
    }
    setAddFoodCheck(nextCheck);
    setAddFoodMeta(nextMeta);
    showToast(`عُبّئ بكج «${p.name}»: ${added} صنف — راجعه ثم احفظ`);
  }

  async function handleSaveFoodQty() {
    if (!editFoodQtyTarget || !appUser) return;
    const newQty = parseInt(editFoodQtyValue);
    if (isNaN(newQty) || newQty < 0) { showToast("كمية غير صحيحة", "error"); return; }
    const oldQty = editFoodQtyTarget.quantity ?? 0;
    if (newQty === oldQty) { setEditFoodQtyTarget(null); return; }
    setSaving(true);
    try {
      await updateConcertFood(editFoodQtyTarget.id, { quantity: newQty });
      await addConcertLog({
        concertId: concert.id,
        description: `تم تعديل كمية ${editFoodQtyTarget.categoryName} — ${editFoodQtyTarget.selectedOption} من ${oldQty} إلى ${newQty}`,
        createdBy: appUser.uid,
        field: "foodQty",
        oldValue: `${editFoodQtyTarget.categoryName}:::${editFoodQtyTarget.selectedOption}:::${oldQty}`,
        newValue: `${editFoodQtyTarget.categoryName}:::${editFoodQtyTarget.selectedOption}:::${newQty}`,
      });
      showToast("تم تعديل الكمية");
      setEditFoodQtyTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteFood() {
    if (!deleteFoodTarget || !appUser) return;
    setSaving(true);
    try {
      await deleteConcertFood(deleteFoodTarget.id);
      await addConcertLog({
        concertId: concert.id,
        description: `تم حذف صنف: ${deleteFoodTarget.categoryName} — ${deleteFoodTarget.selectedOption}`,
        createdBy: appUser.uid,
        field: "foodDeleted",
        oldValue: `${deleteFoodTarget.categoryName}:::${deleteFoodTarget.selectedOption}:::${deleteFoodTarget.quantity ?? 0}`,
      });
      showToast("تم حذف قسم المأكولات من الحفلة");
      setDeleteFoodTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }
  /* أصناف الأكل بترتيب القسم كما هو معرَّف في الإعدادات، ثم اسم الصنف داخل القسم */
  const sortedConcertFood = sortConcertFoodByCurrentOrder(concertFood, sections);

  /* المرتبط بحفلات قادمة أخرى — حفلة هذه الصفحة مستثناة كي لا تنافس نفسها */
  const upcomingOtherIds = new Set(
    allConcerts
      .filter((c) => {
        if (c.id === concert.id) return false;
        const st = normalizeStatus(c.status);
        if (st === "cancelled" || st === "completed") return false;
        // الحدّ يُحسب عند كل عرض كما كان في الصفحة قبل تقسيمها — لحظة العرض هي المقصودة
        // eslint-disable-next-line react-hooks/purity
        return (c.date?.seconds ?? 0) * 1000 >= Date.now() - 86400000;
      })
      .map((c) => c.id)
  );
  const committed = committedByBarcode(
    allFood
      .filter((f) => upcomingOtherIds.has(f.concertId))
      .map((f) => ({ concertId: f.concertId, costItemBarcode: f.costItemBarcode, quantity: f.quantity })),
    dispensedMap(allOutgoing)
  );

  /* تنبيه الصرف المنسي: أصناف أكل لها وصفات ولم يُسجَّل لها أي صرف.
     إنشاء الحفلة لا يخصم شيئاً، فبلا صرف تظهر الحفلة بلا تكلفة خامات
     ويظهر المخزون أوفر مما هو — وكلاهما خطأ صامت. */
  const foodNeedsDispense = concertFood.some((f) => !!f.costItemBarcode);
  const concertStatusNow = normalizeStatus(concert.status);
  const missingDispense =
    foodNeedsDispense &&
    costOutgoing.length === 0 &&
    (concertStatusNow === "confirmed" || concertStatusNow === "completed");

  const addFoodRequirements = Object.entries(addFoodCheck)
    .filter(([, st]) => st.checked)
    .map(([k, st]) => {
      const meta = addFoodMeta[k];
      const required = parseInt(st.quantity) || 0;
      if (!meta || required <= 0) return null;
      const item = costItems.find((c) => c.id === meta.item.id) ?? meta.item;
      const available = itemBalance(item) - (committed.get(item.id) ?? 0);
      return {
        barcode: item.id,
        itemName: item.name,
        unit: item.unit,
        required,
        available: Math.round(available * 1000) / 1000,
        short: required > available,
        estimatedCost: Math.round(required * averageCost(item) * 100) / 100,
      };
    })
    .filter(Boolean) as {
      barcode: string; itemName: string; unit: string; required: number;
      available: number; short: boolean; estimatedCost: number;
    }[];
  const addFoodEstimatedCost =
    Math.round(addFoodRequirements.reduce((s, r) => s + r.estimatedCost, 0) * 100) / 100;
  return (
    <>
      {/* Food Items */}
      <Card>
        {/* الصرف المنسي: أخطر خطأ صامت في النظام — الحفلة تبدو بلا تكلفة
            خامات والمخزون يبدو أوفر مما هو، بلا أي رسالة خطأ */}
        {missingDispense && (
          <div className="flex items-start gap-2.5 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-3 mb-4">
            <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-amber-900">لم يُسجَّل صرف خامات لهذه الحفلة</p>
              <p className="text-xs text-amber-700 leading-relaxed mt-0.5">
                اختيار الأصناف لا يخصم من المخزون. ما لم يُسجَّل المنصرف تظهر الحفلة بتكلفة خامات صفر
                في الربحية، ويظهر رصيد المستودع أوفر مما هو فعلاً.
              </p>
              <Link href="/admin/costs/outgoing"
                className="inline-block text-xs font-bold text-amber-900 hover:underline mt-1.5">
                تسجيل المنصرف الآن ←
              </Link>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-slate-800 flex items-center gap-2">
            <UtensilsCrossed size={16} className="text-orange-500" />
            أصناف الأكل ({concertFood.length})
          </h3>
          {sections.length > 0 && fx.foodAdd && (
            <Button size="sm" onClick={() => { setAddFoodCheck({}); setShowFoodForm(true); }}>
              <Plus size={14} /> إضافة
            </Button>
          )}
        </div>
        {concertFood.length === 0 ? (
          <p className="text-sm text-slate-400">لم تتم إضافة أي أصناف أكل لهذه الحفلة</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full text-sm">
              <thead>
                <tr className="text-right text-xs text-slate-500 border-b border-slate-100">
                  <th className="py-2 px-2 font-semibold">القسم</th>
                  <th className="py-2 px-2 font-semibold">الصنف</th>
                  <th className="py-2 px-2 font-semibold">الكمية</th>
                  <th className="py-2 px-2 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {sortedConcertFood.map((f) => (
                  <tr key={f.id} className="border-b border-slate-50 last:border-0 hover:bg-orange-50/60 transition-colors">
                    <td className="py-2.5 px-2 text-xs text-slate-500 whitespace-nowrap">{f.categoryName}</td>
                    <td className="py-2.5 px-2">
                      <p className="text-sm font-bold text-slate-800">{f.selectedOption}</p>
                      {f.notes && <p className="text-xs text-slate-400 mt-0.5">— {f.notes}</p>}
                    </td>
                    <td className="py-2.5 px-2">
                      {editFoodQtyTarget?.id === f.id ? (
                        <div className="flex items-center gap-1">
                          <LatinInput
                            type="number" min={0} value={editFoodQtyValue}
                            onChange={(e) => setEditFoodQtyValue(e.target.value)}
                            onKeyDown={(e) => { if (e.key === "Enter") handleSaveFoodQty(); if (e.key === "Escape") setEditFoodQtyTarget(null); }}
                            className="w-16 text-sm border border-orange-300 rounded-lg px-2 py-1 text-center bg-white tabular-nums-auto"
                            autoFocus
                          />
                          <button onClick={handleSaveFoodQty} disabled={saving} title="حفظ"
                            className="w-7 h-7 shrink-0 rounded-lg bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40 transition-colors">
                            <Check size={14} strokeWidth={3} />
                          </button>
                          <button onClick={() => setEditFoodQtyTarget(null)} title="إلغاء"
                            className="w-7 h-7 shrink-0 rounded-lg border border-slate-200 text-slate-500 flex items-center justify-center hover:bg-slate-100 hover:text-slate-700 transition-colors">
                            <X size={14} strokeWidth={3} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#1C2D50] tabular-nums-auto">{f.quantity ?? 0}</span>
                          {fx.foodEditQty && <button
                            onClick={() => { setEditFoodQtyTarget(f); setEditFoodQtyValue((f.quantity ?? 0) === 0 ? "" : String(f.quantity)); }}
                            className="text-orange-400 hover:text-orange-600 transition-colors p-1 -m-1"
                            title="تعديل الكمية"
                          >
                            <Pencil size={13} />
                          </button>}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2">
                      {fx.foodDelete && <button onClick={() => setDeleteFoodTarget(f)} className="text-slate-300 hover:text-red-500 transition-colors p-1 -m-1">
                        <Trash2 size={14} />
                      </button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add Food Modal — dropdown → checklist */}
      <Modal open={showFoodForm} onClose={() => setShowFoodForm(false)} title="إضافة أصناف أكل للحفلة">
        <div className="space-y-4">
          <SalesFoodPicker
            sections={sections}
            items={costItems}
            picks={addFoodCheck}
            onToggle={toggleAddFood}
            onQuantity={setAddFoodQty}
            packages={packages}
            onApplyPackage={applyPackageHere}
            committed={committed}
            units={costUnits}
            createdBy={appUser?.uid}
            onItemCreated={(item) => setCostItems((prev) => [...prev, item])}
          />

          {/* Summary */}
          {Object.values(addFoodCheck).some((s) => s.checked) && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Object.entries(addFoodCheck).filter(([, s]) => s.checked).map(([k, s]) => {
                const meta = addFoodMeta[k];
                if (!meta) return null;
                return <span key={k} className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full">{meta.item.name}{s.quantity ? ` × ${s.quantity}` : ""}</span>;
              })}
            </div>
          )}

          {/* احتياج الخامات حسب وصفات ما اختير الآن */}
          {addFoodRequirements.length > 0 && (
            <div className="border-t border-slate-100 pt-3">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-bold text-slate-600">الخامات المطلوبة حسب الوصفات</p>
                <span className="text-xs font-bold text-[#1C2D50] tabular-nums-auto">
                  تكلفة تقديرية: {addFoodEstimatedCost.toLocaleString("en-US")} ريال
                </span>
              </div>
              <div className="space-y-1">
                {addFoodRequirements.map((r) => (
                  <div key={r.barcode}
                    className={`flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg ${
                      r.short ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-700"
                    }`}>
                    <span className="truncate flex-1">{r.itemName}</span>
                    <span className="tabular-nums-auto shrink-0">{r.required.toLocaleString("en-US")} {r.unit}</span>
                    <span className="tabular-nums-auto shrink-0 text-[10px] opacity-75">
                      {r.short ? `المتوفر ${r.available.toLocaleString("en-US")} فقط` : `متوفر ${r.available.toLocaleString("en-US")}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowFoodForm(false)}>إلغاء</Button>
            <Button onClick={handleAddFoodBatch} loading={saving} disabled={!Object.values(addFoodCheck).some((s) => s.checked)}>إضافة</Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteFoodTarget}
        onClose={() => setDeleteFoodTarget(null)}
        onConfirm={handleDeleteFood}
        title="حذف قسم المأكولات"
        message={`هل أنت متأكد من حذف "${deleteFoodTarget?.categoryName} — ${deleteFoodTarget?.selectedOption}" من الحفلة؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </>
  );
}
