import assert from "node:assert/strict";
import test from "node:test";
import {
  closeAllLive,
  liveConfig,
  liveListenerCount,
  liveRead,
  liveWriteTicket,
  markLiveWrites,
  parseWrittenHeader,
  setLiveUser,
  type LiveListen,
  type LiveSnapshot,
} from "./live-store";

interface Doc { id: string; v: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

Object.assign(liveConfig, { idleMs: 200, syncWaitMs: 120, writeWaitMs: 150, filteredWriteWaitMs: 40 });

function fake() {
  let next: ((snap: LiveSnapshot<Doc>) => void) | null = null;
  let fail: ((error: unknown) => void) | null = null;
  const state = { opened: 0, stopped: 0 };
  const listen = (): LiveListen<Doc> => (n, f) => {
    state.opened++;
    next = n;
    fail = f;
    return () => { state.stopped++; };
  };
  const emit = (docs: Doc[], fromCache = false, changedIds: string[] = docs.map((d) => d.id)) =>
    next!({
      docs, fromCache, changedIds, ids: new Set(docs.map((d) => d.id)),
      dataOf: (id) => { const found = docs.find((d) => d.id === id); return found ? JSON.stringify(found) : undefined; },
    });
  return { listen, emit, fail: (error: unknown) => fail!(error), state };
}

const values = (snap: LiveSnapshot<Doc>) => snap.docs.map((d) => ({ ...d }));

test("the first read waits for the server, not the local cache", async () => {
  closeAllLive();
  const src = fake();
  let done = false;
  const read = liveRead("first", "items", src.listen, values).then((v) => { done = true; return v; });
  src.emit([{ id: "a", v: 1 }], true);
  await sleep(10);
  assert.equal(done, false, "a cache-only snapshot must not resolve while online");
  src.emit([{ id: "a", v: 2 }], false, ["a"]);
  assert.deepEqual(await read, [{ id: "a", v: 2 }]);
});

test("repeated reads share one listener and get their own copies", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("shared", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  const a = await first;
  const b = await liveRead("shared", "items", src.listen, values);
  const c = await liveRead("shared", "items", src.listen, values);
  assert.equal(src.state.opened, 1, "one listener for every read of the same key");
  assert.deepEqual(a, b);
  assert.notEqual(a, b, "callers never share the same array");
  b[0].v = 99;
  assert.equal(c[0].v, 1, "mutating one copy does not leak into another");
});

test("later changes from Firebase are returned without a new listener", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("updates", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  src.emit([{ id: "a", v: 5 }, { id: "b", v: 1 }], false, ["a", "b"]);
  assert.deepEqual(await liveRead("updates", "items", src.listen, values), [{ id: "a", v: 5 }, { id: "b", v: 1 }]);
  assert.equal(src.state.opened, 1);
});

test("after the user's own write the next read waits for that document", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("own-write", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }, { id: "b", v: 1 }]);
  await first;
  const since = liveWriteTicket();
  markLiveWrites(["items/a"], since);
  let done = false;
  const read = liveRead("own-write", "items", src.listen, values).then((v) => { done = true; return v; });
  await sleep(10);
  assert.equal(done, false, "must not return the stale value right after a save");
  src.emit([{ id: "a", v: 1 }, { id: "b", v: 2 }], false, ["b"]);
  await sleep(10);
  assert.equal(done, false, "a change to another document is not the awaited write");
  src.emit([{ id: "a", v: 7 }, { id: "b", v: 2 }], false, ["a"]);
  assert.deepEqual(await read, [{ id: "a", v: 7 }, { id: "b", v: 2 }]);
});

test("writes to other collections do not delay a read", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("other", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  markLiveWrites(["payments/x", "activity/y"], liveWriteTicket());
  const started = Date.now();
  await liveRead("other", "items", src.listen, values);
  assert.ok(Date.now() - started < 30, "unrelated writes must not wait");
});

test("a write that never arrives stops waiting after writeWaitMs", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("timeout", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  markLiveWrites(["items/a"], liveWriteTicket());
  const started = Date.now();
  assert.deepEqual(await liveRead("timeout", "items", src.listen, values), [{ id: "a", v: 1 }]);
  const waited = Date.now() - started;
  assert.ok(waited >= liveConfig.writeWaitMs - 10, `waited ${waited}ms`);
});

test("unknown writes (no header) wait for the next change of every listener", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("all", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  markLiveWrites("all", liveWriteTicket());
  const read = liveRead("all", "items", src.listen, values);
  src.emit([{ id: "a", v: 3 }], false, ["a"]);
  assert.deepEqual(await read, [{ id: "a", v: 3 }]);
});

test("a new document in a filtered query waits only briefly", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("filtered", "food", src.listen, values, { filtered: true });
  src.emit([{ id: "a", v: 1 }]);
  await first;
  markLiveWrites(["food/zzz"], liveWriteTicket());
  const started = Date.now();
  await liveRead("filtered", "food", src.listen, values, { filtered: true });
  const waited = Date.now() - started;
  assert.ok(waited < liveConfig.writeWaitMs - 40, `filtered miss waited ${waited}ms`);
});

test("an existing document in a filtered query waits for its change", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("filtered-known", "food", src.listen, values, { filtered: true });
  src.emit([{ id: "a", v: 1 }]);
  await first;
  markLiveWrites(["food/a"], liveWriteTicket());
  const read = liveRead("filtered-known", "food", src.listen, values, { filtered: true });
  await sleep(liveConfig.filteredWriteWaitMs + 20);
  src.emit([{ id: "a", v: 4 }], false, ["a"]);
  assert.deepEqual(await read, [{ id: "a", v: 4 }]);
});

test("a listener error rejects the read and the next read reopens", async () => {
  closeAllLive();
  const src = fake();
  const read = liveRead("error", "items", src.listen, values);
  src.fail(new Error("quota"));
  await assert.rejects(read, /quota/);
  assert.equal(liveListenerCount(), 0);
  const again = liveRead("error", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  assert.deepEqual(await again, [{ id: "a", v: 1 }]);
  assert.equal(src.state.opened, 2);
});

test("changing the signed-in user closes every listener and separates data", async () => {
  closeAllLive();
  setLiveUser("u1");
  const src = fake();
  const first = liveRead("per-user", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  const pendingSrc = fake();
  const pending = liveRead("pending", "items", pendingSrc.listen, values);
  setLiveUser("u2");
  assert.equal(src.state.stopped, 1, "the old user's listener is stopped");
  // القراءة المعلّقة تُعاد باسم المستخدم الجديد ولا تُرجع بيانات القديم
  await sleep(5);
  assert.equal(pendingSrc.state.opened, 2, "the pending read reopens for the new user");
  pendingSrc.emit([{ id: "u2-only", v: 1 }]);
  assert.deepEqual(await pending, [{ id: "u2-only", v: 1 }]);
  const second = liveRead("per-user", "items", src.listen, values);
  assert.equal(src.state.opened, 2, "the new user gets a fresh listener");
  src.emit([{ id: "b", v: 2 }]);
  assert.deepEqual(await second, [{ id: "b", v: 2 }]);
  setLiveUser(null);
});

test("an unused listener closes after idleMs and reopens on demand", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("idle", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }]);
  await first;
  await sleep(liveConfig.idleMs + 50);
  assert.equal(src.state.stopped, 1);
  assert.equal(liveListenerCount(), 0);
  const again = liveRead("idle", "items", src.listen, values);
  src.emit([{ id: "a", v: 2 }]);
  assert.deepEqual(await again, [{ id: "a", v: 2 }]);
});

test("without the server the cached copy is used after syncWaitMs", async () => {
  closeAllLive();
  const src = fake();
  const read = liveRead("offline", "items", src.listen, values);
  src.emit([{ id: "a", v: 1 }], true);
  assert.deepEqual(await read, [{ id: "a", v: 1 }]);
});

test("the written-paths header is parsed safely", () => {
  assert.equal(parseWrittenHeader(null), null, "missing header = unknown writes");
  assert.deepEqual(parseWrittenHeader(""), [], "empty header = nothing written");
  assert.deepEqual(parseWrittenHeader("cost_items%2F123,concerts%2Fab,cost_outgoing/*"), [
    { path: "cost_items/123" }, { path: "concerts/ab" }, { path: "cost_outgoing/*" },
  ]);
  assert.deepEqual(parseWrittenHeader("a%2F%D8%B9"), [{ path: "a/ع" }]);
  assert.deepEqual(parseWrittenHeader("concert_food%2Ff1;concertId=c%2F1"), [{ path: "concert_food/f1", concertId: "c/1" }]);
});

test("a concert-scoped list ignores writes for other concerts", async () => {
  closeAllLive();
  const src = fake();
  const opts = { concertIds: ["c1"] };
  const first = liveRead("scoped", "concert_food", src.listen, values, opts);
  src.emit([{ id: "f1", v: 1 }]);
  await first;
  markLiveWrites([{ path: "concert_food/new", concertId: "c2" }, { path: "concert_food/gone" }], liveWriteTicket());
  const started = Date.now();
  await liveRead("scoped", "concert_food", src.listen, values, opts);
  assert.ok(Date.now() - started < 30, "another concert's line and an unknown delete must not wait");
});

test("a concert-scoped list waits for a new line of its own concert", async () => {
  closeAllLive();
  const src = fake();
  const opts = { concertIds: ["c1"] };
  const first = liveRead("scoped-own", "concert_food", src.listen, values, opts);
  src.emit([{ id: "f1", v: 1 }]);
  await first;
  markLiveWrites([{ path: "concert_food/f2", concertId: "c1" }], liveWriteTicket());
  const read = liveRead("scoped-own", "concert_food", src.listen, values, opts);
  await sleep(liveConfig.filteredWriteWaitMs + 20);
  src.emit([{ id: "f1", v: 1 }, { id: "f2", v: 1 }], false, ["f2"]);
  assert.deepEqual(await read, [{ id: "f1", v: 1 }, { id: "f2", v: 1 }]);
});

/** يشغّل اختباراً بقيم مؤقتة لإعدادات التحقق من الخادم ثم يعيدها */
async function withVerify(verify: (collection: string, id: string) => Promise<{ json: string; data: Record<string, unknown> } | null>, fn: () => Promise<void>) {
  const saved = { verify: liveConfig.verify, verifyAfterMs: liveConfig.verifyAfterMs, writeWaitMs: liveConfig.writeWaitMs };
  Object.assign(liveConfig, { verify, verifyAfterMs: 30, writeWaitMs: 1_000 });
  try { await fn(); } finally { Object.assign(liveConfig, saved); }
}

test("a save that changed nothing is confirmed by reading that document from the server", async () => {
  closeAllLive();
  const asked: string[] = [];
  await withVerify(async (collection, id) => { asked.push(`${collection}/${id}`); return { json: JSON.stringify({ id, v: 1 }), data: { v: 1 } }; }, async () => {
    const src = fake();
    const first = liveRead("noop", "items", src.listen, values);
    src.emit([{ id: "a", v: 1 }, { id: "b", v: 1 }]);
    await first;
    markLiveWrites(["items/a"], liveWriteTicket());
    const started = Date.now();
    assert.deepEqual(await liveRead("noop", "items", src.listen, values), [{ id: "a", v: 1 }, { id: "b", v: 1 }]);
    const waited = Date.now() - started;
    assert.ok(waited < 500, `a no-op save waited ${waited}ms instead of the full writeWaitMs`);
    assert.deepEqual(asked, ["items/a"], "only the written document is read");
  });
});

test("a server copy that differs keeps waiting until the change arrives", async () => {
  closeAllLive();
  await withVerify(async (_collection, id) => ({ json: JSON.stringify({ id, v: 2 }), data: { v: 2 } }), async () => {
    const src = fake();
    const first = liveRead("in-flight", "items", src.listen, values);
    src.emit([{ id: "a", v: 1 }]);
    await first;
    markLiveWrites(["items/a"], liveWriteTicket());
    let done = false;
    const read = liveRead("in-flight", "items", src.listen, values).then((v) => { done = true; return v; });
    await sleep(120);
    assert.equal(done, false, "the stale copy is not returned after a mismatching check");
    src.emit([{ id: "a", v: 2 }], false, ["a"]);
    assert.deepEqual(await read, [{ id: "a", v: 2 }]);
  });
});

test("a document missing on both sides counts as arrived (a delete)", async () => {
  closeAllLive();
  await withVerify(async () => null, async () => {
    const src = fake();
    const first = liveRead("deleted", "items", src.listen, values);
    src.emit([{ id: "a", v: 1 }]);
    await first;
    markLiveWrites(["items/zzz"], liveWriteTicket());
    const started = Date.now();
    await liveRead("deleted", "items", src.listen, values);
    assert.ok(Date.now() - started < 500);
  });
});

test("a failed server check falls back to the normal wait", async () => {
  closeAllLive();
  await withVerify(async () => { throw new Error("permission-denied"); }, async () => {
    const src = fake();
    const first = liveRead("verify-fails", "items", src.listen, values);
    src.emit([{ id: "a", v: 1 }]);
    await first;
    markLiveWrites(["items/a"], liveWriteTicket());
    const started = Date.now();
    await liveRead("verify-fails", "items", src.listen, values);
    assert.ok(Date.now() - started >= liveConfig.writeWaitMs - 20);
  });
});

test("a limited result ignores writes outside it while it is not empty", async () => {
  closeAllLive();
  const src = fake();
  const opts = { concertIds: ["c1"], limited: true };
  const first = liveRead("limited", "concert_food", src.listen, values, opts);
  src.emit([{ id: "f1", v: 1 }]);
  await first;
  markLiveWrites([{ path: "concert_food/f9", concertId: "c1" }], liveWriteTicket());
  const started = Date.now();
  await liveRead("limited", "concert_food", src.listen, values, opts);
  assert.ok(Date.now() - started < 30, "a second line of the same concert cannot change a one-document result");

  markLiveWrites([{ path: "concert_food/f1" }], liveWriteTicket());
  const read = liveRead("limited", "concert_food", src.listen, values, opts);
  src.emit([{ id: "f2", v: 1 }], false, ["f1", "f2"]);
  assert.deepEqual(await read, [{ id: "f2", v: 1 }], "a write to the document inside it is awaited");
});

test("an empty limited result waits for a new line of its concert", async () => {
  closeAllLive();
  const src = fake();
  const opts = { concertIds: ["c1"], limited: true };
  const first = liveRead("limited-empty", "concert_food", src.listen, values, opts);
  src.emit([]);
  await first;
  markLiveWrites([{ path: "concert_food/f1", concertId: "c1" }], liveWriteTicket());
  const read = liveRead("limited-empty", "concert_food", src.listen, values, opts);
  await sleep(liveConfig.filteredWriteWaitMs + 20);
  src.emit([{ id: "f1", v: 1 }], false, ["f1"]);
  assert.deepEqual(await read, [{ id: "f1", v: 1 }]);
});

test("a written document that the query's own condition excludes is not awaited", async () => {
  closeAllLive();
  await withVerify(async () => ({ json: "{}", data: { date: 5 } }), async () => {
    const src = fake();
    const opts = { filtered: true, belongs: (data: Record<string, unknown>) => (data.date as number) >= 10 };
    const first = liveRead("belongs", "concerts", src.listen, values, opts);
    src.emit([{ id: "a", v: 1 }]);
    await first;
    Object.assign(liveConfig, { filteredWriteWaitMs: 900 });
    try {
      markLiveWrites(["concerts/old"], liveWriteTicket());
      const started = Date.now();
      await liveRead("belongs", "concerts", src.listen, values, opts);
      assert.ok(Date.now() - started < 500, "an old concert edited elsewhere does not delay the upcoming list");
    } finally {
      Object.assign(liveConfig, { filteredWriteWaitMs: 40 });
    }
  });
});

test("a concert-scoped list does not wait for a line that belongs to another concert", async () => {
  closeAllLive();
  await withVerify(async () => ({ json: "{}", data: { concertId: "c2" } }), async () => {
    const src = fake();
    const opts = { concertIds: ["c1"] };
    const first = liveRead("scoped-verify", "concert_food", src.listen, values, opts);
    src.emit([]);
    await first;
    markLiveWrites([{ path: "concert_food/x", concertId: "c1" }], liveWriteTicket());
    const started = Date.now();
    await liveRead("scoped-verify", "concert_food", src.listen, values, opts);
    assert.ok(Date.now() - started < 500);
  });
});

test("a single-document listener ignores writes to other documents of its collection", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("doc-b", "concerts", src.listen, values, { docId: "b" });
  src.emit([{ id: "b", v: 1 }]);
  await first;
  markLiveWrites(["concerts/a"], liveWriteTicket());
  const started = Date.now();
  assert.deepEqual(await liveRead("doc-b", "concerts", src.listen, values, { docId: "b" }), [{ id: "b", v: 1 }]);
  assert.ok(Date.now() - started < 30, "a write to another concert must not delay this one");
});

test("a single-document listener still waits for a write to its own document", async () => {
  closeAllLive();
  const src = fake();
  const first = liveRead("doc-own", "concerts", src.listen, values, { docId: "b" });
  src.emit([{ id: "b", v: 1 }]);
  await first;
  markLiveWrites(["concerts/b"], liveWriteTicket());
  const read = liveRead("doc-own", "concerts", src.listen, values, { docId: "b" });
  await sleep(10);
  src.emit([{ id: "b", v: 2 }], false, ["b"]);
  assert.deepEqual(await read, [{ id: "b", v: 2 }]);
});

test("unknown writes let the server confirm an unchanged single document", async () => {
  closeAllLive();
  const asked: string[] = [];
  await withVerify(async (collection, id) => { asked.push(`${collection}/${id}`); return { json: JSON.stringify({ id, v: 1 }), data: { v: 1 } }; }, async () => {
    const src = fake();
    const first = liveRead("doc-all", "settings", src.listen, values, { docId: "global" });
    src.emit([{ id: "global", v: 1 }]);
    await first;
    markLiveWrites("all", liveWriteTicket());
    const started = Date.now();
    assert.deepEqual(await liveRead("doc-all", "settings", src.listen, values, { docId: "global" }), [{ id: "global", v: 1 }]);
    assert.ok(Date.now() - started < 500, "confirmed by the server check, not the full wait");
    assert.deepEqual(asked, ["settings/global"]);
  });
});
