"use client";

/* تفاصيل الحفلة: التعديل والمواد والأكل والدفعات والمصروفات وخطوات التنفيذ وسجل التغييرات.
   كل قسم في _components بنوافذه وحالته، والصفحة تحمّل البيانات وتجمعها. */
import { useState } from "react";
import { useParams } from "next/navigation";
import dynamic from "next/dynamic";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcert, addConcertLog, setConcertLocation } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import type { Concert, ConcertLocation } from "@/types";
import { normalizeStatus } from "@/lib/concert-status";
import { useConcertData } from "./_components/use-concert-data";
import { concertPermissions } from "./_components/permissions";
import { ConcertHeader } from "./_components/concert-header";
import { WorkflowCard } from "./_components/workflow-card";
import { InfoCards } from "./_components/info-cards";
import { CostSummaryCards } from "./_components/cost-summary-cards";
import { ClientCard } from "./_components/client-card";
import { NotesCard } from "./_components/notes-card";
import { PaymentCard } from "./_components/payment-card";
import { TeamCards } from "./_components/team-cards";
import { ItemsCard } from "./_components/items-card";
import { FoodCard } from "./_components/food-card";
import { ExpensesTableCard } from "./_components/expenses-table-card";
import { RawCostCard } from "./_components/raw-cost-card";
import { MissingCard } from "./_components/missing-card";
import { LogCard } from "./_components/log-card";

const LocationPickerDynamic = dynamic(
  () => import("@/components/map/LocationPicker").then((m) => m.LocationPicker),
  { ssr: false, loading: () => <div className="h-72 bg-slate-100 rounded-xl animate-pulse" /> }
);

export default function AdminConcertDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { showToast } = useToast();
  const { appUser, feat } = useAuth();
  const data = useConcertData(id);
  const { concert, loading, reload, expenses } = data;
  /* الموقع يُفتح من بطاقته ومن خطوة «تحديد الموقع» في سير العمل */
  const [showEditLocation, setShowEditLocation] = useState(false);
  const [editLocation, setEditLocation] = useState<ConcertLocation | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSaveLocation() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      /* التحديد يمرّ بمسار الخطوة — هو من يسجّلها في السجل، فلا يُكتب
         سطران لعملية واحدة. والإزالة تعديل حقل لا خطوة، فتبقى كما هي. */
      if (editLocation) {
        await setConcertLocation(concert.id, editLocation);
      } else {
        await updateConcert(concert.id, { location: null } as Partial<Concert>);
        await addConcertLog({ concertId: concert.id, description: "تم إزالة الموقع", createdBy: appUser.uid });
      }
      showToast("تم تحديث الموقع");
      setShowEditLocation(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  /** يفتح نافذة الموقع بموقع الحفلة الحالي */
  function openLocation() {
    setEditLocation(concert?.location ?? null);
    setShowEditLocation(true);
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-8 h-8 rounded-full border-4 border-[#1C2D50] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!concert) {
    return <div className="text-center py-12 text-slate-400">الحفلة غير موجودة</div>;
  }

  const { fx, ff, canDispense, hasAnyPower } = concertPermissions(feat);

  /* فواتير المصروفات — تُدخَل للحفلة المؤكدة أو المكتملة فقط. فاتورة
     السيارة كثيراً ما تصل بعد انتهاء الحفلة، فحصرها في «مؤكدة» يعطّل العمل. */
  const expenseStatus = normalizeStatus(concert.status);
  const expenseStageOk = expenseStatus === "confirmed" || expenseStatus === "completed";
  const canAddExpense = fx.expAdd && expenseStageOk;
  const expenseGateReason =
    expenseStatus === "planned" ? "تُضاف بعد تأكيد الحفلة"
    : expenseStatus === "cancelled" ? "الحفلة ملغاة"
    : "لا صلاحية للإضافة";
  const externalResourceExpense = concert.externalItemsCost ?? 0;
  const expensesTotal = expenses.reduce((s, e) => s + (e.amount ?? 0), 0) + externalResourceExpense;

  // Safety net for pure-view roles: block any button that slipped past the
  // per-feature rendering below.
  function blockIfViewOnly(e: React.MouseEvent) {
    if (hasAnyPower || appUser?.role !== "custom") return;
    const btn = (e.target as HTMLElement).closest("button");
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      showToast("صلاحيتك على الحفلات «عرض فقط»", "error");
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-5" onClickCapture={blockIfViewOnly}>
      <ConcertHeader concert={concert} fx={fx} kitchenOrder={data.kitchenOrder} setKitchenOrder={data.setKitchenOrder}
        warehouseOrder={data.warehouseOrder} setWarehouseOrder={data.setWarehouseOrder} costOutgoing={data.costOutgoing} reload={reload} />
      <WorkflowCard concert={concert} fx={fx} ff={ff} reload={reload} onEditLocation={openLocation} />
      <InfoCards concert={concert} fx={fx} supervisors={data.supervisors} employees={data.employees} reload={reload} onEditLocation={openLocation} />
      <CostSummaryCards concert={concert} fx={fx} expenses={data.expenses} expenseTypes={data.expenseTypes}
        canAddExpense={canAddExpense} expenseGateReason={expenseGateReason} expensesTotal={expensesTotal} reload={reload} />
      <ClientCard concert={concert} fx={fx} setConcert={data.setConcert} reload={reload} />
      <NotesCard concert={concert} fx={fx} reload={reload} />
      <PaymentCard concert={concert} fx={fx} ff={ff} payments={data.payments} reload={reload} />
      <TeamCards concert={concert} fx={fx} supervisors={data.supervisors} employees={data.employees}
        allSupervisors={data.allSupervisors} allEmployees={data.allEmployees} reload={reload} />
      <ItemsCard concert={concert} fx={fx} items={data.items} warehouseItems={data.warehouseItems} reload={reload} />
      <FoodCard concert={concert} fx={fx} concertFood={data.concertFood} sections={data.sections} packages={data.packages}
        costItems={data.costItems} setCostItems={data.setCostItems} costUnits={data.costUnits} costOutgoing={data.costOutgoing}
        allConcerts={data.allConcerts} allFood={data.allFood} allOutgoing={data.allOutgoing} reload={reload} />
      <ExpensesTableCard concert={concert} fx={fx} ff={ff} expenses={data.expenses} expensesTotal={expensesTotal}
        externalResourceExpense={externalResourceExpense} reload={reload} />
      <RawCostCard concert={concert} costOutgoing={data.costOutgoing} setCostOutgoing={data.setCostOutgoing}
        costItems={data.costItems} costDepartments={data.costDepartments} canDispense={canDispense} />
      <MissingCard missing={data.missing} />
      <LogCard concert={concert} fx={fx} logs={data.logs} />

      {/* Edit Location Modal */}
      <Modal open={showEditLocation} onClose={() => setShowEditLocation(false)} title="تعديل الموقع">
        <div className="space-y-4">
          <LocationPickerDynamic value={editLocation} onChange={setEditLocation} />
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditLocation(false)}>إلغاء</Button>
            <Button onClick={handleSaveLocation} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
