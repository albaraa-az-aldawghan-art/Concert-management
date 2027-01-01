"use client";

import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/input";
import { Concert, KitchenOrder, CostOutgoing } from "@/types";
import { sendConcertToKitchen, getKitchenOrderByConcert, sendConcertToWarehouse, getWarehouseOrderByConcert } from "@/lib/firestore/kitchen";
import { normalizeStatus } from "@/lib/concert-status";
import { Package, ChevronRight, UtensilsCrossed, Hash, FileText, XCircle } from "lucide-react";
import Link from "next/link";
import type { ConcertFx } from "./permissions";
import { CancelConcertModal } from "./cancel-concert-modal";

/** رأس الحفلة: اسمها وحالتها، وأزرار الاتفاقية والإرسال للمطبخ والموارد والإلغاء، وتنبيه الإلغاء */
export function ConcertHeader({ concert, fx, kitchenOrder, setKitchenOrder, warehouseOrder, setWarehouseOrder, costOutgoing, reload }: {
  concert: Concert;
  fx: ConcertFx;
  kitchenOrder: KitchenOrder | null;
  setKitchenOrder: (order: KitchenOrder | null) => void;
  warehouseOrder: KitchenOrder | null;
  setWarehouseOrder: (order: KitchenOrder | null) => void;
  costOutgoing: CostOutgoing[];
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showCancelModal, setShowCancelModal] = useState(false);
  /* المطبخ والموارد جهتان مستقلتان — كل واحدة زرّها وحالتها وملاحظتها،
     فإرسال طلب لأحدهما لا يمسّ الآخر */
  const [sendingKitchen, setSendingKitchen] = useState(false);
  const [showKitchenSend, setShowKitchenSend] = useState(false);
  const [kitchenNote, setKitchenNote] = useState("");

  const [sendingWarehouse, setSendingWarehouse] = useState(false);
  const [showWarehouseSend, setShowWarehouseSend] = useState(false);
  const [warehouseNote, setWarehouseNote] = useState("");
  /* المطبخ والموارد جهتان منفصلتان — كل واحدة تُرسَل بملاحظتها الخاصة،
     فرسالة "زد الطلبية 10%" للمطبخ لا تظهر سهواً في طلب الموارد */
  async function handleSendKitchen() {
    if (!appUser || !concert || sendingKitchen) return;
    setSendingKitchen(true);
    try {
      await sendConcertToKitchen(concert, kitchenNote.trim() || null);
      setKitchenOrder(await getKitchenOrderByConcert(concert.id));
      showToast(kitchenOrder ? "تم إعادة الإرسال للمطبخ" : "تم إرسال الحفلة للمطبخ");
      setShowKitchenSend(false);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "حدث خطأ أثناء الإرسال", "error");
    } finally {
      setSendingKitchen(false);
    }
  }

  async function handleSendWarehouse() {
    if (!appUser || !concert || sendingWarehouse) return;
    setSendingWarehouse(true);
    try {
      await sendConcertToWarehouse(concert, warehouseNote.trim() || null);
      setWarehouseOrder(await getWarehouseOrderByConcert(concert.id));
      showToast(warehouseOrder ? "تم إعادة الإرسال للموارد" : "تم إرسال الحفلة للموارد");
      setShowWarehouseSend(false);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "حدث خطأ أثناء الإرسال", "error");
    } finally {
      setSendingWarehouse(false);
    }
  }

  return (
    <>
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-slate-500">
        <Link href="/admin/concerts" className="hover:text-[#1C2D50]">الحفلات</Link>
        <ChevronRight size={14} />
        <span className="text-slate-800 font-medium">{concert.name}</span>
      </div>

      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1">
            {concert.concertNumber != null && (
              <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#1C2D50] text-[#D4DCE8] px-2.5 py-1 rounded-full">
                <Hash size={11} />
                {String(concert.concertNumber).padStart(3, "0")}
              </span>
            )}
          </div>
          <h2 className="text-2xl font-bold text-slate-800">{concert.name}</h2>
          <div className="flex items-center gap-2 mt-1">
            <StatusBadge status={concert.status} />
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {fx.contract && (
            <a
              href={`/contract/${concert.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#1C2D50] text-white hover:bg-[#111D35] transition-colors"
            >
              <FileText size={15} />
              عرض الاتفاقية
            </a>
          )}
          {fx.kitchen && normalizeStatus(concert.status) !== "cancelled" && (
            <button
              onClick={() => { setKitchenNote(kitchenOrder?.note ?? ""); setShowKitchenSend(true); }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                kitchenOrder?.status === "received"
                  ? "bg-green-50 text-green-700 border border-green-200 hover:bg-green-100"
                  : kitchenOrder
                  ? "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                  : "bg-orange-500 text-white hover:bg-orange-600"
              }`}
            >
              <UtensilsCrossed size={15} />
              {kitchenOrder?.status === "received"
                ? "المطبخ استلم ✓ — إعادة إرسال"
                : kitchenOrder
                ? "أُرسل للمطبخ — إعادة إرسال"
                : "إرسال للمطبخ"}
            </button>
          )}
          {fx.warehouse && normalizeStatus(concert.status) !== "cancelled" && (
            <button
              onClick={() => { setWarehouseNote(warehouseOrder?.note ?? ""); setShowWarehouseSend(true); }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
                warehouseOrder?.status === "received"
                  ? "bg-green-50 text-green-700 border border-green-200 hover:bg-green-100"
                  : warehouseOrder
                  ? "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100"
                  : "bg-indigo-600 text-white hover:bg-indigo-700"
              }`}
            >
              <Package size={15} />
              {warehouseOrder?.status === "received"
                ? "الموارد استلمت ✓ — إعادة إرسال"
                : warehouseOrder
                ? "أُرسل للموارد — إعادة إرسال"
                : "إرسال للموارد"}
            </button>
          )}
          {fx.cancel && normalizeStatus(concert.status) !== "cancelled" && (
            <button
              onClick={() => setShowCancelModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-red-50 text-red-600 hover:bg-red-100 border border-red-200 transition-colors"
            >
              <XCircle size={15} />
              إلغاء الحفلة
            </button>
          )}
        </div>
      </div>

      {/* Cancellation notice */}
      {normalizeStatus(concert.status) === "cancelled" && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-5 py-4 flex flex-col gap-1">
          <div className="flex items-center gap-2 text-red-700 font-bold text-sm">
            <XCircle size={16} />
            هذه الحفلة ملغاة
          </div>
          {concert.cancellationReason && <p className="text-sm text-red-600">السبب: {concert.cancellationReason}</p>}
          {concert.refundAmount && concert.refundAmount > 0 && (
            <p className="text-sm text-red-600">
              المبلغ المسترد: {concert.refundAmount.toLocaleString("en-US")} ريال
              {concert.refundDate && ` — بتاريخ ${concert.refundDate}`}
            </p>
          )}
        </div>
      )}

      {/* إرسال للمطبخ — بملاحظة خاصة بهذا الطلب */}
      <Modal open={showKitchenSend} onClose={() => setShowKitchenSend(false)} title="إرسال للمطبخ" size="sm">
        <div className="space-y-4">
          <div className="border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50">
            <p className="font-bold text-slate-800 text-sm">{concert.name}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {kitchenOrder
                ? `أُرسل من قبل${kitchenOrder.status === "received" ? " — والمطبخ استلم" : " — بانتظار الاستلام"}`
                : "لم يُرسل لهذه الحفلة طلب مطبخ بعد"}
            </p>
          </div>
          <Textarea
            label="ملاحظة للمطبخ (اختياري)"
            value={kitchenNote}
            onChange={(e) => setKitchenNote(e.target.value)}
            placeholder="مثال: زد كمية الأرز 10% — عدد الحضور أكثر من المتوقَّع"
            rows={3}
          />
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowKitchenSend(false)}>إلغاء</Button>
            <Button onClick={handleSendKitchen} loading={sendingKitchen} className="gap-2">
              <UtensilsCrossed size={15} /> {kitchenOrder ? "إعادة الإرسال" : "إرسال"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* إرسال للموارد — بملاحظة خاصة بهذا الطلب */}
      <Modal open={showWarehouseSend} onClose={() => setShowWarehouseSend(false)} title="إرسال للموارد" size="sm">
        <div className="space-y-4">
          <div className="border border-slate-200 rounded-xl px-3 py-2.5 bg-slate-50">
            <p className="font-bold text-slate-800 text-sm">{concert.name}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {warehouseOrder
                ? `أُرسل من قبل${warehouseOrder.status === "received" ? " — والموارد استلمت" : " — بانتظار الاستلام"}`
                : "لم يُرسل لهذه الحفلة طلب موارد بعد"}
            </p>
          </div>
          <Textarea
            label="ملاحظة للموارد (اختياري)"
            value={warehouseNote}
            onChange={(e) => setWarehouseNote(e.target.value)}
            placeholder="مثال: الطاولات تُسلَّم للمشرف مباشرة قبل الموعد بساعة"
            rows={3}
          />
          <div className="flex gap-3 justify-end pt-1">
            <Button variant="secondary" type="button" onClick={() => setShowWarehouseSend(false)}>إلغاء</Button>
            <Button onClick={handleSendWarehouse} loading={sendingWarehouse} className="gap-2">
              <Package size={15} /> {warehouseOrder ? "إعادة الإرسال" : "إرسال"}
            </Button>
          </div>
        </div>
      </Modal>

      <CancelConcertModal open={showCancelModal} onClose={() => setShowCancelModal(false)} concert={concert} costOutgoing={costOutgoing} reload={reload} />
    </>
  );
}
