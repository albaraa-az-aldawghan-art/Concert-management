"use client";

/* حالة المصادقة: المستخدم الحالي ودوره وصلاحياته ووجهته بعد الدخول. */
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { setReadCacheUser } from "@/lib/read-cache";
import { getUserById } from "@/lib/firestore/users";
import { getCustomRoleById } from "@/lib/firestore/roles";
import { canAccess, canFeature, firstAllowedPath, roleDocIdFor } from "@/lib/permissions";
import { AppUser, CustomRole, PermissionPage } from "@/types";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";

interface AuthContextValue {
  firebaseUser: User | null;
  appUser: AppUser | null;
  customRole: CustomRole | null;
  loading: boolean;
  /** هل يستطيع فتح الصفحة؟ */
  can: (page: PermissionPage) => boolean;
  /** هل يملك ميزة محددة داخل الصفحة؟ */
  feat: (page: PermissionPage, feature: string) => boolean;
  homePath: () => string;
}

const AuthContext = createContext<AuthContextValue>({
  firebaseUser: null,
  appUser: null,
  customRole: null,
  loading: true,
  can: () => false,
  feat: () => false,
  homePath: () => "/login",
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [customRole, setCustomRole] = useState<CustomRole | null>(null);
  const [loading, setLoading] = useState(true);
  const roleId = appUser ? roleDocIdFor(appUser) : null;

  // A role's visibility changes immediately when its permissions are revoked.
  useEffect(() => {
    if (!roleId) return;
    return onSnapshot(doc(db, "custom_roles", roleId), (snapshot) => {
      setCustomRole(snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } as CustomRole : null);
    }, () => setCustomRole(null));
  }, [roleId]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setReadCacheUser(user?.uid ?? null);
      setFirebaseUser(user);
      if (user) {
        const userData = await getUserById(user.uid);
        /* يُحمَّل الدور قبل رفع loading حتى لا يُفحص شيء على جلسة نصف محمَّلة.
           والدور الجاهز (مشرف، موظف…) صار مستنداً بمعرّف ثابت مثل المخصص،
           فمصدر الصلاحيات واحد لا اثنان. */
        const roleId = userData ? roleDocIdFor(userData) : null;
        setCustomRole(roleId ? await getCustomRoleById(roleId).catch(() => null) : null);
        setAppUser(userData);
      } else {
        setAppUser(null);
        setCustomRole(null);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const can = useCallback(
    (page: PermissionPage) => canAccess(appUser, customRole, page),
    [appUser, customRole]
  );

  const feat = useCallback(
    (page: PermissionPage, feature: string) => canFeature(appUser, customRole, page, feature),
    [appUser, customRole]
  );

  const homePath = useCallback(
    () => firstAllowedPath(appUser, customRole),
    [appUser, customRole]
  );

  return (
    <AuthContext.Provider value={{ firebaseUser, appUser, customRole, loading, can, feat, homePath }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
