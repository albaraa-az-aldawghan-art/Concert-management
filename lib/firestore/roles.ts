import { api } from "@/lib/api";
/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import {
  collection,
  doc,
  getDoc,
  getDocs,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { CustomRole } from "@/types";
import { liveDoc, liveDocs } from "@/lib/live-firestore";

/* الأدوار حية (lib/live-store.ts): نفس القراءات والترتيب، تُقرأ مرة واحدة */
export function getCustomRoles(): Promise<CustomRole[]> {
  return liveDocs("custom_roles:all", "custom_roles", () => collection(db, "custom_roles"), (docs) => docs
    .map((d) => ({ id: d.id, ...d.data() } as CustomRole))
    .sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0)));
}

export function getCustomRoleById(id: string): Promise<CustomRole | null> {
  return liveDoc(`custom_role:${id}`, "custom_roles", () => doc(db, "custom_roles", id),
    (snap) => (snap.exists() ? ({ id: snap.id, ...snap.data() } as CustomRole) : null));
}

export async function addCustomRole(
  data: Omit<CustomRole, "id" | "createdAt">
): Promise<CustomRole> {
  const { id } = await api.post<{ id: string }>("/api/roles", { data });
  const snap = await getDoc(doc(db, "custom_roles", id));
  return { id, ...snap.data() } as CustomRole;
}

export async function updateCustomRole(id: string, data: Partial<CustomRole>) {
  await api.post("/api/roles", { id, data });
}

// Deleting a role that users still hold would strand them with zero access —
// refuse and tell the admin who is blocking.
export async function deleteCustomRole(id: string): Promise<void> {
  await api.del(`/api/roles?id=${encodeURIComponent(id)}`);
}
