import ExcelJS from "exceljs";
import { VOUCHER_DEPARTMENTS, VOUCHER_METHODS } from "./expense-vouchers";
import { RECEIPT_METHODS } from "./receipt-vouchers";
import { voucherExportSummary, type VoucherExportRow } from "./vouchers-export";

const money = "#,##0.00;[Red](#,##0.00);0.00";

export function buildVoucherWorkbook(rows: VoucherExportRow[], names: Map<string, string>, from: string, to: string) {
  const book = new ExcelJS.Workbook();
  book.creator = "الفريج";
  const summary = book.addWorksheet("الملخص");
  const sheet = book.addWorksheet("سندات القبض والصرف");
  const period = `تاريخ السند من ${from || "البداية"} إلى ${to || "النهاية"}`;
  const { receipts, expenses, refunds, receiptCount, expenseCount } = voucherExportSummary(rows);
  summary.columns = [{ width: 44 }, { width: 33 }];
  summary.mergeCells("A1:B1");
  summary.getCell("A1").value = "ملخص سندات القبض والصرف المعتمدة";
  summary.mergeCells("A2:B2");
  summary.getCell("A2").value = period;
  summary.getRow(3).values = ["البند", "القيمة"];
  for (const [title, value] of [
    ["عدد سندات القبض", receiptCount],
    ["إجمالي القبض (SAR)", receipts / 100],
    ["عدد سندات الصرف", expenseCount],
    ["إجمالي الصرف قبل الاسترداد (SAR)", (expenses + refunds) / 100],
    ["المسترد من سندات الصرف (SAR)", refunds / 100],
    ["الصرف بعد الاسترداد (SAR)", expenses / 100],
    ["صافي السندات بعد الاسترداد (SAR)", (receipts - expenses) / 100],
  ] as const) {
    const row = summary.addRow([title, value]);
    if (title.includes("SAR")) row.getCell(2).numFmt = money;
  }
  summary.getRow(10).font = { bold: true, color: { argb: "FF1C2D50" } };
  summary.mergeCells("A11:B11");
  summary.getCell("A11").value = "تُخصم الاستردادات المسجلة على السندات المختارة حتى تاريخ التصدير، حتى لو حدثت بعد الفترة المحددة. سند القبض المرتبط بدفعة يوثّقها دون إضافة إيراد جديد.";
  summary.getRow(11).height = 68;

  sheet.columns = [18, 22, 16, 16, 18, 27, 24, 23, 38, 30, 24, 40, 36, 23, 25, 24, 24, 26, 22].map(width => ({ width }));
  sheet.mergeCells("A1:S1");
  sheet.getCell("A1").value = "سجل سندات القبض والصرف";
  sheet.mergeCells("A2:S2");
  sheet.getCell("A2").value = period + "    |    يظهر المبلغ الأصلي لكل سند. المسودات والقيود الملغاة لا تدخل في الصافي.";
  sheet.getRow(3).values = [
    "النوع", "رقم السند", "التاريخ", "الحالة", "القسم", "الدافع / المستلم", "وسيلة الدفع / القبض",
    "المبلغ الأصلي (SAR)", "الحفلة / العقد", "مرجع الدفعة / الفاتورة", "منشئ السند", "البيان", "معرف السند",
    "المسترد (SAR)", "المحتسب بعد الاسترداد (SAR)", "نوع المصروف", "مستلم القبض", "البنك", "مرجع العملية",
  ];
  for (const { kind, v } of rows) {
    const receipt = kind === "receipt", posted = v.state === "posted";
    const refund = receipt ? 0 : v.refunded ?? 0;
    const row = sheet.addRow([
      receipt ? "سند قبض" : "سند صرف", v.number || "—", new Date(v.date + "T00:00:00Z"),
      posted ? "معتمد" : v.state === "void" ? "ملغى" : "مسودة", VOUCHER_DEPARTMENTS[v.department],
      receipt ? v.payer : v.recipient, receipt ? RECEIPT_METHODS[v.method] : VOUCHER_METHODS[v.method], v.gross / 100,
      receipt ? v.targetName : v.allocations.map(a => a.name).join("، "), receipt ? v.paymentId : v.invoiceId,
      names.get(v.createdBy) || "غير مسجل", v.description, v.id, refund / 100, posted ? (v.gross - refund) / 100 : 0,
      receipt ? "" : v.type, receipt ? v.receivedBy : "", receipt ? v.bankName : "", receipt ? v.reference : "",
    ]);
    row.getCell(3).numFmt = "yyyy-mm-dd";
    for (const column of [8, 14, 15]) row.getCell(column).numFmt = money;
    row.getCell(1).font = { bold: true, color: { argb: receipt ? "FF047857" : "FF92400E" } };
    if (!posted) row.getCell(4).font = { bold: true, color: { argb: v.state === "void" ? "FFB91C1C" : "FF92400E" } };
  }
  sheet.autoFilter = { from: "A3", to: `S${rows.length + 3}` };
  for (const s of [summary, sheet]) {
    s.views = [{ rightToLeft: true, state: "frozen", ySplit: 3, xSplit: s === summary ? 0 : 2, showGridLines: false }];
    s.eachRow(row => {
      row.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      if (row.number <= 3) row.height = row.number === 3 ? 36 : 30;
      if (row.number === 1 || row.number === 3) {
        row.font = { bold: true, size: row.number === 1 ? 16 : 11, color: { argb: "FFFFFFFF" } };
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1C2D50" } };
      } else if (row.number % 2 === 0) {
        row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      }
    });
    s.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:3" };
  }
  return book;
}
