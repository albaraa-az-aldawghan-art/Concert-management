/* ═══════════════════════════════════════════════════════════════
   مجموعات ثابتة من الحفلات لاستعلامات in — بديل مستمع لكل حفلة.

   مستمع لكل حفلة يكلّف عند فتحه قراءات للقواعد (ملف المستخدم والدور) وقراءة على الأقل
   حتى لو كانت النتيجة فارغة؛ ومع ~150 حفلة قادمة × جدولين صارت مئات المستمعات.
   هنا تُوزَّع الحفلات على CONCERT_GROUPS مجموعة بحسب معرّفها وحده (لا ترتيبها)،
   فدخول حفلة أو خروجها يغيّر مجموعتها وحدها ولا يعيد قراءة البقية.

   الملف لا يستورد Firebase حتى يُختبر في Node. */

/** عدد المجموعات — ثابت حتى لا تتبدّل مجموعة أي حفلة */
export const CONCERT_GROUPS = 10;
/** أقصى قيم يقبلها Firestore في شرط in */
export const IN_LIMIT = 30;

/** مجموعة الحفلة: بصمة FNV-1a لمعرّفها — نفس المعرّف يعطي نفس المجموعة دائماً */
export function concertGroupOf(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % CONCERT_GROUPS;
}

/** الحفلات مقسومة على المجموعات، كل مجموعة مرتبة؛ ومجموعة تتجاوز 30 تُقسم حزماً */
export function concertGroups(ids: readonly string[]): string[][] {
  const buckets: string[][] = Array.from({ length: CONCERT_GROUPS }, () => []);
  for (const id of new Set(ids)) buckets[concertGroupOf(id)].push(id);
  const out: string[][] = [];
  for (const bucket of buckets) {
    bucket.sort();
    for (let i = 0; i < bucket.length; i += IN_LIMIT) out.push(bucket.slice(i, i + IN_LIMIT));
  }
  return out;
}

/* نفس ترتيب استعلام in القديم: حزم من 30 حفلة بترتيب الطلب، وداخل الحزمة بمعرّف المستند */
export function inQueryOrder<T extends { id: string }>(ids: readonly string[], perConcert: readonly (readonly T[])[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += IN_LIMIT) {
    const chunk = new Map<string, T>();
    for (const list of perConcert.slice(i, i + IN_LIMIT)) for (const row of list) chunk.set(row.id, row);
    out.push(...[...chunk.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  }
  return out;
}

/** صفوف المجموعات مرتبة كما كانت تُرجع لـ ids، وما يخص حفلة خارج ids لا يُرجع */
export function orderByConcerts<T extends { id: string; concertId?: string | null }>(ids: readonly string[], rows: readonly T[]): T[] {
  const byConcert = new Map<string, T[]>();
  for (const row of rows) {
    if (row.concertId == null) continue;
    const list = byConcert.get(row.concertId);
    if (list) list.push(row);
    else byConcert.set(row.concertId, [row]);
  }
  return inQueryOrder(ids, ids.map((id) => byConcert.get(id) ?? []));
}
