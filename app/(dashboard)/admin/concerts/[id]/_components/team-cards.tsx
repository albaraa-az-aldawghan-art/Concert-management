"use client";

import { useState } from "react";
import { updateConcert } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Concert, AppUser } from "@/types";
import { Pencil } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** المشرفون والموظفون المسندون للحفلة، ونافذتا تعديلهم */
export function TeamCards({ concert, fx, supervisors, employees, allSupervisors, allEmployees, reload }: {
  concert: Concert;
  fx: ConcertFx;
  supervisors: AppUser[];
  employees: AppUser[];
  allSupervisors: AppUser[];
  allEmployees: AppUser[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [showEditSupervisors, setShowEditSupervisors] = useState(false);
  const [showEditEmployees, setShowEditEmployees] = useState(false);
  const [editSupervisorIds, setEditSupervisorIds] = useState<string[]>([]);
  const [editEmployeeIds, setEditEmployeeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  async function handleSaveSupervisors() {
    if (!concert) return;
    if (editSupervisorIds.length === 0) { showToast("يرجى اختيار مشرف واحد على الأقل", "error"); return; }
    setSaving(true);
    try {
      await updateConcert(concert.id, { supervisorIds: editSupervisorIds });
      showToast("تم تحديث المشرفين");
      setShowEditSupervisors(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEmployees() {
    if (!concert) return;
    setSaving(true);
    try {
      await updateConcert(concert.id, { employeeIds: editEmployeeIds });
      showToast("تم تحديث الموظفين");
      setShowEditEmployees(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Supervisors & Employees */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-800">المشرفون ({supervisors.length})</h3>
            {fx.assignSup && (
              <Button size="sm" variant="outline" onClick={() => { setEditSupervisorIds(concert.supervisorIds ?? []); setShowEditSupervisors(true); }}>
                <Pencil size={13} /> تعديل
              </Button>
            )}
          </div>
          {supervisors.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد مشرفون</p>
          ) : (
            <div className="space-y-2">
              {supervisors.map((s) => (
                <div key={s.uid} className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-[#D4DCE8] flex items-center justify-center text-[#1C2D50] text-xs font-bold">
                    {s.name.charAt(0)}
                  </div>
                  <span className="text-sm text-slate-700">{s.name}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-800">الموظفون ({employees.length})</h3>
            {fx.assignEmp && (
              <Button size="sm" variant="outline" onClick={() => { setEditEmployeeIds(concert.employeeIds ?? []); setShowEditEmployees(true); }}>
                <Pencil size={13} /> تعديل
              </Button>
            )}
          </div>
          {employees.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد موظفون</p>
          ) : (
            <div className="space-y-2">
              {employees.map((e) => (
                <div key={e.uid} className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-full bg-green-100 flex items-center justify-center text-green-700 text-xs font-bold">
                    {e.name.charAt(0)}
                  </div>
                  <span className="text-sm text-slate-700">{e.name}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Edit Supervisors Modal */}
      <Modal open={showEditSupervisors} onClose={() => setShowEditSupervisors(false)} title="تعديل المشرفين">
        <div className="space-y-4">
          {allSupervisors.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد مشرفون مسجلون</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {allSupervisors.map((s) => {
                const selected = editSupervisorIds.includes(s.uid);
                return (
                  <button
                    key={s.uid}
                    type="button"
                    onClick={() => setEditSupervisorIds((prev) =>
                      selected ? prev.filter((id) => id !== s.uid) : [...prev, s.uid]
                    )}
                    className={`flex items-center gap-3 p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                      selected ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <div className="w-7 h-7 rounded-full bg-[#D4DCE8] flex items-center justify-center text-[#1C2D50] text-xs font-bold shrink-0">
                      {s.name.charAt(0)}
                    </div>
                    {s.name}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditSupervisors(false)}>إلغاء</Button>
            <Button onClick={handleSaveSupervisors} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>

      {/* Edit Employees Modal */}
      <Modal open={showEditEmployees} onClose={() => setShowEditEmployees(false)} title="تعديل الموظفين">
        <div className="space-y-4">
          {allEmployees.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد موظفون مسجلون</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {allEmployees.map((e) => {
                const selected = editEmployeeIds.includes(e.uid);
                return (
                  <button
                    key={e.uid}
                    type="button"
                    onClick={() => setEditEmployeeIds((prev) =>
                      selected ? prev.filter((id) => id !== e.uid) : [...prev, e.uid]
                    )}
                    className={`flex items-center gap-3 p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                      selected ? "border-green-500 bg-green-50 text-green-700" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <div className="w-7 h-7 rounded-full bg-green-100 flex items-center justify-center text-green-700 text-xs font-bold shrink-0">
                      {e.name.charAt(0)}
                    </div>
                    {e.name}
                  </button>
                );
              })}
            </div>
          )}
          <p className="text-xs text-slate-400">اختياري — يمكن ترك الموظفين فارغاً</p>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditEmployees(false)}>إلغاء</Button>
            <Button onClick={handleSaveEmployees} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
