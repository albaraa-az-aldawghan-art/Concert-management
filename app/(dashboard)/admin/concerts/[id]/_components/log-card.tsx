"use client";

import { Card } from "@/components/ui/card";
import { Concert, ConcertLog } from "@/types";
import { Actor } from "@/components/ui/actor";
import { formatDateTime } from "@/lib/utils";
import { Calendar } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** سجل الحفلة: الإنشاء ثم كل تعديل بالأقدم أولاً */
export function LogCard({ concert, fx, logs }: {
  concert: Concert;
  fx: ConcertFx;
  logs: ConcertLog[];
}) {



  return (
    <>
      {/* Change Log */}
      {fx.stages && <Card>
        <h3 className="font-bold text-slate-800 mb-4 flex items-center gap-2">
          <Calendar size={16} className="text-slate-500" />
          سجل الحفلة
        </h3>
        <div className="relative">
          <div className="absolute right-3 top-0 bottom-0 w-px bg-slate-100" />
          <div className="space-y-0">
            {/* Creation entry — always first */}
            <div className="relative flex gap-4 pb-5">
              <div className="relative z-10 w-6 h-6 rounded-full bg-[#D4DCE8] flex items-center justify-center shrink-0 mt-0.5">
                <div className="w-2 h-2 rounded-full bg-[#1C2D50]" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-800">تم إنشاء الحفلة</p>
                <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                  {formatDateTime(concert.createdAt)}
                  <Actor uid={concert.createdBy} />
                </p>
              </div>
            </div>

            {/* Change entries — newest first */}
            {[...logs].sort((a, b) => a.createdAt.seconds - b.createdAt.seconds).map((log) => (
              <div key={log.id} className="relative flex gap-4 pb-5">
                <div className="relative z-10 w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center shrink-0 mt-0.5">
                  <div className="w-2 h-2 rounded-full bg-slate-400" />
                </div>
                <div>
                  <p className="text-sm text-slate-700">{log.description}</p>
                  <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                    {formatDateTime(log.createdAt)}
                    <Actor uid={log.createdBy} />
                  </p>
                </div>
              </div>
            ))}

            {logs.length === 0 && (
              <div className="relative flex gap-4 pb-1">
                <div className="relative z-10 w-6 h-6 shrink-0" />
                <p className="text-sm text-slate-400">لا توجد تعديلات بعد الإنشاء</p>
              </div>
            )}
          </div>
        </div>
      </Card>}
    </>
  );
}
