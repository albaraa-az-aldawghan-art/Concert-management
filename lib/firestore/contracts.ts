/* التعاقدات: القراءة من المتصفح والكتابة عبر الخادم. */

import { collection, doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { Contract } from "@/types";
import type { ContractOperatingSummary } from "@/lib/contract-operating-summary";
import { liveDoc, liveDocs } from "@/lib/live-firestore";

/* التعاقدات حية (lib/live-store.ts): نفس القراءات والترتيب، تُقرأ مرة واحدة */
export function getContracts(): Promise<Contract[]> {
  return liveDocs("contracts:all", "contracts", () => collection(db, "contracts"), (docs) => docs
    .map((d) => ({ id: d.id, ...d.data() } as Contract))
    .sort((a, b) => (b.contractNumber ?? 0) - (a.contractNumber ?? 0)));
}

export const getContractOperatingSummaries = () =>
  api.get<Record<string, ContractOperatingSummary>>("/api/contracts/summary");

export function getContractById(id: string): Promise<Contract | null> {
  return liveDoc(`contract:${id}`, "contracts", () => doc(db, "contracts", id),
    (snap) => (snap.exists() ? ({ id: snap.id, ...snap.data() } as Contract) : null));
}

export interface ContractDraft {
  contractType?: Contract["contractType"];
  priceSectionId?: string | null;
  name: string;
  clientName: string | null;
  clientPhone: string | null;
  startDate: string;
  endDate: string;
  vatRate: number | null;
  totalValue: number | null;
  terms: { barcode: string; quantity: number; unitPrice: number }[];
  notes: string | null;
}

export async function addContract(d: ContractDraft): Promise<string> {
  const { id } = await api.post<{ id: string; contractNumber: number }>("/api/contracts", d);
  return id;
}

export async function updateContract(id: string, d: Partial<ContractDraft>): Promise<void> {
  await api.patch(`/api/contracts/${id}`, d);
}

export async function cancelContract(id: string, reason: string): Promise<void> {
  await api.post(`/api/contracts/${id}/status`, { action: "cancel", reason });
}

export async function completeContract(id: string): Promise<void> {
  await api.post(`/api/contracts/${id}/status`, { action: "complete" });
}

export async function reopenContract(id: string): Promise<void> {
  await api.post(`/api/contracts/${id}/status`, { action: "reopen" });
}

export async function deleteContract(id: string): Promise<void> {
  await api.del(`/api/contracts/${id}`);
}
