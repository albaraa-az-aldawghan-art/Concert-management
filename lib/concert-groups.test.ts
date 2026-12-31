import assert from "node:assert/strict";
import test from "node:test";
import { CONCERT_GROUPS, IN_LIMIT, concertGroupOf, concertGroups, inQueryOrder, orderByConcerts } from "./concert-groups";

/* معرّفات بشكل معرّفات Firestore (20 حرفاً) — مولّد ثابت حتى تتكرر النتيجة */
function fakeIds(count: number, seed = 1): string[] {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = seed;
  const next = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s; };
  return Array.from({ length: count }, () => Array.from({ length: 20 }, () => chars[next() % chars.length]).join(""));
}

test("الحفلة في المجموعة نفسها دائماً، والمجموعات تغطي كل الحفلات بلا تكرار وبحد 30", () => {
  const ids = fakeIds(148);
  for (const id of ids) {
    assert.equal(concertGroupOf(id), concertGroupOf(id));
    assert.ok(concertGroupOf(id) >= 0 && concertGroupOf(id) < CONCERT_GROUPS);
  }
  const groups = concertGroups([...ids, ids[0], ids[5]]);
  assert.deepEqual(groups.flat().sort(), [...ids].sort());
  for (const g of groups) assert.ok(g.length > 0 && g.length <= IN_LIMIT);
  assert.ok(groups.length <= CONCERT_GROUPS + 1, `عدد المجموعات ${groups.length}`);
});

test("دخول حفلة أو خروجها يغيّر مجموعتها وحدها", () => {
  const ids = fakeIds(148, 7);
  const key = (gs: string[][]) => new Set(gs.map((g) => g.join(",")));
  const before = key(concertGroups(ids));
  const added = key(concertGroups([...ids, ...fakeIds(1, 99)]));
  const removed = key(concertGroups(ids.slice(1)));
  for (const after of [added, removed]) {
    const changed = [...after].filter((g) => !before.has(g));
    assert.equal(changed.length, 1, "مجموعة واحدة جديدة فقط");
  }
  // ترتيب الطلب لا يغيّر المجموعات
  assert.deepEqual(key(concertGroups([...ids].reverse())), before);
});

test("مجموعة تتجاوز 30 تُقسم حزماً لا تتجاوز 30", () => {
  const groups = concertGroups(fakeIds(900, 3));
  assert.deepEqual(groups.flat().length, 900);
  for (const g of groups) assert.ok(g.length <= IN_LIMIT);
});

test("النتيجة من المجموعات مطابقة لمستمع كل حفلة — بالترتيب، وبلا الحفلات خارج الطلب", () => {
  const ids = fakeIds(70, 11);
  const extra = fakeIds(3, 12); // تُبنى منها المجموعات ولا تُرجع (مثل الحفلة المفتوحة)
  const docIds = fakeIds(600, 13);
  const all = [...ids, ...extra];
  const rows = docIds.map((id, i) => ({ id, concertId: i % 41 === 0 ? null : all[i % all.length], n: i }));
  // الطريقة القديمة: قائمة لكل حفلة ثم الترتيب
  const expected = inQueryOrder(ids, ids.map((cid) => rows.filter((r) => r.concertId === cid)));
  // الطريقة الجديدة: صفوف كل مجموعة كما يعيدها Firestore، بأي ترتيب
  const groups = concertGroups(all);
  const fromGroups = groups.flatMap((g) => rows.filter((r) => r.concertId != null && g.includes(r.concertId)).reverse());
  assert.deepEqual(orderByConcerts(ids, fromGroups), expected);
  assert.ok(expected.length > 0);
  assert.ok(expected.every((r) => r.concertId != null && !extra.includes(r.concertId)));
});
