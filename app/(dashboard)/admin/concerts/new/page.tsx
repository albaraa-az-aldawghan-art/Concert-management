"use client";

/* إنشاء حفلة: البيانات والموقع والمواد وأصناف الأكل والدفعات في صفحة واحدة، مع عرض المتوفر من الخامات وتكلفتها التقديرية.
   الحقول والمنطق في _components/use-new-concert-form، وكل قسم في ملفه. */
import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { FileEdit, Save } from "lucide-react";
import { useNewConcertForm } from "./_components/use-new-concert-form";
import { ClientSection } from "./_components/client-section";
import { VenueSection } from "./_components/venue-section";
import { PaymentSection } from "./_components/payment-section";
import { ItemsSection } from "./_components/items-section";
import { FoodSection } from "./_components/food-section";
import { TeamSection } from "./_components/team-section";

function NewConcertPageInner() {
  const f = useNewConcertForm();
  const { blocked, initialLoading, loadError, draftId, handleSubmit, saving, savingDraft, request, router, handleSaveDraft } = f;

  if (blocked) {
    return (
      <p className="text-center text-slate-400 py-12">
        صلاحيتك على الحفلات «عرض فقط» — لا يمكنك إنشاء حفلة جديدة
      </p>
    );
  }

  if (initialLoading) return <p role="status" className="py-12 text-center text-slate-500">جارٍ تحميل بيانات الحفلة…</p>;
  if (loadError) return <div className="py-12 text-center space-y-3"><p role="alert">تعذّر تحميل بيانات الحفلة. أعد فتح الصفحة للمحاولة مجددًا.</p><Link href="/admin/concerts">العودة إلى الحفلات</Link></div>;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-800">{draftId ? "متابعة مسودة" : "إنشاء حفلة جديدة"}</h2>
          <p className="text-sm text-slate-500">أدخل بيانات الحفلة كاملة</p>
        </div>
        <Link href="/admin/concerts/drafts" className="shrink-0 flex items-center gap-1.5 text-sm font-semibold text-[#1C2D50] hover:underline">
          <FileEdit size={15} /> المسودات
        </Link>
      </div>

      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          // إنتر داخل حقل نصي كان يُطلق حفظ الحفلة فوراً بلا قصد —
          // يبقى الحفظ الفعلي بالضغط على الزر وحده. الملاحظات نص طويل
          // فتبقى إنتر فيها كما هي (سطر جديد).
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
          }
        }}
        noValidate
        className="space-y-5"
      >
        <fieldset disabled={saving || savingDraft} className="min-w-0 space-y-5 disabled:pointer-events-none">
        <ClientSection f={f} />

        <VenueSection f={f} />

        <PaymentSection f={f} />

        <ItemsSection f={f} />

        <FoodSection f={f} />

        <TeamSection f={f} />

        {/* ── Submit ── */}
        <div className="flex flex-wrap gap-3 justify-end">
          <Button variant="secondary" type="button" onClick={() => request(() => router.back())}>إلغاء</Button>
          <Button variant="outline" type="button" loading={savingDraft} disabled={saving} onClick={() => void handleSaveDraft()}>
            <Save size={15} /> حفظ في المسودة
          </Button>
          <Button type="submit" loading={saving} size="lg">إنشاء الحفلة</Button>
        </div>
        </fieldset>
      </form>
    </div>
  );
}

export default function NewConcertPage() {
  return (
    <Suspense fallback={
      <div className="flex justify-center items-center h-64">
        <div className="w-8 h-8 rounded-full border-4 border-[#1C2D50] border-t-transparent animate-spin" />
      </div>
    }>
      <NewConcertPageInner />
    </Suspense>
  );
}

