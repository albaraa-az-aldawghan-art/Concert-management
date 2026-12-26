/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import {
  collection,
  doc,
  getDocs,
  getDoc,
  updateDoc,
  orderBy,
  query,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { WarehouseItem } from "@/types";
import { cachedRead, invalidateReads } from "@/lib/read-cache";

export async function getWarehouseCategories(): Promise<string[]> {
  const data = await api.get<{ categories?: unknown }>("/api/settings/warehouse");
  return Array.isArray(data.categories) ? data.categories.filter((value): value is string => typeof value === "string") : [];
}

export async function updateWarehouseCategories(categories: string[]): Promise<void> {
  await api.put("/api/settings/warehouse", { categories });
}

// The server recalculates availability using live reservations when saving.
export function previewAvailableCount(total: string, current: WarehouseItem | null) {
  const count = Number(total);
  const reserved = current ? current.totalCount - current.availableCount : 0;
  if (!total.trim() || !Number.isSafeInteger(count) || count < 1 || !Number.isFinite(reserved) || reserved < 0) return "";
  return count < reserved ? "أقل من المحجوز" : String(count - reserved);
}

export async function addWarehouseItem(
  data: Omit<WarehouseItem, "id" | "createdAt" | "availableCount">
): Promise<WarehouseItem> {
  const { id } = await api.post<{ id: string }>("/api/warehouse", data);
  const snap = await getDoc(doc(db, "warehouse_items", id));
  return { id, ...snap.data() } as WarehouseItem;
}

export function getWarehouseItems(): Promise<WarehouseItem[]> {
  return cachedRead("warehouseItems", fetchWarehouseItems);
}

async function fetchWarehouseItems(): Promise<WarehouseItem[]> {
  const snap = await getDocs(
    query(collection(db, "warehouse_items"), orderBy("createdAt", "desc"))
  );
  const items = snap.docs.map((d) => ({ id: d.id, ...d.data() } as WarehouseItem));
  // Custom drag order first; items created before ordering existed keep
  // their creation order at the end
  return items.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
}

// Persist the new order for all items in one batch write
export async function updateWarehouseItemsOrder(orderedIds: string[]): Promise<void> {
  await api.patch("/api/warehouse", { orderedIds });
}

export async function getWarehouseItemById(id: string): Promise<WarehouseItem | null> {
  const snap = await getDoc(doc(db, "warehouse_items", id));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() } as WarehouseItem;
}

export async function updateWarehouseItem(id: string, data: Partial<WarehouseItem>) {
  await api.patch(`/api/warehouse/${id}`, data);
}

export async function deleteWarehouseItem(id: string) {
  await api.del(`/api/warehouse/${id}`);
}

export async function decreaseAvailableCount(id: string, amount: number) {
  const item = await getWarehouseItemById(id);
  if (!item) throw new Error("الغرض غير موجود");
  if (item.availableCount < amount) throw new Error("الكمية المتوفرة غير كافية");
  await updateDoc(doc(db, "warehouse_items", id), {
    availableCount: item.availableCount - amount,
  });
  invalidateReads();
}

export async function increaseAvailableCount(id: string, amount: number) {
  const item = await getWarehouseItemById(id);
  if (!item) throw new Error("الغرض غير موجود");
  await updateDoc(doc(db, "warehouse_items", id), {
    availableCount: Math.min(item.availableCount + amount, item.totalCount),
  });
  invalidateReads();
}
