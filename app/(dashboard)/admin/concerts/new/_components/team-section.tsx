"use client";

import { Card } from "@/components/ui/card";
import type { NewConcertForm } from "./use-new-concert-form";

/** المشرفون والموظفون المسندون للحفلة */
export function TeamSection({ f }: { f: NewConcertForm }) {
  const { supervisors, employees, form, toggleSupervisor, toggleEmployee } = f;
  return (
    <>
        {/* ── Supervisors ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-4">
            المشرفون <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </h3>
          {supervisors.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد مشرفون مسجلون</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {supervisors.map((sup) => (
                <button key={sup.uid} type="button" onClick={() => toggleSupervisor(sup.uid)}
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                    form.supervisorIds.includes(sup.uid)
                      ? "border-[#1C2D50] bg-[#EEF1F7] text-[#1C2D50]"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}>
                  <div className="w-7 h-7 rounded-full bg-[#D4DCE8] flex items-center justify-center text-[#1C2D50] text-xs font-bold shrink-0">
                    {sup.name.charAt(0)}
                  </div>
                  {sup.name}
                </button>
              ))}
            </div>
          )}
        </Card>

        {/* ── Employees ── */}
        <Card>
          <h3 className="font-bold text-slate-700 mb-1">الموظفون</h3>
          <p className="text-xs text-slate-400 mb-4">اختياري — يمكن للمشرف إضافتهم لاحقاً</p>
          {employees.length === 0 ? (
            <p className="text-sm text-slate-400">لا يوجد موظفون مسجلون</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {employees.map((emp) => (
                <button key={emp.uid} type="button" onClick={() => toggleEmployee(emp.uid)}
                  className={`flex items-center gap-3 p-3 rounded-xl border-2 text-sm font-medium transition-all ${
                    form.employeeIds.includes(emp.uid)
                      ? "border-green-500 bg-green-50 text-green-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}>
                  <div className="w-7 h-7 rounded-full bg-green-100 flex items-center justify-center text-green-700 text-xs font-bold shrink-0">
                    {emp.name.charAt(0)}
                  </div>
                  {emp.name}
                </button>
              ))}
            </div>
          )}
        </Card>
    </>
  );
}
