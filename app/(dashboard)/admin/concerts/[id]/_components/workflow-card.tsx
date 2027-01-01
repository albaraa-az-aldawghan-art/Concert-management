"use client";

import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { addConcertLog, markConcertAsPaid, runWorkflowStep, undoWorkflowStep, confirmWarehouseReturn, undoWarehouseReturn } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/modal";
import { Concert } from "@/types";
import { Actor } from "@/components/ui/actor";
import { formatDateTime } from "@/lib/utils";
import { normalizeStatus, operationalStage } from "@/lib/concert-status";
import { CheckCircle2, Check } from "lucide-react";
import type { ConcertFx, ConcertFf } from "./permissions";

/** سير عمل الحفلة: خطوات التشغيل وتنفيذها والتراجع عنها، ثم التسوية المالية */
export function WorkflowCard({ concert, fx, ff, reload, onEditLocation }: {
  concert: Concert;
  fx: ConcertFx;
  ff: ConcertFf;
  reload: () => Promise<void>;
  onEditLocation: () => void;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [paidSaving, setPaidSaving] = useState(false);
  /* سير العمل: مفتاح الخطوة الجارية، وهدف التراجع المنتظر تأكيده */
  const [wfBusy, setWfBusy] = useState<string | null>(null);
  const [undoTarget, setUndoTarget] = useState<{ flag: string; label: string } | null>(null);
  /* ── سير العمل: تنفيذ خطوة والتراجع عنها ─────────────────────
     الخطوة الثانية موقع حقيقي لا علامة، فزرّها يفتح الخريطة بدل أن
     يختلق إحداثيات. والسادسة عند الموارد ولها مسارها لأنها تحرّك المخزون. */
  async function runStep(flag: string) {
    if (!concert) return;
    if (flag === "location") {
      onEditLocation();
      return;
    }
    setWfBusy(flag);
    try {
      if (flag === "warehouseReturn") await confirmWarehouseReturn(concert.id, appUser?.uid ?? "");
      else await runWorkflowStep(concert.id, flag);
      showToast("تم تنفيذ الخطوة");
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "تعذّر تنفيذ الخطوة", "error");
    } finally {
      setWfBusy(null);
    }
  }

  async function handleUndoStep() {
    if (!concert || !undoTarget) return;
    setWfBusy(undoTarget.flag);
    try {
      if (undoTarget.flag === "warehouseReturn") await undoWarehouseReturn(concert.id);
      else await undoWorkflowStep(concert.id, undoTarget.flag);
      showToast("تم التراجع عن الخطوة");
      setUndoTarget(null);
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : "تعذّر التراجع", "error");
    } finally {
      setWfBusy(null);
    }
  }

  async function handleMarkAsPaid() {
    if (!concert || !appUser) return;
    setPaidSaving(true);
    try {
      await markConcertAsPaid(concert.id, appUser.uid);
      await addConcertLog({ concertId: concert.id, description: "تم تأكيد التسوية المالية — الحفلة مكتملة بالكامل", createdBy: appUser.uid });
      showToast("تم تأكيد التسوية المالية");
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setPaidSaving(false);
    }
  }

  return (
    <>
      {fx.stages && (() => {
        const stage = operationalStage(concert);
        const isCancelled = normalizeStatus(concert.status) === "cancelled";
        /* الخطوة السادسة ليست من خطوات المشرف: يفعلها الموارد وهي وحدها
           التي تحرّك المخزون فعلاً، فتُعرض بعدها لا بينها */
        const confirmStep = {
          flag: "warehouseReturn" as const,
          label: "تأكيد الموارد استلام المواد",
          done: !!concert.warehouseReturnConfirmed,
          by: concert.warehouseReturnConfirmedBy ?? null,
          at: concert.warehouseReturnConfirmedAt ?? null,
        };
        const rows = [...stage.steps, confirmStep];
        const canRun  = fx.wfRun  && !isCancelled;
        const canUndo = fx.wfUndo && !isCancelled;

        return (
          <Card>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-slate-800">سير عمل الحفلة</h3>
              <span className="text-xs font-semibold text-slate-500">
                {concert.warehouseReturnConfirmed ? "اكتمل التشغيل ✓" : `${stage.done} من ${stage.steps.length}`}
              </span>
            </div>

            {/* قائمة إنجاز خطوات المشرف — مشتقة من العلامات المحفوظة لا من الحالة.
                ومن يملك «تنفيذ أي خطوة» يحرّكها من هنا بلا انتظار أحد. */}
            <div className="space-y-1">
              {rows.map((s, i) => {
                const isConfirm = s.flag === "warehouseReturn";
                const implied = "implied" in s ? s.implied : false;
                /* التراجع عن خطوة مُستنتَجة عبث: هي خضراء بسبب خطوة بعدها،
                   ومحوُها لا يغيّر شيئاً حتى تُمحى تلك */
                const undoable = s.done && !implied;
                return (
                  <div key={s.flag} className={`flex items-center gap-3 rounded-xl px-2 py-2 ${
                    isConfirm ? "bg-slate-50/70 mt-2" : ""
                  }`}>
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center border-2 shrink-0 ${
                      s.done
                        ? implied ? "bg-white border-green-400" : "bg-green-500 border-green-500"
                        : "bg-white border-slate-200"
                    }`}>
                      {s.done
                        ? <Check size={12} className={implied ? "text-green-500" : "text-white"} />
                        : <span className="text-[10px] font-bold text-slate-400">{i + 1}</span>}
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className={`text-sm ${s.done ? "text-slate-700 font-medium" : "text-slate-400"}`}>{s.label}</p>
                      {ff.wfActor && s.done && (
                        <p className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2">
                          {implied
                            ? <span className="text-amber-600">مُستنتَجة من خطوة بعدها — لم تُسجَّل بذاتها</span>
                            : <>
                                <Actor uid={s.by} prefix="نفّذها" />
                                {s.at && <span className="tabular-nums-auto">{formatDateTime(s.at)}</span>}
                              </>}
                        </p>
                      )}
                      {s.flag === "location" && s.done && !concert.location && (
                        <p className="text-[11px] text-amber-600">لم يُحدَّد الموقع على الخريطة بعد</p>
                      )}
                    </div>

                    {(canRun || canUndo) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {!s.done && canRun && (
                          <button
                            onClick={() => runStep(s.flag)}
                            disabled={wfBusy !== null}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#1C2D50] text-white hover:bg-[#152340] disabled:opacity-40 transition-colors"
                          >
                            {wfBusy === s.flag ? "…" : "تنفيذ"}
                          </button>
                        )}
                        {undoable && canUndo && (
                          <button
                            onClick={() => setUndoTarget({ flag: s.flag, label: s.label })}
                            disabled={wfBusy !== null}
                            className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-slate-200 text-slate-500 hover:border-red-300 hover:text-red-600 disabled:opacity-40 transition-colors"
                          >
                            تراجع
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {canRun && (
              <p className="mt-2 text-[11px] text-slate-400">
                تنفيذ خطوة يستكمل ما قبلها · والتراجع عنها يُسقط ما بعدها
              </p>
            )}

            {!isCancelled && (
              <div className="mt-3 rounded-xl px-4 py-2.5 text-xs bg-[#EEF1F7] border border-[#D4DCE8] text-[#1C2D50] font-semibold">
                {concert.warehouseReturnConfirmed
                  ? "تم استلام كل المواد من الحفلة"
                  : stage.next
                    ? `الخطوة التالية: ${stage.next}`
                    : "بانتظار تأكيد مدير الموارد لاستلام المواد"}
              </div>
            )}

            {/* التسوية المالية — لم تعد مرهونة بمرحلة وسيطة، وإلا تعذّر إغلاق
                أي حفلة (ومنها الحفلات بلا مواد أصلاً) */}
            {!concert.isPaid && !isCancelled && (
              <div className="mt-4 border-t border-slate-100 pt-4">
                <p className="text-xs font-semibold text-slate-500 mb-2">الخطوة التالية — التسوية المالية</p>
                {!concert.warehouseReturnConfirmed && stage.done > 0 && (
                  <p className="text-xs text-orange-600 mb-2">⚠ لم يُؤكَّد استلام مواد الحفلة من المشرف بعد</p>
                )}
                <Button onClick={handleMarkAsPaid} loading={paidSaving} disabled={!fx.markPaid} className="w-full gap-2">
                  <CheckCircle2 size={16} />
                  تأكيد التسوية المالية وإغلاق الحفلة
                </Button>
              </div>
            )}
            {concert.isPaid && (
              <div className="mt-4 border-t border-green-100 pt-4 flex items-center gap-2 text-green-600 text-sm font-semibold">
                <CheckCircle2 size={16} />
                الحفلة مكتملة بالكامل ✓
              </div>
            )}
          </Card>
        );
      })()}

      {/* التراجع عن خطوة — تُذكر عواقبه قبل تنفيذه لا بعده */}
      <ConfirmModal
        open={!!undoTarget}
        onClose={() => setUndoTarget(null)}
        onConfirm={handleUndoStep}
        title={`التراجع عن: ${undoTarget?.label ?? ""}`}
        message={
          undoTarget?.flag === "warehouseReturn"
            ? "سيُعاد حجز المواد التي أُرجعت للمخزون عند التأكيد. إن كانت قد حُجزت لحفلة أخرى بعد إرجاعها، سيُرفض التراجع ويُذكر اسم المادة."
            : "ستسقط معها كل خطوة بعدها — الخطوات متسلسلة، فلا يبقى «سُلّمت للموارد» بعد إلغاء ما قبلها."
        }
        confirmLabel="تراجع"
        loading={wfBusy !== null}
      />
    </>
  );
}
