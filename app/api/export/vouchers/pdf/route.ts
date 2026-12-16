import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireCaller, withActivityResponse } from "@/lib/server/guard";
import { readVouchers, voucherCreatorNames, voucherExportFilters } from "@/lib/server/vouchers-export-data";
import { renderBulkVouchersPdf } from "@/lib/server/vouchers-bulk-pdf";
import { selectVoucherRows } from "@/lib/vouchers-export";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      const body = await req.json();
      const { from, to, departments, kinds, creators: selectedCreators, allCreators } = voucherExportFilters(caller, body?.filters, "pdf");
      const { expense, receipt } = await readVouchers(caller.db, from, to, kinds);
      const rows = selectVoucherRows(expense, receipt, departments, kinds, selectedCreators, allCreators);
      if (!rows.length) throw new ApiError("لا توجد سندات مطابقة للاختيارات");
      if (rows.length > 100) throw new ApiError("يمكن تنزيل 100 سند في كل ملف PDF؛ حدد فترة أو أقسامًا أصغر");
      const creators = await voucherCreatorNames(caller.db, [...new Set(rows.map(row => row.v.createdBy).filter(Boolean))]);
      const pdf = await renderBulkVouchersPdf(rows, creators);
      return new NextResponse(new Uint8Array(pdf) as BodyInit, { headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="vouchers.pdf"; filename*=UTF-8''${encodeURIComponent("سندات-القبض-والصرف.pdf")}`,
        "Cache-Control": "no-store",
      } });
    } catch (error) {
      return NextResponse.json({ error: error instanceof ApiError ? error.message : "تعذر إنشاء ملف PDF للسندات" }, { status: error instanceof ApiError ? error.status : 500 });
    }
  });
}
