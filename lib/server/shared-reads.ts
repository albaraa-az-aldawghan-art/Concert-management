/* ═══════════════════════════════════════════════════════════════
   كاش قراءات الخادم المتحقَّق منه — الجداول الكبيرة لا تُقرأ كاملة في كل طلب.

   المشكلة: مسارات مثل العملاء وطلبات المواد والتصدير والتحليلات تقرأ جداول
   كاملة (الحفلات، الأصناف، الدفعات…) في كل طلب ولكل موظف، حتى لو لم يتغيّر فيها
   شيء.

   الحل:
   - كل طلب كتابة يسجّل في مستند واحد (meta/collection_versions) قبل أن يصل الرد
     للمتصفح (lib/server/guard.ts): رقم إصدار كل مجموعة كتبها، ومعرّفات المستندات
     التي غيّرها.
   - الطلب الذي يحتاج مجموعة يقرأ هذا المستند مرة واحدة: إن طابق الإصدار نسخة ذاكرة
     الخادم قُدّمت كما هي، وإن تغيّر قُرئت المستندات المتغيّرة وحدها. لا تُقرأ
     المجموعة كاملة إلا أول مرة، أو إذا ضاع جزء من سجل التغييرات.
   - فلا رقم قديماً: كل تعديل عبر الخادم يُسجَّل قبل أن يرى صاحبه النتيجة، والطلب
     الذي كتب بنفسه يقرأ ما كتبه مباشرة من Firestore.
   - حدّ أقصى للعمر (MAX_AGE_MS) احتياطاً لتعديل يتم خارج النظام (لوحة Firebase).

   المستندات المحفوظة لقطات Firestore نفسها: كل d.data() يُرجع كائناً جديداً،
   فلا يتشارك طلبان كائناً واحداً قابلاً للتعديل.
   ═══════════════════════════════════════════════════════════════ */

import { randomBytes } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { DocumentData, DocumentSnapshot, Firestore, Query, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { after } from "next/server";
import { activityContext } from "@/lib/server/activity-context";

export const VERSIONS_PATH = "meta/collection_versions";
/** بعده تُقرأ المجموعة كاملة من جديد مهما كان السجل */
export const MAX_AGE_MS = 30 * 60_000;
/** سجل التغييرات لكل مجموعة يُقلَّم إلى LOG_KEEP حين يتجاوز LOG_PRUNE_AT */
export const LOG_KEEP = 20;
export const LOG_PRUNE_AT = 40;
/** كتابة تمسّ أكثر من هذا العدد تُسجَّل «تغيّرت المجموعة كلها» — يبقي مستند الإصدارات صغيراً */
export const MAX_CHANGE_IDS = 30;
const MAX_QUERY_ENTRIES = 60;
const GET_ALL_CHUNK = 100;

/** تغيير واحد في سجل مجموعة: n معرّف فريد، t وقته، ids المستندات ("*" = المجموعة كلها) */
export interface Change { n: string; t: number; ids: string[] }
export interface CollectionState { v: number; log: readonly Change[] }
/** حالة كل مجموعة كما في مستند الإصدارات، مفتاحها versionField(collectionPath) */
export type CollectionVersions = ReadonlyMap<string, CollectionState>;

const NO_CHANGES: CollectionState = { v: 0, log: [] };

/** اسم الحقل في مستند الإصدارات: مسار المجموعة بلا «/» */
export function versionField(collectionPath: string): string {
  return collectionPath.replace(/\//g, "|");
}

/** المجموعة التي ينتمي إليها مسار مستند: "concerts/c1/logs/l1" → "concerts/c1/logs" */
export function collectionOf(docPath: string): string {
  const cut = docPath.lastIndexOf("/");
  return cut > 0 ? docPath.slice(0, cut) : "";
}

/**
 * ترتيب Firestore لمعرّفات المستندات (بايتات UTF-8، أي ترتيب نقاط الترميز).
 * يختلف عن مقارنة JavaScript العادية في الأحرف خارج النطاق الأساسي فقط.
 */
export function compareIds(a: string, b: string): number {
  if (a === b) return 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x === y) continue;
    const xPair = x >= 0xd800 && x <= 0xdfff;
    const yPair = y >= 0xd800 && y <= 0xdfff;
    if (xPair !== yPair) return xPair ? 1 : -1;
    return x - y;
  }
  return a.length - b.length;
}

/** ما يكفي من QuerySnapshot لمن كان يستدعي .get() مباشرة */
export interface SharedSnapshot {
  readonly docs: QueryDocumentSnapshot<DocumentData>[];
  readonly size: number;
  readonly empty: boolean;
  forEach(callback: (doc: QueryDocumentSnapshot<DocumentData>) => void): void;
}

function wrap(docs: readonly DocumentSnapshot<DocumentData>[]): SharedSnapshot {
  const list = [...docs] as QueryDocumentSnapshot<DocumentData>[];
  return {
    docs: list,
    size: list.length,
    empty: list.length === 0,
    forEach: (callback) => list.forEach(callback),
  };
}

/* ── مستند الإصدارات ──────────────────────────────────────────── */

function parseChange(value: unknown): Change | null {
  if (!value || typeof value !== "object") return null;
  const { n, t, ids } = value as Record<string, unknown>;
  if (typeof n !== "string" || typeof t !== "number" || !Array.isArray(ids)) return null;
  if (!ids.every((id) => typeof id === "string")) return null;
  return { n, t, ids: ids as string[] };
}

export function parseVersions(data: DocumentData | undefined): CollectionVersions {
  const versions = new Map<string, CollectionState>();
  for (const [field, value] of Object.entries(data ?? {})) {
    if (!value || typeof value !== "object") continue;
    const { v, log } = value as Record<string, unknown>;
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const changes = Array.isArray(log) ? log.map(parseChange).filter((c): c is Change => c !== null) : [];
    versions.set(field, { v, log: changes });
  }
  return versions;
}

/** يحذف أقدم التغييرات من سجل طال — كتابة واحدة نادرة، وفشلها لا يضر */
async function pruneLogs(db: Firestore, versions: CollectionVersions): Promise<void> {
  const fields: Record<string, unknown> = {};
  for (const [field, state] of versions) {
    if (state.log.length <= LOG_PRUNE_AT) continue;
    const oldest = [...state.log]
      .sort((a, b) => a.t - b.t || compareIds(a.n, b.n))
      .slice(0, state.log.length - LOG_KEEP);
    fields[field] = { log: FieldValue.arrayRemove(...oldest) };
  }
  if (Object.keys(fields).length === 0) return;
  try {
    await db.doc(VERSIONS_PATH).set(fields, { merge: true });
  } catch { /* يُعاد في طلب لاحق */ }
}

/** يقرأ إصدارات المجموعات وسجل تغييراتها — قراءة واحدة */
export async function readVersions(db: Firestore): Promise<CollectionVersions> {
  const versions = parseVersions((await db.doc(VERSIONS_PATH).get()).data());
  await pruneLogs(db, versions);
  return versions;
}

/**
 * تقليم السجل بعد الكتابة أيضاً، فلا يكبر المستند في فترة كتابات بلا قراءات.
 * يستعمل ما قرأه الطلب إن وُجد، وإلا قراءة واحدة. فشله لا يضر.
 */
async function pruneAfterWrite(db: Firestore, known: Promise<CollectionVersions> | undefined): Promise<void> {
  try {
    if (known) await pruneLogs(db, await known);
    else await readVersions(db);
  } catch { /* يُعاد في طلب لاحق */ }
}

/** بعد إرسال الرد (next/server after)؛ وخارج طلب (الاختبارات والسكربتات) يُنفَّذ فوراً */
function runAfterResponse(task: () => Promise<void>): Promise<void> | void {
  try {
    after(task);
  } catch {
    return task();
  }
}

/** قراءة واحدة لمستند الإصدارات في كل طلب، يتشاركها كل ما يقرأه الطلب */
function requestVersions(db: Firestore): Promise<CollectionVersions> {
  const store = activityContext.getStore();
  if (!store) return readVersions(db);
  if (!store.versions) {
    const pending = readVersions(db);
    store.versions = pending;
    pending.catch(() => { if (store.versions === pending) store.versions = undefined; });
  }
  return store.versions as Promise<CollectionVersions>;
}

/** معرّفات ما كتبه الطلب الحالي في هذه المجموعة */
function ownWrites(collectionPath: string): string[] {
  const written = activityContext.getStore()?.written;
  if (!written) return [];
  const ids: string[] = [];
  for (const path of written) {
    if (collectionOf(path) === collectionPath) ids.push(path.slice(collectionPath.length + 1));
  }
  return ids;
}

async function readDocs(db: Firestore, collectionPath: string, ids: readonly string[]): Promise<DocumentSnapshot<DocumentData>[]> {
  const result: DocumentSnapshot<DocumentData>[] = [];
  for (let i = 0; i < ids.length; i += GET_ALL_CHUNK) {
    const refs = ids.slice(i, i + GET_ALL_CHUNK).map((id) => db.collection(collectionPath).doc(id));
    result.push(...(typeof db.getAll === "function"
      ? await db.getAll(...refs)
      : await Promise.all(refs.map((ref) => ref.get()))));
  }
  return result;
}

/* ── مجموعة كاملة: تُحدَّث بالمستندات المتغيّرة وحدها ─────────── */

interface CollectionCopy {
  readonly v: number;
  /** تغييرات السجل التي تتضمنها النسخة */
  readonly seen: ReadonlySet<string>;
  /** وقت آخر قراءة كاملة */
  readonly fullAt: number;
  readonly byId: ReadonlyMap<string, DocumentSnapshot<DocumentData>>;
  /** المعرّفات بترتيب Firestore */
  readonly order: readonly string[];
  /** ترتيب الخادم يطابق compareIds — وإلا لا تُحدَّث النسخة جزئياً */
  readonly sorted: boolean;
}

interface ServerCache {
  copies: Map<string, CollectionCopy>;
  copyLoads: Map<string, Promise<CollectionCopy>>;
  queryEntries: Map<string, QueryEntry>;
  queryLoads: Map<string, Promise<QueryEntry>>;
  generation: number;
}

/** ذاكرة لكل قاعدة بيانات — في الإنتاج قاعدة واحدة، وفي الاختبارات لكل قاعدة وهمية ذاكرتها */
const caches = new WeakMap<object, ServerCache>();
function cacheOf(db: Firestore): ServerCache {
  let cache = caches.get(db);
  if (!cache || cache.generation !== generation) {
    cache = { copies: new Map(), copyLoads: new Map(), queryEntries: new Map(), queryLoads: new Map(), generation };
    caches.set(db, cache);
  }
  return cache;
}
/** يزداد عند المسح فتُترك كل الذواكر السابقة */
let generation = 0;

const isFresh = (copy: CollectionCopy) => Date.now() - copy.fullAt < MAX_AGE_MS;

/** المستندات التي تغيّرت منذ النسخة، أو null إن ضاع جزء من السجل أو تغيّرت المجموعة كلها */
export function changedSince(copy: { v: number; seen: ReadonlySet<string> }, state: CollectionState): string[] | null {
  const unseen = state.log.filter((change) => !copy.seen.has(change.n));
  if (unseen.length !== state.v - copy.v) return null;
  const ids = new Set<string>();
  for (const change of unseen) {
    for (const id of change.ids) {
      if (id === "*") return null;
      ids.add(id);
    }
  }
  return [...ids];
}

function withDocs(copy: CollectionCopy, snaps: readonly DocumentSnapshot<DocumentData>[], v: number, seen: ReadonlySet<string>): CollectionCopy {
  const byId = new Map(copy.byId);
  for (const snap of snaps) {
    if (snap.exists) byId.set(snap.id, snap);
    else byId.delete(snap.id);
  }
  return { v, seen, fullAt: copy.fullAt, byId, order: [...byId.keys()].sort(compareIds), sorted: true };
}

async function loadCopy(db: Firestore, collectionPath: string, state: CollectionState, current: CollectionCopy | undefined): Promise<CollectionCopy> {
  const seen = new Set(state.log.map((change) => change.n));
  if (current && current.sorted && isFresh(current) && current.v < state.v) {
    const ids = changedSince(current, state);
    if (ids && ids.length <= Math.max(50, current.order.length / 2)) {
      return withDocs(current, ids.length ? await readDocs(db, collectionPath, ids) : [], state.v, seen);
    }
  }
  const snap = await db.collection(collectionPath).get();
  const order = snap.docs.map((doc) => doc.id);
  return {
    v: state.v,
    seen,
    fullAt: Date.now(),
    byId: new Map(snap.docs.map((doc) => [doc.id, doc])),
    order,
    sorted: order.every((id, i) => i === 0 || compareIds(order[i - 1], id) < 0),
  };
}

function copyAt(db: Firestore, collectionPath: string, state: CollectionState): Promise<CollectionCopy> {
  const { copies, copyLoads } = cacheOf(db);
  const current = copies.get(collectionPath);
  if (current && current.v >= state.v && isFresh(current)) return Promise.resolve(current);
  const flightKey = `${collectionPath}@${state.v}`;
  let pending = copyLoads.get(flightKey);
  if (!pending) {
    pending = loadCopy(db, collectionPath, state, current).then((copy) => {
      const latest = copies.get(collectionPath);
      // لا تُستبدل نسخة أحدث بنسخة قُرئت على إصدار أقدم
      if (!latest || latest.v <= copy.v || !isFresh(latest)) copies.set(collectionPath, copy);
      return copy;
    });
    const loaded = pending;
    copyLoads.set(flightKey, loaded);
    const done = () => { if (copyLoads.get(flightKey) === loaded) copyLoads.delete(flightKey); };
    loaded.then(done, done);
  }
  return pending;
}

/**
 * المجموعة كاملة — بالترتيب والمحتوى نفسيهما لـ db.collection(path).get() —
 * من ذاكرة الخادم ما دامت لم تتغيّر، وبقراءة المتغيّر وحده إن تغيّر.
 */
export async function sharedCollection(db: Firestore, collectionPath: string): Promise<SharedSnapshot> {
  // مجموعة فرعية لا تُسجَّل كتاباتها (bumpVersions): تُقرأ مباشرة دائماً
  if (collectionPath.includes("/")) return wrap((await db.collection(collectionPath).get()).docs);
  let versions: CollectionVersions;
  // تعذّرت قراءة الإصدارات: تُقرأ المجموعة مباشرة، فالنتيجة صحيحة دائماً
  try { versions = await requestVersions(db); }
  catch { return wrap((await db.collection(collectionPath).get()).docs); }
  const state = versions.get(versionField(collectionPath)) ?? NO_CHANGES;
  const copy = await copyAt(db, collectionPath, state);
  const own = ownWrites(collectionPath);
  if (own.length === 0) return wrap(copy.order.map((id) => copy.byId.get(id)!));
  // ما كتبه هذا الطلب لم يُسجَّل بعد: يُقرأ مباشرة
  if (!copy.sorted) return wrap((await db.collection(collectionPath).get()).docs);
  const view = withDocs(copy, await readDocs(db, collectionPath, own), copy.v, copy.seen);
  return wrap(view.order.map((id) => view.byId.get(id)!));
}

/* ── استعلام بشرط: يُعاد كاملاً عند أي تغيير في مجموعته ────────── */

interface QueryEntry { v: number; at: number; docs: readonly QueryDocumentSnapshot<DocumentData>[] }

/**
 * نتيجة استعلام من ذاكرة الخادم ما دام إصدار مجموعته لم يتغيّر.
 * key يميّز الاستعلام؛ collectionPath مجموعة الإصدار.
 */
export async function sharedQuery(
  db: Firestore,
  key: string,
  collectionPath: string,
  makeQuery: (db: Firestore) => Query<DocumentData>,
): Promise<SharedSnapshot> {
  if (collectionPath.includes("/") || ownWrites(collectionPath).length) return wrap((await makeQuery(db).get()).docs);
  let versions: CollectionVersions;
  try { versions = await requestVersions(db); }
  catch { return wrap((await makeQuery(db).get()).docs); }
  const v = (versions.get(versionField(collectionPath)) ?? NO_CHANGES).v;
  const { queryEntries, queryLoads } = cacheOf(db);
  const hit = queryEntries.get(key);
  if (hit && hit.v === v && Date.now() - hit.at < MAX_AGE_MS) return wrap(hit.docs);

  const flightKey = `${key}@${v}`;
  let pending = queryLoads.get(flightKey);
  if (!pending) {
    pending = makeQuery(db).get().then((snap) => {
      const entry: QueryEntry = { v, at: Date.now(), docs: snap.docs };
      const current = queryEntries.get(key);
      if (!current || current.v <= v) {
        queryEntries.delete(key);
        queryEntries.set(key, entry);
        while (queryEntries.size > MAX_QUERY_ENTRIES) queryEntries.delete(queryEntries.keys().next().value as string);
      }
      return entry;
    });
    const loaded = pending;
    queryLoads.set(flightKey, loaded);
    const done = () => { if (queryLoads.get(flightKey) === loaded) queryLoads.delete(flightKey); };
    loaded.then(done, done);
  }
  return wrap((await pending).docs);
}

/** يمسح ذاكرة هذا الخادم (عند تعذّر تسجيل كتابة، والاختبارات) */
export function clearSharedReads(): void {
  generation++;
}

/* ── تسجيل الكتابات ───────────────────────────────────────────── */

/**
 * يرفع إصدار كل مجموعة كُتب فيها ويسجّل معرّفات مستنداتها — يُستدعى بعد الكتابة
 * وقبل الرد. سجل النشاطات ومستند الإصدارات نفسه مستثنيان. لا يرمي خطأ أبداً.
 */
export async function bumpVersions(db: Firestore, writtenPaths: Iterable<string>): Promise<void> {
  const byCollection = new Map<string, Set<string>>();
  for (const path of writtenPaths) {
    const collection = collectionOf(path);
    // المجموعات الفرعية (إشعارات كل مستخدم) لا تُقرأ من الكاش: لا حقل لها في مستند الإصدارات
    if (!collection || collection.includes("/") || collection === "activity_logs" || path === VERSIONS_PATH) continue;
    let ids = byCollection.get(collection);
    if (!ids) byCollection.set(collection, ids = new Set());
    ids.add(path.slice(collection.length + 1));
  }
  if (byCollection.size === 0) return;

  const t = Date.now();
  const fields: Record<string, unknown> = {};
  for (const [collection, ids] of byCollection) {
    const change: Change = { n: randomBytes(9).toString("base64url"), t, ids: ids.size > MAX_CHANGE_IDS ? ["*"] : [...ids] };
    fields[versionField(collection)] = { v: FieldValue.increment(1), log: FieldValue.arrayUnion(change) };
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await db.doc(VERSIONS_PATH).set(fields, { merge: true });
      // التقليم لا يؤخّر الرد: يُنفَّذ بعد إرساله
      const known = activityContext.getStore()?.versions as Promise<CollectionVersions> | undefined;
      await runAfterResponse(() => pruneAfterWrite(db, known));
      return;
    } catch { /* إعادة المحاولة */ }
  }
  // لم يُسجَّل التعديل: نسخ هذا الخادم لا تُستعمل، والخوادم الأخرى يحدّها MAX_AGE_MS
  clearSharedReads();
  console.error("Collection version bump failed", [...byCollection.keys()].join(","));
}
