/* ═══════════════════════════════════════════════════════════════
   النسخة الحية للقراءات المشتركة — بديل إعادة قراءة الجداول في كل صفحة.

   لكل استعلام مستمع واحد يُشارك بين كل صفحات التبويب:
   - أول طلب يقرأ من الخادم مرة واحدة، وينتظر مزامنة الخادم كما يفعل getDocs
     (فلا تُعرض نسخة محلية قديمة على أنها الحالية).
   - بعدها يرسل Firebase التعديلات وحدها ويحتسب القراءة على المستند المتغيّر فقط؛
     فالتنقل بين الصفحات وإعادة فتحها لا يستهلك قراءات، والأرقام تبقى محدّثة.
   - تعديلات المستخدم نفسه عبر الخادم: الخادم يُرجع مسارات ما كتبه، فينتظر الطلب
     التالي وصولها إلى النسخة قبل أن يُرجع البيانات — من حفظ للتو لا يرى رقماً قديماً.
     كتابة لم تغيّر شيئاً (حفظ القيمة نفسها) لا يصل لها حدث، فبعد verifyAfterMs يُقرأ
     المستند المكتوب وحده من الخادم: إن طابق النسخة فهي محدّثة ولا انتظار.
   - المستمع الذي لا تطلبه أي صفحة مدة idleMs يُغلق حتى لا تُحتسب تعديلات لا يراها أحد.
   - تغيّر المستخدم (دخول/خروج) يغلق كل المستمعين ويمسح النسخ.

   الملف لا يستورد Firebase حتى يُختبر في Node؛ الربط بـ onSnapshot في lib/live-firestore.ts. */

export interface LiveSnapshot<D = unknown> {
  /** المستندات بالترتيب الذي أرسله Firebase */
  docs: readonly D[];
  /** true = من النسخة المحلية ولم تكتمل مزامنة الخادم */
  fromCache: boolean;
  /** معرّفات المستندات التي تغيّرت بياناتها (أُضيفت أو عُدّلت أو حُذفت) في هذه اللقطة */
  changedIds: readonly string[];
  /** معرّفات المستندات الموجودة في النتيجة الآن */
  ids: ReadonlySet<string>;
  /** بيانات مستند في النتيجة بصيغة ثابتة للمقارنة بنسخة الخادم (undefined = ليس فيها) */
  dataOf?: (id: string) => string | undefined;
}

/** يبدأ الاستماع ويُرجع دالة الإيقاف */
export type LiveListen<D> = (next: (snap: LiveSnapshot<D>) => void, fail: (error: unknown) => void) => () => void;

export interface LiveOptions {
  /** استعلام مقيَّد بشرط (where): مستند كُتب خارج نتيجته قد لا يخصه أصلاً */
  filtered?: boolean;
  /** الحفلات التي يغطيها الاستعلام (where concertId): كتابة لحفلة أخرى لا تُنتظر */
  concertIds?: readonly string[];
  /** نتيجة مقصوصة (limit): ما دامت غير فارغة لا يغيّرها إلا تعديل مستند فيها */
  limited?: boolean;
  /** شرط الاستعلام نفسه على بيانات مستند: المستند المكتوب الذي لا يحققه ليس من النتيجة */
  belongs?: (data: Record<string, unknown>) => boolean;
  /** مستمع لمستند واحد: كتابة مستند آخر في مجموعته لا تخصه */
  docId?: string;
}

/** نسخة الخادم من مستند: صيغة dataOf نفسها والبيانات لفحص belongs */
export interface ServerDoc { json: string; data: Record<string, unknown> }

/** كتابة واحدة أبلغ عنها الخادم: مسار المستند، وحفلته إن عُرفت */
export interface LiveWrite { path: string; concertId?: string }

export const liveConfig = {
  /** إغلاق المستمع الذي لم تطلبه صفحة منذ هذه المدة */
  idleMs: 10 * 60_000,
  /** أقصى انتظار لمزامنة الخادم قبل الاكتفاء بالنسخة المحلية (انقطاع الشبكة) */
  syncWaitMs: 10_000,
  /** أقصى انتظار لوصول تعديل كتبه المستخدم نفسه */
  writeWaitMs: 4_000,
  /** انتظار أقصر لمستند جديد في استعلام مقيَّد: قد لا يكون من نتيجته */
  filteredWriteWaitMs: 1_500,
  /** إن لم يصل التعديل بعد هذه المدة يُسأل الخادم عن المستند المكتوب */
  verifyAfterMs: 600,
  /** يقرأ المستند من الخادم (null = غير موجود) — يضبطه lib/live-firestore.ts */
  verify: null as ((collection: string, id: string) => Promise<ServerDoc | null>) | null,
  /** المستخدم الحالي بعد اكتمال المصادقة — يضبطه lib/live-firestore.ts */
  currentUser: null as (() => Promise<string | null>) | null,
};

/**
 * since: تذكرة بدء الطلب (liveWriteTicket) — تعديل وصل بعدها يُعد وصولاً للكتابة.
 * confirmed: مستندات تحقّق الخادم أن النسخة تطابقه (كتابة لم تغيّر شيئاً).
 */
interface PendingWrite {
  ids: Set<string> | null;
  since: number;
  deadline: number;
  verifyAt: number;
  verifying: boolean;
  confirmed: Set<string>;
}

interface Entry {
  key: string;
  collection: string;
  filtered: boolean;
  concertIds: ReadonlySet<string> | null;
  limited: boolean;
  belongs: ((data: Record<string, unknown>) => boolean) | null;
  docId: string | null;
  stop: (() => void) | null;
  snap: LiveSnapshot | null;
  synced: boolean;
  error: unknown;
  closed: boolean;
  /** تذكرة آخر لقطة فيها تعديل، ولكل مستند تذكرة آخر تعديل وصل له */
  lastChangeAt: number;
  changedAt: Map<string, number>;
  pending: PendingWrite[];
  checks: Set<() => void>;
  idleTimer: ReturnType<typeof setTimeout> | null;
  lastUsedAt: number;
}

const entries = new Map<string, Entry>();
let currentUser: string | null = null;
/* عدّاد متزايد يرتّب «بدء الطلب» و«وصول التعديل» — الساعة قد تُعطي الملّي ثانية نفسها لحدثين */
let clock = 0;

/** يُؤخذ قبل إرسال طلب كتابة، ويُمرَّر بعد نجاحه إلى markLiveWrites */
export function liveWriteTicket(): number {
  return ++clock;
}

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** يُستدعى عند كل تغيّر في حالة تسجيل الدخول */
export function setLiveUser(uid: string | null): void {
  if (uid === currentUser) return;
  currentUser = uid;
  closeAllLive();
}

/** يغلق كل المستمعين (تغيّر المستخدم أو الاختبارات) */
export function closeAllLive(): void {
  const all = [...entries.values()];
  entries.clear();
  for (const entry of all) close(entry);
}

/** عدد المستمعين المفتوحين — للاختبارات والتشخيص */
export function liveListenerCount(): number {
  return entries.size;
}

function close(entry: Entry): void {
  if (entry.closed) return;
  entry.closed = true;
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = null;
  const stop = entry.stop;
  entry.stop = null;
  try { stop?.(); } catch { /* المستمع منتهٍ أصلاً */ }
  if (entries.get(entry.key) === entry) entries.delete(entry.key);
  runChecks(entry);
}

function runChecks(entry: Entry): void {
  for (const check of [...entry.checks]) check();
}

function touch(entry: Entry): void {
  entry.lastUsedAt = Date.now();
  if (entry.idleTimer) clearTimeout(entry.idleTimer);
  entry.idleTimer = setTimeout(() => {
    entry.idleTimer = null;
    // قارئ ينتظر الآن = المستمع مستعمل
    if (entry.checks.size > 0) { touch(entry); return; }
    close(entry);
  }, liveConfig.idleMs);
}

function open(key: string, collection: string, listen: LiveListen<unknown>, options: LiveOptions): Entry {
  const entry: Entry = {
    key, collection,
    filtered: options.filtered === true || options.concertIds !== undefined,
    concertIds: options.concertIds ? new Set(options.concertIds) : null,
    limited: options.limited === true,
    belongs: options.belongs ?? null,
    docId: options.docId ?? null,
    stop: null, snap: null, synced: false, error: null, closed: false,
    lastChangeAt: 0, changedAt: new Map(), pending: [], checks: new Set(),
    idleTimer: null, lastUsedAt: Date.now(),
  };
  const stop = listen(
    (snap) => {
      if (entry.closed) return;
      entry.snap = snap;
      entry.synced = !snap.fromCache;
      if (snap.changedIds.length > 0) {
        const at = ++clock;
        entry.lastChangeAt = at;
        for (const id of snap.changedIds) entry.changedAt.set(id, at);
      }
      runChecks(entry);
    },
    (error) => {
      if (entry.closed) return;
      // Firebase أنهى المستمع؛ الطلب التالي يفتح مستمعاً جديداً
      entry.error = error;
      entry.stop = null;
      close(entry);
    },
  );
  if (entry.closed) { try { stop(); } catch { /* منتهٍ */ } } else entry.stop = stop;
  return entry;
}

const arrived = (entry: Entry, write: PendingWrite, id: string) =>
  (entry.changedAt.get(id) ?? -1) >= write.since || write.confirmed.has(id);

function satisfied(entry: Entry, write: PendingWrite): boolean {
  if (write.ids === null) return entry.lastChangeAt >= write.since;
  for (const id of write.ids) {
    if (!arrived(entry, write, id)) return false;
  }
  return true;
}

/** هل يدخل مستند بهذه البيانات في نتيجة الاستعلام؟ بلا شرط معروف يُفترض نعم (فيُنتظر) */
function belongsTo(entry: Entry, data: Record<string, unknown>): boolean {
  if (entry.concertIds && !entry.concertIds.has(data.concertId as string)) return false;
  return entry.belongs ? entry.belongs(data) : true;
}

/** يسأل الخادم عن المستندات التي لم يصل تعديلها: المطابقة للنسخة، أو التي ليست من نتيجتها، تُعد واصلة */
function verifyWrite(entry: Entry, write: PendingWrite): void {
  const verify = liveConfig.verify;
  write.verifying = true;
  if (!verify || write.ids === null) return;
  const ids = [...write.ids].filter((id) => !arrived(entry, write, id));
  Promise.all(ids.map(async (id) => {
    try {
      const server = await verify(entry.collection, id);
      const local = entry.snap?.dataOf?.(id);
      if (server === null ? local === undefined : local !== undefined ? server.json === local : !belongsTo(entry, server.data)) {
        write.confirmed.add(id);
      }
    } catch { /* تبقى المهلة العادية */ }
  })).then(() => runChecks(entry));
}

function whenReady(entry: Entry): Promise<LiveSnapshot> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      entry.checks.delete(check);
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const check = () => {
      if (entry.error) { finish(); reject(entry.error); return; }
      if (entry.closed) { finish(); reject(new Error("أُغلقت القراءة قبل اكتمالها — أعد المحاولة")); return; }
      const now = Date.now();
      entry.pending = entry.pending.filter((w) => w.deadline > now && !satisfied(entry, w));
      for (const w of entry.pending) if (!w.verifying && now >= w.verifyAt) verifyWrite(entry, w);
      const syncDeadline = started + liveConfig.syncWaitMs;
      const syncOk = entry.synced || (entry.snap !== null && (now >= syncDeadline || isOffline()));
      if (entry.snap && syncOk && entry.pending.length === 0) {
        finish();
        resolve(entry.snap);
        return;
      }
      // ننتظر لقطة جديدة؛ ومؤقت لأقرب مهلة لم تنقضِ بعد
      if (timer) clearTimeout(timer);
      timer = null;
      const upcoming = entry.pending.map((w) => (w.verifying ? w.deadline : Math.min(w.deadline, w.verifyAt)));
      if (!entry.synced && syncDeadline > now) upcoming.push(syncDeadline);
      if (upcoming.length > 0) timer = setTimeout(check, Math.max(0, Math.min(...upcoming) - now) + 1);
    };
    entry.checks.add(check);
    check();
  });
}

/**
 * قراءة حية مشتركة: نفس نتيجة القراءة من الخادم، بمستمع واحد لكل مفتاح.
 * map تُستدعى عند كل طلب فتُرجع نسخة جديدة لا يتشاركها مستدعيان.
 */
export function liveRead<D, T>(
  key: string,
  collection: string,
  listen: () => LiveListen<D>,
  map: (snap: LiveSnapshot<D>) => T,
  options: LiveOptions = {},
): Promise<T> {
  const read = () => {
    const user = currentUser;
    return readAs(key, collection, listen, map, options).catch((error: unknown) => {
      // أُغلق المستمع لأن المستخدم تغيّر أثناء القراءة: تُعاد باسم المستخدم الجديد
      if (currentUser !== user) return readAs(key, collection, listen, map, options);
      throw error;
    });
  };
  const whoami = liveConfig.currentUser;
  if (!whoami) return read();
  return whoami().then((uid) => { setLiveUser(uid); return read(); });
}

function readAs<D, T>(
  key: string,
  collection: string,
  listen: () => LiveListen<D>,
  map: (snap: LiveSnapshot<D>) => T,
  options: LiveOptions,
): Promise<T> {
  const full = `${currentUser ?? "anon"}:${key}`;
  let entry = entries.get(full);
  if (!entry) {
    entry = open(full, collection, listen() as LiveListen<unknown>, options);
    if (!entry.closed) entries.set(full, entry);
  }
  if (!entry.closed) touch(entry);
  const target = entry;
  return whenReady(target).then((snap) => map(snap as LiveSnapshot<D>));
}

/**
 * يسجّل كتابات تمّت (من الخادم أو بمعاملة في المتصفح) حتى تنتظر القراءات التالية وصولها.
 * writes: مسارات المستندات مثل "cost_items/123" (مع حفلتها إن عُرفت)، أو "cost_items/*"
 * لأي مستند في المجموعة، أو "all" إذا كانت مجهولة. since: تذكرة liveWriteTicket() قبل الطلب.
 */
export function markLiveWrites(writes: readonly (string | LiveWrite)[] | "all", since: number): void {
  const now = Date.now();
  for (const entry of entries.values()) {
    if (entry.closed) continue;
    if (writes === "all") {
      // مستند واحد: يُنتظر هو وحده، فيتحقّق منه الخادم إن لم يتغيّر
      entry.pending.push(pendingWrite(entry.docId !== null ? new Set([entry.docId]) : null, since, now, liveConfig.writeWaitMs));
      continue;
    }
    let ids: Set<string> | null = new Set();
    let matched = false;
    for (const write of writes) {
      const { path, concertId } = typeof write === "string" ? { path: write, concertId: undefined } : write;
      const cut = path.lastIndexOf("/");
      if (cut <= 0 || path.slice(0, cut) !== entry.collection) continue;
      const id = path.slice(cut + 1);
      if (entry.docId !== null && id !== "*" && id !== entry.docId) continue;
      if (id === "*") {
        matched = true;
        ids = entry.docId !== null ? new Set([entry.docId]) : null;
        break;
      }
      if (entry.concertIds) {
        // قائمة حفلات محددة: مستند حفلة أخرى، أو مستند خارج النتيجة بلا حفلة معروفة (حذف)، لا يخصها
        const relevant = concertId !== undefined ? entry.concertIds.has(concertId) : entry.snap?.ids.has(id) === true;
        if (!relevant) continue;
      }
      // نتيجة مقصوصة غير فارغة: مستند خارجها لا يغيّرها
      if (entry.limited && entry.snap && entry.snap.ids.size > 0 && !entry.snap.ids.has(id)) continue;
      matched = true;
      ids.add(id);
    }
    if (!matched) continue;
    // مستند جديد في استعلام مقيَّد قد لا يكون من نتيجته: انتظار أقصر
    const known = ids !== null && entry.snap !== null && [...ids].every((id) => entry.snap!.ids.has(id));
    const wait = entry.filtered && !known && !entry.concertIds ? liveConfig.filteredWriteWaitMs : liveConfig.writeWaitMs;
    entry.pending.push(pendingWrite(ids, since, now, wait));
  }
  for (const entry of [...entries.values()]) runChecks(entry);
}

function pendingWrite(ids: Set<string> | null, since: number, now: number, wait: number): PendingWrite {
  return { ids, since, deadline: now + wait, verifyAt: now + liveConfig.verifyAfterMs, verifying: false, confirmed: new Set() };
}

/** يقرأ ترويسة x-written من رد الخادم: null = مجهولة، [] = لم يُكتب شيء */
export function parseWrittenHeader(value: string | null): LiveWrite[] | null {
  if (value === null) return null;
  if (value.trim() === "") return [];
  const decode = (part: string) => { try { return decodeURIComponent(part); } catch { return part; } };
  return value.split(",").map((item) => item.trim()).filter(Boolean).map((item) => {
    const [path, ...extras] = item.split(";");
    const write: LiveWrite = { path: decode(path) };
    for (const extra of extras) {
      const eq = extra.indexOf("=");
      if (eq > 0 && extra.slice(0, eq) === "concertId") write.concertId = decode(extra.slice(eq + 1));
    }
    return write;
  });
}
