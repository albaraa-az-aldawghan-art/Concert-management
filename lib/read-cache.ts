/* كاش قراءات قصير العمر داخل التبويب الواحد.
   الغرض: التنقل بين صفحات تقرأ القوائم نفسها (الأصناف، الصرف، الحفلات…) لا يعيد
   قراءتها من Firestore في كل مرة — القراءات تُحتسب على الحصة المجانية بعدد المستندات.

   الأمان:
   - تغيّر المستخدم (دخول/خروج) يمسح الكاش كله، فلا يرى مستخدم بيانات من سبقه في التبويب نفسه.
   - أي كتابة (من الخادم عبر api أو من المتصفح) تمسح الكاش كله فوراً،
     فمن يعدّل يرى تعديله في الحال؛ والتأخر الأقصى لتعديلات الآخرين هو مدة الكاش. */

export const READ_TTL_MS = 90_000;

interface Entry { at: number; value: Promise<unknown> }
const store = new Map<string, Entry>();
let currentUser: string | null = null;

/** يُستدعى عند كل تغيّر في حالة تسجيل الدخول */
export function setReadCacheUser(uid: string | null): void {
  if (uid !== currentUser) { currentUser = uid; store.clear(); }
}

export function cachedRead<T>(key: string, loader: () => Promise<T>, ttlMs = READ_TTL_MS): Promise<T> {
  const full = `${currentUser ?? "anon"}:${key}`;
  const hit = store.get(full);
  const share = (value: Promise<unknown>) => (value as Promise<T>).then((v) => (Array.isArray(v) ? ([...v] as unknown as T) : v));
  if (hit && Date.now() - hit.at < ttlMs) return share(hit.value);
  const value = loader();
  const entry: Entry = { at: Date.now(), value };
  store.set(full, entry);
  value.catch(() => { if (store.get(full) === entry) store.delete(full); });
  return share(value);
}

export function invalidateReads(): void {
  store.clear();
}
