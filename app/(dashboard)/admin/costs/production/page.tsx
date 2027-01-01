"use client";

/* الإنتاج: دمج الخامات في خلطة جاهزة لها باركود وتكلفة وحدة محسوبة.
   الجدول والنافذة ونوافذ المنتج في _components، والصفحة تحمّل البيانات وتجمعها. */
import { useEffect, useState } from "react";
import { FeatureGate } from "@/components/ui/feature-gate";
import { useAuth } from "@/contexts/AuthContext";
import { getCostItems, getCostProductions, getCostSettings } from "@/lib/firestore/costs";
import { BarcodeLabelModal } from "@/components/ui/barcode-label-modal";
import { Button } from "@/components/ui/button";
import { CostItemsExportDialog } from "@/components/ui/cost-items-export-dialog";
import { PRODUCT_COLUMNS, RECIPE_COLUMNS } from "@/lib/server/export-columns";
import { CostItem, CostProduction, SalesSection } from "@/types";
import { getSalesSections } from "@/lib/firestore/sales";
import { Plus, FlaskConical, FileSpreadsheet } from "lucide-react";
import { useProductionForm } from "./_components/use-production-form";
import { RecipesTable } from "./_components/recipes-table";
import { ProductionModal } from "./_components/production-modal";
import { ProductModals } from "./_components/product-modals";

function CostsProductionPageInner() {
  const { appUser, can, feat } = useAuth();
  const isAdmin = appUser?.role === "admin";
  const hasCosts = isAdmin || can("costs");
  const canRecord = isAdmin || feat("costs", "prod_add");
  const canView = isAdmin || feat("costs", "prod_view");
  const canEditEntry = isAdmin || feat("costs", "prod_edit");
  const canRecipe = isAdmin || feat("costs", "prod_recipe");
  const canEditItem = isAdmin || feat("costs", "item_edit");
  const canDeleteItem = isAdmin || feat("costs", "item_delete");
  const canLabel = isAdmin || feat("costs", "prod_label");
  const canExport = isAdmin || feat("costs", "export");
  const [exportScope, setExportScope] = useState<"products" | "recipes" | null>(null);
  const canDelete = isAdmin || feat("costs", "prod_delete");
  const fp = {
    inputs: isAdmin || feat("costs", "prf_inputs"),
  };

  const [items, setItems] = useState<CostItem[]>([]);
  const [productions, setProductions] = useState<CostProduction[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<CostProduction | null>(null);
  const [editProductTarget, setEditProductTarget] = useState<CostItem | null>(null);
  const [editProductName, setEditProductName] = useState("");
  const [deleteProductTarget, setDeleteProductTarget] = useState<CostItem | null>(null);
  /* أقسام البيع: تُختار مع الإنتاج لا في خطوة لاحقة تُنسى */
  const [sections, setSections] = useState<SalesSection[]>([]);
  const [units, setUnits] = useState<string[]>([]);
  const [labelTarget, setLabelTarget] = useState<
    { id: string; name: string; productionDate?: string | null; expiryDate?: string | null } | null
  >(null);

  const pageAllowed = hasCosts && (canView || canRecord);
  useEffect(() => {
    if (pageAllowed) void load();
  }, [pageAllowed, canView, canRecord]); // eslint-disable-line react-hooks/exhaustive-deps

  async function load() {
    const [i, p, st, sec] = await Promise.all([
      getCostItems(),
      canView ? getCostProductions().catch(() => [] as CostProduction[]) : [],
      getCostSettings().catch(() => ({ units: [], departments: [] })),
      getSalesSections().catch(() => [] as SalesSection[]),
    ]);
    setItems(i);
    setProductions(p);
    setUnits(st.units);
    setSections(sec);
  }

  const form = useProductionForm({ items, setItems, units, load, setLabelTarget });

  function openEditProduct(item: CostItem) {
    setEditProductTarget(item);
    setEditProductName(item.name);
  }

  if (!pageAllowed) {
    return <p className="text-center text-slate-400 py-12">غير مصرح لك بالوصول لهذه الصفحة</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">المنتجات والوصفات القياسية</h2>
          {canView && <p className="text-sm text-slate-500">{productions.length} عملية إنتاج مسجّلة</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {canView && canExport && <><Button variant="outline" onClick={() => setExportScope("products")}><FileSpreadsheet size={16} /> تصدير المنتجات</Button><Button variant="outline" onClick={() => setExportScope("recipes")}><FileSpreadsheet size={16} /> تصدير الوصفات</Button></>}
          {canRecord && <Button onClick={form.openAdd}><Plus size={16} /> تسجيل إنتاج</Button>}
        </div>
      </div>

      <div className="flex items-start gap-2.5 bg-[#EEF1F7] border border-[#D4DCE8] rounded-xl px-4 py-3 text-xs text-[#1C2D50] leading-relaxed">
        <FlaskConical size={15} className="shrink-0 mt-0.5" />
        <p>
          تسجيل الإنتاج يخصم المواد الخام من المخزون ويضيف الصنف الجاهز إليه
          <b> بتكلفة مدخلاته</b> — فيصير متوسط سعره صادقاً، ومنه تُحسب تكلفة أصناف الأكل المرتبطة به.
        </p>
      </div>

      <RecipesTable items={items} setItems={setItems} productions={productions} sections={sections} producibility={form.producibility} fp={fp}
        canView={canView} canLabel={canLabel} canEditEntry={canEditEntry} canDelete={canDelete} canEditItem={canEditItem} canDeleteItem={canDeleteItem} canRecipe={canRecipe} canRecord={canRecord}
        openEdit={form.openEdit} openAddWithRecipe={form.openAddWithRecipe} setLabelTarget={setLabelTarget}
        setDeleteTarget={setDeleteTarget} openEditProduct={openEditProduct} setDeleteProductTarget={setDeleteProductTarget} />

      <ProductionModal form={form} items={items} sections={sections} units={units} canView={canView} canRecord={canRecord} canRecipe={canRecipe} />

      <CostItemsExportDialog
        open={canView && exportScope === "products"}
        onClose={() => setExportScope(null)}
        scope="products"
        columns={PRODUCT_COLUMNS}
        title="تصدير المنتجات إلى إكسل"
        filename="المنتجات.xlsx"
        items={items}
        sections={sections}
      />
      <CostItemsExportDialog
        open={canView && exportScope === "recipes"}
        onClose={() => setExportScope(null)}
        scope="recipes"
        columns={RECIPE_COLUMNS}
        title="تصدير الوصفات القياسية إلى إكسل"
        filename="الوصفات القياسية.xlsx"
        items={items}
        sections={sections}
      />

      {/* ملصق باركود المُنتَج — يُلصق على الخلطة بعد تجهيزها */}
      <BarcodeLabelModal open={!!labelTarget} onClose={() => setLabelTarget(null)} item={labelTarget} />

      <ProductModals editProductTarget={editProductTarget} setEditProductTarget={setEditProductTarget}
        editProductName={editProductName} setEditProductName={setEditProductName}
        deleteProductTarget={deleteProductTarget} setDeleteProductTarget={setDeleteProductTarget}
        deleteTarget={deleteTarget} setDeleteTarget={setDeleteTarget} setItems={setItems}
        output={form.output} setOutput={form.setOutput} load={load} canView={canView} />
    </div>
  );
}

export default function CostsProductionPage() {
  return (
    <FeatureGate feature="production" name="الإنتاج">
      <CostsProductionPageInner />
    </FeatureGate>
  );
}
