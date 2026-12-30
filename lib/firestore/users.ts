import { api } from "@/lib/api";
/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  Timestamp,
} from "firebase/firestore";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { db, auth } from "@/lib/firebase";
import { AppUser, UserRole } from "@/types";
import { liveDoc, liveDocs } from "@/lib/live-firestore";

export async function createUser(
  email: string,
  password: string,
  name: string,
  role: UserRole,
  createdBy: string,
  customRoleId: string | null = null
): Promise<AppUser> {
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  const uid = credential.user.uid;

  const user: AppUser = {
    uid,
    name,
    email,
    role,
    customRoleId,
    createdAt: Timestamp.now(),
    createdBy,
  };

  await setDoc(doc(db, "users", uid), user);
  return user;
}

export async function signIn(email: string, password: string) {
  const result = await signInWithEmailAndPassword(auth, email, password);
  await api.post("/api/session", { action: "signin" }).catch(() => {});
  return result;
}

export async function signOut() {
  await api.post("/api/session", { action: "signout" }).catch(() => {});
  return firebaseSignOut(auth);
}

/* حسابات المستخدمين حية (lib/live-store.ts): نفس القراءات والترتيب، تُقرأ مرة واحدة */
export function getUserById(uid: string): Promise<AppUser | null> {
  return liveDoc(`user:${uid}`, "users", () => doc(db, "users", uid),
    (snap) => (snap.exists() ? (snap.data() as AppUser) : null));
}

export function getAllUsers(): Promise<AppUser[]> {
  return liveDocs("users:all", "users", () => query(collection(db, "users"), orderBy("createdAt", "desc")),
    (docs) => docs.map((d) => d.data() as AppUser));
}

export function getUsersByRole(role: UserRole): Promise<AppUser[]> {
  return liveDocs(`users:role:${role}`, "users", () => query(collection(db, "users"), where("role", "==", role)),
    (docs) => docs.map((d) => d.data() as AppUser),
    { filtered: true, belongs: (data) => data.role === role });
}

export async function updateUser(uid: string, data: Partial<AppUser>) {
  await updateDoc(doc(db, "users", uid), data as Record<string, unknown>);
}

export async function deleteUser(uid: string) {
  await deleteDoc(doc(db, "users", uid));
}
