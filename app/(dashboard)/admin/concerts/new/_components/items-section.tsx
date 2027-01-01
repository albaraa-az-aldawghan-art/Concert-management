"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { Card } from "@/components/ui/card";
import { thumbUrl } from "@/lib/cloudinary";
import { Package, Search } from "lucide-react";
import { Checkbox } from "./form-helpers";
import type { NewConcertForm } from "./use-new-concert-form";

/** مواد الحفلة: النوع ثم البحث ثم قائمة الاختيار بالكميات */
export function ItemsSection({ f }: { f: NewConcertForm }) {
  const { activeItemType, setActiveItemType, itemCheck, itemSearch, setItemSearch, toggleItem, setItemQty, buildSelectedItems, checkedItemCount, internalItems, externalItems, activeTypeItems } = f;
  return (
    <>
        {/* ── Items: dropdown → checklist ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-1 flex items-center gap-2">
            <Package size={16} className="text-indigo-600" />
            المواد
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
            {checkedItemCount > 0 && (
              <span className="text-xs font-semibold bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">
                {checkedItemCount} مختار
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-400 mb-4">اختر النوع ثم حدد المواد المطلوبة مع الكمية</p>

          {/* Type dropdown */}
          <select
            value={activeItemType}
            onChange={(e) => { setActiveItemType(e.target.value as "" | "internal" | "external"); setItemSearch(""); }}
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white mb-4"
          >
            <option value="">— اختر نوع المواد —</option>
            <option value="internal">داخلي ({internalItems.length} مادة)</option>
            <option value="external">خارجي ({externalItems.length} مادة)</option>
          </select>

          {/* Search */}
          {activeItemType && (
            <div className="relative mb-4">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="ابحث باسم المادة..."
                className="w-full border border-slate-200 rounded-xl pr-9 pl-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white"
              />
            </div>
          )}

          {/* Checklist for selected type */}
          {activeItemType && (
            <div className="border border-indigo-100 rounded-xl overflow-hidden mb-4">
              <div className="bg-indigo-50 px-4 py-2.5 border-b border-indigo-100 flex items-center gap-2">
                <Package size={13} className="text-indigo-600" />
                <p className="text-sm font-semibold text-indigo-700">
                  {activeItemType === "internal" ? "مواد داخلية" : "مواد خارجية"}
                </p>
              </div>
              {activeTypeItems.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-slate-400">
                  {itemSearch.trim() ? "لا توجد نتائج مطابقة للبحث" : "لا توجد مواد في هذا النوع"}
                </div>
              ) : (
                <div className="divide-y divide-slate-50">
                  {activeTypeItems.map((item) => {
                    const state = itemCheck[item.id];
                    const isChecked = state?.checked ?? false;
                    const qty = parseInt(state?.quantity ?? "1") || 1;
                    const hasPrice = item.type === "external" && item.pricePerUnit != null;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-start gap-3 px-4 py-3 transition-colors ${isChecked ? "bg-indigo-50" : "hover:bg-slate-50"}`}
                      >
                        <div className="pt-0.5">
                          <Checkbox checked={isChecked} onToggle={() => toggleItem(item.id)} />
                        </div>
                        <div className="flex-1 min-w-0 flex items-center gap-2.5" onClick={() => toggleItem(item.id)}>
                          {item.imageUrl && (
                            <img
                              src={thumbUrl(item.imageUrl, 120)}
                              alt={item.name}
                              loading="lazy"
                              className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0 cursor-pointer"
                            />
                          )}
                          <div className="min-w-0">
                            <div className={`text-sm cursor-pointer select-none ${isChecked ? "font-semibold text-slate-800" : "text-slate-600"}`}>
                              {item.name}
                              <span className="text-xs text-slate-400 mr-1.5">
                                (متوفر: {item.availableCount})
                              </span>
                            </div>
                            {isChecked && hasPrice && (
                              <p className="text-xs text-amber-600 mt-1">
                                {item.pricePerUnit!.toLocaleString("en-US")} ريال × {qty} =
                                <span className="font-bold mr-1">{(item.pricePerUnit! * qty).toLocaleString("en-US")} ريال</span>
                              </p>
                            )}
                          </div>
                        </div>
                        {isChecked && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <label className="text-xs text-slate-400 whitespace-nowrap">الكمية:</label>
                            <LatinInput
                              type="number"
                              min={1}
                              max={item.availableCount}
                              value={state?.quantity ?? "1"}
                              onChange={(e) => setItemQty(item.id, e.target.value)}
                              className="w-16 border border-indigo-200 rounded-lg px-2 py-1 text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white"
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Summary of all checked items */}
          {checkedItemCount > 0 && (
            <div className="pt-3 border-t border-slate-100">
              <p className="text-xs text-slate-500 font-medium mb-2">جميع المواد المختارة:</p>
              <div className="flex flex-wrap gap-2">
                {buildSelectedItems().map((item) => (
                  <span key={item.itemId} className="text-xs bg-indigo-100 text-indigo-700 px-2.5 py-1 rounded-full font-medium">
                    {item.itemName} × {item.count}
                    {item.totalCost != null && (
                      <span className="text-amber-600 font-bold mr-1">({item.totalCost.toLocaleString("en-US")} ريال)</span>
                    )}
                    <span className="opacity-60 mr-1">({item.type === "internal" ? "داخلي" : "خارجي"})</span>
                  </span>
                ))}
              </div>
              {(() => {
                const extCost = buildSelectedItems()
                  .filter((i) => i.type === "external" && i.totalCost != null)
                  .reduce((sum, i) => sum + (i.totalCost ?? 0), 0);
                if (extCost === 0) return null;
                return (
                  <div className="flex justify-between px-3 py-2.5 bg-amber-50 border border-amber-100 rounded-xl mt-3">
                    <span className="text-sm font-semibold text-amber-700">إجمالي تكلفة المواد الخارجية</span>
                    <span className="font-bold text-amber-700">{extCost.toLocaleString("en-US")} ريال</span>
                  </div>
                );
              })()}
            </div>
          )}
        </Card>
    </>
  );
}
