/* قواعد إدارة الحسابات المشتركة بين مسارات الخادم — منفصلة حتى تُختبر وحدها.
   الهدف: صلاحيات صفحة الموظفين لا تصير باباً للوصول إلى حساب المدير أو لترقية النفس. */

/** الأدوار التي يجوز إسنادها من الواجهة — «admin» ليس منها: يُنشأ بسكربت الخادم وحده */
export const ASSIGNABLE_ROLES = ["warehouse_manager", "supervisor", "employee", "kitchen", "custom"] as const;

/** رسالة الرفض إن لم يكن الدور مما يُسنَد، وإلا null */
export function assignableRoleError(role: unknown, customRoleId: unknown): string | null {
  if (typeof role !== "string" || !(ASSIGNABLE_ROLES as readonly string[]).includes(role)) {
    return role === "admin" ? "لا يُنشأ حساب مدير من هذه الصفحة" : "دور غير معروف";
  }
  if (role === "custom" && (typeof customRoleId !== "string" || !customRoleId.trim() || customRoleId.includes("/"))) {
    return "الدور المخصص مطلوب";
  }
  return null;
}

/** حساب المدير لا يعدّله ولا يحذفه إلا مدير */
export function adminTargetError(callerIsAdmin: boolean, targetRole: unknown, action: string): string | null {
  return targetRole === "admin" && !callerIsAdmin ? `لا يمكنك ${action} حساب المدير` : null;
}

/** لا يعدّل أحد الدور الذي يحمله هو — وإلا منح نفسه ما يشاء من الصلاحيات */
export function ownRoleEditError(callerIsAdmin: boolean, callerRoleDocId: string | null, roleId: string | null): string | null {
  return !callerIsAdmin && roleId !== null && callerRoleDocId === roleId ? "لا يمكنك تعديل الدور الذي تحمله أنت — اطلب ذلك من المدير" : null;
}
