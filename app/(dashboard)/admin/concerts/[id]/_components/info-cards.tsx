"use client";

import { riyadhDateString } from "@/lib/event-date";
import { LatinInput } from "@/components/ui/latin-input";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcert, addConcertLog } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Concert, AppUser } from "@/types";
import { formatDate, formatTime } from "@/lib/utils";
import { Calendar, MapPin, Users, Pencil, BadgeDollarSign, CalendarDays, Building2, Navigation, UsersRound } from "lucide-react";
import { Timestamp } from "firebase/firestore";
import type { ConcertFx } from "./permissions";

/** بطاقات بيانات الحفلة: التاريخ والسعر والموقع والمكان وعدد الأشخاص والفريق، ونوافذ تعديلها */
export function InfoCards({ concert, fx, supervisors, employees, reload, onEditLocation }: {
  concert: Concert;
  fx: ConcertFx;
  supervisors: AppUser[];
  employees: AppUser[];
  reload: () => Promise<void>;
  onEditLocation: () => void;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showEditPrice, setShowEditPrice] = useState(false);
  const [editPrice, setEditPrice] = useState("");
  const [showEditDate, setShowEditDate] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [showEditVenueName, setShowEditVenueName] = useState(false);
  const [editVenueName, setEditVenueName] = useState("");
  const [showEditPeopleCount, setShowEditPeopleCount] = useState(false);
  const [editPeopleCount, setEditPeopleCount] = useState("");
  const [saving, setSaving] = useState(false);
  async function handleSavePrice() {
    if (!concert || !appUser) return;
    const price = parseFloat(editPrice);
    if (isNaN(price) || price <= 0) { showToast("يرجى إدخال سعر صحيح", "error"); return; }
    setSaving(true);
    try {
      const oldPrice = concert.price;
      await updateConcert(concert.id, { price });
      await addConcertLog({
        concertId: concert.id,
        description: `تم تغيير سعر الحفلة من ${oldPrice?.toLocaleString("en-US")} ريال إلى ${price.toLocaleString("en-US")} ريال`,
        createdBy: appUser.uid,
        field: "price",
        oldValue: String(oldPrice ?? 0),
        newValue: String(price),
      });
      showToast("تم تحديث سعر الحفلة");
      setShowEditPrice(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveVenueName() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      const oldName = concert.venueName || "—";
      const newName = editVenueName.trim() || null;
      await updateConcert(concert.id, { venueName: newName });
      await addConcertLog({ concertId: concert.id, description: `تم تغيير اسم المكان من "${oldName}" إلى "${newName ?? "—"}"`, createdBy: appUser.uid, field: "venueName", oldValue: oldName, newValue: newName ?? "" });
      showToast("تم تحديث اسم المكان");
      setShowEditVenueName(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePeopleCount() {
    if (!concert || !appUser) return;
    setSaving(true);
    try {
      const oldCount = concert.peopleCount || "—";
      const newCount = editPeopleCount.trim() || null;
      await updateConcert(concert.id, { peopleCount: newCount });
      await addConcertLog({ concertId: concert.id, description: `تم تغيير عدد الأشخاص من "${oldCount}" إلى "${newCount ?? "—"}"`, createdBy: appUser.uid, field: "peopleCount", oldValue: oldCount, newValue: newCount ?? "" });
      showToast("تم تحديث عدد الأشخاص");
      setShowEditPeopleCount(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDate() {
    if (!concert || !appUser || !editDate) return;
    setSaving(true);
    try {
      const oldDesc = formatDate(concert.date);
      // يوم الرياض: toISOString يعطي يوم غرينتش، فحفلة الساعة 12 ليلاً تُسجَّل بيوم قبلها
      const oldDateISO = concert.date ? riyadhDateString(concert.date.toDate()) : "";
      // editDate is datetime-local ("YYYY-MM-DDTHH:mm") — keeps the concert time
      const newTimestamp = Timestamp.fromDate(new Date(editDate));
      await updateConcert(concert.id, { date: newTimestamp });
      await addConcertLog({ concertId: concert.id, description: `تم تغيير تاريخ الحفلة من ${oldDesc} إلى ${formatDate(newTimestamp)}`, createdBy: appUser.uid, field: "date", oldValue: oldDateISO, newValue: editDate });
      showToast("تم تحديث تاريخ الحفلة");
      setShowEditDate(false);
      reload();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Info Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <Card>
          <div className="flex items-center gap-2 text-slate-500 mb-1">
            <Calendar size={15} />
            <span className="text-xs font-medium">تاريخ الإنشاء</span>
          </div>
          <p className="font-semibold text-slate-800 text-sm">{formatDate(concert.createdAt)}</p>
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <CalendarDays size={15} />
              <span className="text-xs font-medium">تاريخ الحفلة</span>
            </div>
            {fx.editDate && <button
              onClick={() => {
                const d = concert.date?.toDate();
                const str = d
                  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
                  : "";
                setEditDate(str);
                setShowEditDate(true);
              }}
              className="text-slate-300 hover:text-blue-500 transition-colors"
            >
              <Pencil size={13} />
            </button>}
          </div>
          <p className="font-semibold text-slate-800 text-sm">{formatDate(concert.date)}</p>
          <p className="text-xs text-[#1C2D50] font-bold mt-0.5 tabular-nums-auto">🕐 {formatTime(concert.date)}</p>
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <BadgeDollarSign size={15} />
              <span className="text-xs font-medium">سعر الحفلة</span>
            </div>
            {fx.editPrice && <button onClick={() => { setEditPrice((concert.price ?? 0) === 0 ? "" : String(concert.price)); setShowEditPrice(true); }} className="text-slate-300 hover:text-blue-500 transition-colors">
              <Pencil size={13} />
            </button>}
          </div>
          <p className="font-bold text-green-700 text-lg">{concert.price?.toLocaleString("en-US")} ريال</p>
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <MapPin size={15} />
              <span className="text-xs font-medium">الموقع</span>
            </div>
            {fx.editLocation && <button onClick={() => onEditLocation()} className="text-slate-300 hover:text-blue-500 transition-colors">
              <Pencil size={13} />
            </button>}
          </div>
          <p className="text-sm text-slate-700 line-clamp-2">{concert.location?.address || "—"}</p>
          {concert.location && (
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${concert.location.lat},${concert.location.lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 mt-2 bg-[#1C2D50] text-white text-xs font-semibold px-3 py-1.5 rounded-lg hover:bg-[#111D35] transition-colors shadow-sm"
            >
              <Navigation size={12} />
              توجه بخرائط Google
            </a>
          )}
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <Building2 size={15} />
              <span className="text-xs font-medium">اسم المكان</span>
            </div>
            {fx.editVenue && <button
              onClick={() => { setEditVenueName(concert.venueName ?? ""); setShowEditVenueName(true); }}
              className="text-slate-300 hover:text-blue-500 transition-colors"
            >
              <Pencil size={13} />
            </button>}
          </div>
          <p className="text-sm text-slate-700 line-clamp-2">{concert.venueName || "—"}</p>
        </Card>
        <Card>
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2 text-slate-500">
              <UsersRound size={15} />
              <span className="text-xs font-medium">عدد الأشخاص</span>
            </div>
            {fx.editPeople && <button
              onClick={() => { setEditPeopleCount(concert.peopleCount ?? ""); setShowEditPeopleCount(true); }}
              className="text-slate-300 hover:text-blue-500 transition-colors"
            >
              <Pencil size={13} />
            </button>}
          </div>
          <p className="text-sm text-slate-700 line-clamp-2">{concert.peopleCount || "—"}</p>
        </Card>
        <Card>
          <div className="flex items-center gap-2 text-slate-500 mb-1">
            <Users size={15} />
            <span className="text-xs font-medium">الفريق</span>
          </div>
          <p className="font-semibold text-slate-800">{supervisors.length} مشرف · {employees.length} موظف</p>
        </Card>
      </div>

      {/* Edit Concert Date Modal */}
      <Modal open={showEditDate} onClose={() => setShowEditDate(false)} title="تعديل تاريخ الحفلة">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">تاريخ الحفلة ووقتها</label>
            <LatinInput
              type="datetime-local"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditDate(false)}>إلغاء</Button>
            <Button onClick={handleSaveDate} loading={saving} disabled={!editDate}>حفظ</Button>
          </div>
        </div>
      </Modal>

      {/* Edit Venue Name Modal */}
      <Modal open={showEditVenueName} onClose={() => setShowEditVenueName(false)} title="تعديل اسم المكان">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">
              اسم المكان <span className="text-slate-400 font-normal">— اتركه فارغاً لإزالته</span>
            </label>
            <input
              type="text"
              value={editVenueName}
              onChange={(e) => setEditVenueName(e.target.value)}
              placeholder="مثال: قاعة الفريج — حي النرجس"
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditVenueName(false)}>إلغاء</Button>
            <Button onClick={handleSaveVenueName} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>

      {/* Edit People Count Modal */}
      <Modal open={showEditPeopleCount} onClose={() => setShowEditPeopleCount(false)} title="تعديل عدد الأشخاص">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">
              عدد الأشخاص <span className="text-slate-400 font-normal">— اتركه فارغاً لإزالته</span>
            </label>
            <input
              type="text"
              value={editPeopleCount}
              onChange={(e) => setEditPeopleCount(e.target.value)}
              placeholder="مثال: 300 شخص — رجال ونساء"
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditPeopleCount(false)}>إلغاء</Button>
            <Button onClick={handleSavePeopleCount} loading={saving}>حفظ</Button>
          </div>
        </div>
      </Modal>

      {/* Edit Price Modal */}
      <Modal open={showEditPrice} onClose={() => setShowEditPrice(false)} title="تعديل سعر الحفلة">
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-slate-700 block mb-1.5">السعر الجديد (ريال)</label>
            <LatinInput
              type="number"
              min={0}
              step="0.01"
              value={editPrice}
              onChange={(e) => setEditPrice(e.target.value)}
              placeholder=""
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]"
              autoFocus
            />
          </div>
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowEditPrice(false)}>إلغاء</Button>
            <Button onClick={handleSavePrice} loading={saving} disabled={!editPrice}>حفظ</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
