import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireCaller, requirePage, require_, withActivityResponse } from "@/lib/server/guard";
import { expenseExportFilters, readExpenseExport } from "@/lib/server/expenses-export";
import { buildExpensesWorkbook } from "@/lib/server/expenses-workbook";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      requirePage(caller, "finances", "المالية");
      require_(caller, "finances", "expenses_export", "تصدير جميع المصاريف");
      const snap = await caller.db.collection("expense_vouchers").limit(5001).get();
      if (snap.size > 5000) throw new ApiError("تجاوز عدد السندات حد القائمة؛ اختر فترة أقصر للتصدير");
      const ids = [...new Set(snap.docs.map(doc => doc.data().createdBy).filter((id): id is string => typeof id === "string" && !!id))];
      const creators: { id: string; name: string }[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const users = await caller.db.getAll(...ids.slice(i, i + 100).map(id => caller.db.collection("users").doc(id)));
        users.forEach((user, index) => creators.push({ id: ids[i + index], name: String(user.data()?.name || "موظف غير مسجل") }));
      }
      creators.sort((a, b) => a.name.localeCompare(b.name, "ar") || a.id.localeCompare(b.id));
      return NextResponse.json({ creators }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof ApiError ? error.message : "تعذر تحميل منشئي السندات" }, { status: error instanceof ApiError ? error.status : 500 });
    }
  });
}
export async function POST(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      requirePage(caller, "finances", "المالية");
      require_(caller, "finances", "expenses_export", "تصدير جميع المصاريف (الحفلات والتعاقدات)");
      const body = await req.json(), filters = expenseExportFilters(body?.filters);
      const rows = await readExpenseExport(caller.db, filters);
      const creator = filters.creatorId ? await caller.db.collection("users").doc(filters.creatorId).get() : null;
      const book = await buildExpensesWorkbook(rows, filters, creator?.data()?.name || undefined);
      const buffer = await book.xlsx.writeBuffer();
      return new NextResponse(new Uint8Array(buffer) as BodyInit, { headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="all-expenses.xlsx"; filename*=UTF-8''${encodeURIComponent("جميع-المصاريف.xlsx")}`,
        "Cache-Control": "no-store",
      } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof ApiError ? error.message : "تعذر إنشاء ملف المصاريف؛ أعد المحاولة" }, { status: error instanceof ApiError ? error.status : 500 });
    }
  });
}
