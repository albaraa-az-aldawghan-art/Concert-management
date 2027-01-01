"use client";

import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { addConcertLog } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { ConfirmModal } from "@/components/ui/modal";
import { Concert, ConcertExpense } from "@/types";
import { Actor } from "@/components/ui/actor";
import { deleteConcertExpense } from "@/lib/firestore/expenses";
import { Trash2, Receipt } from "lucide-react";
import type { ConcertFx, ConcertFf } from "./permissions";

/** جدول فواتير مصاريف الحفلة وحذفها */
export function ExpensesTableCard({ concert, fx, ff, expenses, expensesTotal, externalResourceExpense, reload }: {
  concert: Concert;
  fx: ConcertFx;
  ff: ConcertFf;
  expenses: ConcertExpense[];
  expensesTotal: number;
  externalResourceExpense: number;
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState<ConcertExpense | null>(null);
  const [saving, setSaving] = useState(false);
  async function handleDeleteExpense() {
    if (!deleteExpenseTarget || !appUser || !concert) return;
    setSaving(true);
    try {
      await deleteConcertExpense(deleteExpenseTarget);
      await addConcertLog({
        concertId: concert.id,
        description: `حُذفت فاتورة ${deleteExpenseTarget.type} بمبلغ ${deleteExpenseTarget.amount.toLocaleString("en-US")} ريال`,
        createdBy: appUser.uid,
      });
      showToast("تم حذف الفاتورة");
      setDeleteExpenseTarget(null);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* فواتير مصاريف الحفلة */}
      {fx.expView && (expenses.length > 0 || externalResourceExpense > 0) && (
        <Card>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-bold text-slate-800 flex items-center gap-2">
              <Receipt size={16} className="text-[#1C2D50]" />
              مصاريف الحفلة ({expenses.length + (externalResourceExpense > 0 ? 1 : 0)})
            </h3>
            {ff.expAmount && (
              <span className="font-bold text-[#1C2D50] tabular-nums-auto">
                {expensesTotal.toLocaleString("en-US")} ريال
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="data-table w-full text-sm">
              <thead>
                <tr className="text-right text-xs text-slate-500 border-b border-slate-100">
                  {ff.expType && <th className="py-2 px-2 font-semibold">النوع</th>}
                  {ff.expSupplier && <th className="py-2 px-2 font-semibold">المورّد / الوصف</th>}
                  {ff.expDate && <th className="py-2 px-2 font-semibold">التاريخ</th>}
                  {ff.expAmount && <th className="py-2 px-2 font-semibold">المبلغ</th>}
                  {ff.expActor && <th className="py-2 px-2 font-semibold">من سجّلها</th>}
                  {fx.expDelete && <th className="py-2 px-2"></th>}
                </tr>
              </thead>
              <tbody>
                {externalResourceExpense > 0 && (
                  <tr className="border-b border-slate-50 bg-amber-50/40">
                    {ff.expType && <td className="py-2 px-2 font-medium text-slate-800">استئجار موارد خارجية</td>}
                    {ff.expSupplier && <td className="py-2 px-2 text-slate-500 text-xs">مشتق تلقائيًا من الموارد الخارجية المسجلة للحفلة</td>}
                    {ff.expDate && <td className="py-2 px-2 text-slate-400">—</td>}
                    {ff.expAmount && <td className="py-2 px-2 tabular-nums-auto font-semibold text-[#1C2D50]">{externalResourceExpense.toLocaleString("en-US")} ريال</td>}
                    {ff.expActor && <td className="py-2 px-2 text-xs text-slate-400">تلقائي</td>}
                    {fx.expDelete && <td className="py-2 px-2"></td>}
                  </tr>
                )}
                {expenses.map((e) => (
                  <tr key={e.id} className="border-b border-slate-50 last:border-none">
                    {ff.expType && <td className="py-2 px-2 font-medium text-slate-800">{e.type}{e.voucherId&&<a className="block text-xs text-blue-600" href="/admin/finances/expenses">مرتبط بسند صرف - إدارة وتسوية</a>}</td>}
                    {ff.expSupplier && (
                      <td className="py-2 px-2 text-slate-500 text-xs">
                        {[e.supplierName, e.description].filter(Boolean).join(" — ") || "—"}
                      </td>
                    )}
                    {ff.expDate && <td className="py-2 px-2 tabular-nums-auto text-slate-500">{e.invoiceDate}</td>}
                    {ff.expAmount && (
                      <td className="py-2 px-2 tabular-nums-auto font-semibold text-[#1C2D50]">
                        {e.amount.toLocaleString("en-US")} ريال
                        {e.vatIncluded && <span className="block text-[10px] font-normal text-slate-400">شامل الضريبة</span>}
                      </td>
                    )}
                    {ff.expActor && (
                      <td className="py-2 px-2 text-xs text-slate-400">
                        <Actor uid={e.createdBy} showIcon={false} />
                      </td>
                    )}
                    {fx.expDelete && (
                      <td className="py-2 px-2">
                        {!e.voucherId&&<button onClick={() => setDeleteExpenseTarget(e)} className="text-slate-400 hover:text-red-500 transition-colors">
                          <Trash2 size={13} />
                        </button>}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <ConfirmModal
        open={!!deleteExpenseTarget}
        onClose={() => setDeleteExpenseTarget(null)}
        onConfirm={handleDeleteExpense}
        title="حذف الفاتورة"
        message={`سيُخصم ${deleteExpenseTarget?.amount.toLocaleString("en-US")} ريال من مصاريف الحفلة. متابعة؟`}
        confirmLabel="حذف"
        loading={saving}
      />
    </>
  );
}
