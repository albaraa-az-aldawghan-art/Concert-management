import { api } from "@/lib/api";
/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import { doc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { liveDoc } from "@/lib/live-firestore";

export function getVatRate(): Promise<number> {
  // مستند حي مشترك مع getSystemSettings (lib/live-store.ts)
  return liveDoc("settings:global", "settings", () => doc(db, "settings", "global"), (snap) => {
    if (!snap.exists()) return 15;
    return snap.data().vatRate ?? 15;
  });
}

export async function updateVatRate(rate: number): Promise<void> {
  await api.put("/api/settings/global", { vatRate: rate });
}
