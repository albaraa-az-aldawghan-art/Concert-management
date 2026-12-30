"use client";
import { useFilteredPage } from "@/lib/use-filtered-page";

/* مهام الموظف في الحفلات. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { getConcertsByEmployee, getConcerts, getAllConcertItems } from "@/lib/firestore/concerts";
import { getConcertFood } from "@/lib/firestore/food";
import { useToast } from "@/components/ui/toast";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState, PageHeader, PageShell } from "@/components/ui/page";
import { Concert } from "@/types";
import { formatDate, formatTime } from "@/lib/utils";
import { SearchBox, DateFilterBar, Pagination, matchesDate, emptyDateFilter, DateFilterState, tsToDateStr, compareDateValues } from "@/components/ui/list-filters";
import { Package, UtensilsCrossed, Music, CalendarDays, Clock, MapPin, ChevronLeft, UsersRound } from "lucide-react";

const PAGE_SIZE = 10;

interface ConcertSummary {
  concert: Concert;
  materialsCount: number;
}

// Employees are pure VIEWERS: a grid of concert cards; clicking one opens an
// organized read-only detail page.
export default function EmployeeAssignmentsPage() {
  const { appUser, can, feat } = useAuth();
  const { showToast } = useToast();
  const [summaries, setSummaries] = useState<ConcertSummary[]>([]);
  /* مجموع كميات الأكل لكل حفلة — يُحسب للبطاقات المعروضة وحدها (عشر في الصفحة) بدل قراءة
     أكل كل الحفلات عند الفتح؛ الرقم نفسه، ويبقى محفوظاً عند الرجوع للصفحة */
  const [foodCounts, setFoodCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [dateF, setDateF] = useState<DateFilterState>(emptyDateFilter);
  const [timeFilter, setTimeFilter] = useState<"" | "upcoming" | "past">("");

  const [page, setPage] = useFilteredPage(search, dateF, timeFilter);

  // Admin and custom roles granted "employees" oversee all concerts
  /* «عرض مهام كل الموظفين» صلاحية مستقلة: من يفتح الصفحة يرى مهامه،
     ومن مُنح view_all يرى الجميع */
  const isAdmin = appUser?.role === "admin" || feat("employees", "view_all");
  const pageAllowed = isAdmin || can("employees");

  useEffect(() => {
    async function load() {
      if (!appUser) return;
      setLoading(true);
      setFoodCounts({});
      try {
        // مواد كل الحفلات قراءة واحدة صغيرة تُجمَّع بالحفلة، بدل استعلام لكل حفلة
        const [concerts, items] = await Promise.all([
          isAdmin ? getConcerts() : getConcertsByEmployee(appUser.uid),
          getAllConcertItems().catch(() => []),
        ]);
        const materials = new Map<string, number>();
        for (const item of items) materials.set(item.concertId, (materials.get(item.concertId) ?? 0) + (item.count ?? 0));
        setSummaries(concerts.map((concert) => ({ concert, materialsCount: materials.get(concert.id) ?? 0 })));
      } catch {
        showToast("حدث خطأ أثناء تحميل البيانات", "error");
      } finally {
        setLoading(false);
      }
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appUser]);

  const todayStr = tsToDateStr({ toDate: () => new Date() });
  const q = search.trim().toLowerCase();
  const numQ = search.trim().replace(/^#/, "");
  const filtered = summaries.filter(({ concert: c }) => {
    const dStr = tsToDateStr(c.date);
    if (timeFilter === "upcoming" && dStr < todayStr) return false;
    if (timeFilter === "past" && dStr >= todayStr) return false;
    if (!matchesDate(c.date, dateF)) return false;
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.venueName ?? "").toLowerCase().includes(q) ||
      (c.concertNumber != null && String(c.concertNumber).padStart(3, "0").includes(numQ))
    );
  }).sort((a, b) => compareDateValues(a.concert.date, b.concert.date));

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const missingFood = paginated.map(({ concert }) => concert.id).filter((id) => !(id in foodCounts));
  const missingKey = missingFood.join(",");

  useEffect(() => {
    if (!missingKey) return;
    let active = true;
    Promise.all(missingKey.split(",").map((id) => getConcertFood(id)
      .then((food) => [id, food.reduce((s, f) => s + (f.quantity ?? 0), 0)] as const)
      .catch(() => [id, 0] as const)))
      .then((rows) => { if (active) setFoodCounts((prev) => ({ ...prev, ...Object.fromEntries(rows) })); });
    return () => { active = false; };
  }, [missingKey]);

  if (loading) {
    return <LoadingState label="جارٍ تحميل حفلات الموظفين..." />;
  }

  if (appUser && !pageAllowed) {
    return <p className="text-center text-slate-400 py-12">غير مصرح لك بالوصول لهذه الصفحة</p>;
  }

  return (
    <PageShell>
      <PageHeader title={isAdmin ? "حفلات الموظفين" : "حفلاتي"} icon={UsersRound}
        description={`${filtered.length} حفلة · افتح الحفلة لعرض المواد والطعام والتفاصيل`} />

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="بحث بالرقم التسلسلي، اسم الحفلة، أو المكان..."
      />

      <DateFilterBar value={dateF} onChange={setDateF} matchedCount={filtered.length} unitLabel="حفلة" />

      {/* Own filter: upcoming vs past */}
      <div className="flex gap-2 flex-wrap">
        {([
          { key: "", label: "الكل" },
          { key: "upcoming", label: "القادمة" },
          { key: "past", label: "السابقة" },
        ] as { key: "" | "upcoming" | "past"; label: string }[]).map((f) => (
          <button
            key={f.key}
            onClick={() => setTimeFilter(f.key)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              timeFilter === f.key
                ? "bg-[#1C2D50] text-white"
                : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card><EmptyState icon={Music} title={summaries.length === 0 ? "لا توجد حفلات مسندة إليك" : "لا توجد نتائج مطابقة"}
          description={summaries.length > 0 ? "غيّر البحث أو فلتر التاريخ." : undefined} /></Card>
      ) : (
        <>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {paginated.map(({ concert, materialsCount }) => (
            <Link key={concert.id} href={`/employee/assignments/${concert.id}`}>
              <Card className="hover:shadow-md hover:border-[#D4DCE8] transition-all cursor-pointer h-full">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <h3 className="font-bold text-slate-800 text-base truncate">{concert.name}</h3>
                  {concert.concertNumber != null && (
                    <span className="text-xs font-bold bg-[#1C2D50] text-[#D4DCE8] px-2.5 py-1 rounded-full shrink-0">
                      #{String(concert.concertNumber).padStart(3, "0")}
                    </span>
                  )}
                </div>

                <div className="space-y-1.5 text-xs text-slate-500">
                  <p className="flex items-center gap-1.5 tabular-nums-auto">
                    <CalendarDays size={13} className="text-[#1C2D50] shrink-0" />
                    {formatDate(concert.date)}
                  </p>
                  <p className="flex items-center gap-1.5 font-bold text-[#1C2D50] tabular-nums-auto">
                    <Clock size={13} className="shrink-0" />
                    {formatTime(concert.date)}
                  </p>
                  {concert.venueName && (
                    <p className="flex items-center gap-1.5">
                      <MapPin size={13} className="text-slate-400 shrink-0" />
                      <span className="truncate">{concert.venueName}</span>
                    </p>
                  )}
                  {concert.peopleCount && (
                    <p className="flex items-center gap-1.5">
                      <UsersRound size={13} className="text-slate-400 shrink-0" />
                      <span className="truncate">{concert.peopleCount}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100">
                  <div className="flex gap-1.5">
                    <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums-auto">
                      <Package size={11} /> {materialsCount} مادة
                    </span>
                    <span className="inline-flex items-center gap-1 bg-orange-50 text-orange-700 text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums-auto">
                      <UtensilsCrossed size={11} /> {foodCounts[concert.id] ?? "…"} صنف
                    </span>
                  </div>
                  <ChevronLeft size={16} className="text-slate-300" />
                </div>
              </Card>
            </Link>
          ))}
        </div>
        <Pagination page={safePage} totalPages={totalPages} onChange={setPage} />
        </>
      )}
    </PageShell>
  );
}
