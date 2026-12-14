import assert from "node:assert/strict";
import test from "node:test";
import { buildMaterialRequestsAggregatePdf, materialAggregatePages } from "./material-requests-aggregate-pdf";
import type { MaterialRequest, MaterialRequestLine, MaterialSection } from "./material-requests";

function request(id: string, section: MaterialSection, count: number): MaterialRequest {
  const lines: MaterialRequestLine[] = Array.from({ length: count }, (_, index) => ({
    barcode: `${id}-${index}`, name: `مادة ${index + 1}`, unit: "كجم", purchaseUnit: "كيس", purchaseToIssue: 10,
    enteredUnit: "stock", enteredQuantity: 10, requested: 10, received: 3, posted: 3, cancelled: 2,
    balanceAtRequest: 0, minimumAtRequest: 0,
  }));
  return { id, number: `MR-${id}`, source: "manual", state: "partial", createdBy: "owner",
    requestDate: "2026-12-14", createdAt: "2026-12-14T10:00:00Z", updatedAt: "2026-12-14T10:00:00Z",
    lastReceivedAt: null, notes: "", section, lines };
}

test("aggregate PDF keeps each department together and never puts more than 40 materials on a page", () => {
  const restaurant = request("restaurant", "restaurant", 39);
  const concerts = request("concerts", "concerts", 2);
  const general = request("general", "general", 1);
  const pages = materialAggregatePages([general, concerts, restaurant], "general");
  assert.deepEqual(pages.map(page => page.length), [40, 2]);
  assert.deepEqual(pages.map(page => page[0].section), ["restaurant", "concerts"]);
  assert.equal(pages[0][39].request.id, "concerts");
  assert.deepEqual(materialAggregatePages([general, concerts, restaurant], "concerts").map(page => page.length), [2]);
  assert.deepEqual(materialAggregatePages([restaurant], "contracts"), []);
});

test("aggregate PDF uses saved request quantities, escapes text and creates explicit pages", () => {
  const record = request("one", "contracts", 41);
  record.lines[0].name = "مادة <خطرة> & أخرى";
  const html = buildMaterialRequestsAggregatePdf([record], "general", "", { from: "2026-12-01", to: "2026-12-14" });
  assert.equal((html.match(/<section class="sheet">/g) ?? []).length, 2);
  assert.match(html, /مادة &lt;خطرة&gt; &amp; أخرى/);
  assert.match(html, /<td class="num">10<\/td><td class="num">3<\/td><td class="num">5<\/td><td class="num">2<\/td>/);
  assert.match(html, /عدد الأصناف في هذه الصفحة: 40 من 40/);
  assert.match(html, /عدد الأصناف في هذه الصفحة: 1 من 40/);
  assert.match(html, /2026-12-01/);
  assert.throws(() => buildMaterialRequestsAggregatePdf([record], "restaurant", ""), /لا توجد مواد/);
});

test("a mixed request keeps each material in its chosen department and omits request numbers", () => {
  const mixed = request("mixed", "general", 3);
  mixed.lines[0].section = "restaurant";
  mixed.lines[1].section = "concerts";
  mixed.lines[2].section = "contracts";
  assert.deepEqual(materialAggregatePages([mixed], "restaurant")[0].map(row => row.line.barcode), ["mixed-0"]);
  assert.deepEqual(materialAggregatePages([mixed], "concerts")[0].map(row => row.line.barcode), ["mixed-1"]);
  assert.deepEqual(materialAggregatePages([mixed], "general")[0].map(row => row.section), ["restaurant", "concerts", "contracts"]);
  const html = buildMaterialRequestsAggregatePdf([mixed], "general", "");
  assert.ok(!html.includes("رقم الطلب"));
  assert.ok(!html.includes("MR-mixed"));
  assert.match(html, /colspan="7"/);
});
