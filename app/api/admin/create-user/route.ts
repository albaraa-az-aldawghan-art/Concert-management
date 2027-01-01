/* مسار خادم (API): يتحقّق من الهوية والصلاحية ثم ينفّذ العملية على قاعدة البيانات. */

import { NextRequest } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";
import { ApiError, handle, requireCaller, require_ } from "@/lib/server/guard";
import { assignableRoleError } from "@/lib/user-management";

// Creating users client-side is broken by design: createUserWithEmailAndPassword
// switches the admin's session to the new user, whose Firestore write is then
// denied by the rules — leaving an orphaned Auth account (email taken, no doc,
// login impossible). The Admin SDK avoids both problems entirely.

/** أخطاء Firebase Auth تُترجم إلى رسائل يفهمها المستخدم */
function authError(err: unknown): never {
  const msg = err instanceof Error ? err.message : "";
  if (msg.includes("email-already-exists")) throw new ApiError("البريد الإلكتروني مستخدم مسبقاً", 409);
  if (msg.includes("invalid-email")) throw new ApiError("البريد الإلكتروني غير صالح");
  console.error("create-user:", msg || "unknown");
  throw new ApiError("حدث خطأ أثناء الإنشاء", 500);
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const body = await req.json();
    const caller = await requireCaller(req, body);
    require_(caller, "users", "create", "إضافة الموظفين");

    const { email, password, name, role, customRoleId } = body;
    if (!email || !password || !name || !role) throw new ApiError("جميع الحقول مطلوبة");
    if (typeof password !== "string" || password.length < 6) {
      throw new ApiError("كلمة المرور يجب أن تكون 6 أحرف على الأقل");
    }

    /* الدور من القائمة المسموحة وحدها: صلاحية «إضافة موظف» لا تنشئ حساب مدير */
    const roleError = assignableRoleError(role, customRoleId);
    if (roleError) throw new ApiError(roleError, 403);
    if (role === "custom" && !(await caller.db.collection("custom_roles").doc(customRoleId).get()).exists) {
      throw new ApiError("الدور المخصص غير موجود");
    }

    const adminAuth = getAdminAuth();

    // Does this email already have an Auth account?
    let uid: string | null = null;
    try {
      uid = (await adminAuth.getUserByEmail(email)).uid;
    } catch {
      uid = null; // no account — normal creation path
    }

    if (uid) {
      const docSnap = await caller.db.collection("users").doc(uid).get();
      if (docSnap.exists) throw new ApiError("البريد الإلكتروني مستخدم مسبقاً", 409);
      // Orphaned Auth account (failed earlier creation) — heal it:
      // reset the password to the one provided and attach the missing doc.
      await adminAuth.updateUser(uid, { password, displayName: name }).catch(authError);
    } else {
      uid = (await adminAuth.createUser({ email, password, displayName: name }).catch(authError)).uid;
    }

    await caller.db.collection("users").doc(uid).set({
      uid,
      name,
      email,
      role,
      customRoleId: role === "custom" ? customRoleId : null,
      createdAt: new Date(),
      createdBy: caller.uid,
    });

    return { success: true, uid };
  });
}
