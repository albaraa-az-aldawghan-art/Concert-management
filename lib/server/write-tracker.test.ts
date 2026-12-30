import assert from "node:assert/strict";
import test from "node:test";
import { Firestore } from "@google-cloud/firestore";
import { activityContext } from "./activity-context";
import { MAX_WRITTEN_PATHS, writtenHeader } from "./write-tracker";

// لا اتصال بالشبكة: الدفعات تُبنى ولا تُرسل
const db = new Firestore({ projectId: "write-tracker-test" });

test("every write path of a request is recorded (batch, transaction-style batch, direct)", async () => {
  const written = await activityContext.run({}, async () => {
    const batch = db.batch();
    batch.set(db.doc("cost_items/123"), { a: 1 });
    batch.update(db.doc("concerts/c1"), { b: 2 });
    batch.create(db.doc("concert_payments/p1"), { c: 3 });
    batch.delete(db.doc("concert_food/f1"));
    db.batch().set(db.doc("concerts/c1/logs/l1"), { d: 4 });
    return [...(activityContext.getStore()?.written ?? [])];
  });
  assert.deepEqual(written.sort(), ["concert_food/f1", "concert_payments/p1", "concerts/c1", "concerts/c1/logs/l1", "cost_items/123"]);
});

test("the concert of each written document is sent with its path", async () => {
  const header = await activityContext.run({}, async () => {
    const batch = db.batch();
    batch.set(db.doc("concert_food/f1"), { concertId: "c1", name: "x" });
    batch.update(db.doc("concerts/c1"), { deposit: 5 });
    batch.delete(db.doc("concert_food/f2"));
    const store = activityContext.getStore();
    return writtenHeader(store?.written, store?.scopes);
  });
  assert.equal(header, "concert_food%2Ff1;concertId=c1,concerts%2Fc1,concert_food%2Ff2");
});

test("writes outside a request are ignored and never throw", () => {
  assert.doesNotThrow(() => db.batch().set(db.doc("cost_items/x"), { a: 1 }));
});

test("the header excludes activity logs and collapses long lists", () => {
  assert.equal(writtenHeader(undefined), "");
  assert.equal(writtenHeader(["activity_logs/x", "cost_items/1"]), "cost_items%2F1");
  const many = Array.from({ length: MAX_WRITTEN_PATHS + 1 }, (_, i) => `cost_outgoing/${i}`).concat(["concerts/c1"]);
  assert.equal(writtenHeader(many), "cost_outgoing/*,concerts/*");
  assert.equal(writtenHeader(["concerts/c1/logs/l1"]), "concerts%2Fc1%2Flogs%2Fl1");
});
