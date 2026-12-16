"use client";
import { riyadhDateString } from "@/lib/event-date";
import { useFilteredPage } from "@/lib/use-filtered-page";

/* الوارد: تسجيل المشتريات بأسعارها قبل الضريبة — منه يُبنى متوسط سعر التكلفة. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { getCostIncoming, addCostIncomingInvoice, deleteCostIncoming, getCostItems, getPurchaseSuppliers, addPurchaseSupplier } from "@/lib/firestore/costs";
import { isPurchaseRawItem, purchaseSupplierNames } from "@/lib/purchase-options";
import { useToast } from "@/components/ui/toast";
import { Actor } from "@/components/ui/actor";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Modal, ConfirmModal } from "@/components/ui/modal";
import { CostItemPicker } from "@/components/ui/cost-item-picker";
import { SearchBox, DateFilterBar, Pagination, matchesDate, emptyDateFilter, DateFilterState } from "@/components/ui/list-filters";
import { CostIncoming, CostItem } from "@/types";
import { Plus, PackagePlus, Trash2 } from "lucide-react";
import { toLatinDigits } from "@/lib/utils";
import { latinFieldValue, numericFieldError } from "@/lib/latin-fields";

const PAGE_SIZE = 10;
type InvoiceLine = { item: CostItem; quantity: string; priceMode: "unit" | "total"; priceInput: string };

function parseEnteredNumber(value: string): number | null {
  const raw = toLatinDigits(value.trim());
  // Preserve grouped amounts such as 1,200.50 and accept Arabic decimal keyboards.
  const grouped = /^\d{1,3}(?:,\d{3})+(?:[٫.]\d+)?$|^\d{1,3}(?:٬\d{3})+(?:[٫.]\d+)?$/.test(raw);
  const normalized = latinFieldValue(grouped ? raw.replace(/[٬,]/g, "") : raw);
  if (!normalized || numericFieldError(normalized, 0, undefined, "any")) return null;
  return Number(normalized);
}

function lineValues(line: InvoiceLine) {
  const quantity = parseEnteredNumber(line.quantity) ?? 0;
  const price = parseEnteredNumber(line.priceInput);
  const enteredPrice = price ?? 0;
  const total = line.priceMode === "total" ? enteredPrice : quantity * enteredPrice;
  const unitPrice = line.priceMode === "total" && quantity > 0 ? total / quantity : enteredPrice;
  const valid = quantity > 0 && price !== null && Number.isFinite(total) && Number.isFinite(unitPrice);
  return { quantity, total, unitPrice, valid };
}

export default function CostsIncomingPage() {
  const { appUser, can, feat } = useAuth();
  const { showToast } = useToast();
  const isAdmin = appUser?.role === "admin";
  const pageAllowed = isAdmin || can("costs");
  const canRecord = isAdmin || feat("costs", "in_add");
  const canView = isAdmin || feat("costs", "in_view");
  const canDelete = isAdmin || feat("costs", "in_delete");
  /* الحقول: دور قد يتابع الوارد ولا يرى أسعاره */
  const fi = {
    supplier: isAdmin || feat("costs", "inf_supplier"),
    price:    isAdmin || feat("costs", "inf_price"),
    date:     isAdmin || feat("costs", "inf_date"),
    actor:    isAdmin || feat("costs", "inf_actor"),
  };

  const [entries, setEntries] = useState<CostIncoming[]>([]);
  const [items, setItems] = useState<CostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dateF, setDateF] = useState<DateFilterState>(emptyDateFilter);
  const [saving, setSaving] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CostIncoming | null>(null);
  const [form, setForm] = useState({ supplierName: "", invoiceNumber: "", invoiceDate: "" });
  const [lines, setLines] = useState<InvoiceLine[]>([]);
  const [suppliers, setSuppliers] = useState<string[]>([]);
  const [suppliersLoading, setSuppliersLoading] = useState(false);
  const [supplierSearch, setSupplierSearch] = useState("");
  const [newSupplier, setNewSupplier] = useState<string | null>(null);
  const [supplierSaving, setSupplierSaving] = useState(false);

  const [page, setPage] = useFilteredPage(search, dateF);
  useEffect(() => { if (pageAllowed && (canView || canRecord)) void load(); }, [pageAllowed, canView, canRecord]); // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    setLoading(true);
    try {
      const [e, i] = await Promise.all([
        canView ? getCostIncoming() : Promise.resolve([] as CostIncoming[]),
        canRecord ? getCostItems() : Promise.resolve([] as CostItem[]),
      ]);
      setEntries(e);
      setItems(i);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "تعذر تحميل الوارد", "error");
    } finally { setLoading(false); }
  }

  function openAdd() {
    setForm({ supplierName: "", invoiceNumber: "", invoiceDate: riyadhDateString(new Date()) });
    setLines([]);
    setSupplierSearch("");
    setNewSupplier(null);
    setShowAdd(true);
    setSuppliersLoading(true);
    getPurchaseSuppliers().then((names) => setSuppliers((current) => purchaseSupplierNames([...current, ...names]))).catch((err) => showToast(err instanceof Error ? err.message : "تعذر تحميل الموردين", "error")).finally(() => setSuppliersLoading(false));
  }

  async function saveSupplier() {
    if (!newSupplier?.trim()) { showToast("أدخل اسم المورد الجديد", "error"); return; }
    setSupplierSaving(true);
    try {
      const normalized = purchaseSupplierNames([newSupplier])[0];
      const existing = purchaseSupplierNames([...suppliers, ...entries.map((entry) => entry.supplierName)]).find((name) => name.toLowerCase() === normalized.toLowerCase());
      const name = await addPurchaseSupplier(existing || normalized);
      setSuppliers((current) => purchaseSupplierNames([...current, name]));
      setForm((current) => ({ ...current, supplierName: name }));
      setSupplierSearch("");
      setNewSupplier(null);
      showToast("تم حفظ المورد في القائمة");
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذر حفظ المورد", "error"); }
    finally { setSupplierSaving(false); }
  }

  function addInvoiceItem(item: CostItem) {
    if (!isPurchaseRawItem(item)) { showToast("يمكن إضافة المواد الخام فقط", "error"); return; }
    if (lines.some((line) => line.item.id === item.id)) {
      showToast("المادة مضافة إلى الفاتورة مسبقًا", "error");
      return;
    }
    setLines((current) => [...current, { item, quantity: "", priceMode: "unit", priceInput: "" }]);
  }

  function updateLine(index: number, field: "quantity" | "priceMode" | "priceInput", value: string) {
    setLines((current) => current.map((line, i) => i === index ? { ...line, [field]: value } : line));
  }

  function handleScanMiss() {
    showToast("لم يُعثر على مادة خام متاحة بهذا الباركود — تأكد من نوع المادة وأنها غير مضافة مسبقًا", "error");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!appUser) return;
    if (supplierSaving || suppliersLoading) return;
    if (newSupplier?.trim()) { showToast("احفظ المورد الجديد أو ألغِ إضافته قبل حفظ الفاتورة", "error"); return; }
    if (!form.supplierName.trim()) { showToast("أدخل اسم المورد", "error"); return; }
    if (lines.length === 0) { showToast("أضف مادة واحدة على الأقل", "error"); return; }
    if (lines.some((line) => !lineValues(line).valid)) {
      showToast("تحقق من الكمية والسعر لكل مادة", "error"); return;
    }
    setSaving(true);
    try {
      await addCostIncomingInvoice({
        supplierName: form.supplierName.trim(),
        invoiceNumber: form.invoiceNumber.trim(),
        invoiceDate: form.invoiceDate,
        lines: lines.map((line) => ({
          itemBarcode: line.item.id,
          quantity: lineValues(line).quantity,
          priceBeforeVat: lineValues(line).unitPrice,
        })),
      });
      showToast("تم حفظ فاتورة الشراء وتحديث أرصدة المواد");
      setShowAdd(false);
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || !pageAllowed || !canView || !canDelete || saving) return;
    setSaving(true);
    try {
      await deleteCostIncoming(deleteTarget);
      showToast("تم حذف العملية");
      setDeleteTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  if (appUser && (!pageAllowed || !(canView || canRecord))) {
    return <p className="text-center text-slate-400 py-12">غير مصرح لك بالوصول لهذه الصفحة</p>;
  }

  const q = search.trim();
  const filtered = entries
    .filter((e) => matchesDate(e.invoiceDate, dateF))
    .filter((e) => !q || e.itemName.includes(q) || e.supplierName.includes(q) || e.itemBarcode.includes(q));
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const total = lines.reduce((sum, line) => sum + lineValues(line).total, 0);

  return (
    <div className="space-y-5">
      {(isAdmin || ["mat_view", "mat_view_all", "mat_receive", "mat_invoice"].some(key => feat("costs", key))) && <Link href="/admin/costs/material-requests" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-[#1C2D50]"><span><strong>طلبات المواد الخام</strong><span className="mt-1 block text-xs">اختر طلبًا لتسجيل الكميات الواصلة أو إضافة فاتورة متأخرة واعتماد المخزون.</span></span><span className="font-bold">فتح الطلبات ←</span></Link>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">فواتير الشراء والوارد</h2>
          {canView && <p className="text-sm text-slate-500">{new Set(entries.map((entry) => entry.invoiceId ?? entry.id)).size} فاتورة مسجّلة</p>}
        </div>
        {canRecord && (
          <Button onClick={openAdd}>
            <Plus size={16} /> فاتورة شراء جديدة
          </Button>
        )}
      </div>

      {canView && <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <SearchBox value={search} onChange={setSearch} placeholder="ابحث بالصنف أو المورد أو الباركود..." />
      </div>
      <DateFilterBar value={dateF} onChange={setDateF} title="فلتر بتاريخ الفاتورة" matchedCount={filtered.length} unitLabel="عملية" />

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 rounded-full border-4 border-[#1C2D50] border-t-transparent animate-spin" />
        </div>
      ) : paginated.length === 0 ? (
        <Card className="flex flex-col items-center py-12 text-slate-400">
          <PackagePlus size={40} className="mb-3 opacity-40" />
          <p>لا توجد عمليات وارد مطابقة</p>
        </Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="data-table w-full text-sm">
            <thead>
              <tr className="text-right text-xs text-slate-500 border-b border-slate-100">
                <th className="px-4 py-3 font-semibold">الصنف</th>
                <th className="px-4 py-3 font-semibold">رقم الفاتورة</th>
                {fi.supplier && <th className="px-4 py-3 font-semibold">المورد</th>}
                <th className="px-4 py-3 font-semibold">وحدة الشراء</th>
                <th className="px-4 py-3 font-semibold">كمية الشراء</th>
                <th className="px-4 py-3 font-semibold">المضاف للمخزون</th>
                {fi.price && <th className="px-4 py-3 font-semibold">السعر قبل الضريبة</th>}
                {(fi.date || fi.actor) && <th className="px-4 py-3 font-semibold">التاريخ</th>}
                {fi.price && <th className="px-4 py-3 font-semibold">الإجمالي</th>}
                {canDelete && <th className="px-4 py-3"></th>}
              </tr>
            </thead>
            <tbody>
              {paginated.map((e) => (
                <tr key={e.id} className="border-b border-slate-50 last:border-none">
                  <td className="px-4 py-3 font-semibold text-slate-800">{e.itemName}</td>
                  <td className="px-4 py-3 text-slate-600">{e.invoiceNumber || "—"}</td>
                  {fi.supplier && <td className="px-4 py-3 text-slate-600">{e.supplierName || "—"}</td>}
                  <td className="px-4 py-3 text-slate-600">{e.purchaseUnit || e.unit}</td>
                  <td className="px-4 py-3 tabular-nums-auto">{(e.purchaseQuantity ?? e.quantity).toLocaleString("en-US")}</td>
                  <td className="px-4 py-3 tabular-nums-auto">{e.quantity.toLocaleString("en-US")} {e.unit}</td>
                  {fi.price && <td className="px-4 py-3 tabular-nums-auto text-slate-600">{e.priceBeforeVat.toLocaleString("en-US")} ريال</td>}
                  {(fi.date || fi.actor) && (
                    <td className="px-4 py-3 tabular-nums-auto text-slate-500">
                      {fi.date && e.invoiceDate}
                      {fi.actor && <Actor uid={e.createdBy} className="block mt-0.5" showIcon={false} />}
                    </td>
                  )}
                  {fi.price && <td className="px-4 py-3 tabular-nums-auto font-semibold text-[#1C2D50]">{e.totalBeforeVat.toLocaleString("en-US")} ريال</td>}
                  {canDelete && (
                    <td className="px-4 py-3">
                      <button aria-label={`حذف وارد ${e.itemName}`} disabled={saving} onClick={() => setDeleteTarget(e)} className="text-slate-400 hover:text-red-500 transition-colors disabled:opacity-40">
                        <Trash2 size={14} />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Pagination page={safePage} totalPages={totalPages} onChange={setPage} />
      </>}

      {/* Add */}
      <Modal open={canRecord && showAdd} onClose={() => setShowAdd(false)} title="فاتورة شراء جديدة" size="xl" className="sm:max-w-5xl">
        <div className="space-y-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-2">
                <Select label="اسم المورد" required placeholder={suppliersLoading ? "جارٍ تحميل الموردين..." : "اختر المورد"} disabled={suppliersLoading || supplierSaving} value={form.supplierName} onChange={(e) => setForm({ ...form, supplierName: e.target.value })}>
                  {purchaseSupplierNames([...suppliers, ...entries.map((entry) => entry.supplierName)]).filter((name) => name === form.supplierName || name.includes(supplierSearch.trim())).map((name) => <option key={name} value={name}>{name}</option>)}
                </Select>
                <Input aria-label="بحث عن مورد" placeholder="ابحث عن مورد..." value={supplierSearch} onChange={(e) => setSupplierSearch(e.target.value)} />
                {newSupplier === null ? <Button variant="secondary" type="button" onClick={() => setNewSupplier("")}><Plus size={14} /> إضافة مورد جديد</Button> : <div className="space-y-2 rounded-xl border border-slate-200 p-2">
                  <Input label="اسم المورد الجديد" maxLength={150} value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} />
                  <div className="flex gap-2"><Button type="button" loading={supplierSaving} onClick={saveSupplier}>حفظ المورد</Button><Button variant="secondary" type="button" disabled={supplierSaving} onClick={() => setNewSupplier(null)}>إلغاء</Button></div>
                </div>}
              </div>
              <Input label="رقم الفاتورة" value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} />
              <Input label="تاريخ الفاتورة" type="date" required value={form.invoiceDate} onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })} />
            </div>
            <div className="rounded-xl border border-slate-200 p-3 space-y-3">
              <p className="text-sm font-bold text-slate-700">إضافة المواد الخام للفاتورة</p>
              <CostItemPicker items={items.filter((item) => isPurchaseRawItem(item) && !lines.some((line) => line.item.id === item.id))} onPick={addInvoiceItem} onScanMiss={handleScanMiss} />
            </div>
            {lines.length === 0 ? <p className="py-5 text-center text-sm text-slate-400">لم تُضف مواد إلى الفاتورة بعد</p> : (
              <div className="data-table-shell"><table className="data-table min-w-[1050px]"><thead><tr><th>المادة</th><th>وحدة الشراء</th><th>وحدة الصرف</th><th>كمية الشراء</th><th>المضاف للمخزون</th><th>طريقة السعر</th><th>السعر قبل الضريبة</th><th>الإجمالي</th><th></th></tr></thead><tbody>
                {lines.map((line, index) => <tr key={line.item.id}>
                  <td><p className="font-semibold text-slate-800">{line.item.name}</p><p className="text-[10px] text-slate-400 font-mono">{line.item.id}</p></td>
                  <td>{line.item.purchaseUnit || line.item.unit}</td>
                  <td>{line.item.unit}</td>
                  <td><Input aria-label={`كمية ${line.item.name}`} type="text" inputMode="decimal" required value={line.quantity} onChange={(e) => updateLine(index, "quantity", e.target.value)} className="min-w-28 text-base" placeholder="اكتب الكمية" /></td>
                  <td className="whitespace-nowrap font-semibold tabular-nums-auto">{(lineValues(line).quantity * (line.item.purchaseToIssue ?? 1)).toLocaleString("en-US", { maximumFractionDigits: 3 })} {line.item.unit}<span className="block text-[10px] font-normal text-slate-400">1 {line.item.purchaseUnit || line.item.unit} = {(line.item.purchaseToIssue ?? 1).toLocaleString("en-US")} {line.item.unit}</span></td>
                  <td><select value={line.priceMode} onChange={(e) => updateLine(index, "priceMode", e.target.value)} className="min-h-11 min-w-36 rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="unit">سعر الوحدة</option><option value="total">السعر الإجمالي</option></select></td>
                  <td><Input aria-label={`سعر ${line.item.name}`} type="text" inputMode="decimal" required value={line.priceInput} onChange={(e) => updateLine(index, "priceInput", e.target.value)} className="min-w-36 text-base" placeholder={line.priceMode === "unit" ? `سعر ${line.item.purchaseUnit || line.item.unit}` : "إجمالي السطر"} /></td>
                  <td className="font-semibold tabular-nums-auto whitespace-nowrap">{lineValues(line).total.toLocaleString("en-US", { maximumFractionDigits: 2 })} ريال{line.priceMode === "total" && lineValues(line).quantity > 0 && <span className="block text-[10px] font-normal text-slate-400">الوحدة {lineValues(line).unitPrice.toLocaleString("en-US", { maximumFractionDigits: 4 })}</span>}</td>
                  <td><button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} className="text-slate-400 hover:text-red-500"><Trash2 size={15} /></button></td>
                </tr>)}
              </tbody></table></div>
            )}
            <div className="flex items-center justify-between rounded-xl bg-[#EEF1F7] px-4 py-3"><span className="font-semibold text-slate-600">إجمالي الفاتورة قبل الضريبة</span><strong className="text-[#1C2D50] tabular-nums-auto">{total.toLocaleString("en-US")} ريال</strong></div>
            <div className="flex gap-3 justify-end pt-2"><Button variant="secondary" type="button" onClick={() => setShowAdd(false)}>إلغاء</Button><Button type="submit" disabled={supplierSaving || suppliersLoading} loading={saving}>حفظ فاتورة الشراء</Button></div>
          </form>
        </div>
      </Modal>

      <ConfirmModal
        open={pageAllowed && canView && canDelete && !!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="حذف عملية الوارد"
        message={`سيُخصم ${deleteTarget?.quantity} ${deleteTarget?.unit} من رصيد "${deleteTarget?.itemName}". متابعة؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </div>
  );
}
