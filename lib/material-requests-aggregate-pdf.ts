import { MATERIAL_SECTIONS, materialRemaining, type MaterialRequest, type MaterialRequestLine, type MaterialSection } from "./material-requests";

const sectionOrder: MaterialSection[] = ["restaurant", "concerts", "contracts", "general"];
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

export type AggregateMaterialRow = { request: MaterialRequest; line: MaterialRequestLine; section: MaterialSection };

/** Preserve each request's saved quantities; the department is its requesting destination. */
export function materialAggregatePages(requests: MaterialRequest[], section: MaterialSection): AggregateMaterialRow[][] {
  const sorted = requests.filter(request => section === "general" || (request.section ?? "general") === section)
    .sort((a, b) => sectionOrder.indexOf(a.section ?? "general") - sectionOrder.indexOf(b.section ?? "general") || b.requestDate.localeCompare(a.requestDate) || b.id.localeCompare(a.id));
  const rows = sorted.flatMap(request => request.lines.map(line => ({ request, line, section: request.section ?? "general" })));
  const pages: AggregateMaterialRow[][] = [];
  for (let offset = 0; offset < rows.length; offset += 40) pages.push(rows.slice(offset, offset + 40));
  return pages;
}

export function buildMaterialRequestsAggregatePdf(requests: MaterialRequest[], section: MaterialSection, font: string, period: { from?: string; to?: string } = {}) {
  const pages = materialAggregatePages(requests, section);
  if (!pages.length) throw new Error("لا توجد مواد في الطلبات المطابقة للقسم والفلاتر");
  const rows = pages.flat();
  const requestCount = new Set(rows.map(row => row.request.id)).size;
  const periodLabel = period.from || period.to ? ` · الفترة: ${escape(period.from || "البداية")} إلى ${escape(period.to || "النهاية")}` : "";
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
    @font-face{font-family:Cairo;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}
    *{box-sizing:border-box}body{margin:0;background:#fff;color:#1c2d50;font-family:Cairo,Arial,sans-serif;font-size:9px}
    .sheet{break-after:page}.sheet:last-child{break-after:auto}
    header{display:flex;justify-content:space-between;align-items:end;border-bottom:2px solid #1c2d50;margin-bottom:5px;padding-bottom:3px}
    h1{font-size:16px;margin:0}.meta{font-size:8px;color:#64748b}table{width:100%;border-collapse:collapse;table-layout:fixed}
    th,td{border:1px solid #d6deea;padding:1px 2px;line-height:1.1;vertical-align:middle;overflow-wrap:anywhere}
    th{background:#1c2d50;color:white;font-weight:700}td:nth-child(n+4),th:nth-child(n+4){text-align:center}
    td{background:#fff}.group td{background:#e7edf7;font-weight:700;font-size:9px;padding:2px 4px}
    .num{font-family:Arial,sans-serif;direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums}
    .reference{font:6px Arial,sans-serif;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere}
    tbody tr:nth-child(even):not(.group) td{background:#f8fafc}
    .footer{margin-top:4px;color:#64748b;font-size:6px}
  </style></head><body>${pages.map((page, pageIndex) => {
    let previousSection: MaterialSection | null = null;
    const body = page.map(({ request, line, section: rowSection }) => {
      const heading = rowSection !== previousSection ? `<tr class="group"><td colspan="8">${rowSection === "general" ? "عام" : escape(MATERIAL_SECTIONS[rowSection])}</td></tr>` : "";
      previousSection = rowSection;
      return `${heading}<tr><td class="reference">${escape(request.number)}</td><td class="num">${escape(request.requestDate)}</td><td>${escape(line.name)}</td><td>${escape(line.unit)}</td><td class="num">${number(line.requested)}</td><td class="num">${number(line.received)}</td><td class="num">${number(materialRemaining(line))}</td><td class="num">${number(line.cancelled)}</td></tr>`;
    }).join("");
    return `<section class="sheet"><header><div><h1>تقرير طلبات المواد المجمع</h1><div class="meta">${section === "general" ? "جميع الأقسام" : escape(MATERIAL_SECTIONS[section])}${periodLabel} · ${requestCount} طلب · ${rows.length} صنف</div></div><div class="meta num">${pageIndex + 1} / ${pages.length}</div></header><table><colgroup><col style="width:18%"><col style="width:12%"><col style="width:30%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:8%"></colgroup><thead><tr><th>رقم الطلب</th><th>تاريخ الطلب</th><th>المادة</th><th>الوحدة</th><th>المطلوب</th><th>الواصل</th><th>المتبقي</th><th>الملغى</th></tr></thead><tbody>${body}</tbody></table><div class="footer">الكميات من الطلبات المحفوظة، بوحدة المخزون. عدد الأصناف في هذه الصفحة: ${page.length} من 40.</div></section>`;
  }).join("")}</body></html>`;
}
