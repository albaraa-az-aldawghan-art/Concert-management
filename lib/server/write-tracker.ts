/* ═══════════════════════════════════════════════════════════════
   متتبّع الكتابات: يعرف كل مستند كتبه طلب الخادم الحالي.

   كل كتابة في firebase-admin تمرّ من WriteBatch: الكتابة المباشرة على مستند
   (set/update/create/delete) تبني دفعة داخلياً، والمعاملة تكتب عبر دفعة،
   وBulkWriter يرث WriteBatch. فتسجيل هذه الدوال الأربع يغطي كل الكتابات دون
   تعديل أي مسار.

   يُرسَل الناتج للمتصفح في ترويسة x-written (lib/server/guard.ts → handle)،
   فتنتظر النسخة الحية (lib/live-store.ts) وصول هذه التعديلات بالذات قبل أن تُرجع
   البيانات للصفحة — من حفظ للتو يرى ما حفظه، دون إعادة قراءة الجداول كاملة.
   ═══════════════════════════════════════════════════════════════ */

import { WriteBatch } from "firebase-admin/firestore";
import { activityContext } from "@/lib/server/activity-context";

/** أكثر من هذا العدد من المستندات يُختصر إلى «أي مستند في المجموعة» */
export const MAX_WRITTEN_PATHS = 60;

const PATCHED = Symbol.for("concert-app.write-tracker");

type Patchable = Record<string | symbol, unknown>;

/* رقم الحفلة التي يتبعها المستند المكتوب (إن ظهر في البيانات): قوائم الحفلات الأخرى
   في المتصفح لا تنتظر تعديلاً لا يخصها */
function concertIdOf(data: unknown): string | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const value = (data as Record<string, unknown>).concertId;
  return typeof value === "string" && value ? value : undefined;
}

/** مستند إصدارات كاش الخادم (lib/server/shared-reads.ts) — ليس بيانات تعرضها صفحة */
const VERSIONS_PATH = "meta/collection_versions";

function record(ref: unknown, data: unknown): void {
  const store = activityContext.getStore();
  if (!store) return;
  const path = (ref as { path?: unknown } | null)?.path;
  if (typeof path !== "string" || !path.includes("/") || path === VERSIONS_PATH) return;
  (store.written ??= new Set()).add(path);
  const concertId = concertIdOf(data);
  if (concertId) (store.scopes ??= new Map()).set(path, concertId);
}

export function installWriteTracker(): void {
  const proto = WriteBatch.prototype as unknown as Patchable;
  if (proto[PATCHED]) return;
  proto[PATCHED] = true;
  for (const method of ["create", "set", "update", "delete"] as const) {
    const original = proto[method] as (this: unknown, ref: unknown, ...rest: unknown[]) => unknown;
    if (typeof original !== "function") continue;
    proto[method] = function (this: unknown, ref: unknown, ...rest: unknown[]) {
      try { record(ref, rest[0]); } catch { /* التتبع لا يُفشل كتابة أبداً */ }
      return original.call(this, ref, ...rest);
    };
  }
}

/**
 * قيمة ترويسة x-written: مسارات مُرمَّزة مفصولة بفواصل (سجل النشاطات مستثنى)،
 * ويُلحق بالمسار ";concertId=…" إن عُرفت حفلته.
 */
export function writtenHeader(paths: Iterable<string> | undefined, scopes?: ReadonlyMap<string, string>): string {
  const list = [...(paths ?? [])].filter((path) => !path.startsWith("activity_logs/"));
  if (list.length <= MAX_WRITTEN_PATHS) {
    return list.map((path) => {
      const concertId = scopes?.get(path);
      return encodeURIComponent(path) + (concertId ? `;concertId=${encodeURIComponent(concertId)}` : "");
    }).join(",");
  }
  const collections = [...new Set(list.map((path) => path.slice(0, path.lastIndexOf("/"))))];
  return collections.map((collection) => `${encodeURIComponent(collection)}/*`).join(",");
}

installWriteTracker();
