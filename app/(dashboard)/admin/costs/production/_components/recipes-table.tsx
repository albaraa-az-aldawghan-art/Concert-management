"use client";

import { useFilteredPage } from "@/lib/use-filtered-page";
import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import {
  updateCostItem,
} from "@/lib/firestore/costs";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SearchBox, Pagination, SortHeader, ClearFiltersButton } from "@/components/ui/list-filters";
import { CostItem, CostProduction, SalesSection, SalesChannel } from "@/types";
import { productMainSection } from "@/lib/product-sections";
import { FlaskConical, Trash2, Printer, Pencil } from "lucide-react";
import { RECIPE_PAGE_SIZE, fmtDate, money } from "./production-utils";

type LabelTarget = { id: string; name: string; productionDate?: string | null; expiryDate?: string | null } | null;

/** جدول المنتجات والوصفات القياسية: فلاترها وترتيبها، وتعديل التصنيف والحد الأدنى، وأزرار كل صف */
export function RecipesTable({ items, setItems, productions, sections, producibility, fp, canView, canLabel, canEditEntry, canDelete, canEditItem, canDeleteItem, canRecipe, canRecord, openEdit, openAddWithRecipe, setLabelTarget, setDeleteTarget, openEditProduct, setDeleteProductTarget }: {
  items: CostItem[];
  setItems: React.Dispatch<React.SetStateAction<CostItem[]>>;
  productions: CostProduction[];
  sections: SalesSection[];
  producibility: (item: CostItem) => { maxQty: number; ready: boolean; shortageName: string | null };
  fp: { inputs: boolean };
  canView: boolean;
  canLabel: boolean;
  canEditEntry: boolean;
  canDelete: boolean;
  canEditItem: boolean;
  canDeleteItem: boolean;
  canRecipe: boolean;
  canRecord: boolean;
  openEdit: (p: CostProduction) => void;
  openAddWithRecipe: (item: CostItem) => void;
  setLabelTarget: (target: LabelTarget) => void;
  setDeleteTarget: (p: CostProduction | null) => void;
  openEditProduct: (item: CostItem) => void;
  setDeleteProductTarget: (item: CostItem | null) => void;
}) {
  const { showToast } = useToast();
  /* الوصفات القياسية القابلة للإنتاج — لوحة منفصلة عن سجل العمليات فعلياً */
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeStatusFilter, setRecipeStatusFilter] = useState<"" | "ready" | "short" | "missing" | "raw" | "sale">("");
  const [recipeTypeFilter, setRecipeTypeFilter] = useState("");
  const [recipeSectionFilter, setRecipeSectionFilter] = useState("");
  const [recipeMainSectionFilter, setRecipeMainSectionFilter] = useState("");
  const [recipeUnitFilter, setRecipeUnitFilter] = useState("");
  const [recipeBarcodeFilter, setRecipeBarcodeFilter] = useState("");
  const [recipeBalanceFilter, setRecipeBalanceFilter] = useState("");
  const [recipeOperationFilter, setRecipeOperationFilter] = useState("");
  const [recipeMinimumFilter, setRecipeMinimumFilter] = useState("");
  const [recipeIngredientFilter, setRecipeIngredientFilter] = useState("");
  const [recipeSortKey, setRecipeSortKey] = useState<"name" | "status" | null>(null);
  const [recipeSortDir, setRecipeSortDir] = useState<"asc" | "desc">("asc");
  const [recipePage, setRecipePage] = useFilteredPage(recipeSearch, recipeStatusFilter, recipeTypeFilter, recipeSectionFilter, recipeMainSectionFilter, recipeUnitFilter, recipeBarcodeFilter, recipeBalanceFilter, recipeOperationFilter, recipeMinimumFilter, recipeIngredientFilter);


  /* لوحة الوصفات القياسية: كل صنف له وصفة، جاهزه أولاً فغير الجاهزة —
     فالعمل يبدأ بما يمكن تنفيذه فعلاً لا بأبجدية الأسماء. وجود اللوحة
     نفسها يعتمد على القائمة الكاملة لا المفلترة بالبحث — وإلا اختفت
     اللوحة بحقل بحثها معاً متى بحثت عن شيء بلا نتيجة، فتعلق بلا طريقة
     لمسح البحث والرجوع. */
  // جدول موحّد: كل أصناف التكاليف تظهر مرة واحدة، والمنتج هو الاسم الثابت
  // للعمود الأول. الوصفة والحالة معلومات إضافية للمنتجات المصنّعة.
  const allRecipeItems = items
    .filter((i) => (i.kind ?? "raw") !== "raw")
    .map((i) => ({ item: i, ...producibility(i) }))
    .sort((a, b) => (a.ready === b.ready ? a.item.name.localeCompare(b.item.name, "ar") : a.ready ? -1 : 1));
  const readyCount = allRecipeItems.filter((r) => r.item.kind === "produced" && r.ready).length;
  const needsRecipeCount = allRecipeItems.filter((r) => r.item.kind === "produced" && (r.item.productionRecipe?.length ?? 0) === 0).length;

  const recipeStatus = (r: (typeof allRecipeItems)[number]): "ready" | "short" | "missing" | "raw" | "sale" => {
    if ((r.item.kind ?? "raw") === "raw") return "raw";
    if (r.item.kind === "sale" && (r.item.productionRecipe?.length ?? 0) === 0) return "sale";
    return (r.item.productionRecipe?.length ?? 0) === 0 ? "missing" : r.ready ? "ready" : "short";
  };

  const rq = recipeSearch.trim();
  const recipeFiltered = allRecipeItems
    .filter((r) => !rq || r.item.name.includes(rq) || r.item.id.includes(rq))
    .filter((r) => !recipeStatusFilter || recipeStatus(r) === recipeStatusFilter)
    .filter((r) => !recipeTypeFilter || (r.item.kind ?? "raw") === recipeTypeFilter)
    .filter((r) => !recipeSectionFilter || (r.item.salesSections ?? []).includes(recipeSectionFilter) || r.item.rawCategory === recipeSectionFilter)
    .filter((r) => !recipeMainSectionFilter || (recipeMainSectionFilter === "manufactured"
      ? r.item.kind === "produced"
      : r.item.salesChannel === recipeMainSectionFilter || (r.item.salesSections ?? []).some((id) => sections.find((section) => section.id === id)?.channel === recipeMainSectionFilter)))
    .filter((r) => !recipeUnitFilter || r.item.unit === recipeUnitFilter)
    .filter((r) => !recipeBarcodeFilter.trim() || r.item.id.includes(recipeBarcodeFilter.trim()))
    .filter((r) => recipeBalanceFilter === "" || ((r.item.totalIn ?? 0) - (r.item.totalOut ?? 0)) <= Number(recipeBalanceFilter))
    .filter((r) => recipeMinimumFilter === "" || (r.item.minimumStock ?? 0) >= Number(recipeMinimumFilter))
    .filter((r) => !recipeIngredientFilter.trim() || (r.item.productionRecipe ?? []).some((line) => line.itemName.includes(recipeIngredientFilter.trim())))
    .filter((r) => !recipeOperationFilter || (recipeOperationFilter === "yes" ? productions.some((p) => p.outputBarcode === r.item.id) : !productions.some((p) => p.outputBarcode === r.item.id)));

  const recipeUnits = [...new Set(items.map((item) => item.unit))].sort((a, b) => a.localeCompare(b, "ar"));
  const mainSections: { value: SalesChannel | "manufactured"; label: string }[] = [
    { value: "restaurant", label: "المطعم" },
    { value: "contracts", label: "التعاقدات" },
    { value: "concerts", label: "الحفلات" },
    { value: "manufactured", label: "منتجات مُصنّعة" },
  ];

  function mainSectionOf(item: CostItem): SalesChannel | "manufactured" | "" {
    return productMainSection(item, sections);
  }

  async function confirmItemChange(item: CostItem, field: "kind" | "salesSections", value: string) {
    const label = field === "kind" ? "نوع المنتج" : "قسم المنتج";
    if (!window.confirm(`هل أنت موافق على تغيير ${label} للمنتج «${item.name}»؟`)) return;
    try {
      const selectedSection = sections.find((section) => section.id === value);
      const patch = field === "kind"
        ? { kind: value as "raw" | "produced" | "sale" }
        : { salesSections: value ? [value] : [], salesChannel: selectedSection?.channel ?? item.salesChannel ?? null };
      await updateCostItem(item.id, patch);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, ...patch } : entry));
      showToast(`تم تحديث ${label}`);
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذّر حفظ التغيير", "error"); }
  }

  async function confirmMainSectionChange(item: CostItem, value: SalesChannel | "manufactured" | "") {
    const label = mainSections.find((section) => section.value === value)?.label ?? "بلا قسم";
    if (!window.confirm(`هل أنت موافق على تغيير القسم الأساسي للمنتج «${item.name}» إلى «${label}»؟ سيتم مسح القسم الفرعي السابق.`)) return;
    const patch = value === "manufactured"
      ? { kind: "produced" as const, salesSections: [] as string[], salesChannel: null }
      : { kind: "sale" as const, salesSections: [] as string[], salesChannel: value || null };
    try {
      await updateCostItem(item.id, patch);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, ...patch } : entry));
      showToast("تم تحديث القسم الأساسي");
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذّر تحديث القسم الأساسي", "error"); }
  }

  async function saveMinimumStock(item: CostItem, value: string) {
    const minimumStock = Math.max(0, Number(value) || 0);
    if (minimumStock === (item.minimumStock ?? 0)) return;
    try {
      await updateCostItem(item.id, { minimumStock });
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, minimumStock } : entry));
      showToast("تم حفظ الحد الأدنى");
    } catch (err) { showToast(err instanceof Error ? err.message : "تعذّر حفظ الحد الأدنى", "error"); }
  }

  const recipeItems = recipeSortKey ? [...recipeFiltered].sort((a, b) => {
    const av = recipeSortKey === "name" ? a.item.name : recipeStatus(a);
    const bv = recipeSortKey === "name" ? b.item.name : recipeStatus(b);
    const cmp = av.localeCompare(bv, "ar");
    return recipeSortDir === "asc" ? cmp : -cmp;
  }) : recipeFiltered;
  const recipeTotalPages = Math.max(1, Math.ceil(recipeItems.length / RECIPE_PAGE_SIZE));
  const safeRecipePage = Math.min(recipePage, recipeTotalPages);
  const paginatedRecipeItems = recipeItems.slice((safeRecipePage - 1) * RECIPE_PAGE_SIZE, safeRecipePage * RECIPE_PAGE_SIZE);

  function toggleRecipeSort(key: "name" | "status") {
    if (recipeSortKey === key) setRecipeSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setRecipeSortKey(key); setRecipeSortDir("asc"); }
  }

  return (
    <>
      {canView && allRecipeItems.length > 0 && (
        <Card className="p-0 overflow-hidden bg-white">
          <div className="w-full flex items-center gap-2.5 px-4 py-3.5 text-right">
            <FlaskConical size={16} className="text-slate-500 shrink-0" />
            <span className="font-bold text-slate-700 text-sm">المنتجات والوصفات القياسية</span>
            <span className="text-xs text-slate-500">
              {allRecipeItems.length} منتج —{" "}
              <b className={readyCount > 0 ? "text-slate-700" : "text-slate-500"}>{readyCount} قابل للإنتاج الآن</b>
              {needsRecipeCount > 0 && <b className="text-red-600"> · {needsRecipeCount} يحتاج خلطة</b>}
            </span>
          </div>

          <div className="border-t border-slate-200">
              <div className="p-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="max-w-xs flex-1">
                  <SearchBox value={recipeSearch} onChange={setRecipeSearch} placeholder="ابحث عن خلطة أو منتج..." />
                </div>
                <select value={recipeStatusFilter} onChange={(e) => setRecipeStatusFilter(e.target.value as "" | "ready" | "short" | "missing" | "raw" | "sale")}
                  className="border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1C2D50]">
                  <option value="">كل الحالات</option>
                  <option value="ready">جاهز للإنتاج</option>
                  <option value="short">غير متوفر</option>
                  <option value="missing">يحتاج خلطة</option>
                  <option value="raw">مادة خام</option>
                  <option value="sale">منتج بيع مباشر</option>
                </select>
                <ClearFiltersButton show={!!recipeStatusFilter} onClear={() => setRecipeStatusFilter("")} />
              </div>
              {recipeItems.length === 0 ? (
                <p className="text-center text-sm text-slate-400 py-8">لا توجد نتائج مطابقة</p>
              ) : (
              <div className="overflow-x-hidden">
                <table className="data-table w-full table-fixed text-sm">
                  <colgroup>
                    <col className="w-[18%]" />
                    <col className="w-[25%]" />
                    <col className="w-[15%]" />
                    <col className="w-[27%]" />
                    <col className="w-[15%]" />
                  </colgroup>
                  <thead>
                    <tr className="text-right text-xs text-slate-500 border-b border-slate-100 bg-slate-50">
                      <th className="px-3 py-2.5"><SortHeader label="المنتج" sortKeyName="name" activeKey={recipeSortKey} dir={recipeSortDir} onSort={toggleRecipeSort} /></th>
                      <th className="px-3 py-2.5 font-semibold">التصنيف</th>
                      <th className="px-3 py-2.5 font-semibold">المخزون</th>
                      <th className="px-3 py-2.5"><SortHeader label="الوصفة والحالة" sortKeyName="status" activeKey={recipeSortKey} dir={recipeSortDir} onSort={toggleRecipeSort} /></th>
                      <th className="px-3 py-2.5 font-semibold">الإنتاج والإجراءات</th>
                    </tr>
                    <tr className="border-b border-slate-100 bg-slate-50/70">
                      <td className="px-2 py-2"><div className="space-y-1"><input value={recipeSearch} onChange={(e) => setRecipeSearch(e.target.value)} placeholder="اسم المنتج..." className="w-full rounded-md border border-slate-200 px-2 py-1 text-[11px]" /><input value={recipeBarcodeFilter} onChange={(e) => setRecipeBarcodeFilter(e.target.value)} placeholder="الباركود..." className="w-full rounded-md border border-slate-200 px-2 py-1 text-[11px]" /></div></td>
                      <td className="px-2 py-2"><div className="grid grid-cols-1 gap-1 xl:grid-cols-3"><select value={recipeTypeFilter} onChange={(e) => setRecipeTypeFilter(e.target.value)} className="min-w-0 rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px]"><option value="">كل الأنواع</option><option value="raw">مادة خام</option><option value="produced">مُصنَّع</option><option value="sale">بيع</option></select><select value={recipeMainSectionFilter} onChange={(e) => { setRecipeMainSectionFilter(e.target.value); setRecipeSectionFilter(""); }} className="min-w-0 rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px]"><option value="">كل الأساسية</option>{mainSections.map((section) => <option key={section.value} value={section.value}>{section.label}</option>)}</select><select value={recipeSectionFilter} onChange={(e) => setRecipeSectionFilter(e.target.value)} disabled={!recipeMainSectionFilter || recipeMainSectionFilter === "manufactured"} className="min-w-0 rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px] disabled:bg-slate-100"><option value="">كل الفرعية</option>{sections.filter((section) => !recipeMainSectionFilter || section.channel === recipeMainSectionFilter).map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></div></td>
                      <td className="px-2 py-2"><div className="grid grid-cols-1 gap-1 xl:grid-cols-2"><select value={recipeUnitFilter} onChange={(e) => setRecipeUnitFilter(e.target.value)} className="min-w-0 rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px]"><option value="">كل الوحدات</option>{recipeUnits.map((unit) => <option key={unit}>{unit}</option>)}</select><LatinInput type="number" min="0" value={recipeBalanceFilter} onChange={(e) => setRecipeBalanceFilter(e.target.value)} placeholder="الرصيد ≤" className="min-w-0 rounded-md border border-slate-200 px-2 py-1 text-[11px]" /><LatinInput type="number" min="0" value={recipeMinimumFilter} onChange={(e) => setRecipeMinimumFilter(e.target.value)} placeholder="الحد ≥" className="min-w-0 rounded-md border border-slate-200 px-2 py-1 text-[11px] xl:col-span-2" /></div></td>
                      <td className="px-2 py-2"><div className="grid grid-cols-1 gap-1 xl:grid-cols-2">{fp.inputs && <input value={recipeIngredientFilter} onChange={(e) => setRecipeIngredientFilter(e.target.value)} placeholder="مكوّن..." className="min-w-0 rounded-md border border-slate-200 px-2 py-1 text-[11px]" />}<select value={recipeStatusFilter} onChange={(e) => setRecipeStatusFilter(e.target.value as "" | "ready" | "short" | "missing" | "raw" | "sale")} className="min-w-0 rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px]"><option value="">كل الحالات</option><option value="ready">جاهز</option><option value="short">غير متوفر</option><option value="missing">يحتاج خلطة</option><option value="raw">خام</option><option value="sale">بيع مباشر</option></select></div></td>
                      <td className="px-2 py-2"><select value={recipeOperationFilter} onChange={(e) => setRecipeOperationFilter(e.target.value)} className="w-full rounded-md border border-slate-200 bg-white px-1 py-1 text-[11px]"><option value="">كل العمليات</option><option value="yes">لها عمليات</option><option value="no">بلا عمليات</option></select></td>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedRecipeItems.map(({ item, maxQty, ready, shortageName }) => {
                      const balance = (item.totalIn ?? 0) - (item.totalOut ?? 0);
                      const isAtMinimum = (item.minimumStock ?? 0) > 0 && balance <= (item.minimumStock ?? 0);
                      const status = recipeStatus({ item, maxQty, ready, shortageName });
                      const itemProductions = productions.filter((production) => production.outputBarcode === item.id);
                      const latest = itemProductions[0];

                      return (
                      <tr key={item.id} className={`border-b border-slate-200 last:border-none align-top transition-colors ${(item.minimumStock ?? 0) > 0 && ((item.totalIn ?? 0) - (item.totalOut ?? 0)) <= (item.minimumStock ?? 0) ? "bg-red-50" : ""}`}>
                        <td className="px-3 py-3 min-w-0">
                          <p className={`font-semibold leading-5 break-words ${isAtMinimum ? "text-red-700" : "text-slate-700"}`}>{item.name}</p>
                          <p className="mt-1 font-mono text-[10px] text-slate-400 break-all">{item.id}</p>
                          {isAtMinimum && <span className="mt-1.5 inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">وصل للحد الأدنى</span>}
                        </td>
                        <td className="px-3 py-3 min-w-0">
                          <div className="space-y-2">
                            <label className="block"><span className="mb-1 block text-[10px] text-slate-400">النوع</span><select value={item.kind ?? "raw"} onChange={(e) => confirmItemChange(item, "kind", e.target.value)} className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"><option value="raw">مادة خام</option><option value="produced">منتج مُصنَّع</option><option value="sale">منتج بيع</option></select></label>
                            <label className="block"><span className="mb-1 block text-[10px] text-slate-400">القسم الأساسي</span><select value={mainSectionOf(item)} onChange={(e) => confirmMainSectionChange(item, e.target.value as SalesChannel | "manufactured" | "")} className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"><option value="">بلا قسم</option>{mainSections.map((section) => <option key={section.value} value={section.value}>{section.label}</option>)}</select></label>
                            {mainSectionOf(item) !== "manufactured" && <label className="block"><span className="mb-1 block text-[10px] text-slate-400">القسم الفرعي</span><select value={(item.salesSections ?? [])[0] ?? ""} onChange={(e) => confirmItemChange(item, "salesSections", e.target.value)} disabled={!mainSectionOf(item)} className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"><option value="">بلا قسم فرعي</option>{sections.filter((section) => section.channel === mainSectionOf(item)).map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}</select></label>}
                          </div>
                        </td>
                        <td className="px-3 py-3 min-w-0">
                          <dl className="space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">الوحدة</dt><dd className="font-medium text-slate-700">{item.unit}</dd></div>
                            <div className="flex items-center justify-between gap-2"><dt className="text-slate-400">الرصيد</dt><dd className={`font-bold tabular-nums-auto ${isAtMinimum ? "text-red-700" : "text-slate-700"}`}>{balance.toLocaleString("en-US")}</dd></div>
                            <label className="block"><span className="mb-1 block text-[10px] text-slate-400">الحد الأدنى</span><LatinInput type="number" min="0" step="0.01" defaultValue={(item.minimumStock ?? 0) === 0 ? "" : item.minimumStock} onBlur={(e) => saveMinimumStock(item, e.target.value)} className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs tabular-nums-auto" /></label>
                          </dl>
                        </td>
                        <td className="px-3 py-3 min-w-0">
                          {fp.inputs && <div className="max-h-24 overflow-y-auto overflow-x-hidden pe-1">
                            <div className="flex flex-wrap gap-1">
                              {(item.productionRecipe ?? []).length === 0 ? (
                                <span className="text-[11px] text-slate-400">{(item.kind ?? "raw") === "raw" ? "لا تحتاج وصفة" : item.kind === "sale" ? "بيع مباشر" : "لم تُضَف مكوّنات بعد"}</span>
                              ) : (
                                (item.productionRecipe ?? []).map((l) => (
                                  <span key={l.barcode} className="text-[11px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full tabular-nums-auto whitespace-nowrap">
                                    {l.itemName} {(l.qty ?? 0).toLocaleString("en-US")} {l.unit}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>}
                          <div className="mt-2 border-t border-slate-100 pt-2 text-xs tabular-nums-auto">
                          {status === "raw" ? (
                            <span className="text-slate-500">مادة خام</span>
                          ) : status === "sale" ? (
                            <span className="text-amber-700">منتج بيع مباشر</span>
                          ) : (item.productionRecipe ?? []).length === 0 ? (
                            <span className="inline-flex items-center gap-1.5 text-red-600 font-semibold">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" />
                              يحتاج خلطة
                            </span>
                          ) : ready ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-500 shrink-0" />
                              جاهز — حتى {money(maxQty)} {item.unit}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-slate-400">
                              <span className="w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                              {shortageName ? `غير متوفر — ينقص: ${shortageName}` : "غير متوفر"}
                            </span>
                          )}
                          </div>
                        </td>
                        <td className="px-3 py-3 min-w-0">
                          <div className="space-y-2">
                            {latest ? (
                              <div className="space-y-1.5">
                                <div className="text-xs text-slate-600 tabular-nums-auto">
                                  <span className="font-semibold text-slate-800">{latest.outputQty.toLocaleString("en-US")} {latest.outputUnit}</span>
                                  <span className="text-slate-400"> · {fmtDate(latest.productionDate)}</span>
                                  {itemProductions.length > 1 && <span className="block text-[10px] text-slate-400">{itemProductions.length} عمليات مسجلة</span>}
                                </div>
                                <div className="flex items-center gap-2">
                                  {canLabel && <button onClick={() => setLabelTarget({ id: latest.outputBarcode, name: latest.outputName, productionDate: latest.productionDate, expiryDate: latest.expiryDate ?? null })} className="text-slate-400 hover:text-[#1C2D50]" title="طباعة ملصق آخر دفعة"><Printer size={13} /></button>}
                                  {canEditEntry && <button onClick={() => openEdit(latest)} className="text-slate-400 hover:text-[#1C2D50]" title="تعديل آخر عملية"><Pencil size={13} /></button>}
                                  {canDelete && <button onClick={() => setDeleteTarget(latest)} className="text-slate-400 hover:text-red-500" title="حذف آخر عملية"><Trash2 size={13} /></button>}
                                </div>
                              </div>
                            ) : <span className="text-xs text-slate-400">لا توجد عملية إنتاج</span>}
                          <div className="flex flex-wrap gap-1.5">
                            {canEditItem && (
                              <button type="button" onClick={() => openEditProduct(item)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:border-[#1C2D50] hover:text-[#1C2D50]" title="تعديل اسم المنتج">
                                <Pencil size={12} /> الاسم
                              </button>
                            )}
                            {canRecipe && (item.kind ?? "raw") !== "raw" && (
                              <button type="button"
                                onClick={() => openAddWithRecipe(item)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:border-[#1C2D50] hover:text-[#1C2D50]"
                                title="تعديل الوصفة"
                              >
                                <Pencil size={12} /> الوصفة
                              </button>
                            )}
                            {ready && canRecord && (
                              <Button size="sm" variant="secondary" onClick={() => openAddWithRecipe(item)} className="shrink-0">
                                تسجيل
                              </Button>
                            )}
                            {canDeleteItem && (
                              <button type="button" onClick={() => setDeleteProductTarget(item)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2 py-1 text-[11px] text-red-600 hover:bg-red-50" title="حذف المنتج ووصفته بالكامل">
                                <Trash2 size={12} /> حذف المنتج
                              </button>
                            )}
                          </div>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              )}
              {recipeItems.length > 0 && <div className="border-t border-slate-100 px-4 py-3"><Pagination page={safeRecipePage} totalPages={recipeTotalPages} onChange={setRecipePage} /></div>}
          </div>
        </Card>
      )}
    </>
  );
}
