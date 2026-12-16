import fs from "node:fs/promises";
import path from "node:path";
import { launchPdfBrowser } from "./pdf-browser";
import { toLatinDigits } from "../utils";
import { VOUCHER_DEPARTMENTS, VOUCHER_METHODS, voucherAmountWords } from "../expense-vouchers";
import { RECEIPT_METHODS } from "../receipt-vouchers";
import type { VoucherExportRow } from "../vouchers-export";

const esc = (value: unknown) => toLatinDigits(String(value ?? "")).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (cents: number) => (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const field = (label: string, value: unknown) => `<div class="field"><span>${label}</span><bdi>${esc(value || "—")}</bdi></div>`;

function voucherSheet({ kind, v }: VoucherExportRow, creator: string) {
  const receipt = kind === "receipt";
  const title = receipt ? "سند قبض" : "سند صرف";
  const state = v.state === "posted" ? "معتمد" : v.state === "void" ? "ملغى" : "مسودة غير معتمدة";
  const method = receipt ? RECEIPT_METHODS[v.method] : VOUCHER_METHODS[v.method];
  const extras = receipt
    ? field("مستلم المبلغ", v.receivedBy) + field("البنك", v.bankName) +
      field("مرجع العملية", v.reference) + field("الحفلة / العقد", v.targetName)
    : field("نوع المصروف", v.type) + field("المصدر", v.source === "inventory" ? "سداد فاتورة وارد" : "مصروف مباشر") +
      field("الصافي", money(v.net) + " SAR") + field("الضريبة", v.vatMode === "none" ? "بدون ضريبة" : money(v.tax) + " SAR" + (v.vatRate ? ` (${v.vatRate}%)` : ""));
  const beneficiaries = receipt ? "" : v.allocations.slice(0, 3).map(a => a.name).join("، ") +
    (v.allocations.length > 3 ? `، و${v.allocations.length - 3} جهات أخرى` : "");
  const reason = v.state === "void" ? v.events.filter(e => e.action === "void").at(-1)?.reason : "";
  const note = v.state === "void" ? "سند ملغى. المبلغ المعروض هو المبلغ الأصلي."
    : v.state === "draft" ? "هذه المسودة لا تثبت حركة مالية."
    : receipt ? (v.source !== "manual" ? "يوثّق السند دفعة سبق تسجيلها." : "")
    : v.refunded ? `استُرد لاحقًا ${money(v.refunded)} ريال. المبلغ المعروض هو المبلغ الأصلي.`
    : "تفاصيل التوزيع والتسويات محفوظة في سجل السند.";

  return `<section class="sheet"><article>
    <header><div><strong>مطعم الفريج لتقديم الوجبات</strong>
      <div class="latin">Al-Freej Restaurant For Meal</div>
      <small>لصاحبه / عبد العزيز عبد اللطيف الدوغان · س.ت <bdi>2251052844</bdi> · الرقم الضريبي <bdi>310290987900003</bdi><br>
      الأحساء - الهفوف - المحمدية · ص.ب <bdi>3145</bdi> · الرمز البريدي <bdi>31982</bdi> · هاتف <bdi dir="ltr">0135755776 - 0135755000</bdi></small>
    </div></header>
    <div class="heading"><h1>${title}</h1><span class="state ${esc(v.state)}">${state}</span>
      <strong dir="ltr">${esc(v.number || "بدون رقم")}</strong></div>
    <div class="grid">
      ${field("تاريخ السند", v.date)}${field("القسم", VOUCHER_DEPARTMENTS[v.department])}
      ${field(receipt ? "الدافع" : "المستلم", receipt ? v.payer : v.recipient)}
      ${field(receipt ? "وسيلة القبض" : "طريقة الدفع", method)}
      ${extras}
    </div>
    <div class="amount"><strong dir="ltr">${money(v.gross)} SAR</strong><div>${esc(voucherAmountWords(v.gross))}</div></div>
    ${field("البيان", v.description)}
    ${beneficiaries ? field("الجهات المستفيدة", beneficiaries) : ""}
    ${reason ? `<div class="reason">سبب الإلغاء: ${esc(reason)}</div>` : ""}
    ${field("منشئ السند", creator)}
    ${v.state === "posted" ? `<div class="signatures"><span>توقيع ${receipt ? "الدافع" : "المستلم"}: __________</span><span>${receipt ? "توقيع المستلم" : "اعتماد الصرف"}: __________</span></div>` : ""}
    <footer>${esc(note)}</footer>
  </article></section>`;
}

export async function bulkVouchersHtml(rows: VoucherExportRow[], creators: Map<string, string>) {
  if (!rows.length) throw new Error("لا توجد سندات مطابقة للاختيارات");
  const [font, logo] = await Promise.all([
    fs.readFile(path.join(process.cwd(), "node_modules/@fontsource/cairo/files/cairo-arabic-400-normal.woff2"), "base64"),
    fs.readFile(path.join(process.cwd(), "public/logo.jpg"), "base64"),
  ]);
  const pages = rows.map(row => voucherSheet(row, creators.get(row.v.createdBy) || row.v.createdBy)).join("");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>
    @font-face{font-family:Cairo;src:url(data:font/woff2;base64,${font})}
    *{box-sizing:border-box}
    @page{size:148.5mm 105mm;margin:0}
    html,body{margin:0}
    body{font:10px/1.45 Cairo,Arial;color:#1c2d50}
    .sheet{width:148.5mm;height:104.5mm;padding:4mm 5mm;break-after:page;overflow-wrap:anywhere}
    .sheet:last-child{break-after:auto}
    header{display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #1c2d50;padding-bottom:1mm}
    header::after{content:"";flex:0 0 15mm;height:15mm;background:url(data:image/jpeg;base64,${logo}) center/contain no-repeat}
    header strong{display:block;font-size:12px}
    header small,footer{display:block;color:#475569;font-size:8px}
    .latin{font:9px/1.35 Arial;direction:ltr;text-align:right}
    .heading{display:flex;gap:3mm;align-items:center;margin:1.5mm 0}
    h1{font-size:14px;margin:0}
    .heading strong{margin-right:auto;font:700 11px Arial}
    .state{padding:0 2mm;border-radius:2mm;background:#dcfce7;color:#166534}
    .state.void{background:#fee2e2;color:#991b1b}
    .state.draft{background:#fef3c7;color:#92400e}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:4mm}
    .field{display:flex;gap:2mm;border-bottom:1px solid #e2e8f0;padding:.85mm 0}
    .field span{flex:none;color:#475569}
    .field bdi{min-width:0;font-weight:600}
    .amount{display:flex;align-items:center;gap:4mm;border-radius:2mm;background:#eef3f9;padding:2mm;margin:1.5mm 0}
    .amount strong{font:700 14px Arial;white-space:nowrap}
    .reason{color:#991b1b;margin:1mm 0}
    .signatures{display:flex;justify-content:space-between;margin-top:3mm}
    footer{margin-top:1mm}
  </style></head><body>${pages}</body></html>`;
}

export async function renderBulkVouchersPdf(rows: VoucherExportRow[], creators: Map<string, string>) {
  const html = await bulkVouchersHtml(rows, creators);
  const browser = await launchPdfBrowser();
  try {
    const page = await browser.newPage();
    await page.emulateMediaType("print");
    await page.setContent(html, { waitUntil: "load" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      // Fit each voucher independently at print width. Keep the entire statement,
      // creator and cancellation reason, even when adjacent vouchers are short.
      const articles = Array.from(document.querySelectorAll("article"));
      for (let step = 0; step < 12; step++) {
        const overflow = articles.filter(article => {
          const sheet = article.parentElement!;
          const padding = parseFloat(getComputedStyle(sheet).paddingBlockStart);
          return article.getBoundingClientRect().height > sheet.clientHeight - 2 * padding - 1;
        });
        if (!overflow.length) return;
        for (const article of overflow) article.style.zoom = String((100 - (step + 1) * 5) / 100);
      }
      throw new Error("بيانات السند تتجاوز مساحة الطباعة");
    });
    return Buffer.from(await page.pdf({ width: "148.5mm", height: "105mm", printBackground: true, preferCSSPageSize: true }));
  } finally { await browser.close(); }
}
