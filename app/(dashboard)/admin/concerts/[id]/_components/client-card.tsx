"use client";

import { ConcertClientEditor } from "@/components/ui/concert-client-editor";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { updateConcert, addConcertLog } from "@/lib/firestore/concerts";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { Concert } from "@/types";
import { toLatinDigits } from "@/lib/utils";
import { normalizePurchaseOrderNumber, PURCHASE_ORDER_NUMBER_MAX_LENGTH } from "@/lib/concert-purchase-order";
import { Pencil, Phone, UserRound } from "lucide-react";
import type { ConcertFx } from "./permissions";

/** بيانات العميل وأرقامه ورقم أمر الشراء */
export function ClientCard({ concert, fx, setConcert, reload }: {
  concert: Concert;
  fx: ConcertFx;
  setConcert: React.Dispatch<React.SetStateAction<Concert | null>>;
  reload: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [editPurchaseOrder, setEditPurchaseOrder] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  async function handleSavePurchaseOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!concert || !appUser || saving || editPurchaseOrder === null) return;
    setSaving(true);
    try {
      const purchaseOrderNumber = normalizePurchaseOrderNumber(editPurchaseOrder);
      const previous = concert.purchaseOrderNumber ?? null;
      if (purchaseOrderNumber !== previous) {
        await updateConcert(concert.id, { purchaseOrderNumber });
        setConcert(current => current?.id === concert.id ? { ...current, purchaseOrderNumber } : current);
        await addConcertLog({
          concertId: concert.id,
          description: purchaseOrderNumber ? "تم حفظ رقم أمر الشراء" : "تمت إزالة رقم أمر الشراء",
          createdBy: appUser.uid,
          field: "purchaseOrderNumber",
          oldValue: previous ?? "",
          newValue: purchaseOrderNumber ?? "",
        }).catch(() => {});
        showToast("تم حفظ رقم أمر الشراء");
      }
      setEditPurchaseOrder(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "تعذّر حفظ رقم أمر الشراء", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {/* Client Info */}
      {(concert.clientName || concert.clientPhone || concert.clientPhone2 || concert.purchaseOrderNumber || fx.editVenue) && (
        <Card>
          <div className="flex flex-wrap items-center gap-2 text-slate-500 mb-3">
            <UserRound size={15} />
            <span className="text-sm font-bold text-slate-700">بيانات العميل</span>
            <ConcertClientEditor name={concert.clientName} phone={concert.clientPhone} phone2={concert.clientPhone2} canEdit={fx.editVenue} onSave={async contact=>{
              await updateConcert(concert.id,contact);
              await addConcertLog({concertId:concert.id,description:"تم تعديل بيانات العميل وأرقام الجوال",createdBy:appUser!.uid,field:"clientPhone",oldValue:concert.clientPhone??"",newValue:contact.clientPhone}).catch(()=>{});
              await reload();
            }}/>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {concert.clientName && (
              <div>
                <p className="text-xs text-slate-400 mb-0.5">اسم العميل</p>
                <p className="font-semibold text-slate-800 text-sm">{concert.clientName}</p>
              </div>
            )}
            {concert.clientPhone && (
              <div>
                <p className="text-xs text-slate-400 mb-0.5">رقم الجوال</p>
                <a href={`tel:${concert.clientPhone}`} className="font-semibold text-[#1C2D50] text-sm flex items-center gap-1 hover:underline">
                  <Phone size={13} />
                  {toLatinDigits(concert.clientPhone)}
                </a>
              </div>
            )}
            {concert.clientPhone2 && (
              <div>
                <p className="text-xs text-slate-400 mb-0.5">رقم الجوال الثاني</p>
                <a href={`tel:${concert.clientPhone2}`} className="font-semibold text-[#1C2D50] text-sm flex items-center gap-1 hover:underline">
                  <Phone size={13} />
                  {toLatinDigits(concert.clientPhone2)}
                </a>
              </div>
            )}
            {(concert.purchaseOrderNumber || fx.editVenue) && (
              <div className="min-w-0">
                <p className="mb-0.5 text-xs text-slate-400">رقم أمر الشراء (PO Number)</p>
                <div className="flex flex-wrap items-center gap-2">
                  {concert.purchaseOrderNumber && <bdi className="min-w-0 break-all text-sm font-semibold text-slate-800">{concert.purchaseOrderNumber}</bdi>}
                  {fx.editVenue && <Button type="button" variant="secondary" size="sm" aria-label="تعديل رقم أمر الشراء"
                    onClick={() => setEditPurchaseOrder(concert.purchaseOrderNumber ?? "")}>
                    <Pencil size={13} /> {concert.purchaseOrderNumber ? "تعديل" : "إضافة رقم أمر شراء"}
                  </Button>}
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      <Modal open={fx.editVenue && editPurchaseOrder !== null} onClose={() => { if (!saving) setEditPurchaseOrder(null); }} title="تعديل رقم أمر الشراء">
        <form onSubmit={handleSavePurchaseOrder} className="space-y-4">
          <Input label="رقم أمر الشراء (PO Number)" value={editPurchaseOrder ?? ""}
            onChange={(e) => setEditPurchaseOrder(e.target.value)} dir="auto" maxLength={PURCHASE_ORDER_NUMBER_MAX_LENGTH}
            disabled={saving} helperText="اترك الحقل فارغًا لإزالة الرقم من الاتفاقية." autoFocus />
          <div className="flex gap-2">
            <Button type="submit" loading={saving}>حفظ</Button>
            <Button type="button" variant="secondary" disabled={saving} onClick={() => setEditPurchaseOrder(null)}>إلغاء</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
