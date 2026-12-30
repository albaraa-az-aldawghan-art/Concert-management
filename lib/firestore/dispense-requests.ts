/* طلبات صرف الحفلات: القراءة من المتصفح والإقرار عبر الخادم. */

import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { DispenseRequest } from "@/types";
import { liveDocs } from "@/lib/live-firestore";

export function getPendingRequests(): Promise<DispenseRequest[]> {
  // نسخة حية (lib/live-store.ts) بنفس الاستعلام والترتيب
  return liveDocs("dispense_requests:pending", "dispense_requests",
    () => query(collection(db, "dispense_requests"), where("status", "==", "pending")),
    (docs) => docs
      .map((d) => ({ id: d.id, ...d.data() } as DispenseRequest))
      .sort((a, b) => (b.updatedAt?.seconds ?? 0) - (a.updatedAt?.seconds ?? 0)),
    { filtered: true, belongs: (data) => data.status === "pending" });
}

export async function approveRequest(id: string, departmentName: string): Promise<void> {
  await api.post(`/api/dispense-requests/${id}`, { action: "approve", departmentName });
}

export async function rejectRequest(id: string, reason: string): Promise<void> {
  await api.post(`/api/dispense-requests/${id}`, { action: "reject", reason });
}
