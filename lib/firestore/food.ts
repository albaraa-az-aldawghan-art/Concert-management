/* طبقة الوصول للبيانات: القراءات تتم من المتصفح، والكتابات تُنادي الخادم. */

import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/api";
import { FoodCategory, ConcertFood } from "@/types";
import { liveDocs } from "@/lib/live-firestore";
import { concertGroups, orderByConcerts } from "@/lib/concert-groups";

/* أقسام الأكل القديمة — حلّت محلّها منتجات البيع. تبقى القراءة لأن
   حفلات سابقة تشير إليها، وأُزيلت كل كتابة عليها. */
export function getFoodCategories(): Promise<FoodCategory[]> {
  // نسخة حية (lib/live-store.ts) بنفس الاستعلام والترتيب السابقين
  return liveDocs("foodCategories", "food_categories",
    () => query(collection(db, "food_categories"), orderBy("createdAt", "asc")),
    (docs) => sortFoodCategories(docs.map((d) => ({ id: d.id, ...d.data() } as FoodCategory))));
}

function sortFoodCategories(cats: FoodCategory[]): FoodCategory[] {
  // Sort by order field if present, fall back to createdAt index
  return cats.sort((a, b) => {
    const aOrder = a.order ?? Infinity;
    const bOrder = b.order ?? Infinity;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return a.createdAt.seconds - b.createdAt.seconds;
  });
}




// Save the new order for all categories in one batch write
export async function updateFoodCategoriesOrder(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db);
  orderedIds.forEach((id, index) => {
    batch.update(doc(db, "food_categories", id), { order: index });
  });
  await batch.commit();
}


/* نسخة حية لأصناف حفلة واحدة (lib/live-store.ts) — لصفحة الحفلة نفسها */
function liveConcertFood(concertId: string): Promise<ConcertFood[]> {
  return liveDocs(`concert_food:${concertId}`, "concert_food",
    () => query(collection(db, "concert_food"), where("concertId", "==", concertId)),
    (docs) => docs.map((d) => ({ id: d.id, ...d.data() } as ConcertFood)),
    { concertIds: [concertId] });
}

/* نسخة حية لمجموعة ثابتة من الحفلات (lib/concert-groups.ts): مستمع واحد بشرط in بدل مستمع لكل حفلة */
function liveConcertFoodGroup(group: string[]): Promise<ConcertFood[]> {
  return liveDocs(`concert_food:in:${group.join(",")}`, "concert_food",
    () => query(collection(db, "concert_food"), where("concertId", "in", group)),
    (docs) => docs.map((d) => ({ id: d.id, ...d.data() } as ConcertFood)),
    { concertIds: group });
}

export async function getConcertFood(concertId: string): Promise<ConcertFood[]> {
  return (await liveConcertFood(concertId)).sort((a, b) => a.createdAt.seconds - b.createdAt.seconds);
}

/** كل أصناف الأكل لكل الحفلات — لحساب المرتبط بالحفلات القادمة.
 *  قراءة واحدة تُجمَّع في الذاكرة بدل استعلام لكل حفلة. */
export async function getAllConcertFood(): Promise<ConcertFood[]> {
  const snap = await getDocs(collection(db, "concert_food"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as ConcertFood));
}

/** أصناف أكل مجموعة حفلات بعينها، بالترتيب نفسه السابق.
 *  listenIds: الحفلات التي تُبنى منها المجموعات (تشمل ids) — صفحة الحفلة تمرّر كل القادمة
 *  مع حفلتها حتى تتشارك المجموعات نفسها مع بقية الصفحات، ثم لا يُرجع إلا ما يخص ids. */
export async function getConcertFoodForConcerts(ids: string[], listenIds: readonly string[] = ids): Promise<ConcertFood[]> {
  if (ids.length === 0) return [];
  const lists = await Promise.all(concertGroups([...listenIds, ...ids]).map(liveConcertFoodGroup));
  return orderByConcerts(ids, lists.flat());
}

/**
 * الحفلات التي لها صنف أكل واحد على الأقل. مستمع بحد مستند واحد لكل حفلة:
 * قراءة واحدة بدل كل أصنافها، والنتيجة نفسها (يوجد / لا يوجد).
 */
export async function getConcertsWithFood(ids: string[]): Promise<Set<string>> {
  const flags = await Promise.all(ids.map((concertId) => liveDocs(`concert_food:any:${concertId}`, "concert_food",
    () => query(collection(db, "concert_food"), where("concertId", "==", concertId), limit(1)),
    (docs) => docs.length > 0,
    { concertIds: [concertId], limited: true })));
  return new Set(ids.filter((_, index) => flags[index]));
}

export async function addConcertFood(
  data: Omit<ConcertFood, "id" | "createdAt">
): Promise<ConcertFood> {
  const { id } = await api.post<{ id: string }>(`/api/concerts/${data.concertId}/food`, data);
  const snap = await getDoc(doc(db, "concert_food", id));
  return { id, ...snap.data() } as ConcertFood;
}

export async function updateConcertFood(id: string, data: Partial<ConcertFood>) {
  await api.patch(`/api/concerts/_/food/${id}`, data);
}

export async function deleteConcertFood(id: string) {
  await api.del(`/api/concerts/_/food/${id}`);
}
