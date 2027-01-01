"use client";

import { Card } from "@/components/ui/card";
import { MapPin, Building2, UsersRound } from "lucide-react";
import dynamic from "next/dynamic";
import type { NewConcertForm } from "./use-new-concert-form";

const LocationPickerDynamic = dynamic(
  () => import("@/components/map/LocationPicker").then((m) => m.LocationPicker),
  { ssr: false, loading: () => <div className="h-56 bg-slate-100 rounded-xl animate-pulse" /> }
);

/** اسم المكان وعدد الأشخاص وتحديد الموقع على الخريطة */
export function VenueSection({ f }: { f: NewConcertForm }) {
  const { location, setLocation, form, setForm } = f;
  return (
    <>
        {/* ── Venue Name ── */}
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <Building2 size={16} className="text-[#1C2D50]" />
            <h3 className="font-bold text-slate-700">اسم المكان</h3>
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </div>
          <input type="text" value={form.venueName}
            onChange={(e) => setForm({ ...form, venueName: e.target.value })}
            placeholder="مثال: قاعة الفريج — حي النرجس"
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
        </Card>

        {/* ── People Count ── */}
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <UsersRound size={16} className="text-[#1C2D50]" />
            <h3 className="font-bold text-slate-700">عدد الأشخاص</h3>
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </div>
          <input type="text" value={form.peopleCount}
            onChange={(e) => setForm({ ...form, peopleCount: e.target.value })}
            placeholder="مثال: 300 شخص — رجال ونساء"
            className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1C2D50]" />
        </Card>

        {/* ── Map ── */}
        <Card>
          <div className="flex items-center gap-2 mb-3">
            <MapPin size={16} className="text-[#1C2D50]" />
            <h3 className="font-bold text-slate-700">تحديد الموقع</h3>
            <span className="text-slate-400 text-xs font-normal">(اختياري)</span>
          </div>
          <LocationPickerDynamic value={location} onChange={setLocation} />
        </Card>
    </>
  );
}
