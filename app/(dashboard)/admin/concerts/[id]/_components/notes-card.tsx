"use client";

import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcert, addConcertLog } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Concert } from "@/types";
import { Pencil } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** ملاحظات الحفلة ونافذة تعديلها */
export function NotesCard({ concert, fx, reload }: {
  concert: Concert;
  fx: ConcertFx;
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showEditNotes, setShowEditNotes] = useState(false);
  const [editNotes, setEditNotes] = useState("");
  const [saving, setSaving] = useState(false);
  async function handleSaveNotes() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      await updateConcert(concert.id, { notes: editNotes.trim() || null });
      await addConcertLog({ concertId: concert.id, description: "تم تحديث الملاحظات", createdBy: appUser.uid });
      showToast("تم تحديث الملاحظات");
      setShowEditNotes(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Notes */}
      <Card>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2 text-slate-500">
            <span className="text-sm font-bold text-slate-700">الملاحظات</span>
          </div>
          <button
            onClick={() => { setEditNotes(concert.notes ?? ""); setShowEditNotes(true); }}
            className="flex items-center gap-1 text-xs font-medium text-[#1C2D50] hover:text-[#111D35] bg-[#EEF1F7] hover:bg-[#D4DCE8] px-2 py-0.5 rounded-lg transition-colors"
            style={fx.editNotes ? undefined : { display: "none" }}
          >
            <Pencil size={11} />
            تعديل
          </button>
        </div>
        {concert.notes ? (
          <p className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{concert.notes}</p>
        ) : (
          <p className="text-sm text-slate-400">لا توجد ملاحظات</p>
        )}
      </Card>

      {/* Edit Notes Modal */}
      <Modal open={showEditNotes} onClose={() => setShowEditNotes(false)} title="تعديل الملاحظات">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">
              الملاحظات <span className="text-slate-400 font-normal">— اتركها فارغة لحذفها</span>
            </label>
            <textarea
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="أي ملاحظات خاصة بالحفلة..."
              rows={4}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50] resize-none"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditNotes(false)}>إلغاء</Button>
            <Button onClick={handleSaveNotes} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
