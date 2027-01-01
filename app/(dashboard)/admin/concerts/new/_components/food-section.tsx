"use client";

import { Card } from "@/components/ui/card";
import { SalesFoodPicker } from "@/components/ui/sales-food-picker";
import { UtensilsCrossed } from "lucide-react";
import type { NewConcertForm } from "./use-new-concert-form";

/** أصناف الأكل من منتجات البيع، والخامات المطلوبة حسب الوصفات وتكلفتها */
export function FoodSection({ f }: { f: NewConcertForm }) {
  const { appUser, sections, packages, foodCheck, costItems, setCostItems, costUnits, toggleFoodItem, setFoodQty, applyPackage, buildSelectedFood, checkedFoodCount, committed, foodRequirements, foodEstimatedCost } = f;
  return (
    <>
        {/* ── أصناف الأكل من منتجات البيع ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-1 flex items-center gap-2">
            <UtensilsCrossed size={16} className="text-orange-500" />
            أصناف الأكل
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </h3>
          <p className="text-xs text-slate-500 mb-3">
            الأصناف مصدرها التكاليف — يظهر المتاح منها وتكلفتها التقديرية
          </p>

          <SalesFoodPicker
            sections={sections}
            items={costItems}
            picks={foodCheck}
            onToggle={toggleFoodItem}
            onQuantity={setFoodQty}
            packages={packages}
            onApplyPackage={applyPackage}
            committed={committed}
            units={costUnits}
            createdBy={appUser?.uid}
            onItemCreated={(item) => setCostItems((prev) => [...prev, item])}
          />

          <div className="mt-4">
            {/* All checked food summary */}
            {checkedFoodCount > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs text-slate-500 font-medium mb-2">جميع الأصناف المختارة:</p>
                <div className="flex flex-wrap gap-2">
                  {buildSelectedFood().map((f, i) => (
                    <span key={i} className="text-xs bg-orange-100 text-orange-700 px-2.5 py-1 rounded-full font-medium">
                      {f.selectedOption !== f.categoryName ? `${f.categoryName} — ${f.selectedOption}` : f.categoryName}
                      {f.quantity && ` × ${f.quantity}`}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* احتياج الخامات حسب الوصفات — يُجمَّع عبر كل الأصناف قبل التقريب */}
            {foodRequirements.length > 0 && (
              <div className="pt-3 mt-3 border-t border-slate-100">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-slate-600">الخامات المطلوبة حسب الوصفات</p>
                  <span className="text-xs font-bold text-[#1C2D50] tabular-nums-auto">
                    تكلفة تقديرية: {foodEstimatedCost.toLocaleString("en-US")} ريال
                  </span>
                </div>
                <div className="space-y-1">
                  {foodRequirements.map((r) => (
                    <div key={r.barcode}
                      className={`flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg ${
                        r.short ? "bg-red-50 text-red-700" : "bg-slate-50 text-slate-700"
                      }`}>
                      <span className="truncate flex-1">{r.itemName}</span>
                      <span className="tabular-nums-auto shrink-0">
                        {r.required.toLocaleString("en-US")} {r.unit}
                      </span>
                      <span className="tabular-nums-auto shrink-0 text-[10px] opacity-75">
                        {r.short ? `المتوفر ${r.available.toLocaleString("en-US")} فقط` : `متوفر ${r.available.toLocaleString("en-US")}`}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400 mt-1.5">
                  التكلفة تقديرية بمتوسط سعر الشراء — التكلفة الفعلية تُسجَّل عند صرف الخامات من الوارد
                </p>
              </div>
            )}
          </div>
        </Card>
    </>
  );
}
