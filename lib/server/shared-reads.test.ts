import assert from "node:assert/strict";
import test, { mock } from "node:test";
import type { Firestore } from "firebase-admin/firestore";
import { activityContext } from "./activity-context";
import {
  bumpVersions, changedSince, clearSharedReads, collectionOf, compareIds, LOG_KEEP, LOG_PRUNE_AT, MAX_AGE_MS,
  MAX_CHANGE_IDS, parseVersions, readVersions, sharedCollection, sharedQuery, VERSIONS_PATH, versionField,
} from "./shared-reads";

type Row = Record<string, unknown>;
type Transform = { methodName?: string; operand?: number; elements?: unknown[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* قاعدة بيانات وهمية: تعدّ القراءات، وتطبّق increment/arrayUnion/arrayRemove على مستند الإصدارات */
function fakeDb(initial: Record<string, Record<string, Row>>) {
  const rows = new Map(Object.entries(initial).map(([name, docs]) => [name, new Map(Object.entries(docs))]));
  const state = { fullReads: 0, docReads: 0, versionReads: 0, versionWrites: 0, failWrites: 0, versions: {} as Record<string, { v?: number; log?: unknown[] }> };
  const snapshot = (name: string, id: string) => {
    const data = rows.get(name)?.get(id);
    return { id, exists: data !== undefined, ref: { id, path: `${name}/${id}` }, data: () => (data === undefined ? undefined : structuredClone(data)) };
  };
  const db = {
    doc(path: string) {
      assert.equal(path, VERSIONS_PATH);
      return {
        get: async () => { state.versionReads++; return { data: () => structuredClone(state.versions) }; },
        set: async (fields: Record<string, Record<string, Transform>>, options: { merge?: boolean }) => {
          assert.equal(options?.merge, true);
          state.versionWrites++;
          if (state.failWrites > 0) { state.failWrites--; throw new Error("write failed"); }
          for (const [field, value] of Object.entries(fields)) {
            const target = (state.versions[field] ??= {});
            for (const [key, transform] of Object.entries(value)) {
              if (transform.methodName === "FieldValue.increment") {
                target.v = (target.v ?? 0) + (transform.operand ?? 0);
              } else if (transform.methodName === "FieldValue.arrayUnion") {
                const log = (target.log ??= []);
                for (const element of transform.elements ?? []) if (!log.some((e) => same(e, element))) log.push(structuredClone(element));
              } else if (transform.methodName === "FieldValue.arrayRemove") {
                target.log = (target.log ?? []).filter((e) => !(transform.elements ?? []).some((element) => same(e, element)));
              } else {
                throw new Error(`unexpected write to ${field}.${key}`);
              }
            }
          }
        },
      };
    },
    collection(name: string) {
      return {
        get: async () => {
          state.fullReads++;
          const ids = [...(rows.get(name)?.keys() ?? [])].sort(compareIds);
          return { docs: ids.map((id) => snapshot(name, id)) };
        },
        doc: (id: string) => ({ id, path: `${name}/${id}`, collection: name }),
      };
    },
    getAll: async (...refs: { id: string; collection: string }[]) => {
      state.docReads += refs.length;
      return refs.map((ref) => snapshot(ref.collection, ref.id));
    },
  };
  /** كتابة كما يفعلها مسار في الخادم: تغيير البيانات ثم تسجيلها */
  async function write(name: string, id: string, data: Row | null) {
    const docs = rows.get(name) ?? new Map<string, Row>();
    rows.set(name, docs);
    if (data === null) docs.delete(id); else docs.set(id, data);
    await bumpVersions(db as unknown as Firestore, [`${name}/${id}`]);
  }
  return { db: db as unknown as Firestore, state, rows, write };
}

/** كل طلب خادم يعمل داخل سياقه (handle في guard.ts) */
const request = <T>(fn: () => Promise<T>, written?: string[]) =>
  activityContext.run({ written: written ? new Set(written) : undefined }, fn);

const view = (snap: { docs: { id: string; data(): unknown }[] }) => snap.docs.map((d) => [d.id, d.data()]);

/** ما كان سيُرجعه db.collection(name).get() مباشرة */
const direct = (rows: Map<string, Map<string, Row>>, name: string) =>
  [...(rows.get(name)?.entries() ?? [])].sort(([a], [b]) => compareIds(a, b)).map(([id, data]) => [id, data]);

test("an unchanged collection is served from memory with one version read per request", async () => {
  clearSharedReads();
  const { db, state, rows } = fakeDb({ concerts: { b: { n: 2 }, a: { n: 1 } } });
  const first = await request(() => sharedCollection(db, "concerts"));
  const second = await request(() => sharedCollection(db, "concerts"));
  assert.equal(state.fullReads, 1, "the collection is read once");
  assert.equal(state.versionReads, 2, "each request pays one version read");
  assert.deepEqual(view(first), direct(rows, "concerts"));
  assert.deepEqual(view(second), direct(rows, "concerts"));
  assert.notEqual(first.docs, second.docs, "every request gets its own docs array");
  assert.equal(first.size, 2);
  assert.equal(first.empty, false);
});

test("one request reads the versions document once for all its collections", async () => {
  clearSharedReads();
  const { db, state } = fakeDb({ concerts: { a: {} }, users: { u: {} }, concert_payments: {} });
  await request(async () => {
    await Promise.all([sharedCollection(db, "concerts"), sharedCollection(db, "users"), sharedCollection(db, "concert_payments")]);
    await sharedCollection(db, "concerts");
  });
  assert.equal(state.versionReads, 1);
  assert.equal(state.fullReads, 3);
});

test("after a write only the changed documents are read again, and the result equals a direct read", async () => {
  clearSharedReads();
  const { db, state, rows, write } = fakeDb({ cost_items: { A1: { name: "a" }, B2: { name: "b" }, C3: { name: "c" } } });
  await request(() => sharedCollection(db, "cost_items"));
  await write("cost_items", "B2", { name: "b2" });
  await write("cost_items", "AA", { name: "new" });
  await write("cost_items", "C3", null);
  const fresh = await request(() => sharedCollection(db, "cost_items"));
  assert.equal(state.fullReads, 1, "no second full read");
  assert.equal(state.docReads, 3, "exactly the three written documents");
  assert.deepEqual(view(fresh), direct(rows, "cost_items"), "updated, inserted in id order, deleted");
  const again = await request(() => sharedCollection(db, "cost_items"));
  assert.equal(state.docReads, 3, "nothing changed since: no reads");
  assert.deepEqual(view(again), direct(rows, "cost_items"));
});

test("a change missing from the log (pruned) or marked whole-collection forces a full read", async () => {
  clearSharedReads();
  const { db, state, rows, write } = fakeDb({ concerts: { a: { n: 1 } } });
  await request(() => sharedCollection(db, "concerts"));
  await write("concerts", "a", { n: 2 });
  state.versions.concerts.log = []; // سجل ضاع
  const afterGap = await request(() => sharedCollection(db, "concerts"));
  assert.equal(state.fullReads, 2);
  assert.deepEqual(view(afterGap), direct(rows, "concerts"));

  const many = Array.from({ length: MAX_CHANGE_IDS + 1 }, (_, i) => `concerts/x${i}`);
  for (const path of many) rows.get("concerts")!.set(path.slice(9), { n: 0 });
  await bumpVersions(db, many);
  assert.deepEqual((state.versions.concerts.log as { ids: string[] }[]).at(-1)!.ids, ["*"]);
  const afterBulk = await request(() => sharedCollection(db, "concerts"));
  assert.equal(state.fullReads, 3, "a whole-collection change is not fetched id by id");
  assert.deepEqual(view(afterBulk), direct(rows, "concerts"));
});

test("a request that wrote to the collection sees its own write before it is recorded", async () => {
  clearSharedReads();
  const { db, state, rows } = fakeDb({ cost_items: { A: { name: "a" }, B: { name: "b" } } });
  await request(() => sharedCollection(db, "cost_items"));
  rows.get("cost_items")!.set("B", { name: "renamed" });
  rows.get("cost_items")!.set("C", { name: "created" });
  const own = await request(() => sharedCollection(db, "cost_items"), ["cost_items/B", "cost_items/C", "concerts/x"]);
  assert.deepEqual(view(own), direct(rows, "cost_items"));
  assert.equal(state.docReads, 2, "only its own two documents");
  const other = await request(() => sharedCollection(db, "cost_items"));
  assert.deepEqual(view(other), [["A", { name: "a" }], ["B", { name: "b" }]], "unrecorded writes stay invisible to other requests until bumped");
});

test("concurrent requests share one load", async () => {
  clearSharedReads();
  const { db, state } = fakeDb({ users: { u1: { name: "x" } } });
  await Promise.all([1, 2, 3].map(() => request(() => sharedCollection(db, "users"))));
  assert.equal(state.fullReads, 1);
});

test("an old copy is read in full again after MAX_AGE_MS", async () => {
  clearSharedReads();
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  try {
    const { db, state } = fakeDb({ users: { u1: {} } });
    await request(() => sharedCollection(db, "users"));
    mock.timers.tick(MAX_AGE_MS - 1);
    await request(() => sharedCollection(db, "users"));
    assert.equal(state.fullReads, 1);
    mock.timers.tick(2);
    await request(() => sharedCollection(db, "users"));
    assert.equal(state.fullReads, 2);
  } finally {
    mock.timers.reset();
  }
});

test("bumps record one change per collection; activity logs and the versions document never do", async () => {
  const { db, state } = fakeDb({});
  await bumpVersions(db, ["concerts/c1", "concerts/c2", "concert_food/f1", "activity_logs/a1", VERSIONS_PATH]);
  assert.deepEqual(Object.keys(state.versions).sort(), ["concert_food", "concerts"]);
  assert.equal(state.versions.concerts.v, 1);
  assert.deepEqual((state.versions.concerts.log as { ids: string[] }[])[0].ids, ["c1", "c2"]);
  await bumpVersions(db, []);
  await bumpVersions(db, ["activity_logs/x", VERSIONS_PATH]);
  assert.equal(state.versionWrites, 1);
});

test("subcollection writes are not versioned and subcollections are read directly", async () => {
  const { db, state } = fakeDb({});
  await bumpVersions(db, ["concerts/c1/logs/l1"]);
  assert.deepEqual(Object.keys(state.versions), [], "no field per subcollection in the versions doc");
  assert.equal(collectionOf("concerts/c1/logs/l1"), "concerts/c1/logs");
  assert.equal(versionField("concerts/c1/logs"), "concerts|c1|logs");
});

test("write-only traffic keeps the change log capped", async () => {
  clearSharedReads();
  const { db, state } = fakeDb({ cost_items: { a: {} } });
  for (let i = 0; i < LOG_PRUNE_AT + 15; i++) await request(() => bumpVersions(db, [`cost_items/i${i}`]));
  assert.equal(state.versions.cost_items.v, LOG_PRUNE_AT + 15);
  const logLength = state.versions.cost_items.log?.length ?? 0;
  assert.ok(logLength <= LOG_PRUNE_AT, `log grew to ${logLength}`);
});

test("a failed bump is retried, and a final failure drops this server's copies", async () => {
  clearSharedReads();
  const { db, state } = fakeDb({ cost_items: { a: {} } });
  await request(() => sharedCollection(db, "cost_items"));
  state.failWrites = 1;
  await bumpVersions(db, ["cost_items/a"]);
  assert.equal(state.versions.cost_items.v, 1, "the second attempt succeeds");
  state.failWrites = 3;
  await bumpVersions(db, ["cost_items/a"]);
  assert.equal(state.versions.cost_items.v, 1, "all three attempts failed");
  const before = state.fullReads;
  await request(() => sharedCollection(db, "cost_items"));
  assert.equal(state.fullReads, before + 1, "the local copy was dropped, so it is read again");
});

test("a long log is pruned to its newest entries, and a copy older than the kept log reads in full", async () => {
  clearSharedReads();
  const { db, state, rows, write } = fakeDb({ kitchen_orders: { k: { n: 0 } } });
  await request(() => sharedCollection(db, "kitchen_orders"));
  for (let i = 1; i <= LOG_PRUNE_AT + 1; i++) await write("kitchen_orders", "k", { n: i });
  await readVersions(db);
  assert.equal(state.versions.kitchen_orders.log!.length, LOG_KEEP);
  assert.equal(state.versions.kitchen_orders.v, LOG_PRUNE_AT + 1, "the version itself is never pruned");
  const snap = await request(() => sharedCollection(db, "kitchen_orders"));
  assert.equal(state.fullReads, 2, "the kept log no longer covers this copy");
  assert.deepEqual(view(snap), direct(rows, "kitchen_orders"));
});

test("changedSince needs every change since the copy", () => {
  const log = [{ n: "a", t: 1, ids: ["x"] }, { n: "b", t: 2, ids: ["y", "x"] }];
  assert.deepEqual(changedSince({ v: 1, seen: new Set() }, { v: 3, log }), ["x", "y"]);
  assert.deepEqual(changedSince({ v: 2, seen: new Set(["a"]) }, { v: 3, log }), ["y", "x"]);
  assert.equal(changedSince({ v: 0, seen: new Set() }, { v: 3, log }), null, "one change is missing");
  assert.equal(changedSince({ v: 0, seen: new Set() }, { v: 1, log: [{ n: "c", t: 1, ids: ["*"] }] }), null);
});

test("parseVersions ignores malformed fields and entries", () => {
  const versions = parseVersions({
    concerts: { v: 2, log: [{ n: "a", t: 1, ids: ["x"] }, { n: 5 }, "junk"] },
    broken: "x",
    noVersion: { log: [] },
  });
  assert.deepEqual([...versions.keys()], ["concerts"]);
  assert.deepEqual(versions.get("concerts"), { v: 2, log: [{ n: "a", t: 1, ids: ["x"] }] });
});

test("compareIds follows Firestore's UTF-8 order", () => {
  const ids = ["b", "a", "B", "ab", "", "￿", "\u{1F600}", "FRJ000010", "FRJ000002", "حفلة"];
  const utf8 = [...ids].sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y)));
  assert.deepEqual([...ids].sort(compareIds), utf8);
});

test("filtered queries are reused until their collection changes", async () => {
  clearSharedReads();
  const { db, state, write } = fakeDb({ contract_days: { d1: {} } });
  const q = (d: Firestore) => d.collection("contract_days") as never;
  await request(() => sharedQuery(db, "days:c1", "contract_days", q));
  await request(() => sharedQuery(db, "days:c1", "contract_days", q));
  assert.equal(state.fullReads, 1);
  await write("contract_days", "d2", {});
  await request(() => sharedQuery(db, "days:c1", "contract_days", q));
  assert.equal(state.fullReads, 2);
  await request(() => sharedQuery(db, "days:c1", "contract_days", q), ["contract_days/d3"]);
  assert.equal(state.fullReads, 3, "a request that wrote the collection reads directly");
});
