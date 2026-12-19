import { NextRequest } from "next/server";
import { ApiError, handle, requireCaller, requirePage } from "@/lib/server/guard";
import { ANALYTICS_SECTIONS, type AnalyticsSectionKey, type DepartmentKey } from "@/lib/analytics-types";
import { getAnalytics, parseRange } from "@/lib/server/analytics-data";
import { riyadhDateString } from "@/lib/event-date";

export const dynamic = "force-dynamic";

/* التحليلات التفصيلية للوحة التحكم. الصلاحية تُفحص هنا على الخادم لكل قسم:
   القسم الذي لا يملكه المستخدم لا يُحسب ولا يُرسل أصلاً، فلا يُكشف رقمه
   من تبويب الشبكة حتى لو أُخفي في الواجهة. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const caller = await requireCaller(req);
    requirePage(caller, "dashboard", "لوحة التحكم");
    const p = req.nextUrl.searchParams;
    const today = riyadhDateString(new Date());
    const range = parseRange(p.get("from"), p.get("to"), today);

    const sections = new Set<AnalyticsSectionKey>(
      ANALYTICS_SECTIONS.filter((s) => caller.feat("dashboard", s.feature)).map((s) => s.key),
    );
    if (!sections.size) throw new ApiError("لا تملك صلاحية عرض التحليلات", 403);

    const depts = new Set<DepartmentKey>();
    if (sections.has("concerts")) depts.add("concerts");
    if (sections.has("restaurant")) depts.add("restaurant");
    if (sections.has("contracts")) depts.add("contracts");
    if (sections.has("expenses") || sections.has("inventory")) depts.add("general");

    const profit = caller.feat("dashboard", "an_profit");
    const detail = caller.feat("dashboard", "an_detail");
    const result = await getAnalytics(caller.db, range, { sections, profit, detail, today }, depts, p.get("refresh") === "1");

    // أعمدة الربح وأرقامه لا تُرسل لمن لا يملك صلاحية «الربحية» (يبقى لديه الإيراد والتكلفة)
    if (!profit && result.overview) {
      result.overview = {
        ...result.overview,
        departments: result.overview.departments.map((d) => ({ ...d, profit: null })),
        totals: { ...result.overview.totals, profit: null },
      };
    }
    return result;
  });
}
