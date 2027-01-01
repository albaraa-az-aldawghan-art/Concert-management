import { riyadhDateString } from "@/lib/event-date";
import { normalizeClientContact } from "@/lib/customer-choices";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigationGuard } from "@/contexts/NavigationGuardContext";
import { draftSnapshot } from "@/lib/draft-snapshot";
import { createConcert, addConcertItem, addConcertPaymentRecord, getUpcomingConcerts } from "@/lib/firestore/concerts";
import { getWarehouseItems } from "@/lib/firestore/warehouse";
import { getUsersByRole } from "@/lib/firestore/users";
import { getVatRate } from "@/lib/firestore/settings";
import { addConcertFood, getConcertFoodForConcerts } from "@/lib/firestore/food";
import { getSectionsOfChannel, getPackages } from "@/lib/firestore/sales";
import { getConcertDraft, saveConcertDraft, deleteConcertDraft } from "@/lib/firestore/concert-drafts";
import { useToast } from "@/components/ui/toast";
import { InvoiceState } from "@/components/ui/payment-invoice-fields";
import { foodPickKey } from "@/components/ui/sales-food-picker";
import { WarehouseItem, AppUser, CostItem, Concert, ConcertFood, CostOutgoing, SalesSection, ConcertPackage, ExpenseType } from "@/types";
import { normalizeStatus } from "@/lib/concert-status";
import { committedByBarcode, dispensedMap, itemBalance, averageCost } from "@/lib/recipes";
import { getCostItems, getCostOutgoingForConcerts, getCostSettings } from "@/lib/firestore/costs";
import { getExpenseSettings } from "@/lib/firestore/expenses";
import { Timestamp } from "firebase/firestore";
import { PaymentEntry, InitialExpense, Location, CheckState, EMPTY_PAYMENT_FORM } from "./form-helpers";

/** نموذج إنشاء الحفلة كله في مكان واحد: الحقول، تحميل البيانات، استرجاع المسودة وحفظها،
 *  تنبيه الخروج بلا حفظ، احتياج الخامات، والإرسال. الأقسام تعرض حقولها منه فقط —
 *  الإرسال والمسودة وتنبيه الخروج تقرأ النموذج كاملاً فلا يُوزَّع على الأقسام. */
export function useNewConcertForm() {
  const { appUser, feat } = useAuth();
  const router = useRouter();
  const { register, request, leave } = useNavigationGuard();
  const searchParams = useSearchParams();
  const { showToast } = useToast();
  // Creating a concert requires the explicit "create" capability
  const blocked = appUser?.role === "custom" && !feat("concerts", "create");

  const [warehouseItems, setWarehouseItems] = useState<WarehouseItem[]>([]);
  const [supervisors, setSupervisors] = useState<AppUser[]>([]);
  const [employees, setEmployees] = useState<AppUser[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const saveLock = useRef(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [location, setLocation] = useState<Location | null>(null);
  const [vatRate, setVatRate] = useState<number>(15);

  const [form, setForm] = useState({
    customerId: "",
    date: "",
    price: "",
    clientName: "",
    clientPhone: "",
    clientPhone2: "",
    purchaseOrderNumber: "",
    notes: "",
    venueName: "",
    peopleCount: "",
    supervisorIds: [] as string[],
    employeeIds: [] as string[],
  });
  const [hallCostType, setHallCostType] = useState<"percentage" | "fixed" | null>(null);
  const [hallCostValue, setHallCostValue] = useState("");
  const [hallCostDate, setHallCostDate] = useState("");
  const [hallCostRecipient, setHallCostRecipient] = useState("");
  const [initialExpenses, setInitialExpenses] = useState<InitialExpense[]>([]);
  const [expenseTypes, setExpenseTypes] = useState<ExpenseType[]>([]);

  /* ── Items checklist ── */
  const [activeItemType, setActiveItemType] = useState<"" | "internal" | "external">("");
  const [itemCheck, setItemCheck] = useState<Record<string, CheckState>>({});
  const [itemSearch, setItemSearch] = useState("");

  /* ── Food checklist ── */
  const [sections, setSections] = useState<SalesSection[]>([]);
  const [packages, setPackages] = useState<ConcertPackage[]>([]);
  const [foodCheck, setFoodCheck] = useState<Record<string, CheckState>>({});
  /* بيانات كل سطر مختار: القسم والصنف — تُحفظ مع الاختيار فلا تُبحث ثانيةً */
  const [foodMeta, setFoodMeta] = useState<Record<string, { sectionId: string; sectionName: string; item: CostItem }>>({});
  const [costItems, setCostItems] = useState<CostItem[]>([]);
  const [costUnits, setCostUnits] = useState<string[]>([]);
  /* لحساب المرتبط بحفلات قادمة — قراءة فقط، لا حجز في قاعدة البيانات */
  const [otherConcerts, setOtherConcerts] = useState<Concert[]>([]);
  const [allFood, setAllFood] = useState<ConcertFood[]>([]);
  const [allOutgoing, setAllOutgoing] = useState<CostOutgoing[]>([]);

  const [paymentEntries, setPaymentEntries] = useState<PaymentEntry[]>([]);
  const [paymentForm, setPaymentForm] = useState(EMPTY_PAYMENT_FORM);
  /* فاتورة الحفلة — واحدة للحفلة كلها لا لكل دفعة */
  const [invoice, setInvoice] = useState<InvoiceState>({ hasInvoice: null, invoiceNumber: "" });
  const foodMetaLite = Object.fromEntries(Object.entries(foodMeta).map(([key, value]) => [key, {
    sectionId: value.sectionId, sectionName: value.sectionName, barcode: value.item.id,
  }]));
  const draftPayload = {
    form, hallCostType, hallCostValue, hallCostDate, hallCostRecipient,
    location, itemCheck, foodCheck, foodMetaLite, paymentEntries, paymentForm, invoice, activeItemType, initialExpenses,
  };
  const snapshot = draftSnapshot(draftPayload);
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const dirty = !initialLoading && snapshot !== savedSnapshot;

  useLayoutEffect(() => register({
    dirty, busy: saving || savingDraft, hasDraft: !!draftId,
    save: handleSaveDraft,
    discard: async () => {
      if (draftId) await deleteConcertDraft(draftId);
      setDraftId(null);
    },
  }));

  useEffect(() => {
    async function load() {
      const [items, sups, emps, foodCats, vat, costs, cons, pkgs, settings, expenseSettings] = await Promise.all([
        getWarehouseItems(),
        getUsersByRole("supervisor"),
        getUsersByRole("employee"),
        getSectionsOfChannel("concerts").catch(() => [] as SalesSection[]),
        getVatRate(),
        getCostItems().catch(() => [] as CostItem[]),
        getUpcomingConcerts().catch(() => [] as Concert[]),
        getPackages().catch(() => [] as ConcertPackage[]),
        getCostSettings().catch(() => ({ units: [], departments: [] })),
        getExpenseSettings().catch(() => ({ types: [{ name: "أخرى", kind: "other" as const }] })),
      ]);
      // أصناف الأكل والمنصرف تُقرأ للحفلات القادمة وحدها لا للأرشيف كله
      const upIds = cons
        .filter((c) => normalizeStatus(c.status) !== "cancelled" && normalizeStatus(c.status) !== "completed")
        .map((c) => c.id);
      const [cFood, out] = await Promise.all([
        getConcertFoodForConcerts(upIds).catch(() => [] as ConcertFood[]),
        getCostOutgoingForConcerts(upIds).catch(() => [] as CostOutgoing[]),
      ]);
      setWarehouseItems(items);
      setSupervisors(sups);
      setEmployees(emps);
      setSections(foodCats);
      setVatRate(vat);
      setCostItems(costs);
      setOtherConcerts(cons);
      setAllFood(cFood);
      setAllOutgoing(out);
      setPackages(pkgs);
      setCostUnits(settings.units);
      setExpenseTypes(expenseSettings.types);

      // استئناف مسودة محفوظة — تُبنى المدخلات من أحدث بيانات التكاليف
      // المحمَّلة للتو، لا من لقطة مجمَّدة قد تشير لأصناف تغيّرت أسماؤها
      const draftParam = searchParams.get("draft");
      if (draftParam) {
        const draft = await getConcertDraft(draftParam).catch(() => null);
        if (draft) {
          const restoredForm = { ...draft.form, customerId: draft.form.customerId ?? "", purchaseOrderNumber: draft.form.purchaseOrderNumber ?? "" };
          setForm(restoredForm);
          setHallCostType(draft.hallCostType);
          setHallCostValue(draft.hallCostValue);
          setHallCostDate(draft.hallCostDate);
          setHallCostRecipient(draft.hallCostRecipient);
          setLocation(draft.location);
          setItemCheck(draft.itemCheck);
          setFoodCheck(draft.foodCheck);
          const meta: Record<string, { sectionId: string; sectionName: string; item: CostItem }> = {};
          for (const [k, m] of Object.entries(draft.foodMetaLite)) {
            const item = costs.find((c) => c.id === m.barcode);
            if (item) meta[k] = { sectionId: m.sectionId, sectionName: m.sectionName, item };
          }
          setFoodMeta(meta);
          setPaymentEntries(draft.paymentEntries);
          const restoredPayment = draft.paymentForm ?? EMPTY_PAYMENT_FORM;
          const restoredInvoice = draft.invoice ?? { hasInvoice: null, invoiceNumber: "" };
          const restoredType = draft.activeItemType ?? "";
          setPaymentForm(restoredPayment);
          setInvoice(restoredInvoice);
          setActiveItemType(restoredType);
          setInitialExpenses(draft.initialExpenses ?? []);
          setSavedSnapshot(draftSnapshot({
            form: restoredForm, hallCostType: draft.hallCostType, hallCostValue: draft.hallCostValue,
            hallCostDate: draft.hallCostDate, hallCostRecipient: draft.hallCostRecipient,
            location: draft.location, itemCheck: draft.itemCheck, foodCheck: draft.foodCheck,
            foodMetaLite: Object.fromEntries(Object.entries(meta).map(([key, value]) => [key, {
              sectionId: value.sectionId, sectionName: value.sectionName, barcode: value.item.id,
            }])), paymentEntries: draft.paymentEntries, paymentForm: restoredPayment,
            invoice: restoredInvoice, activeItemType: restoredType, initialExpenses: draft.initialExpenses ?? [],
          }));
          setDraftId(draft.id);
        } else {
          setLoadError(true);
          showToast("تعذّر العثور على المسودة — رُبما حُذفت", "error");
        }
      }
    }
    load().catch(() => {
      setLoadError(true);
      showToast("تعذّر تحميل بيانات الحفلة. أعد فتح الصفحة.", "error");
    }).finally(() => setInitialLoading(false));
  }, []);

  /* ── Item helpers ── */
  function toggleItem(itemId: string) {
    setItemCheck((prev) => ({
      ...prev,
      [itemId]: { checked: !prev[itemId]?.checked, quantity: prev[itemId]?.quantity ?? "1" },
    }));
  }
  function setItemQty(itemId: string, qty: string) {
    setItemCheck((prev) => ({
      ...prev,
      [itemId]: { checked: prev[itemId]?.checked ?? true, quantity: qty },
    }));
  }
  function buildSelectedItems() {
    return Object.entries(itemCheck)
      .filter(([, s]) => s.checked)
      .map(([itemId, s]) => {
        const item = warehouseItems.find((i) => i.id === itemId)!;
        const count = parseInt(s.quantity) || 1;
        const unitCost = item.pricePerUnit ?? null;
        const totalCost = unitCost != null ? unitCost * count : null;
        return { itemId, itemName: item.name, type: item.type, count, unitCost, totalCost };
      })
      .filter((i) => i.count > 0);
  }

  /* ── أصناف الأكل: أقسام قناة الحفلات وأصنافها من التكاليف ── */
  function toggleFoodItem(sectionId: string, sectionName: string, item: CostItem) {
    const k = foodPickKey(sectionId, item.id);
    setFoodCheck((prev) => ({
      ...prev,
      /* الاختيار يعني «واحد على الأقل»: تركُها فارغة كان يُظهر صفراً
         فيُحفظ الصنف بكمية لا تعني شيئاً */
      [k]: { checked: !prev[k]?.checked, quantity: prev[k]?.quantity || "1" },
    }));
    setFoodMeta((prev) => ({ ...prev, [k]: { sectionId, sectionName, item } }));
  }
  function setFoodQty(sectionId: string, barcode: string, qty: string) {
    const k = foodPickKey(sectionId, barcode);
    setFoodCheck((prev) => ({ ...prev, [k]: { checked: prev[k]?.checked ?? true, quantity: qty } }));
  }

  /** البكج يضيف أصنافه بكمياتها ومواده دفعة واحدة، ثم تُعدَّل كأي سطر */
  function applyPackage(p: ConcertPackage) {
    const nextCheck = { ...foodCheck };
    const nextMeta = { ...foodMeta };
    let added = 0;
    for (const line of p.items) {
      const item = costItems.find((c) => c.id === line.barcode);
      if (!item) continue;
      const sectionId = line.sectionId ?? sections[0]?.id;
      if (!sectionId) continue;
      const sectionName = line.sectionName ?? sections.find((s) => s.id === sectionId)?.name ?? "";
      const k = foodPickKey(sectionId, line.barcode);
      nextCheck[k] = { checked: true, quantity: String(line.quantity) };
      nextMeta[k] = { sectionId, sectionName, item };
      added++;
    }
    setFoodCheck(nextCheck);
    setFoodMeta(nextMeta);

    // مواد البكج تُعلَّم في قائمة المواد فتُحجز عند الحفظ كأي مادة
    if (p.materials.length > 0) {
      setItemCheck((prev) => {
        const next = { ...prev };
        for (const m of p.materials) {
          if (!warehouseItems.some((w) => w.id === m.itemId)) continue;
          next[m.itemId] = { checked: true, quantity: String(m.count) };
        }
        return next;
      });
    }
    showToast(`أُضيف بكج «${p.name}»: ${added} صنف${p.materials.length ? ` و${p.materials.length} مادة` : ""}`);
  }

  function buildSelectedFood() {
    return Object.entries(foodCheck)
      .filter(([, s]) => s.checked)
      .map(([k, s]) => {
        const meta = foodMeta[k];
        if (!meta) return null;
        return {
          categoryId: meta.sectionId,
          categoryName: meta.sectionName,
          selectedOption: meta.item.name,
          costItemBarcode: meta.item.id,
          quantity: s.quantity,
          notes: "",
        };
      })
      .filter(Boolean) as {
        categoryId: string; categoryName: string; selectedOption: string;
        costItemBarcode: string; quantity: string; notes: string;
      }[];
  }

  /* ── Payment helpers ── */
  function addPaymentEntry() {
    if (!paymentForm.amount || !paymentForm.date) return;
    const entry: PaymentEntry = {
      method: paymentForm.method,
      amount: parseFloat(paymentForm.amount),
      date: paymentForm.date,
      cardType: paymentForm.method === "card" ? paymentForm.cardType : null,
      receiverName: paymentForm.method === "cash" ? paymentForm.receiverName.trim() || null : null,
      bankName: paymentForm.method === "bank_transfer" ? paymentForm.bankName.trim() || null : null,
      senderName: paymentForm.method === "bank_transfer" ? paymentForm.senderName.trim() || null : null,
    };
    setPaymentEntries((prev) => [...prev, entry]);
    setPaymentForm({ method: "card", amount: "", date: "", cardType: "visa", receiverName: "", bankName: "", senderName: "" });
  }

  function toggleSupervisor(uid: string) {
    setForm((prev) => ({
      ...prev,
      supervisorIds: prev.supervisorIds.includes(uid)
        ? prev.supervisorIds.filter((id) => id !== uid)
        : [...prev.supervisorIds, uid],
    }));
  }
  function toggleEmployee(uid: string) {
    setForm((prev) => ({
      ...prev,
      employeeIds: prev.employeeIds.includes(uid)
        ? prev.employeeIds.filter((id) => id !== uid)
        : [...prev.employeeIds, uid],
    }));
  }

  function addInitialExpense() {
    setInitialExpenses((current) => [...current, {
      type: expenseTypes[0]?.name ?? "أخرى", description: "", amount: "", vatIncluded: false,
      invoiceDate: form.date ? form.date.slice(0, 10) : riyadhDateString(new Date()), supplierName: "",
    }]);
  }

  function updateInitialExpense(index: number, patch: Partial<InitialExpense>) {
    setInitialExpenses((current) => current.map((expense, i) => i === index ? { ...expense, ...patch } : expense));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!appUser || saveLock.current) return;

    const selectedItems = buildSelectedItems();
    const selectedFood  = buildSelectedFood();

    if (!form.clientName.trim())      { showToast("يرجى إدخال اسم العميل", "error"); return; }
    if (!form.clientPhone.trim())     { showToast("يرجى إدخال رقم جوال العميل", "error"); return; }
    if (!form.date)                   { showToast("يرجى تحديد تاريخ الحفلة", "error"); return; }
    let contact;try{contact=normalizeClientContact(form);}catch(error){showToast((error as Error).message,"error");return;}
    saveLock.current = true;
    setSaving(true);
    try {
      const depositTotal = paymentEntries.reduce((sum, p) => sum + p.amount, 0);
      const externalItemsCost = selectedItems
        .filter((i) => i.type === "external" && i.totalCost != null)
        .reduce((sum, i) => sum + (i.totalCost ?? 0), 0) || null;

      const concert = await createConcert({
        name: form.clientName.trim(),
        date: Timestamp.fromDate(new Date(form.date)),
        price: parseFloat(form.price) || 0,
        deposit: depositTotal > 0 ? depositTotal : null,
        location,
        venueName: form.venueName.trim() || null,
        peopleCount: form.peopleCount.trim() || null,
        notes: form.notes.trim() || null,
        purchaseOrderNumber: form.purchaseOrderNumber,
        ...contact,
        customerId: form.customerId||null,
        supervisorIds: form.supervisorIds,
        employeeIds: form.employeeIds,
        hallCostType,
        hallCostValue: hallCostValue ? parseFloat(hallCostValue) : null,
        hallCostDate: hallCostDate || null,
        hallCostRecipient: hallCostRecipient.trim() || null,
        transportCost: null,
        laborCount: null,
        laborPricePerUnit: null,
        laborCost: null,
        vatRate,
        externalItemsCost,
        status: depositTotal > 0 ? "confirmed" : "planned",
        createdBy: appUser.uid,
        initialExpenses: initialExpenses.filter((expense) => Number(expense.amount) > 0).map((expense) => ({
          ...expense, amount: Number(expense.amount),
        })),
      });

      // تسلسلياً: كل إضافة معاملة تقرأ نفس مستند الحفلة، والتوازي هنا
      // يُحدث تزاحماً وإعادة محاولات بلا فائدة
      for (const item of selectedItems) {
        await addConcertItem({
          concertId: concert.id,
          itemId: item.itemId,
          itemName: item.itemName,
          type: item.type,
          count: item.count,
          unitCost: item.unitCost ?? null,
          totalCost: item.totalCost ?? null,
          assignedToEmployeeId: null,
          assignedToEmployeeName: null,
        });
      }

      await Promise.all([
        ...selectedFood.map((f) =>
          addConcertFood({
            concertId: concert.id,
            categoryId: f.categoryId,
            categoryName: f.categoryName,
            selectedOption: f.selectedOption,
            costItemBarcode: f.costItemBarcode,
            quantity: f.quantity ? parseInt(f.quantity) : null,
            notes: f.notes.trim() || null,
            createdBy: appUser.uid,
          })
        ),
        ...paymentEntries.map((p) =>
          addConcertPaymentRecord({
            concertId: concert.id,
            method: p.method,
            amount: p.amount,
            date: p.date,
            cardType: p.cardType,
            receiverName: p.receiverName,
            bankName: p.bankName,
            senderName: p.senderName,
            createdBy: appUser.uid,
          })
        ),
      ]);

      // الحفلة صارت حقيقية — لا حاجة للمسودة التي انطلقت منها بعد الآن
      if (draftId) await deleteConcertDraft(draftId).catch(() => {});

      showToast("تم إنشاء الحفلة بنجاح");
      leave(() => router.push("/admin/concerts"));
    } catch (error) {
      showToast(error instanceof Error ? error.message : "حدث خطأ أثناء إنشاء الحفلة", "error");
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  /* حفظ كل ما أُدخل حتى الآن كمسودة — بلا أي تحقق، فالغرض تحديداً
     ألّا يُفقد عمل غير مكتمل. تُحدَّث نفس المسودة إن كنا قد فتحناها. */
  async function handleSaveDraft() {
    if (!appUser || saveLock.current) return false;
    saveLock.current = true;
    setSavingDraft(true);
    try {
      const id = await saveConcertDraft(
        draftId,
        draftPayload
      );
      setDraftId(id);
      setSavedSnapshot(snapshot);
      showToast("حُفظت المسودة — تقدر ترجع لها من صفحة المسودات");
      return true;
    } catch {
      showToast("تعذّر حفظ المسودة", "error");
      return false;
    } finally {
      saveLock.current = false;
      setSavingDraft(false);
    }
  }

  /* ── Derived counts ── */
  const checkedItemCount = Object.values(itemCheck).filter((s) => s.checked).length;
  const checkedFoodCount = Object.values(foodCheck).filter((s) => s.checked).length;

  /* المرتبط بحفلات مؤكدة قادمة لم تُصرف خاماتها بعد */
  const upcomingIds = new Set(
    otherConcerts
      .filter((c) => {
        const st = normalizeStatus(c.status);
        if (st === "cancelled" || st === "completed") return false;
        const secs = c.date?.seconds ?? 0;
        return secs * 1000 >= Date.now() - 86400000; // اليوم وما بعده
      })
      .map((c) => c.id)
  );
  const committed = committedByBarcode(
    allFood
      .filter((f) => upcomingIds.has(f.concertId))
      .map((f) => ({ concertId: f.concertId, costItemBarcode: f.costItemBarcode, quantity: f.quantity })),
    dispensedMap(allOutgoing)
  );

  /* التكلفة التقديرية = مجموع (الكمية × متوسط سعر الصنف) — الصنف نفسه
     هو المنتَج، فلا حاجة لتفكيك وصفته */
  const foodRequirements = buildSelectedFood()
    .map((f) => {
      const item = costItems.find((c) => c.id === f.costItemBarcode);
      const required = parseInt(f.quantity) || 0;
      if (!item || required <= 0) return null;
      const available = itemBalance(item) - (committed.get(item.id) ?? 0);
      return {
        barcode: item.id,
        itemName: item.name,
        unit: item.unit,
        required,
        available: Math.round(available * 1000) / 1000,
        short: required > available,
        estimatedCost: Math.round(required * averageCost(item) * 100) / 100,
      };
    })
    .filter(Boolean) as {
      barcode: string; itemName: string; unit: string; required: number;
      available: number; short: boolean; estimatedCost: number;
    }[];
  const foodEstimatedCost = Math.round(foodRequirements.reduce((s, r) => s + r.estimatedCost, 0) * 100) / 100;


  /* ── Items split by type ── */
  const internalItems = warehouseItems.filter((i) => i.type === "internal");
  const externalItems = warehouseItems.filter((i) => i.type === "external");
  const activeTypeItemsAll = activeItemType === "internal" ? internalItems : activeItemType === "external" ? externalItems : [];
  const activeTypeItems = itemSearch.trim()
    ? activeTypeItemsAll.filter((i) => i.name.includes(itemSearch.trim()))
    : activeTypeItemsAll;

  return {
    appUser, feat, router, register, request, leave, searchParams, showToast, blocked, warehouseItems, setWarehouseItems, supervisors, setSupervisors, employees, setEmployees, saving, setSaving, savingDraft, setSavingDraft, initialLoading, setInitialLoading, loadError, setLoadError, saveLock, draftId, setDraftId, location, setLocation, vatRate, setVatRate, form, setForm, hallCostType, setHallCostType, hallCostValue, setHallCostValue, hallCostDate, setHallCostDate, hallCostRecipient, setHallCostRecipient, initialExpenses, setInitialExpenses, expenseTypes, setExpenseTypes, activeItemType, setActiveItemType, itemCheck, setItemCheck, itemSearch, setItemSearch, sections, setSections, packages, setPackages, foodCheck, setFoodCheck, foodMeta, setFoodMeta, costItems, setCostItems, costUnits, setCostUnits, otherConcerts, setOtherConcerts, allFood, setAllFood, allOutgoing, setAllOutgoing, paymentEntries, setPaymentEntries, paymentForm, setPaymentForm, invoice, setInvoice, foodMetaLite, draftPayload, snapshot, savedSnapshot, setSavedSnapshot, dirty, toggleItem, setItemQty, buildSelectedItems, toggleFoodItem, setFoodQty, applyPackage, buildSelectedFood, addPaymentEntry, toggleSupervisor, toggleEmployee, addInitialExpense, updateInitialExpense, handleSubmit, handleSaveDraft, checkedItemCount, checkedFoodCount, upcomingIds, committed, foodRequirements, foodEstimatedCost, internalItems, externalItems, activeTypeItemsAll, activeTypeItems,
  };
}

export type NewConcertForm = ReturnType<typeof useNewConcertForm>;
