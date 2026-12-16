import assert from "node:assert/strict";
import test from "node:test";
import { buildMaterialRequestPdf } from "./material-request-pdf";
import type { MaterialRequest } from "./material-requests";

const request: MaterialRequest = { id: "req", number: "MR-test", source: "manual", state: "partial", createdBy: "user", requestDate: "2026-11-20", createdAt: "", updatedAt: "", lastReceivedAt: null, notes: '<script>alert("x")</script>', lines: [{ barcode: "RICE", name: "أرز & حبوب", sections: ["restaurant", "concerts"], unit: "كجم", purchaseUnit: "كيس", purchaseToIssue: 10, enteredUnit: "purchase", enteredQuantity: 2, requested: 20, received: 5, posted: 0, cancelled: 3, balanceAtRequest: 0, minimumAtRequest: 0 }] };
test("material request PDF prints exact stock quantities, remaining after cancellation, and escapes all external text", () => {
  const html = buildMaterialRequestPdf(request, request.lines, "المطعم", "أحمد <محمد>", "");
  assert.ok(html.includes('class="num">12</td>'));
  assert.ok(html.includes('class="num">20</td>'));
  assert.ok(html.includes("أرز &amp; حبوب"));
  assert.ok(!html.includes("تصنيف المادة وقت الطلب"));
  assert.ok(html.includes("أحمد &lt;محمد&gt;"));
  assert.ok(!html.includes("<script>"));
  assert.ok(!/[٠-٩۰-۹]/.test(html));
  assert.throws(() => buildMaterialRequestPdf(request, [], "الحفلات", "", ""), /لا توجد مواد/);
});
test("a mixed request PDF identifies both requesting departments", () => {
  const mixed: MaterialRequest = { ...request, section: "general", lines: [
    { ...request.lines[0], barcode: "RICE", section: "restaurant" },
    { ...request.lines[0], barcode: "OIL", name: "زيت", section: "concerts" },
  ] };
  const html = buildMaterialRequestPdf(mixed, mixed.lines, "عام", "", "");
  assert.match(html, /القسم: <strong>المطعم، الحفلات<\/strong>/);
  assert.ok(!html.includes("جهة الطلب:"));
  const headers = [...html.matchAll(/<thead>(.*?)<\/thead>/g)].map(match => match[1]);
  assert.equal(headers.length, 2);
  assert.ok(headers[0].includes("المطعم") && headers[1].includes("الحفلات"));
  assert.ok(html.indexOf('class="department-row"><td colspan="7">المطعم') < html.indexOf("أرز &amp; حبوب"));
  assert.ok(html.indexOf("أرز &amp; حبوب") < html.indexOf('class="department-row"><td colspan="7">الحفلات'));
  assert.ok(html.indexOf('class="department-row"><td colspan="7">الحفلات') < html.indexOf("زيت"));
});
test("mixed PDF groups every material under restaurant, concerts, contracts, then general", () => {
  const lines = ["general", "contracts", "restaurant", "concerts"].map((section, i) => ({
    ...request.lines[0], barcode: `ITEM-${i}`, name: `مادة ${i}`, section: section as "general" | "contracts" | "restaurant" | "concerts",
  }));
  const html = buildMaterialRequestPdf({ ...request, section: "general", lines }, lines, "عام", "", "");
  const headings = [...html.matchAll(/class="department-row"><td colspan="7">([^<]+)<\/td>/g)].map(match => match[1]);
  assert.deepEqual(headings, ["المطعم", "الحفلات", "التعاقدات", "عام"]);
  assert.deepEqual([...html.matchAll(/<td>مادة (\d)<\/td>/g)].map(match => Number(match[1])), [2, 3, 1, 0]);
});
