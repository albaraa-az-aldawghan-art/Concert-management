/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  deleteDoc,
  updateDoc,
  query,
  where,
  Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { ConcertExpense, ExpenseSettings, ExpenseType, ExpenseKind } from "@/types";
import { liveDoc, liveDocs } from "@/lib/live-firestore";

/* ═══════════════════════════════════════════════════════════════
   فواتير مصروفات الحفلة.

   مجاميع الفواتير تُكتب على مستند الحفلة في transportCost و laborCost
   و otherExpensesCost — بنفس أسلوب اشتقاق deposit من الدفعات — حتى
   تبقى القائمة المالية ولوحة التحكم تعملان بلا تعديل، ويبقى مصدر
   الرقم واحداً. لذلك لا يجوز أن يكتب أي كود آخر في هذه الحقول.
   ═══════════════════════════════════════════════════════════════ */

const DEFAULT_TYPES: ExpenseType[] = [
  { name: "إيجار سيارات", kind: "transport" },
  { name: "نقل وشحن",     kind: "transport" },
  { name: "إيجار عمالة",  kind: "labor" },
  { name: "أخرى",         kind: "other" },
];

/** إعدادات أنواع المصروفات — مستند مستقل عمداً: حفظ إعدادات التكاليف
 *  يستبدل مستندها كاملاً، فوضعها معه يعني محو أحدهما للآخر. */
export function getExpenseSettings(): Promise<ExpenseSettings> {
  // مستند حي (lib/live-store.ts): يُقرأ مرة واحدة ثم تصل تعديلاته وحدها
  return liveDoc("expense_settings:config", "expense_settings", () => doc(db, "expense_settings", "config"), (snap) => {
    if (!snap.exists()) {
      const seed: ExpenseSettings = { types: DEFAULT_TYPES };

      return seed;
    }
    const data = snap.data() as Partial<ExpenseSettings>;
    return { types: data.types?.length ? data.types : DEFAULT_TYPES };
  });
}

export async function updateExpenseSettings(data: ExpenseSettings): Promise<void> {
  await api.put("/api/settings/expenses", data);
}

/* نسخة حية (lib/live-store.ts) بنفس الاستعلام والتصفية والترتيب السابقة */
export function getAllExpenses(): Promise<ConcertExpense[]> {
  return liveDocs("allExpenses", "concert_expenses", () => collection(db, "concert_expenses"), (docs) => docs
    .map((d) => ({ id: d.id, ...d.data() } as ConcertExpense))
    .filter(e=>!e.voucherId||e.amount>0)
    .sort((a, b) => b.createdAt.seconds - a.createdAt.seconds));
}

export function getExpensesByConcert(concertId: string): Promise<ConcertExpense[]> {
  // نسخة حية لكل حفلة بنفس الاستعلام والتصفية والترتيب
  return liveDocs(`concert_expenses:${concertId}`, "concert_expenses",
    () => query(collection(db, "concert_expenses"), where("concertId", "==", concertId)),
    (docs) => docs
      .map((d) => ({ id: d.id, ...d.data() } as ConcertExpense))
      .filter(e=>!e.voucherId||e.amount>0)
      .sort((a, b) => b.createdAt.seconds - a.createdAt.seconds),
    { concertIds: [concertId] });
}

/** يعيد حساب الحقول الثلاثة من الفواتير — يُنادى بعد كل إضافة أو حذف.
 *  يقرأ من قاعدة البيانات لا من حالة الواجهة حتى لا ينحرف الرقم. */
export async function recalcConcertExpenses(concertId: string): Promise<void> {
  const expenses = await getExpensesByConcert(concertId);
  const sumOf = (kind: ExpenseKind) =>
    expenses.filter((e) => e.kind === kind).reduce((s, e) => s + (e.amount ?? 0), 0);

  const transport = sumOf("transport");
  const labor = sumOf("labor");
  const other = sumOf("other");

  await updateDoc(doc(db, "concerts", concertId), {
    transportCost: transport > 0 ? transport : null,
    laborCost: labor > 0 ? labor : null,
    otherExpensesCost: other > 0 ? other : null,
  });
}

export async function addConcertExpense(
  data: Omit<ConcertExpense, "id" | "createdAt">
): Promise<void> {
  // الخادم يتحقّق من حالة الحفلة ويعيد حساب تكاليفها بعد الحفظ
  await api.post("/api/expenses", data);
}

export async function deleteConcertExpense(entry: ConcertExpense): Promise<void> {
  await api.del(`/api/expenses/${entry.id}`);
}

/** المبلغ الصافي قبل الضريبة — الفواتير الشاملة تُطبَّع حتى تُقارن
 *  بإيراد الحفلة المحسوب قبل الضريبة على الأساس نفسه. */
export function expenseNetAmount(e: ConcertExpense, vatRate: number): number {
  if (typeof e.snapshotNetAmount === "number") return e.snapshotNetAmount;
  if (!e.vatIncluded) return e.amount;
  return Math.round((e.amount / (1 + vatRate / 100)) * 100) / 100;
}
