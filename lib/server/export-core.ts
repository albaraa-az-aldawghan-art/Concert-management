import ExcelJS from "exceljs";
import type { Firestore } from "firebase-admin/firestore";
import { salesScopeLabel, type SalesExportScope } from "@/lib/sales-export-scope";
import { eventDateString } from "@/lib/event-date";
import { sharedCollection } from "@/lib/server/shared-reads";
import {
  ExportColumn, SALES_COLUMNS, COSTS_COLUMNS, BALANCE_COLUMNS, pickColumns,
} from "@/lib/server/export-columns";

/* ═══════════════════════════════════════════════════════════════
   بناء ملفات إكسل: ملف لكل سنة، اثنتا عشرة ورقة شهرية وورقة ملخص.

   الملف يُبنى عند كل طلب من البيانات الحيّة، فالرابط الثابت يعيد أحدث
   الأرقام دائماً — وهذا معنى «التحديث التلقائي»: لا نسخة مخزّنة تشيخ.

   الأرقام تُكتب أرقاماً حقيقية لا نصوصاً، مع تنسيق العملة والنِسَب، كي
   تعمل معادلات إكسل والجداول المحورية عليها مباشرة.
   ═══════════════════════════════════════════════════════════════ */

const MONTHS = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
];
const WEEKDAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];

const NAVY = "FF1C2D50";
const NAVY_SOFT = "FFEEF1F7";
const r2 = (n: number) => Math.round(n * 100) / 100;

/** تمييز الحفلة الملغاة بصرياً في ملف المبيعات من أول عمود مختار إلى آخره. */
export function styleCancelledConcertRow(row: ExcelJS.Row, colCount: number, statusColumn: number) {
  for (let column = 1; column <= colCount; column++) {
    const cell = row.getCell(column);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEE2E2" } };
    cell.font = { ...(cell.font ?? {}), color: { argb: "FFB91C1C" } };
    cell.border = {
      top: { style: "thin", color: { argb: "FFFCA5A5" } },
      bottom: { style: "thin", color: { argb: "FFFCA5A5" } },
    };
  }
  if (statusColumn > 0) row.getCell(statusColumn).font = { bold: true, color: { argb: "FF991B1B" } };
}

/** تنسيق العرض لكل نوع رقم — العملة بفاصلة آلاف ورقمين عشريين */
const FORMATS: Record<string, string> = {
  money: '#,##0.00',
  int: '#,##0',
  pct: '0.0%',
  date: 'yyyy-mm-dd',
};

/* ── أدوات مشتركة ── */

function toDate(v: unknown): Date | null {
  if (!v) return null;
  if (typeof v === "object" && v !== null && "toDate" in v) {
    try { return (v as { toDate: () => Date }).toDate(); } catch { return null; }
  }
  if (typeof v === "object" && v !== null && "seconds" in v) {
    return new Date((v as { seconds: number }).seconds * 1000);
  }
  if (typeof v === "string") {
    const t = Date.parse(v);
    return isNaN(t) ? null : new Date(t);
  }
  return null;
}

/** الشهر (0-11) لتاريخ ما، أو -1 إن كان خارج السنة المطلوبة */
function monthOf(d: Date | null, year: number): number {
  if (!d) return -1;
  return d.getFullYear() === year ? d.getMonth() : -1;
}

const STATUS_AR: Record<string, string> = {
  planned: "غير مؤكدة",
  confirmed: "مؤكدة",
  completed: "مكتملة",
  cancelled: "ملغاة",
};
/** الحالات القديمة السبع تُترجم إلى الأربع المعتمدة */
function statusAr(s: string): string {
  if (STATUS_AR[s]) return STATUS_AR[s];
  return s === "cancelled" ? "ملغاة" : "مؤكدة";
}

/** ترويسة الورقة: صف عنوان عريض ثم صف رؤوس الأعمدة */
function writeHeader(ws: ExcelJS.Worksheet, title: string, subtitle: string, colCount: number) {
  ws.views = [{ rightToLeft: true, state: "frozen", ySplit: 3 }];

  const t = ws.addRow([title]);
  t.font = { bold: true, size: 14, color: { argb: NAVY } };
  t.height = 22;
  ws.mergeCells(t.number, 1, t.number, Math.max(colCount, 1));

  const s = ws.addRow([subtitle]);
  s.font = { size: 10, color: { argb: "FF64748B" } };
  ws.mergeCells(s.number, 1, s.number, Math.max(colCount, 1));
}

function writeColumnHeaders(ws: ExcelJS.Worksheet, labels: string[]) {
  const row = ws.addRow(labels);
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: NAVY }, size: 11 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_SOFT } };
    cell.alignment = { horizontal: "right", vertical: "middle", wrapText: true };
    cell.border = { bottom: { style: "thin", color: { argb: "FFD4DCE8" } } };
  });
  row.height = 20;
  return row.number;
}

function applyFormats(ws: ExcelJS.Worksheet, firstDataRow: number, lastRow: number, cols: { fmt?: string }[]) {
  for (let c = 0; c < cols.length; c++) {
    const fmt = cols[c].fmt ? FORMATS[cols[c].fmt as string] : null;
    if (!fmt) continue;
    for (let r = firstDataRow; r <= lastRow; r++) {
      ws.getCell(r, c + 1).numFmt = fmt;
    }
  }
}

/** صف مجاميع بخلفية فاتحة — يُجمع الأعمدة الرقمية المطلوبة فقط */
function writeTotalsRow(
  ws: ExcelJS.Worksheet,
  cols: ExportColumn[],
  rows: (string | number | Date | null)[][],
  label = "الإجمالي"
) {
  if (rows.length === 0) return;
  const values: (string | number | null)[] = cols.map((c, i) => {
    if (i === 0) return label;
    if (c.fmt === "money" || c.fmt === "int") {
      const sum = rows.reduce((s, r) => s + (typeof r[i] === "number" ? (r[i] as number) : 0), 0);
      return r2(sum);
    }
    return null;
  });
  const row = ws.addRow(values);
  row.eachCell((cell, i) => {
    cell.font = { bold: true, color: { argb: NAVY } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_SOFT } };
    const fmt = cols[i - 1]?.fmt;
    if (fmt && FORMATS[fmt] && fmt !== "date") cell.numFmt = FORMATS[fmt];
  });
  return row;
}

/* ═══ تصدير المبيعات (الحفلات) ═══ */

export async function buildSalesWorkbook(
  db: Firestore,
  year: number,
  colsRaw: string | null,
  scope?: SalesExportScope,
): Promise<ExcelJS.Workbook> {
  const cols = pickColumns(SALES_COLUMNS, colsRaw);

  const yearStart = new Date(Date.UTC(year, 0, 1));
  const nextYearStart = new Date(Date.UTC(year + 1, 0, 1));
  const concertsSnap = scope ? { docs: (await Promise.all(
    Array.from({ length: Math.ceil(scope.concertIds.length / 100) }, (_, index) =>
      db.getAll(...scope.concertIds.slice(index * 100, (index + 1) * 100).map(id => db.collection("concerts").doc(id))))
  )).flat() } : await db.collection("concerts")
    .where("date", ">=", yearStart)
    .where("date", "<", nextYearStart)
    .get();
  if (scope) {
    for (const doc of concertsSnap.docs) {
      if (!doc.exists) throw new Error("تغيّرت قائمة الحفلات — حدّث الصفحة وأعد التصدير");
      const c = doc.data()!;
      const date = eventDateString(c[scope.dateField]);
      if ((scope.from && (!date || date < scope.from)) || (scope.to && (!date || date > scope.to)) ||
          (scope.financialOnly && c.status === "cancelled")) {
        throw new Error("تغيّرت بيانات حفلة خارج الفلاتر — حدّث الصفحة وأعد التصدير");
      }
    }
  }
  const concertIds = concertsSnap.docs.map((doc) => doc.id);

  // Firestore يسمح بعدد محدود داخل in؛ نجزّئ المعرّفات ونقرأ فقط السجلات
  // المرتبطة بحفلات السنة المطلوبة بدلاً من مسح تاريخ النظام كله.
  async function relatedDocs(collectionName: string) {
    if (concertIds.length === 0) return [];
    const chunks: string[][] = [];
    for (let index = 0; index < concertIds.length; index += 30) chunks.push(concertIds.slice(index, index + 30));
    const snapshots = await Promise.all(chunks.map((ids) =>
      db.collection(collectionName).where("concertId", "in", ids).get()));
    return snapshots.flatMap((snapshot) => snapshot.docs);
  }

  // أصناف الأكل وأسماء الفريق لا تظهر إلا في أعمدتها: لا تُقرأ إن لم تُختر
  const wants = (...keys: string[]) => cols.some((col) => keys.includes(col.key));
  const [paymentDocs, outgoingDocs, foodDocs] = await Promise.all([
    relatedDocs("concert_payments"),
    relatedDocs("cost_outgoing"),
    wants("food") ? relatedDocs("concert_food") : Promise.resolve([]),
  ]);

  /* الدفعات وخامات التكاليف وأصناف الأكل تُجمَّع مرة واحدة حسب الحفلة */
  interface PayRow {
    amount: number; date: string; method: string; cardType: string | null;
    bankName: string | null; senderName: string | null; receiverName: string | null;
    invoiceNumber: string | null; hasInvoice: boolean | null;
  }
  const paysBy = new Map<string, PayRow[]>();
  for (const d of paymentDocs) {
    const p = d.data() as Record<string, unknown>;
    const cid = p.concertId as string;
    const arr = paysBy.get(cid) ?? [];
    arr.push({
      amount: (p.amount as number) ?? 0,
      date: (p.date as string) ?? "",
      method: (p.method as string) ?? "",
      cardType: (p.cardType as string) ?? null,
      bankName: (p.bankName as string) ?? null,
      senderName: (p.senderName as string) ?? null,
      receiverName: (p.receiverName as string) ?? null,
      invoiceNumber: (p.invoiceNumber as string) ?? null,
      hasInvoice: (p.hasInvoice as boolean) ?? null,
    });
    paysBy.set(cid, arr);
  }

  const METHOD_AR: Record<string, string> = {
    card: "شبكة", cash: "كاش", bank_transfer: "تحويل بنكي",
  };
  const CARD_AR: Record<string, string> = { visa: "فيزا", mada: "مدى" };

  /** وصف دفعة واحدة كاملاً: المبلغ والوسيلة والتاريخ وطرفها وفاتورتها */
  function payLine(p: PayRow): string {
    const bits = [
      `${p.amount.toLocaleString("en-US")} ريال`,
      METHOD_AR[p.method] ?? p.method,
      p.method === "card" ? (CARD_AR[p.cardType ?? ""] ?? "") : "",
      p.method === "bank_transfer" ? [p.bankName, p.senderName].filter(Boolean).join(" — ") : "",
      p.method === "cash" ? (p.receiverName ? `المستلم: ${p.receiverName}` : "") : "",
      p.date,
      p.invoiceNumber ? `فاتورة ${p.invoiceNumber}` : p.hasInvoice === false ? "بدون فاتورة" : "",
    ].filter(Boolean);
    return bits.join(" · ");
  }
  const rawBy = new Map<string, number>();
  for (const d of outgoingDocs) {
    const o = d.data() as { concertId: string | null; totalCost: number };
    if (!o.concertId) continue;
    rawBy.set(o.concertId, (rawBy.get(o.concertId) ?? 0) + (o.totalCost ?? 0));
  }
  const foodBy = new Map<string, string[]>();
  for (const d of foodDocs) {
    const f = d.data() as { concertId: string; categoryName: string; selectedOption: string; quantity: number | null };
    const label = `${f.selectedOption || f.categoryName}${f.quantity ? ` ×${f.quantity}` : ""}`;
    const arr = foodBy.get(f.concertId) ?? [];
    arr.push(label);
    foodBy.set(f.concertId, arr);
  }

  const users = wants("sups", "emps") ? await sharedCollection(db, "users") : { docs: [] };
  const nameOf = new Map(users.docs.map((d) => [d.id, (d.data().name as string) ?? ""]));

  /** صف واحد لكل حفلة بالأعمدة المختارة */
  function rowFor(id: string, c: Record<string, unknown>): (string | number | Date | null)[] {
    const rawDate = toDate(c.date);
    const date = scope && rawDate ? new Date(`${eventDateString(c.date)}T00:00:00Z`) : rawDate;
    const vatRate = (c.vatRate as number) ?? 15;
    const price = (c.price as number) ?? 0;
    // نفس معادلة العقد حرفاً بحرف كي تتطابق الأرقام مع المطبوع
    const net = r2(price / (1 + vatRate / 100));
    const vat = r2(price - net);
    const pays = paysBy.get(id) ?? [];
    const paid = pays.reduce((s, p) => s + p.amount, 0);
    const raw = rawBy.get(id) ?? 0;
    const hall =
      c.hallCostType === "percentage"
        ? r2((price * ((c.hallCostValue as number) ?? 0)) / 100)
        : ((c.hallCostValue as number) ?? 0);
    const external = (c.externalItemsCost as number) ?? 0;
    const internal = (c.internalItemsValue as number) ?? 0;
    const transport = (c.transportCost as number) ?? 0;
    const labor = (c.laborCost as number) ?? 0;
    const otherExp = (c.otherExpensesCost as number) ?? 0;
    // المواد الداخلية أصول ترجع بعد الحفلة فلا تدخل التكلفة
    const costs = r2(hall + raw + external + transport + labor + otherExp);
    const profit = r2(net - costs);

    const V: Record<string, string | number | Date | null> = {
      no: (c.concertNumber as number) ?? null,
      name: (c.name as string) ?? "",
      date: date,
      weekday: date ? WEEKDAYS[date.getDay()] : "",
      client: (c.clientName as string) ?? "",
      phone: (c.clientPhone as string) ?? "",
      phone2: (c.clientPhone2 as string) ?? "",
      venue: (c.venueName as string) ?? "",
      people: (c.peopleCount as string) ?? "",
      status: statusAr(c.status as string),
      price: r2(price),
      vat,
      net,
      paid: r2(paid),
      due: c.status === "cancelled" ? 0 : r2(price - paid),
      payCount: pays.length,
      lastPay: pays.length ? toDate(pays.map((p) => p.date).sort().at(-1)!) : null,
      // كل دفعة سطر داخل الخلية، فيبقى صف الحفلة واحداً لا يتكرّر
      payMethods: pays.map((p) => METHOD_AR[p.method] ?? p.method).join(String.fromCharCode(10)),
      payDates: pays.map((p) => p.date).join(String.fromCharCode(10)),
      payAmounts: pays.map((p) => p.amount.toLocaleString("en-US")).join(String.fromCharCode(10)),
      payBanks: pays
        .map((p) => (p.method === "bank_transfer" ? p.bankName ?? "" : p.method === "card" ? CARD_AR[p.cardType ?? ""] ?? "" : ""))
        .join(String.fromCharCode(10)),
      paySenders: pays.map((p) => p.senderName ?? p.receiverName ?? "").join(String.fromCharCode(10)),
      invoiceNo: (c.invoiceNumber as string | null) ?? "",
      invoiceStatus:
        c.hasInvoice === false ? "بدون فاتورة"
        : c.hasInvoice === true ? (String(c.invoiceNumber ?? "").trim() ? "مسجّلة" : "لم تُسجَّل")
        : "",
      payDetails: pays.map(payLine).join(String.fromCharCode(10)),
      hall: r2(hall),
      raw: r2(raw),
      external: r2(external),
      internal: r2(internal),
      transport: r2(transport),
      labor: r2(labor),
      otherExp: r2(otherExp),
      costs,
      profit,
      margin: net > 0 ? r2(profit / net * 1000) / 1000 : 0,
      sups: ((c.supervisorIds as string[]) ?? []).map((u) => nameOf.get(u) ?? "").filter(Boolean).join("، "),
      emps: ((c.employeeIds as string[]) ?? []).map((u) => nameOf.get(u) ?? "").filter(Boolean).join("، "),
      food: (foodBy.get(id) ?? []).join("، "),
      notes: (c.notes as string) ?? "",
      refund: (c.refundAmount as number) ?? null,
      cancelWhy: (c.cancellationReason as string) ?? "",
    };
    return cols.map((col) => V[col.key] ?? null);
  }

  /* توزيع الحفلات على أشهر السنة المطلوبة */
  const scopedMonth = (c: Record<string, unknown>) => {
    const date = eventDateString(c[scope?.dateField ?? "date"]);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.slice(0, 7) : "بلا تاريخ";
  };
  const periods = scope
    ? [...new Set(concertsSnap.docs.map(d => scopedMonth(d.data()!)))].sort()
    : MONTHS;
  const monthLabels = scope ? periods.map(key => key === "بلا تاريخ" ? key : `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`) : MONTHS;
  const byMonth: Record<number, { values: (string | number | Date | null)[]; cancelled: boolean }[]> = {};
  for (let m = 0; m < periods.length; m++) byMonth[m] = [];
  const monthlyStats = Array.from({ length: periods.length }, () => ({
    count: 0, price: 0, vat: 0, net: 0, paid: 0, due: 0, costs: 0, profit: 0, cancelled: 0,
  }));

  for (const d of concertsSnap.docs) {
    const c = d.data() as Record<string, unknown>;
    const date = toDate(c.date);
    const m = scope ? periods.indexOf(scopedMonth(c)) : monthOf(date, year);
    if (m < 0) continue;
    byMonth[m].push({ values: rowFor(d.id, c), cancelled: c.status === "cancelled" });

    const vatRate = (c.vatRate as number) ?? 15;
    const price = (c.price as number) ?? 0;
    const net = r2(price / (1 + vatRate / 100));
    const pays = paysBy.get(d.id) ?? [];
    const paid = pays.reduce((s, p) => s + p.amount, 0);
    const hall = c.hallCostType === "percentage"
      ? r2((price * ((c.hallCostValue as number) ?? 0)) / 100)
      : ((c.hallCostValue as number) ?? 0);
    const costs = r2(hall + (rawBy.get(d.id) ?? 0) + ((c.externalItemsCost as number) ?? 0) +
      ((c.transportCost as number) ?? 0) + ((c.laborCost as number) ?? 0) + ((c.otherExpensesCost as number) ?? 0));

    const s = monthlyStats[m];
    s.count++;
    s.price += price;
    s.vat += r2(price - net);
    s.net += net;
    s.paid += paid;
    s.due += c.status === "cancelled" ? 0 : price - paid;
    s.costs += costs;
    s.profit += net - costs;
    if (c.status === "cancelled") s.cancelled++;
  }

  /* ── بناء المصنّف ── */
  const wb = new ExcelJS.Workbook();
  wb.creator = "الفريج لإدارة الفعاليات";
  wb.created = new Date();

  for (let m = 0; m < periods.length; m++) {
    const ws = wb.addWorksheet(monthLabels[m], { views: [{ rightToLeft: true }] });
    ws.columns = cols.map((c) => ({ width: c.width }));

    writeHeader(ws, scope ? `المبيعات — ${monthLabels[m]}` : `المبيعات — ${MONTHS[m]} ${year}`,
      `${scope ? salesScopeLabel(scope) + " · " : ""}${byMonth[m].length} حفلة`, cols.length);
    const headerRow = writeColumnHeaders(ws, cols.map((c) => c.label));

    const statusColumn = cols.findIndex((column) => column.key === "status") + 1;
    for (const entry of byMonth[m]) {
      const row = ws.addRow(entry.values);
      // أعمدة تفاصيل الدفعات متعددة الأسطر — بلا التفاف تظهر سطراً واحداً
      cols.forEach((c, ci) => {
        if (c.key.startsWith("pay") && c.key !== "payCount" && c.key !== "lastPay") {
          row.getCell(ci + 1).alignment = { wrapText: true, vertical: "top", horizontal: "right" };
        }
      });
      if (entry.cancelled) styleCancelledConcertRow(row, cols.length, statusColumn);
    }
    const lastRow = headerRow + byMonth[m].length;
    applyFormats(ws, headerRow + 1, lastRow, cols);
    if (byMonth[m].length > 0) {
      ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: cols.length } };
      writeTotalsRow(ws, cols, byMonth[m].map((entry) => entry.values));
    } else {
      ws.addRow(["لا توجد حفلات في هذا الشهر"]).font = { color: { argb: "FF94A3B8" }, italic: true };
    }
    ws.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRow }];
  }

  /* ── ورقة الملخص السنوي ── */
  const sum = wb.addWorksheet(scope ? "ملخص الفترة" : `ملخص ${year}`, { views: [{ rightToLeft: true }] });
  const sumCols = [
    { label: "الشهر", width: scope ? 18 : 12 },
    { label: "عدد الحفلات", width: 12, fmt: "int" },
    { label: "الملغاة", width: 10, fmt: "int" },
    { label: "الإيرادات شاملة الضريبة", width: 20, fmt: "money" },
    { label: "الضريبة", width: 14, fmt: "money" },
    { label: "الصافي قبل الضريبة", width: 18, fmt: "money" },
    { label: "المحصَّل", width: 14, fmt: "money" },
    { label: "المتبقي", width: 14, fmt: "money" },
    { label: "التكاليف", width: 14, fmt: "money" },
    { label: "الربح", width: 14, fmt: "money" },
  ];
  sum.columns = sumCols.map((c) => ({ width: c.width }));
  writeHeader(sum, scope ? "ملخص المبيعات للفترة المختارة" : `ملخص المبيعات لسنة ${year}`,
    scope ? salesScopeLabel(scope) : "مجاميع كل شهر ثم مجموع السنة", sumCols.length);
  const sumHeader = writeColumnHeaders(sum, sumCols.map((c) => c.label));

  const totals = { count: 0, cancelled: 0, price: 0, vat: 0, net: 0, paid: 0, due: 0, costs: 0, profit: 0 };
  for (let m = 0; m < periods.length; m++) {
    const s = monthlyStats[m];
    sum.addRow([
      monthLabels[m], s.count, s.cancelled, r2(s.price), r2(s.vat), r2(s.net),
      r2(s.paid), r2(s.due), r2(s.costs), r2(s.profit),
    ]);
    totals.count += s.count; totals.cancelled += s.cancelled; totals.price += s.price;
    totals.vat += s.vat; totals.net += s.net; totals.paid += s.paid;
    totals.due += s.due; totals.costs += s.costs; totals.profit += s.profit;
  }
  const totalRow = sum.addRow([
    "الإجمالي", totals.count, totals.cancelled, r2(totals.price), r2(totals.vat),
    r2(totals.net), r2(totals.paid), r2(totals.due), r2(totals.costs), r2(totals.profit),
  ]);
  totalRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: NAVY } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_SOFT } };
  });
  applyFormats(sum, sumHeader + 1, totalRow.number, sumCols);
  sum.views = [{ rightToLeft: true, state: "frozen", ySplit: sumHeader }];

  return wb;
}

/* ═══ تصدير التكاليف ═══ */

export async function buildCostsWorkbook(
  db: Firestore,
  year: number,
  colsRaw: string | null
): Promise<ExcelJS.Workbook> {
  const cols = pickColumns(COSTS_COLUMNS, colsRaw);

  const [itemsSnap, incSnap, outSnap, prodSnap, dmgSnap] = await Promise.all([
    sharedCollection(db, "cost_items"),
    sharedCollection(db, "cost_incoming"),
    sharedCollection(db, "cost_outgoing"),
    sharedCollection(db, "cost_production"),
    sharedCollection(db, "cost_damage"),
  ]);

  const itemName = new Map(itemsSnap.docs.map((d) => [d.id, (d.data().name as string) ?? ""]));
  const itemUnit = new Map(itemsSnap.docs.map((d) => [d.id, (d.data().unit as string) ?? ""]));

  interface Move {
    date: Date | null; kind: string; item: string; barcode: string; unit: string;
    qty: number; price: number; total: number; party: string; client: string;
    /* الوجهة تخصّ المنصرف وحده — تبقى فارغة في الوارد والإنتاج والتالف */
    channel?: string;
    returned: number | null; damaged: number | null; note: string;
  }
  const moves: Move[] = [];

  for (const d of incSnap.docs) {
    const e = d.data() as Record<string, unknown>;
    moves.push({
      date: toDate(e.invoiceDate) ?? toDate(e.createdAt), kind: "وارد",
      item: (e.itemName as string) ?? itemName.get(e.itemBarcode as string) ?? "",
      barcode: (e.itemBarcode as string) ?? "", unit: (e.unit as string) ?? "",
      qty: (e.quantity as number) ?? 0, price: (e.priceBeforeVat as number) ?? 0,
      total: (e.totalBeforeVat as number) ?? 0, party: (e.supplierName as string) ?? "",
      client: "", returned: null, damaged: null, note: "",
    });
  }
  /* الوجهة كما تُعرض في الواجهة — والفارغة تُكتب صراحةً لا تُترك بيضاء */
  const CHANNEL_LABEL: Record<string, string> = {
    restaurant: "المطعم", concerts: "حفلة", contracts: "عقد", general: "عام",
  };
  for (const d of outSnap.docs) {
    const e = d.data() as Record<string, unknown>;
    moves.push({
      date: toDate(e.dispenseDate) ?? toDate(e.createdAt), kind: "منصرف",
      item: (e.itemName as string) ?? "", barcode: (e.itemBarcode as string) ?? "",
      unit: (e.unit as string) ?? "", qty: (e.quantity as number) ?? 0,
      price: (e.unitPrice as number) ?? 0, total: (e.totalCost as number) ?? 0,
      party: (e.departmentName as string) ?? "",
      channel: CHANNEL_LABEL[(e.channel as string) ?? ""] ?? "بلا وجهة",
      client: ((e.clientName as string) || (e.concertName as string) || (e.manualConcertName as string) || ""),
      returned: (e.returnedQty as number) ?? 0, damaged: (e.damagedQty as number) ?? 0, note: "",
    });
  }
  for (const d of prodSnap.docs) {
    const p = d.data() as Record<string, unknown>;
    const inputs = ((p.inputs as { itemName: string; qty: number; unit: string }[]) ?? [])
      .map((i) => `${i.itemName} ${i.qty}${i.unit}`).join(" + ");
    moves.push({
      date: toDate(p.productionDate) ?? toDate(p.createdAt), kind: "إنتاج",
      item: (p.outputName as string) ?? "", barcode: (p.outputBarcode as string) ?? "",
      unit: (p.outputUnit as string) ?? "", qty: (p.outputQty as number) ?? 0,
      price: (p.unitCost as number) ?? 0, total: (p.totalCost as number) ?? 0,
      party: "الإنتاج", client: "", returned: null, damaged: null,
      note: inputs + ((p.notes as string) ? ` — ${p.notes}` : ""),
    });
  }
  for (const d of dmgSnap.docs) {
    const x = d.data() as Record<string, unknown>;
    moves.push({
      date: toDate(x.damageDate) ?? toDate(x.createdAt), kind: "تالف",
      item: (x.itemName as string) ?? "", barcode: (x.itemBarcode as string) ?? "",
      unit: (x.unit as string) ?? "", qty: (x.quantity as number) ?? 0,
      price: (x.unitCost as number) ?? 0, total: (x.totalCost as number) ?? 0,
      party: x.source === "store" ? "تلف المستودع" : "تلف بعد الصرف",
      client: ((x.clientName as string) || (x.concertName as string) || ""),
      returned: null, damaged: null, note: (x.reason as string) ?? "",
    });
  }

  const rowOf = (m: Move) => cols.map((c) => (m as unknown as Record<string, string | number | Date | null>)[c.key] ?? null);

  const byMonth: Record<number, Move[]> = {};
  for (let i = 0; i < 12; i++) byMonth[i] = [];
  for (const m of moves) {
    const mi = monthOf(m.date, year);
    if (mi >= 0) byMonth[mi].push(m);
  }
  for (let i = 0; i < 12; i++) {
    byMonth[i].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
  }

  /** أرصدة كل صنف حتى نهاية شهر معيّن — تُحسب بإعادة تشغيل الحركات */
  function balancesUpTo(monthEnd: Date) {
    const st = new Map<string, { qty: number; value: number; inQty: number; outQty: number }>();
    const S = (b: string) => {
      if (!st.has(b)) st.set(b, { qty: 0, value: 0, inQty: 0, outQty: 0 });
      return st.get(b)!;
    };
    const upto = moves
      .filter((m) => m.date && m.date <= monthEnd)
      .sort((a, b) => (a.date!.getTime() - b.date!.getTime()));

    for (const m of upto) {
      const s = S(m.barcode);
      if (m.kind === "وارد" || m.kind === "إنتاج") {
        s.qty += m.qty; s.inQty += m.qty; s.value = r2(s.value + m.total);
      } else if (m.kind === "منصرف") {
        const net = m.qty - (m.returned ?? 0);
        const avg = s.qty > 0 ? s.value / s.qty : 0;
        s.qty -= net; s.outQty += net; s.value = r2(s.value - avg * net);
      } else if (m.kind === "تالف" && m.party === "تلف المستودع") {
        const avg = s.qty > 0 ? s.value / s.qty : 0;
        s.qty -= m.qty; s.outQty += m.qty; s.value = r2(s.value - avg * m.qty);
      }
    }
    return st;
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = "الفريج لإدارة الفعاليات";
  wb.created = new Date();

  const monthlyStats = Array.from({ length: 12 }, () => ({ inc: 0, out: 0, prod: 0, dmg: 0, moves: 0 }));

  for (let m = 0; m < 12; m++) {
    const ws = wb.addWorksheet(MONTHS[m], { views: [{ rightToLeft: true }] });
    ws.columns = cols.map((c) => ({ width: c.width }));

    const list = byMonth[m];
    writeHeader(ws, `التكاليف — ${MONTHS[m]} ${year}`, `${list.length} حركة`, cols.length);
    const headerRow = writeColumnHeaders(ws, cols.map((c) => c.label));

    for (const mv of list) ws.addRow(rowOf(mv));
    const lastRow = headerRow + list.length;
    applyFormats(ws, headerRow + 1, lastRow, cols);
    if (list.length > 0) {
      ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: cols.length } };
      writeTotalsRow(ws, cols, list.map(rowOf));
    } else {
      ws.addRow(["لا توجد حركات في هذا الشهر"]).font = { color: { argb: "FF94A3B8" }, italic: true };
    }

    for (const mv of list) {
      const s = monthlyStats[m];
      s.moves++;
      if (mv.kind === "وارد") s.inc += mv.total;
      else if (mv.kind === "منصرف") s.out += mv.total;
      else if (mv.kind === "إنتاج") s.prod += mv.total;
      else if (mv.kind === "تالف") s.dmg += mv.total;
    }

    /* ── لقطة الأرصدة آخر الشهر ── */
    ws.addRow([]);
    const secTitle = ws.addRow([`أرصدة الأصناف في نهاية ${MONTHS[m]} ${year}`]);
    secTitle.font = { bold: true, size: 12, color: { argb: NAVY } };
    ws.mergeCells(secTitle.number, 1, secTitle.number, Math.max(BALANCE_COLUMNS.length, 1));

    const balHeader = writeColumnHeaders(ws, BALANCE_COLUMNS.map((c) => c.label));
    const monthEnd = new Date(Date.UTC(year, m + 1, 0, 23, 59, 59));
    const bal = balancesUpTo(monthEnd);
    let balRows = 0;
    for (const [barcode, s] of [...bal.entries()].sort((a, b) =>
      (itemName.get(a[0]) ?? "").localeCompare(itemName.get(b[0]) ?? "", "ar"))) {
      if (s.inQty === 0 && s.outQty === 0) continue;
      ws.addRow([
        itemName.get(barcode) ?? "—", barcode, itemUnit.get(barcode) ?? "",
        r2(s.inQty), r2(s.outQty), r2(s.qty), r2(Math.max(0, s.value)),
        s.qty > 0 ? r2(s.value / s.qty) : 0,
      ]);
      balRows++;
    }
    if (balRows === 0) {
      ws.addRow(["لا توجد أرصدة بعد"]).font = { color: { argb: "FF94A3B8" }, italic: true };
    } else {
      applyFormats(ws, balHeader + 1, balHeader + balRows, BALANCE_COLUMNS);
    }
    ws.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRow }];
  }

  /* ── ملخص السنة ── */
  const sum = wb.addWorksheet(`ملخص ${year}`, { views: [{ rightToLeft: true }] });
  const sumCols = [
    { label: "الشهر", width: 12 },
    { label: "عدد الحركات", width: 12, fmt: "int" },
    { label: "قيمة الوارد", width: 16, fmt: "money" },
    { label: "قيمة المنصرف", width: 16, fmt: "money" },
    { label: "قيمة الإنتاج", width: 16, fmt: "money" },
    { label: "قيمة التالف", width: 16, fmt: "money" },
  ];
  sum.columns = sumCols.map((c) => ({ width: c.width }));
  writeHeader(sum, `ملخص التكاليف لسنة ${year}`, "مجاميع كل شهر ثم مجموع السنة", sumCols.length);
  const sumHeader = writeColumnHeaders(sum, sumCols.map((c) => c.label));

  const T = { moves: 0, inc: 0, out: 0, prod: 0, dmg: 0 };
  for (let m = 0; m < 12; m++) {
    const s = monthlyStats[m];
    sum.addRow([MONTHS[m], s.moves, r2(s.inc), r2(s.out), r2(s.prod), r2(s.dmg)]);
    T.moves += s.moves; T.inc += s.inc; T.out += s.out; T.prod += s.prod; T.dmg += s.dmg;
  }
  const tRow = sum.addRow(["الإجمالي", T.moves, r2(T.inc), r2(T.out), r2(T.prod), r2(T.dmg)]);
  tRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: NAVY } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY_SOFT } };
  });
  applyFormats(sum, sumHeader + 1, tRow.number, sumCols);
  sum.views = [{ rightToLeft: true, state: "frozen", ySplit: sumHeader }];

  return wb;
}

/* ═══ تصدير الموارد (جرد لحظي — لا حركة زمنية، فورقة واحدة تكفي) ═══ */

const WAREHOUSE_COLUMNS: ExportColumn[] = [
  { key: "name",      label: "الاسم",        width: 30 },
  { key: "type",      label: "النوع",        width: 12 },
  { key: "total",     label: "الإجمالي",     width: 12, fmt: "int" },
  { key: "available", label: "المتوفر",      width: 12, fmt: "int" },
  { key: "used",      label: "المستخدم",     width: 12, fmt: "int" },
  { key: "price",     label: "سعر الحبة",    width: 14, fmt: "money" },
  { key: "value",     label: "قيمة المتوفر", width: 16, fmt: "money" },
];

interface WarehouseRow {
  name: string; type: "internal" | "external";
  totalCount: number; availableCount: number; pricePerUnit: number | null;
  order: number | null;
}

export async function buildWarehouseWorkbook(db: Firestore): Promise<ExcelJS.Workbook> {
  const snap = await sharedCollection(db, "warehouse_items");
  const items: WarehouseRow[] = snap.docs.map((d) => {
    const e = d.data() as Record<string, unknown>;
    return {
      name: (e.name as string) ?? "",
      type: e.type === "external" ? "external" : "internal",
      totalCount: (e.totalCount as number) ?? 0,
      availableCount: (e.availableCount as number) ?? 0,
      pricePerUnit: (e.pricePerUnit as number | null) ?? null,
      order: (e.order as number) ?? null,
    };
  });
  items.sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));

  const wb = new ExcelJS.Workbook();
  wb.creator = "الفريج لإدارة الفعاليات";
  wb.created = new Date();

  const ws = wb.addWorksheet("الموارد", { views: [{ rightToLeft: true }] });
  ws.columns = WAREHOUSE_COLUMNS.map((c) => ({ width: c.width }));

  const internalCount = items.filter((i) => i.type === "internal").length;
  const externalCount = items.length - internalCount;
  writeHeader(ws, "جرد الموارد", `${internalCount} داخلي · ${externalCount} خارجي`, WAREHOUSE_COLUMNS.length);
  const headerRow = writeColumnHeaders(ws, WAREHOUSE_COLUMNS.map((c) => c.label));

  const rows = items.map((it) => [
    it.name,
    it.type === "internal" ? "داخلي" : "خارجي",
    it.totalCount,
    it.availableCount,
    it.totalCount - it.availableCount,
    it.pricePerUnit,
    it.pricePerUnit != null ? r2(it.pricePerUnit * it.availableCount) : null,
  ]);
  for (const r of rows) ws.addRow(r);
  const lastRow = headerRow + rows.length;
  applyFormats(ws, headerRow + 1, lastRow, WAREHOUSE_COLUMNS);
  if (rows.length > 0) {
    ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: WAREHOUSE_COLUMNS.length } };
    writeTotalsRow(ws, WAREHOUSE_COLUMNS, rows);
  } else {
    ws.addRow(["لا توجد مواد في الموارد"]).font = { color: { argb: "FF94A3B8" }, italic: true };
  }
  ws.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRow }];

  return wb;
}

/* ═══ تصدير رصيد الأصناف (جرد لحظي — لا حركة زمنية، فورقة واحدة تكفي) ═══ */

interface BalanceRow {
  name: string; barcode: string; kind: "raw" | "produced" | "sale"; unit: string;
  totalIn: number; totalOut: number; totalInValue: number;
}

function balanceColumns(includeValue: boolean): ExportColumn[] {
  const base: ExportColumn[] = [
    { key: "name",    label: "الصنف",    width: 30 },
    { key: "barcode", label: "الباركود", width: 14 },
    { key: "kind",    label: "النوع",    width: 14 },
    { key: "in",      label: "الوارد",   width: 12, fmt: "int" },
    { key: "out",     label: "المنصرف",  width: 12, fmt: "int" },
    { key: "balance", label: "الرصيد",   width: 12, fmt: "int" },
    { key: "unit",    label: "الوحدة",   width: 10 },
  ];
  if (!includeValue) return base;
  return [
    ...base,
    { key: "avgPrice", label: "متوسط السعر", width: 14, fmt: "money" },
    { key: "value",    label: "القيمة",       width: 14, fmt: "money" },
  ];
}

export async function buildBalanceWorkbook(db: Firestore, includeValue: boolean): Promise<ExcelJS.Workbook> {
  const snap = await sharedCollection(db, "cost_items");
  const items: BalanceRow[] = snap.docs.map((d) => {
    const e = d.data() as Record<string, unknown>;
    return {
      name: (e.name as string) ?? "",
      barcode: d.id,
      kind: e.kind === "raw" || e.kind === "produced" || e.kind === "sale"
        ? e.kind
        : ((e.productionRecipe as unknown[] | undefined)?.length ?? 0) > 0 ? "produced" : "raw",
      unit: (e.unit as string) ?? "",
      totalIn: (e.totalIn as number) ?? 0,
      totalOut: (e.totalOut as number) ?? 0,
      totalInValue: (e.totalInValue as number) ?? 0,
    };
  });
  items.sort((a, b) => a.name.localeCompare(b.name, "ar"));

  const cols = balanceColumns(includeValue);
  const wb = new ExcelJS.Workbook();
  wb.creator = "الفريج لإدارة الفعاليات";
  wb.created = new Date();

  const ws = wb.addWorksheet("رصيد الأصناف", { views: [{ rightToLeft: true }] });
  ws.columns = cols.map((c) => ({ width: c.width }));
  writeHeader(ws, "رصيد الأصناف", `${items.length} صنف`, cols.length);
  const headerRow = writeColumnHeaders(ws, cols.map((c) => c.label));

  const rows = items.map((it) => {
    const balance = it.totalIn - it.totalOut;
    const row: (string | number)[] = [
      it.name, it.barcode, it.kind === "produced" ? "منتج مُصنَّع" : it.kind === "sale" ? "منتج بيع" : "مادة خام",
      it.totalIn, it.totalOut, balance, it.unit,
    ];
    if (includeValue) {
      const avgPrice = balance > 0 ? r2(it.totalInValue / balance) : 0;
      row.push(avgPrice, r2(it.totalInValue));
    }
    return row;
  });
  for (const r of rows) ws.addRow(r);
  const lastRow = headerRow + rows.length;
  applyFormats(ws, headerRow + 1, lastRow, cols);
  if (rows.length > 0) {
    ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: cols.length } };
    writeTotalsRow(ws, cols, rows);
  } else {
    ws.addRow(["لا توجد أصناف تكاليف مسجّلة بعد"]).font = { color: { argb: "FF94A3B8" }, italic: true };
  }
  ws.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRow }];

  return wb;
}

/* ═══ قالب استيراد منصرف المطعم — يُملأ خارجاً ثم يُرفع فيُقرأ آلياً ═══
   عمود «الباركود» هو مفتاح المطابقة عند الاستيراد، فلا يُحذف ولا يُعدَّل. */

export const RESTAURANT_TEMPLATE_HEADERS = ["الباركود", "الاسم", "الوحدة", "الكمية المصروفة"];

export async function buildRestaurantTemplateWorkbook(db: Firestore): Promise<ExcelJS.Workbook> {
  const [itemsSnap, sectionsSnap] = await Promise.all([
    sharedCollection(db, "cost_items"),
    db.collection("sales_sections").where("channel", "==", "restaurant").get(),
  ]);
  const restaurantSectionIds = new Set(sectionsSnap.docs.map((d) => d.id));
  const items = itemsSnap.docs
    .map((d) => {
      const e = d.data() as Record<string, unknown>;
      return { id: d.id, name: (e.name as string) ?? "", unit: (e.unit as string) ?? "", salesSections: (e.salesSections as string[]) ?? [] };
    })
    .filter((it) => it.salesSections.some((s) => restaurantSectionIds.has(s)))
    .sort((a, b) => a.name.localeCompare(b.name, "ar"));

  const cols = [
    { label: "الباركود", width: 14 },
    { label: "الاسم", width: 30 },
    { label: "الوحدة", width: 10 },
    { label: "الكمية المصروفة", width: 16 },
  ];

  const wb = new ExcelJS.Workbook();
  wb.creator = "الفريج لإدارة الفعاليات";
  wb.created = new Date();

  const ws = wb.addWorksheet("منصرف المطعم", { views: [{ rightToLeft: true }] });
  ws.columns = cols.map((c) => ({ width: c.width }));
  writeHeader(ws, "قالب منصرف المطعم", `${items.length} صنف — املأ عمود «الكمية المصروفة» فقط ثم ارفع الملف كما هو`, cols.length);
  const headerRow = writeColumnHeaders(ws, cols.map((c) => c.label));

  for (const it of items) {
    ws.addRow([it.id, it.name, it.unit, null]);
  }
  const lastRow = headerRow + items.length;
  if (items.length > 0) {
    ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastRow, column: cols.length } };
    // عمود الكمية يبقى فارغاً بالتصميم — يُدخله من يملأ الملف
    for (let r = headerRow + 1; r <= lastRow; r++) {
      ws.getCell(r, 4).numFmt = "0.###";
    }
  } else {
    ws.addRow(["لا توجد أصناف مضمومة لقسم مطعم بعد"]).font = { color: { argb: "FF94A3B8" }, italic: true };
  }
  ws.views = [{ rightToLeft: true, state: "frozen", ySplit: headerRow }];

  return wb;
}
