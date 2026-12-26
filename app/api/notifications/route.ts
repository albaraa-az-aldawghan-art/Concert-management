import { NextRequest } from "next/server";
import { ApiError, handle, requireCaller } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handle(async () => {
    const caller = await requireCaller(req);
    const snap = await caller.db.collection("users").doc(caller.uid).collection("notifications")
      .orderBy("createdAt", "desc").limit(10).get();
    return { rows: snap.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const caller = await requireCaller(req);
    const body = await req.json();
    if (typeof body?.id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(body.id)) throw new ApiError("الإشعار غير صحيح");
    const ref = caller.db.collection("users").doc(caller.uid).collection("notifications").doc(body.id);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError("الإشعار غير موجود", 404);
    if (!snap.data()?.readAt) await ref.update({ readAt: new Date().toISOString() });
    return { ok: true };
  });
}
