/* ربط النسخة الحية (lib/live-store.ts) بمستمعات Firestore في المتصفح. */

import {
  doc,
  getDocFromServer,
  onSnapshot,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { liveConfig, liveRead, type LiveOptions, type ServerDoc } from "@/lib/live-store";

/** صيغة ثابتة لبيانات مستند (المفاتيح مرتبة، والتواريخ بالثانية والنانوثانية) للمقارنة */
export function stableData(value: unknown): string {
  return JSON.stringify(normalize(value));
}

function normalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(normalize);
  const v = value as Record<string, unknown> & { toMillis?: unknown; toBase64?: unknown; path?: unknown };
  if (typeof v.toMillis === "function") return { $ts: [v.seconds, v.nanoseconds] };
  if (typeof v.toBase64 === "function") return { $bytes: (v.toBase64 as () => string)() };
  if (typeof v.path === "string" && "firestore" in v) return { $ref: v.path };
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(v).sort()) out[key] = normalize(v[key]);
  return out;
}

/* كتابة لم تغيّر شيئاً لا يصل لها حدث: يُقرأ المستند المكتوب وحده من الخادم ويُقارن بالنسخة.
   القراءة الواحدة تُشارك بين كل النسخ التي تنتظر المستند نفسه. */
const verifying = new Map<string, Promise<ServerDoc | null>>();
/* القراءة تنتظر معرفة المستخدم (كما كان getDocs ينتظر المصادقة) فلا تُفتح باسم مجهول ثم تُغلق */
liveConfig.currentUser = () => auth.authStateReady().then(() => auth.currentUser?.uid ?? null);

liveConfig.verify = (collectionPath, id) => {
  const key = `${collectionPath}/${id}`;
  let pending = verifying.get(key);
  if (!pending) {
    pending = getDocFromServer(doc(db, collectionPath, id)).then((snap) => {
      const data = snap.data();
      return data === undefined ? null : { json: stableData(data), data };
    });
    verifying.set(key, pending);
    const clear = () => { setTimeout(() => { if (verifying.get(key) === pending) verifying.delete(key); }, 1000); };
    pending.then(clear, clear);
  }
  return pending;
};

/**
 * قائمة حية: نفس نتيجة getDocs(query) وترتيبها، بمستمع واحد مشترك لكل key.
 * collectionPath: مسار المجموعة كما يكتبه الخادم (مثل "cost_items") لمطابقة تعديلات المستخدم.
 */
export function liveDocs<T>(
  key: string,
  collectionPath: string,
  makeQuery: () => Query<DocumentData>,
  map: (docs: readonly QueryDocumentSnapshot<DocumentData>[]) => T,
  options?: LiveOptions,
): Promise<T> {
  return liveRead<QueryDocumentSnapshot<DocumentData>, T>(
    key,
    collectionPath,
    () => (next, fail) =>
      onSnapshot(
        makeQuery(),
        { includeMetadataChanges: true },
        (snap) => {
          const byId = new Map(snap.docs.map((d) => [d.id, d]));
          next({
            docs: snap.docs,
            fromCache: snap.metadata.fromCache,
            changedIds: snap.docChanges().map((change) => change.doc.id),
            ids: new Set(byId.keys()),
            dataOf: (id) => {
              const found = byId.get(id);
              return found ? stableData(found.data()) : undefined;
            },
          });
        },
        fail,
      ),
    (snap) => map(snap.docs),
    options,
  );
}

/** مستند حي واحد (الإعدادات وما شابهها): نفس نتيجة getDoc بمستمع مشترك */
export function liveDoc<T>(
  key: string,
  collectionPath: string,
  makeRef: () => DocumentReference<DocumentData>,
  map: (snap: DocumentSnapshot<DocumentData>) => T,
): Promise<T> {
  const docId = makeRef().id;
  return liveRead<DocumentSnapshot<DocumentData>, T>(
    key,
    collectionPath,
    () => (next, fail) => {
      let last: string | undefined;
      return onSnapshot(
        makeRef(),
        { includeMetadataChanges: true },
        (snap) => {
          // أحداث البيانات الوصفية وحدها لا تُعد تعديلاً
          const body = snap.exists() ? stableData(snap.data()) : undefined;
          const changed = body !== last;
          last = body;
          next({
            docs: [snap],
            fromCache: snap.metadata.fromCache,
            changedIds: changed ? [snap.id] : [],
            ids: new Set(snap.exists() ? [snap.id] : []),
            dataOf: (id) => (id === snap.id ? body : undefined),
          });
        },
        fail,
      );
    },
    (snap) => map(snap.docs[0]),
    { docId },
  );
}
