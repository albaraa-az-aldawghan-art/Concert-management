"use client";

import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcertItem, updateConcertItemCount, deleteConcertItem, addConcertItem, addConcertLog, updateConcertItemCosts } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { ConfirmModal, Modal } from "@/components/ui/modal";
import { Concert, ConcertItem, WarehouseItem } from "@/types";
import { thumbUrl } from "@/lib/cloudinary";
import { Package, Pencil, Trash2, Plus, Check, X, Search } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** مواد الحفلة الداخلية والخارجية: تعديل الكمية والحذف ونافذة الإضافة */
export function ItemsCard({ concert, fx, items, warehouseItems, reload }: {
  concert: Concert;
  fx: ConcertFx;
  items: ConcertItem[];
  warehouseItems: WarehouseItem[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [deleteItemTarget, setDeleteItemTarget] = useState<ConcertItem | null>(null);
  const [editItemQtyTarget, setEditItemQtyTarget] = useState<ConcertItem | null>(null);
  const [editItemQtyValue, setEditItemQtyValue] = useState("");
  const [showItemForm, setShowItemForm] = useState(false);
  const [addItemType, setAddItemType] = useState<"" | "internal" | "external">("");
  const [addItemCheck, setAddItemCheck] = useState<Record<string, { checked: boolean; quantity: string }>>({});
  const [addItemSearch, setAddItemSearch] = useState("");
  const [saving, setSaving] = useState(false);
  async function handleSaveItemQty() {
    if (!editItemQtyTarget || !appUser || !concert) return;
    const newCount = parseInt(editItemQtyValue);
    if (isNaN(newCount) || newCount < 1) { showToast("كمية غير صحيحة", "error"); return; }
    const oldCount = editItemQtyTarget.count;
    if (newCount === oldCount) { setEditItemQtyTarget(null); return; }
    setSaving(true);
    try {
      const newTotalCost = editItemQtyTarget.unitCost != null ? newCount * editItemQtyTarget.unitCost : editItemQtyTarget.totalCost;
      // يعدّل الحجز في الموارد بالفرق داخل معاملة قبل حفظ الكمية الجديدة
      await updateConcertItemCount(editItemQtyTarget.id, newCount);
      await updateConcertItem(editItemQtyTarget.id, { totalCost: newTotalCost });
      await updateConcertItemCosts(concert.id);
      await addConcertLog({
        concertId: concert.id,
        description: `تم تعديل كمية ${editItemQtyTarget.itemName} من ${oldCount} إلى ${newCount}${editItemQtyTarget.type === "external" && newTotalCost != null ? ` (التكلفة: ${newTotalCost.toLocaleString("en-US")} ريال)` : ""}`,
        createdBy: appUser.uid,
        field: "itemQty",
        oldValue: `${editItemQtyTarget.itemName}:::${oldCount}`,
        newValue: `${editItemQtyTarget.itemName}:::${newCount}`,
      });
      showToast("تم تعديل الكمية");
      setEditItemQtyTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteItem() {
    if (!deleteItemTarget || !appUser || !concert) return;
    setSaving(true);
    try {
      await deleteConcertItem(deleteItemTarget.id);
      await updateConcertItemCosts(concert.id);
      await addConcertLog({ concertId: concert.id, description: `تم حذف مادة: ${deleteItemTarget.itemName} × ${deleteItemTarget.count}`, createdBy: appUser.uid });
      showToast("تم حذف المادة من الحفلة");
      setDeleteItemTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleAddItems() {
    if (!appUser || !concert) return;
    const entries = Object.entries(addItemCheck).filter(([, s]) => s.checked);
    if (entries.length === 0) return;
    setSaving(true);
    try {
      for (const [itemId, s] of entries) {
        const item = warehouseItems.find((i) => i.id === itemId)!;
        const count = parseInt(s.quantity) || 1;
        const unitCost = item.pricePerUnit ?? null;
        const totalCost = unitCost != null ? unitCost * count : null;
        await addConcertItem({ concertId: concert.id, itemId: item.id, itemName: item.name, type: item.type, count, unitCost, totalCost, assignedToEmployeeId: null, assignedToEmployeeName: null });
      }
      await updateConcertItemCosts(concert.id);
      const names = entries.map(([itemId, s]) => { const item = warehouseItems.find((i) => i.id === itemId)!; return `${item.name} × ${parseInt(s.quantity) || 1}`; }).join("، ");
      await addConcertLog({ concertId: concert.id, description: `تمت إضافة مواد: ${names}`, createdBy: appUser.uid });
      showToast("تمت إضافة المواد");
      setShowItemForm(false);
      setAddItemType("");
      setAddItemCheck({});
      reload();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
      reload();
    } finally {
      setSaving(false);
    }
  }
  const internalItems = items.filter((i) => i.type === "internal");
  const externalItems = items.filter((i) => i.type === "external");
  return (
    <>
      {/* Items */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-slate-800 flex items-center gap-2">
            <Package size={16} className="text-indigo-600" />
            المواد ({items.length})
          </h3>
          {fx.matAdd && (
            <Button size="sm" onClick={() => { setAddItemType(""); setAddItemCheck({}); setAddItemSearch(""); setShowItemForm(true); }}>
              <Plus size={14} /> إضافة مادة
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="text-center py-6 text-slate-400 bg-slate-50 rounded-xl">
            <Package size={28} className="mx-auto mb-2 opacity-40" />
            <p className="text-sm">لا توجد مواد</p>
          </div>
        ) : (
          <div className="space-y-4">
            {internalItems.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">داخلية</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {internalItems.map((item) => (
                    <div key={item.id} className="flex flex-col justify-between gap-2 bg-slate-50 rounded-xl px-3.5 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {(() => {
                            const img = warehouseItems.find((w) => w.id === item.itemId)?.imageUrl;
                            return img ? (
                              <a href={img} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                <img src={thumbUrl(img, 120)} alt={item.itemName} loading="lazy" className="w-11 h-11 object-cover rounded-lg border border-slate-200" />
                              </a>
                            ) : null;
                          })()}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-800">{item.itemName}</p>
                            {item.assignedToEmployeeName && (
                              <p className="text-xs text-slate-400 mt-0.5">مسند لـ: {item.assignedToEmployeeName}</p>
                            )}
                          </div>
                        </div>
                        {fx.matDelete && <button onClick={() => setDeleteItemTarget(item)} className="text-slate-300 hover:text-red-500 transition-colors shrink-0 p-1 -m-1">
                          <Trash2 size={13} />
                        </button>}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        {editItemQtyTarget?.id === item.id ? (
                          <div className="flex items-center gap-1">
                            <LatinInput
                              type="number" min={1} value={editItemQtyValue}
                              onChange={(e) => setEditItemQtyValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") handleSaveItemQty(); if (e.key === "Escape") setEditItemQtyTarget(null); }}
                              className="w-16 text-sm border border-slate-300 rounded-lg px-2 py-1 text-center bg-white tabular-nums-auto"
                              autoFocus
                            />
                            <button onClick={handleSaveItemQty} disabled={saving} title="حفظ"
                              className="w-8 h-8 shrink-0 rounded-lg bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40 transition-colors">
                              <Check size={16} strokeWidth={3} />
                            </button>
                            <button onClick={() => setEditItemQtyTarget(null)} title="إلغاء"
                              className="w-8 h-8 shrink-0 rounded-lg border border-slate-200 text-slate-500 flex items-center justify-center hover:bg-slate-100 hover:text-slate-700 transition-colors">
                              <X size={16} strokeWidth={3} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-slate-500">الكمية:</span>
                            <span className="text-sm font-bold text-[#1C2D50]">{item.count}</span>
                            {fx.matEditQty && <button onClick={() => { setEditItemQtyTarget(item); setEditItemQtyValue(String(item.count)); }} className="text-slate-300 hover:text-blue-500 transition-colors p-1 -m-1">
                              <Pencil size={11} />
                            </button>}
                          </div>
                        )}
                        <StatusBadge status={item.deliveryStatus} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {externalItems.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">خارجية</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {externalItems.map((item) => (
                    <div key={item.id} className="flex flex-col justify-between gap-2 bg-slate-50 rounded-xl px-3.5 py-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {(() => {
                            const img = warehouseItems.find((w) => w.id === item.itemId)?.imageUrl;
                            return img ? (
                              <a href={img} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                <img src={thumbUrl(img, 120)} alt={item.itemName} loading="lazy" className="w-11 h-11 object-cover rounded-lg border border-slate-200" />
                              </a>
                            ) : null;
                          })()}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-800">{item.itemName}</p>
                            {item.totalCost != null && (
                              <p className="text-xs text-amber-600 mt-0.5">
                                {item.unitCost?.toLocaleString("en-US")} ريال × {item.count} =
                                <span className="font-bold mr-1">{item.totalCost.toLocaleString("en-US")} ريال</span>
                              </p>
                            )}
                            {item.assignedToEmployeeName && (
                              <p className="text-xs text-slate-400 mt-0.5">مسند لـ: {item.assignedToEmployeeName}</p>
                            )}
                          </div>
                        </div>
                        {fx.matDelete && <button
                          onClick={() => setDeleteItemTarget(item)}
                          className="text-slate-300 hover:text-red-500 transition-colors shrink-0 p-1 -m-1"
                        >
                          <Trash2 size={13} />
                        </button>}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        {editItemQtyTarget?.id === item.id ? (
                          <div className="flex items-center gap-1">
                            <LatinInput
                              type="number" min={1} value={editItemQtyValue}
                              onChange={(e) => setEditItemQtyValue(e.target.value)}
                              onKeyDown={(e) => { if (e.key === "Enter") handleSaveItemQty(); if (e.key === "Escape") setEditItemQtyTarget(null); }}
                              className="w-16 text-sm border border-slate-300 rounded-lg px-2 py-1 text-center bg-white tabular-nums-auto"
                              autoFocus
                            />
                            <button onClick={handleSaveItemQty} disabled={saving} title="حفظ"
                              className="w-8 h-8 shrink-0 rounded-lg bg-emerald-600 text-white flex items-center justify-center hover:bg-emerald-700 disabled:opacity-40 transition-colors">
                              <Check size={16} strokeWidth={3} />
                            </button>
                            <button onClick={() => setEditItemQtyTarget(null)} title="إلغاء"
                              className="w-8 h-8 shrink-0 rounded-lg border border-slate-200 text-slate-500 flex items-center justify-center hover:bg-slate-100 hover:text-slate-700 transition-colors">
                              <X size={16} strokeWidth={3} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-slate-500">الكمية:</span>
                            <span className="text-sm font-bold text-[#1C2D50]">{item.count}</span>
                            {fx.matEditQty && <button onClick={() => { setEditItemQtyTarget(item); setEditItemQtyValue(String(item.count)); }} className="text-slate-300 hover:text-blue-500 transition-colors p-1 -m-1">
                              <Pencil size={11} />
                            </button>}
                          </div>
                        )}
                        <StatusBadge status={item.returnStatus} />
                      </div>
                    </div>
                  ))}
                </div>
                {(() => {
                  const extTotal = externalItems.reduce((s, i) => s + (i.totalCost ?? 0), 0);
                  if (extTotal === 0) return null;
                  return (
                    <div className="flex justify-between px-3 py-2.5 bg-amber-50 border border-amber-100 rounded-xl mt-2">
                      <span className="text-sm font-semibold text-amber-700">إجمالي تكلفة المواد الخارجية</span>
                      <span className="font-bold text-amber-700">{extTotal.toLocaleString("en-US")} ريال</span>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Add Items Modal — dropdown → checklist */}
      <Modal open={showItemForm} onClose={() => setShowItemForm(false)} title="إضافة مواد للحفلة">
        <div className="space-y-4">
          {/* Type dropdown */}
          <select
            value={addItemType}
            onChange={(e) => { setAddItemType(e.target.value as "" | "internal" | "external"); setAddItemSearch(""); }}
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-400 bg-white"
          >
            <option value="">— اختر نوع المواد —</option>
            <option value="internal">داخلي</option>
            <option value="external">خارجي</option>
          </select>

          {/* Search */}
          {addItemType && (
            <div className="relative">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={addItemSearch}
                onChange={(e) => setAddItemSearch(e.target.value)}
                placeholder="ابحث باسم المادة..."
                className="w-full border border-slate-200 rounded-xl pr-9 pl-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white"
              />
            </div>
          )}

          {/* Checklist */}
          {addItemType && (() => {
            const existingIds = new Set(items.map((i) => i.itemId));
            const q = addItemSearch.trim();
            const typeItems = warehouseItems.filter((i) =>
              i.type === (addItemType === "internal" ? "internal" : "external") &&
              !existingIds.has(i.id) &&
              (q === "" || i.name.includes(q))
            );
            if (typeItems.length === 0) return <p className="text-sm text-slate-400 text-center py-4">{q ? "لا توجد نتائج مطابقة للبحث" : "لا توجد مواد إضافية من هذا النوع"}</p>;
            return (
              <div className="border border-indigo-100 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                <div className="divide-y divide-slate-50">
                  {typeItems.map((item) => {
                    const state = addItemCheck[item.id];
                    const isChecked = state?.checked ?? false;
                    const qty = parseInt(state?.quantity ?? "1") || 1;
                    const hasPrice = item.type === "external" && item.pricePerUnit != null;
                    return (
                      <div key={item.id} className={`flex items-start gap-3 px-4 py-3 transition-colors ${isChecked ? "bg-indigo-50" : "hover:bg-slate-50"}`}>
                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() => setAddItemCheck((prev) => ({ ...prev, [item.id]: { checked: !prev[item.id]?.checked, quantity: prev[item.id]?.quantity ?? "1" } }))}
                            className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors ${isChecked ? "bg-[#1C2D50] border-[#1C2D50]" : "border-slate-300 hover:border-[#1C2D50]"}`}
                          >
                            {isChecked && <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4L3.5 6.5L9 1" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                          </button>
                        </div>
                        <div className="flex-1 min-w-0 flex items-center gap-2.5"
                          onClick={() => setAddItemCheck((prev) => ({ ...prev, [item.id]: { checked: !prev[item.id]?.checked, quantity: prev[item.id]?.quantity ?? "1" } }))}>
                          {item.imageUrl && (
                            <img
                              src={thumbUrl(item.imageUrl, 120)}
                              alt={item.name}
                              loading="lazy"
                              className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0 cursor-pointer"
                            />
                          )}
                          <div className="min-w-0">
                            <span className={`text-sm cursor-pointer select-none ${isChecked ? "font-semibold text-slate-800" : "text-slate-600"}`}>
                              {item.name}
                              <span className="text-xs text-slate-400 mr-1.5">(متوفر: {item.availableCount})</span>
                            </span>
                            {isChecked && hasPrice && (
                              <p className="text-xs text-amber-600 mt-0.5">
                                {item.pricePerUnit!.toLocaleString("en-US")} ريال × {qty} =
                                <span className="font-bold mr-1">{(item.pricePerUnit! * qty).toLocaleString("en-US")} ريال</span>
                              </p>
                            )}
                          </div>
                        </div>
                        {isChecked && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <label className="text-xs text-slate-400 whitespace-nowrap">الكمية:</label>
                            <LatinInput type="number" min={1} max={item.availableCount}
                              value={state?.quantity ?? "1"}
                              onChange={(e) => setAddItemCheck((prev) => ({ ...prev, [item.id]: { checked: true, quantity: e.target.value } }))}
                              className="w-16 border border-indigo-200 rounded-lg px-2 py-1 text-sm text-center focus:outline-none focus:ring-2 focus:ring-indigo-300 bg-white" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Summary */}
          {Object.values(addItemCheck).some((s) => s.checked) && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Object.entries(addItemCheck).filter(([, s]) => s.checked).map(([itemId, s]) => {
                const item = warehouseItems.find((i) => i.id === itemId)!;
                return <span key={itemId} className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">{item?.name} × {parseInt(s.quantity) || 1}</span>;
              })}
            </div>
          )}

          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowItemForm(false)}>إلغاء</Button>
            <Button onClick={handleAddItems} loading={saving} disabled={!Object.values(addItemCheck).some((s) => s.checked)}>إضافة</Button>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteItemTarget}
        onClose={() => setDeleteItemTarget(null)}
        onConfirm={handleDeleteItem}
        title="حذف المادة"
        message={`هل أنت متأكد من حذف "${deleteItemTarget?.itemName}" من الحفلة؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </>
  );
}
