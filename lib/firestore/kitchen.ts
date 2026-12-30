import { collection, doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { Concert, KitchenOrder } from "@/types";
import { liveDoc, liveDocs } from "@/lib/live-firestore";

/* طلبات المطبخ والموارد حية (lib/live-store.ts): نفس القراءة والترتيب، والتعديلات وحدها
   تصل بعد أول قراءة. */
function ordersOf(collectionPath: "kitchen_orders" | "warehouse_orders"): Promise<KitchenOrder[]> {
  return liveDocs(`${collectionPath}:all`, collectionPath, () => collection(db, collectionPath), (docs) => docs
    .map((d) => ({ id: d.id, ...d.data() } as KitchenOrder))
    .sort((a, b) => (b.sentAt?.seconds ?? 0) - (a.sentAt?.seconds ?? 0)));
}

function orderOf(collectionPath: "kitchen_orders" | "warehouse_orders", concertId: string): Promise<KitchenOrder | null> {
  return liveDoc(`${collectionPath}:${concertId}`, collectionPath, () => doc(db, collectionPath, concertId),
    (snap) => (snap.exists() ? ({ id: snap.id, ...snap.data() } as KitchenOrder) : null));
}

// One kitchen order per concert — the doc id IS the concert id, so resending
// simply refreshes the same order (and resets it to "sent" for re-confirmation).
export async function sendConcertToKitchen(concert: Concert, note?: string | null): Promise<void> {
  await api.post("/api/orders/kitchen", { action: "send", concertId: concert.id, note: note ?? null });
}

export function getKitchenOrders(): Promise<KitchenOrder[]> {
  return ordersOf("kitchen_orders");
}

export function getKitchenOrderByConcert(concertId: string): Promise<KitchenOrder | null> {
  return orderOf("kitchen_orders", concertId);
}

export async function confirmKitchenOrder(orderId: string): Promise<void> {
  await api.post("/api/orders/kitchen", { action: "confirm", orderId });
}

// ── Warehouse orders — same lifecycle as kitchen orders, but the sheet
//    shows ONLY the concert's materials (no food sections) ────────────
export async function sendConcertToWarehouse(concert: Concert, note?: string | null): Promise<void> {
  await api.post("/api/orders/warehouse", { action: "send", concertId: concert.id, note: note ?? null });
}

export function getWarehouseOrders(): Promise<KitchenOrder[]> {
  return ordersOf("warehouse_orders");
}

export function getWarehouseOrderByConcert(concertId: string): Promise<KitchenOrder | null> {
  return orderOf("warehouse_orders", concertId);
}

export async function confirmWarehouseOrder(orderId: string): Promise<void> {
  await api.post("/api/orders/warehouse", { action: "confirm", orderId });
}

