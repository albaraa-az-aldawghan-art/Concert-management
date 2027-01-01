/* مسار خادم (API): يتحقّق من الهوية والصلاحية ثم ينفّذ العملية على قاعدة البيانات. */

import { NextRequest } from "next/server";
import { getAdminAuth } from "@/lib/firebase-admin";
import { ApiError, handle, requireCaller, require_, str } from "@/lib/server/guard";
import { adminTargetError } from "@/lib/user-management";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const body = await req.json();
    const caller = await requireCaller(req, body);
    require_(caller, "users", "delete", "حذف الموظفين");

    const targetUid = str(body.targetUid, "معرّف المستخدم");
    if (caller.uid === targetUid) throw new ApiError("لا يمكنك حذف حسابك الحالي");

    const targetRef = caller.db.collection("users").doc(targetUid);
    const blocked = adminTargetError(caller.isAdmin, (await targetRef.get()).data()?.role, "حذف");
    if (blocked) throw new ApiError(blocked, 403);

    // Remove BOTH the Auth account (frees the email) and the Firestore doc
    await getAdminAuth().deleteUser(targetUid).catch(() => {}); // may already be gone
    await targetRef.delete();

    return { success: true };
  });
}
