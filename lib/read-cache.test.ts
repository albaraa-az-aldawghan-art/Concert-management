import assert from "node:assert/strict";
import test from "node:test";
import { cachedRead, invalidateReads, setReadCacheUser } from "./read-cache";

test("a repeated read within the TTL does not hit the loader again", async () => {
  invalidateReads();
  let calls = 0;
  const load = async () => { calls++; return [1, 2, 3]; };
  const a = await cachedRead("t1", load);
  const b = await cachedRead("t1", load);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  assert.notEqual(a, b, "callers get their own array copy");
});

test("concurrent reads share one in-flight request", async () => {
  invalidateReads();
  let calls = 0;
  const load = async () => { calls++; await new Promise((r) => setTimeout(r, 10)); return ["x"]; };
  await Promise.all([cachedRead("t2", load), cachedRead("t2", load), cachedRead("t2", load)]);
  assert.equal(calls, 1);
});

test("a write (invalidate) forces the next read to reload", async () => {
  invalidateReads();
  let calls = 0;
  const load = async () => ++calls;
  await cachedRead("t3", load);
  invalidateReads();
  assert.equal(await cachedRead("t3", load), 2);
});

test("an expired entry reloads and a failed read is not cached", async () => {
  invalidateReads();
  let calls = 0;
  await cachedRead("t4", async () => ++calls, 0);
  await cachedRead("t4", async () => ++calls, 0);
  assert.equal(calls, 2);
  await assert.rejects(cachedRead("t5", async () => { throw new Error("boom"); }));
  assert.equal(await cachedRead("t5", async () => "ok"), "ok");
});

test("switching user clears the cache so data never leaks between accounts", async () => {
  invalidateReads();
  setReadCacheUser("admin");
  let calls = 0;
  await cachedRead("t6", async () => ++calls);
  setReadCacheUser("employee");
  assert.equal(await cachedRead("t6", async () => ++calls), 2);
  setReadCacheUser("employee");
  assert.equal(await cachedRead("t6", async () => ++calls), 2, "same user keeps the cache");
});
