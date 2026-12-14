import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireCaller, requirePage, require_, withActivityResponse } from "@/lib/server/guard";
import { listMaterialRequests, materialSection } from "@/lib/server/material-requests-core";
import { renderMaterialRequestsAggregatePdf } from "@/lib/server/material-requests-aggregate-pdf";
import type { MaterialRequest } from "@/lib/material-requests";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      requirePage(caller, "costs", "طلبات المواد");
      require_(caller, "costs", "mat_print", "طباعة طلبات المواد");
      if (!["mat_view", "mat_view_all", "mat_create"].some(key => caller.feat("costs", key))) throw new ApiError("لا تملك صلاحية عرض طلبات المواد", 403);
      const body = await req.json();
      const section = materialSection(body?.section);
      const f = body?.filters;
      if (!f || typeof f !== "object" || Array.isArray(f)) throw new ApiError("فلاتر التقرير غير صحيحة");
      if ([f.q, f.state, f.from, f.to].some(value => value !== undefined && typeof value !== "string")) throw new ApiError("فلاتر التقرير غير صحيحة");
      const filters = { q: f.q, state: f.state, from: f.from, to: f.to };
      const requests: MaterialRequest[] = [];
      let cursor: string | null = null;
      let scanned = 0;
      do {
        const result = await listMaterialRequests(caller.db, caller.uid, caller.feat("costs", "mat_view_all"), { ...filters, cursor: cursor ?? undefined }, 200);
        scanned += result.rows.length;
        if (scanned > 2000) throw new ApiError("تجاوزت النتائج 2000 طلب؛ ضيّق الفترة أو البحث ثم أعد التصدير");
        requests.push(...(result.rows as MaterialRequest[]).filter(request => section === "general" || request.lines.some(line => (line.section ?? request.section ?? "general") === section)));
        if (requests.reduce((total, request) => total + request.lines.filter(line => section === "general" || (line.section ?? request.section ?? "general") === section).length, 0) > 1200) throw new ApiError("تجاوزت النتائج 1200 صنف؛ ضيّق الفترة أو البحث ثم أعد التصدير");
        cursor = result.nextCursor;
      } while (cursor);
      if (!requests.some(request => request.lines.some(line => section === "general" || (line.section ?? request.section ?? "general") === section))) throw new ApiError("لا توجد مواد في الطلبات المطابقة للقسم والفلاتر");
      const pdf = await renderMaterialRequestsAggregatePdf(requests, section, { from: filters.from, to: filters.to });
      return new NextResponse(pdf as unknown as BodyInit, { headers: {
        "Content-Type": "application/pdf", "Cache-Control": "no-store",
        "Content-Disposition": `attachment; filename="material-requests.pdf"; filename*=UTF-8''${encodeURIComponent("طلبات-المواد-المجمعة.pdf")}`,
      } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof ApiError ? error.message : "تعذر إنشاء التقرير المجمع؛ أعد المحاولة" }, { status: error instanceof ApiError ? error.status : 500 });
    }
  });
}
