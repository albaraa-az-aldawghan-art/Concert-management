import { NextRequest, NextResponse } from "next/server";
import { ApiError, requireCaller, withActivityResponse } from "@/lib/server/guard";
import { selectVoucherRows } from "@/lib/vouchers-export";
import { buildVoucherWorkbook } from "@/lib/vouchers-export-workbook";
import { readVouchers, voucherCreatorNames, voucherCreators, voucherExportFilters } from "@/lib/server/vouchers-export-data";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function failure(error: unknown, fallback: string) {
  return NextResponse.json({ error: error instanceof ApiError ? error.message : fallback }, {
    status: error instanceof ApiError ? error.status : 500,
  });
}

export async function GET(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      return NextResponse.json({ creators: await voucherCreators(caller) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) { return failure(error, "تعذر تحميل الموظفين"); }
  });
}

export async function POST(req: NextRequest) {
  return withActivityResponse(async () => {
    try {
      const caller = await requireCaller(req);
      const body = await req.json();
      const { from, to, departments, kinds, creators, allCreators } = voucherExportFilters(caller, body?.filters, "excel");
      const { expense, receipt } = await readVouchers(caller.db, from, to, kinds);
      const rows = selectVoucherRows(expense, receipt, departments, kinds, creators, allCreators);
      const names = await voucherCreatorNames(caller.db, [...new Set(rows.map(r => r.v.createdBy).filter(Boolean))]);
      const book = buildVoucherWorkbook(rows, names, from, to);
      const buffer = await book.xlsx.writeBuffer();
      return new NextResponse(new Uint8Array(buffer) as BodyInit, { headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="vouchers.xlsx"; filename*=UTF-8''${encodeURIComponent("سندات-القبض-والصرف.xlsx")}`,
        "Cache-Control": "no-store",
      } });
    } catch (error) { return failure(error, "تعذر تصدير السندات"); }
  });
}
