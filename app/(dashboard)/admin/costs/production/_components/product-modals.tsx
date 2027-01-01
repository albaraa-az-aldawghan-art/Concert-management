"use client";

import { useState } from "react";
import {
  deleteCostProduction,
  updateCostItem,
  deleteCostItem,
} from "@/lib/firestore/costs";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal, ConfirmModal } from "@/components/ui/modal";
import { CostItem, CostProduction } from "@/types";

/** تعديل اسم المنتج، وحذفه بوصفته، وحذف عملية إنتاج مع إرجاع كمياتها */
export function ProductModals({ editProductTarget, setEditProductTarget, editProductName, setEditProductName, deleteProductTarget, setDeleteProductTarget, deleteTarget, setDeleteTarget, setItems, output, setOutput, load, canView }: {
  editProductTarget: CostItem | null;
  setEditProductTarget: (item: CostItem | null) => void;
  editProductName: string;
  setEditProductName: (name: string) => void;
  deleteProductTarget: CostItem | null;
  setDeleteProductTarget: (item: CostItem | null) => void;
  deleteTarget: CostProduction | null;
  setDeleteTarget: (p: CostProduction | null) => void;
  setItems: React.Dispatch<React.SetStateAction<CostItem[]>>;
  output: CostItem | null;
  setOutput: React.Dispatch<React.SetStateAction<CostItem | null>>;
  load: () => Promise<void>;
  canView: boolean;
}) {
  const { showToast } = useToast();
  const [saving, setSaving] = useState(false);

  async function handleDelete() {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await deleteCostProduction(deleteTarget);
      showToast("تم حذف عملية الإنتاج وإرجاع الكميات");
      setDeleteTarget(null);
      load();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function saveProductName(event: React.FormEvent) {
    event.preventDefault();
    if (!editProductTarget) return;
    const name = editProductName.trim();
    if (!name) { showToast("اكتب اسم المنتج", "error"); return; }
    if (name === editProductTarget.name) { setEditProductTarget(null); return; }
    setSaving(true);
    try {
      await updateCostItem(editProductTarget.id, { name });
      setItems((current) => current.map((item) => item.id === editProductTarget.id ? { ...item, name } : item));
      setOutput((current) => current?.id === editProductTarget.id ? { ...current, name } : current);
      setEditProductTarget(null);
      setEditProductName("");
      showToast("تم تعديل اسم المنتج وتحديث ارتباطاته");
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذّر تعديل اسم المنتج", "error"); }
    finally { setSaving(false); }
  }

  async function confirmDeleteProduct() {
    if (!deleteProductTarget) return;
    setSaving(true);
    try {
      await deleteCostItem(deleteProductTarget.id);
      setItems((current) => current.filter((item) => item.id !== deleteProductTarget.id));
      if (output?.id === deleteProductTarget.id) setOutput(null);
      setDeleteProductTarget(null);
      showToast("تم حذف المنتج ووصفته نهائيًا");
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذّر حذف المنتج", "error"); }
    finally { setSaving(false); }
  }

  return (
    <>
      <Modal open={canView && !!editProductTarget} onClose={() => { setEditProductTarget(null); setEditProductName(""); }} title="تعديل اسم المنتج">
        <form onSubmit={saveProductName} className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
            الباركود ثابت ولا يتغير: <strong className="font-mono text-slate-700">{editProductTarget?.id}</strong>
          </div>
          <Input label="اسم المنتج" required value={editProductName} onChange={(event) => setEditProductName(event.target.value)} autoFocus />
          <p className="text-xs leading-5 text-slate-500">سيُحدَّث الاسم في منتجات البيع والوصفات الأخرى والبكجات وبنود التعاقدات المرتبطة، دون تعديل السجلات المالية التاريخية.</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => { setEditProductTarget(null); setEditProductName(""); }}>إلغاء</Button>
            <Button type="submit" loading={saving}>حفظ الاسم</Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={canView && !!deleteProductTarget}
        onClose={() => setDeleteProductTarget(null)}
        onConfirm={confirmDeleteProduct}
        title="حذف المنتج بالكامل"
        message={`سيتم حذف «${deleteProductTarget?.name ?? ""}» ووصفته القياسية نهائيًا ولا يمكن التراجع. لن يسمح النظام بالحذف إذا كان المنتج مرتبطًا بحركة مخزون أو وصفة أخرى أو عقد أو بكج. هل تريد المتابعة؟`}
        confirmLabel="حذف المنتج نهائيًا"
        loading={saving}
      />

      <ConfirmModal
        open={canView && !!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="حذف عملية الإنتاج"
        message={`سيُخصم ${deleteTarget?.outputQty} ${deleteTarget?.outputUnit} من "${deleteTarget?.outputName}" وتُعاد المواد الخام لمخزونها. متابعة؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </>
  );
}
