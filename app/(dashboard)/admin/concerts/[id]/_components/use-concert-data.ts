
import { useEffect, useState } from "react";
import { getUpcomingConcerts, getConcertById, getConcertItems, getConcertPayments, getConcertLogs } from "@/lib/firestore/concerts";
import { getMissingItemsByConcert } from "@/lib/firestore/missing-items";
import { getConcertFood, getConcertFoodForConcerts } from "@/lib/firestore/food";
import { getWarehouseItems } from "@/lib/firestore/warehouse";
import { getUserById, getUsersByRole } from "@/lib/firestore/users";
import { Concert, ConcertItem, MissingItem, AppUser, SalesSection, ConcertPackage, ConcertFood, ConcertPayment, WarehouseItem, ConcertLog, KitchenOrder, CostOutgoing, ConcertExpense, ExpenseType, CostItem } from "@/types";
import { getKitchenOrderByConcert, getWarehouseOrderByConcert } from "@/lib/firestore/kitchen";
import { getCostOutgoingByConcert, getCostOutgoingForConcerts, getCostItems, getCostSettings } from "@/lib/firestore/costs";
import { getSectionsOfChannel, getPackages } from "@/lib/firestore/sales";
import { getExpensesByConcert, getExpenseSettings } from "@/lib/firestore/expenses";
import { normalizeStatus } from "@/lib/concert-status";


/** كل ما تعرضه صفحة الحفلة، يُقرأ مرة عند فتحها ويُعاد بعد كل تعديل */
export function useConcertData(id: string) {
  const [concert, setConcert] = useState<Concert | null>(null);
  const [items, setItems] = useState<ConcertItem[]>([]);
  const [missing, setMissing] = useState<MissingItem[]>([]);
  const [costOutgoing, setCostOutgoing] = useState<CostOutgoing[]>([]);
  const [supervisors, setSupervisors] = useState<AppUser[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [allSupervisors, setAllSupervisors] = useState<AppUser[]>([]);
  const [allEmployees, setAllEmployees] = useState<AppUser[]>([]);
  const [warehouseItems, setWarehouseItems] = useState<WarehouseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [costItems, setCostItems] = useState<CostItem[]>([]);
  const [costUnits, setCostUnits] = useState<string[]>([]);
  const [costDepartments, setCostDepartments] = useState<string[]>([]);
  const [allConcerts, setAllConcerts] = useState<Concert[]>([]);
  const [allFood, setAllFood] = useState<ConcertFood[]>([]);
  const [allOutgoing, setAllOutgoing] = useState<CostOutgoing[]>([]);
  const [expenses, setExpenses] = useState<ConcertExpense[]>([]);
  const [expenseTypes, setExpenseTypes] = useState<ExpenseType[]>([]);
  const [logs, setLogs] = useState<ConcertLog[]>([]);
  const [payments, setPayments] = useState<ConcertPayment[]>([]);
  const [sections, setSections] = useState<SalesSection[]>([]);
  const [packages, setPackages] = useState<ConcertPackage[]>([]);
  const [concertFood, setConcertFood] = useState<ConcertFood[]>([]);
  const [kitchenOrder, setKitchenOrder] = useState<KitchenOrder | null>(null);
  const [warehouseOrder, setWarehouseOrder] = useState<KitchenOrder | null>(null);

  useEffect(() => {
    if (id) loadData();
  }, [id]);

  /** إعادة التحميل. `silent` تُبقي الصفحة معروضة أثناء الجلب.
   *
   *  رفعُ loading يستبدل الصفحة كلها بدوّارة، فيفقد المتصفح موضع
   *  التمرير ويعود بك إلى أعلاها. مقبولٌ عند فتح الصفحة، غير مقبول بعد
   *  تعديل كمية صنف في أسفلها. */
  async function loadData(opts?: { silent?: boolean }) {
    if (!opts?.silent) setLoading(true);
    // Each secondary read falls back to empty on failure (e.g. Firestore rules
    // lag behind a new collection) — one denied read must never brick the page.
    const [concertData, itemsData, missingData, foodCats, foodItems, paymentsData, warehouseData, allSups, allEmps, logsData, kitchenData, warehouseOrderData, costOutgoingData, expensesData, expenseSettings, costItemsData, allConcertsData, packagesData, costSettingsData] = await Promise.all([
      getConcertById(id),
      getConcertItems(id).catch(() => []),
      getMissingItemsByConcert(id).catch(() => []),
      getSectionsOfChannel("concerts").catch(() => [] as SalesSection[]),
      getConcertFood(id).catch(() => []),
      getConcertPayments(id).catch(() => []),
      getWarehouseItems().catch(() => []),
      getUsersByRole("supervisor").catch(() => []),
      getUsersByRole("employee").catch(() => []),
      getConcertLogs(id).catch(() => []),
      getKitchenOrderByConcert(id).catch(() => null),
      getWarehouseOrderByConcert(id).catch(() => null),
      getCostOutgoingByConcert(id).catch(() => []),
      getExpensesByConcert(id).catch(() => []),
      getExpenseSettings().catch(() => ({ types: [] })),
      getCostItems().catch(() => [] as CostItem[]),
      getUpcomingConcerts().catch(() => [] as Concert[]),
      getPackages().catch(() => [] as ConcertPackage[]),
      getCostSettings().catch(() => ({ units: [], departments: [] })),
    ]);
    // المرتبط يُحسب من الحفلات القادمة وحدها — لا يُقرأ الأرشيف
    const upAll = allConcertsData
      .filter((c) => normalizeStatus(c.status) !== "cancelled" && normalizeStatus(c.status) !== "completed")
      .map((c) => c.id);
    const upIds = upAll.filter((cid) => cid !== id);
    // المجموعات تُبنى من كل القادمة (مع هذه الحفلة) فتتشاركها صفحات الحفلات كلها؛ والنتيجة للأخرى وحدها
    const [allFoodData, allOutgoingData] = await Promise.all([
      getConcertFoodForConcerts(upIds, upAll).catch(() => [] as ConcertFood[]),
      getCostOutgoingForConcerts(upIds, upAll).catch(() => [] as CostOutgoing[]),
    ]);
    setConcert(concertData);
    setItems(itemsData);
    setMissing(missingData);
    setSections(foodCats);
    setConcertFood(foodItems);
    setPayments(paymentsData);
    setWarehouseItems(warehouseData);
    setAllSupervisors(allSups);
    setAllEmployees(allEmps);
    setLogs(logsData);
    setKitchenOrder(kitchenData);
    setWarehouseOrder(warehouseOrderData);
    setCostOutgoing(costOutgoingData);
    setExpenses(expensesData);
    setExpenseTypes(expenseSettings.types);
    setCostItems(costItemsData);
    setAllConcerts(allConcertsData);
    setPackages(packagesData);
    setAllFood(allFoodData);
    setAllOutgoing(allOutgoingData);
    setCostUnits(costSettingsData.units);
    setCostDepartments(costSettingsData.departments.map((d) => d.name));

    if (concertData) {
      const supData = await Promise.all((concertData.supervisorIds ?? []).map((uid) => getUserById(uid).catch(() => null)));
      const empData = await Promise.all((concertData.employeeIds ?? []).map((uid) => getUserById(uid).catch(() => null)));
      setSupervisors(supData.filter(Boolean) as AppUser[]);
      setEmployees(empData.filter(Boolean) as AppUser[]);
    }
    setLoading(false);
  }

  return {
    concert, setConcert, items, missing, costOutgoing, setCostOutgoing, supervisors, employees,
    allSupervisors, allEmployees, warehouseItems, loading, costItems, setCostItems, costUnits,
    costDepartments, allConcerts, allFood, allOutgoing, expenses, expenseTypes, logs, payments,
    sections, packages, concertFood, kitchenOrder, setKitchenOrder, warehouseOrder, setWarehouseOrder,
    reload: () => loadData({ silent: true }),
  };
}
