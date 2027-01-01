import { riyadhDateString } from "@/lib/event-date";
import { useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
  addCostProduction,
  updateCostProduction,
  updateProductionRecipe,
  createCostItemGenerated,
  updateCostItem,
} from "@/lib/firestore/costs";
import { useToast } from "@/components/ui/toast";
import { CostItem, CostProduction, RecipeLine, SalesChannel } from "@/types";
import { averageCost, itemBalance } from "@/lib/recipes";
import { r2, InputLine, shelfLifeDays, addDays, byKind } from "./production-utils";

type LabelTarget = { id: string; name: string; productionDate?: string | null; expiryDate?: string | null } | null;

/** نافذة تسجيل الإنتاج: حالتها، وفتحها (جديد · تعديل عملية · من وصفة)، ومعاينة التكلفة والحفظ.
 *  تعيش خارج النافذة لأن الجدول يفتحها معبّأة ويقرأ منها ما يكفي للإنتاج. */
export function useProductionForm({ items, setItems, units, load, setLabelTarget }: {
  items: CostItem[];
  setItems: React.Dispatch<React.SetStateAction<CostItem[]>>;
  units: string[];
  load: () => Promise<void>;
  setLabelTarget: (target: LabelTarget) => void;
}) {
  const { showToast } = useToast();
  const { appUser } = useAuth();
  const [showAdd, setShowAdd] = useState(false);
  /** غير null أثناء تعديل عملية قائمة — الصنف المُنتَج يبقى ثابتاً حينها */
  const [editTarget, setEditTarget] = useState<CostProduction | null>(null);
  const [pickedSections, setPickedSections] = useState<string[]>([]);
  const [sectionChannel, setSectionChannel] = useState<SalesChannel>("restaurant");
  const [output, setOutput] = useState<CostItem | null>(null);
  const [outputSearch, setOutputSearch] = useState("");
  const [outputQty, setOutputQty] = useState("");
  const [inputs, setInputs] = useState<InputLine[]>([]);
  const [inputSearch, setInputSearch] = useState("");
  const [prodDate, setProdDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [creatingOutput, setCreatingOutput] = useState(false);
  const [newOutputUnit, setNewOutputUnit] = useState("");
  /** منتج بيع (يُختار للعميل مباشرة) أم إنتاج وسيط (مكوّن يدخل في وصفة أخرى) */
  const [newOutputKind, setNewOutputKind] = useState<"produced" | "sale">("produced");
  const [creatingInput, setCreatingInput] = useState(false);
  const [newInputUnit, setNewInputUnit] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  function openAdd() {
    setEditTarget(null);
    setOutput(null); setOutputSearch(""); setOutputQty("");
    setPickedSections([]); setSectionChannel("restaurant");
    setInputs([]); setInputSearch("");
    setProdDate(riyadhDateString(new Date()));
    setExpiryDate("");
    setNewOutputUnit(units[0] ?? "");
    setNewOutputKind("produced");
    setNotes("");
    setShowAdd(true);
  }

  /** تعديل عملية قائمة: الصنف المُنتَج يُقفل، وما عداه قابل للتصحيح.
   *  أقسام البيع لا تُعرض قابلة للتعديل — لم تُخزَّن على العملية بذاتها
   *  بل اتُّحدت على الصنف مرة عند الإنشاء، فلا يُعرف أي جزء منها يخصّها. */
  function openEdit(p: CostProduction) {
    setEditTarget(p);
    setOutput(items.find((i) => i.id === p.outputBarcode) ?? null);
    setOutputSearch("");
    setOutputQty(String(p.outputQty));
    setPickedSections([]);
    setSectionChannel("restaurant");
    setInputs(p.inputs.map((l) => ({ barcode: l.barcode, itemName: l.itemName, unit: l.unit, qty: String(l.qty) })));
    setInputSearch("");
    setProdDate(p.productionDate);
    setExpiryDate(p.expiryDate ?? "");
    setNotes(p.notes ?? "");
    setShowAdd(true);
  }

  function closeModal() {
    setShowAdd(false);
    setEditTarget(null);
  }

  /** المتاح لصنف خلال التعديل يشمل ما حجزته هذه العملية نفسها — فتصحيح
   *  كمية من 40 إلى 45 لا يُرفض بحجة أن الـ40 الأولى محجوزة بها بالذات. */
  function availableFor(barcode: string): number {
    const base = itemBalance(items.find((i) => i.id === barcode));
    if (!editTarget) return base;
    const old = editTarget.inputs.find((i) => i.barcode === barcode);
    return old ? r2(base + old.qty) : base;
  }

  /** متوسط سعر صنف أثناء التعديل — على رصيده وقيمته "المُعادين" بعد
   *  عكس أثر هذه العملية، كي تطابق معاينة التكلفة ما سيحسبه الخادم فعلاً */
  function avgCostFor(barcode: string): number {
    const it = items.find((i) => i.id === barcode);
    if (!editTarget || !it) return averageCost(it);
    const old = editTarget.inputs.find((i) => i.barcode === barcode);
    if (!old) return averageCost(it);
    const reversedBalance = r2(itemBalance(it) + old.qty);
    const reversedValue = r2((it.totalInValue ?? 0) + old.totalCost);
    return reversedBalance > 0 ? r2(reversedValue / reversedBalance) : 0;
  }

  /* اختيار المُنتَج يُعبّئ خلطته القياسية إن وُجدت */
  function pickOutput(item: CostItem) {
    setOutput(item);
    /* المنتج المعروف يأتي بأقسامه فلا يُعيد المستخدم اختيارها */
    setPickedSections(item.salesSections ?? []);
    setOutputSearch("");
    // مدة صلاحية آخر دفعة تُطبَّق على هذه الدفعة ابتداءً من تاريخ إنتاجها
    const days = shelfLifeDays(item);
    setExpiryDate(days != null && prodDate ? addDays(prodDate, days) : "");
    if (item.productionRecipe?.length) {
      setInputs(item.productionRecipe.map((l) => ({
        barcode: l.barcode, itemName: l.itemName, unit: l.unit, qty: l.qty != null ? String(l.qty) : "",
      })));
      if (!outputQty) setOutputQty(String(item.productionRecipe[0].perQty || 1));
    } else {
      setInputs([]);
    }
  }

  /* قفزة مباشرة من لوحة «الوصفات القياسية»: فتح النموذج مُعبَّأً بالكامل
     بلا الاعتماد على قيمة outputQty السابقة (قد تكون من جلسة سابقة).
     تُستخدم لتسجيل إنتاج فعلي (الوصفة جاهزة) ولتعديل الوصفة نفسها
     (بلا شرط الجاهزية — سطر بلا كمية يظهر حقلاً فارغاً يُعبَّأ الآن). */
  function openAddWithRecipe(item: CostItem) {
    setEditTarget(null);
    setOutput(item);
    setOutputSearch("");
    setPickedSections(item.salesSections ?? []);
    setSectionChannel("restaurant");
    const today = riyadhDateString(new Date());
    setProdDate(today);
    const days = shelfLifeDays(item);
    setExpiryDate(days != null ? addDays(today, days) : "");
    setNewOutputUnit(units[0] ?? "");
    setNotes("");
    setInputSearch("");
    if (item.productionRecipe?.length) {
      setInputs(item.productionRecipe.map((l) => ({
        barcode: l.barcode, itemName: l.itemName, unit: l.unit, qty: l.qty != null ? String(l.qty) : "",
      })));
      setOutputQty(String(item.productionRecipe[0].perQty || 1));
    } else {
      setInputs([]);
      setOutputQty("");
    }
    setShowAdd(true);
  }

  /** أقصى كمية قابلة للإنتاج الآن من وصفة صنف، والخام الأضيق إن كانت
   *  ناقصة — حسابي بحت لا يمسّ القاعدة، فلا خطر من عرضه دائماً. */
  function producibility(item: CostItem): { maxQty: number; ready: boolean; shortageName: string | null } {
    const recipe = item.productionRecipe ?? [];
    if (!recipe.length) return { maxQty: 0, ready: false, shortageName: null };
    const perQty = recipe[0].perQty || 1;
    // سطر بلا كمية محدَّدة في الملف الأصلي (مكوّن "حسب الرغبة" لم يُقدَّر
    // رقمياً) لا يمكن التحقق من كفايته — الوصفة تُعتبر ناقصة لا جاهزة،
    // بدل تجاهل السطر بصمت وإظهارها جاهزة خطأً
    const incomplete = recipe.some((l) => typeof l.qty !== "number" || typeof l.perQty !== "number");
    if (incomplete) return { maxQty: 0, ready: false, shortageName: "الوصفة ناقصة الكمية" };
    let maxQty = Infinity;
    let shortageName: string | null = null;
    for (const line of recipe) {
      const per = line.perQty || 1;
      const maxFromLine = line.qty > 0 ? r2((availableFor(line.barcode) / line.qty) * per) : Infinity;
      if (maxFromLine < maxQty) { maxQty = maxFromLine; shortageName = line.itemName; }
    }
    if (!isFinite(maxQty)) maxQty = 0;
    const ready = maxQty >= perQty;
    return { maxQty, ready, shortageName: ready ? null : shortageName };
  }

  /* الصنف المُنتَج يُنشأ هنا ويُولَّد له باركوده — فالإنتاج هو لحظة ميلاده */
  async function createOutput() {
    const name = outputSearch.trim();
    if (!appUser || !name || !newOutputUnit) return;
    setCreatingOutput(true);
    try {
      const created = await createCostItemGenerated({
        name, unit: newOutputUnit,
        productionDate: prodDate || null, expiryDate: expiryDate || null,
        createdBy: appUser.uid, kind: newOutputKind,
      });
      setItems((prev) => [...prev, created]);
      setOutput(created);
      setOutputSearch("");
      setInputs([]);
      showToast(`أُنشئ الصنف وتولّد باركوده: ${created.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setCreatingOutput(false);
    }
  }

  /** تصنيف صنف مُنتَج موجود مسبقاً — من هنا مباشرة بلا فتح صفحة التكاليف */
  async function quickSetOutputKind(kind: "raw" | "produced" | "sale") {
    if (!output) return;
    const prevItems = items, prevOutput = output;
    setItems((p) => p.map((i) => (i.id === output.id ? { ...i, kind } : i)));
    setOutput((o) => (o ? { ...o, kind } : o));
    try {
      await updateCostItem(output.id, { kind });
    } catch (err) {
      setItems(prevItems);
      setOutput(prevOutput);
      showToast(err instanceof Error ? err.message : "تعذّر تحديث النوع", "error");
    }
  }

  function addInput(item: CostItem) {
    if (inputs.some((l) => l.barcode === item.id)) return;
    setInputs((prev) => [...prev, { barcode: item.id, itemName: item.name, unit: item.unit, qty: "" }]);
    setInputSearch("");
  }

  /* مادة خام غير مسجّلة بعد؟ تُنشأ هنا مباشرة وتُضاف كمكوّن فوراً — بلا حاجة للخروج لصفحة الأصناف أولاً */
  async function createInput() {
    const name = inputSearch.trim();
    if (!appUser || !name || !newInputUnit) return;
    setCreatingInput(true);
    try {
      const created = await createCostItemGenerated({
        name, unit: newInputUnit, createdBy: appUser.uid, kind: "raw",
      });
      setItems((prev) => [...prev, created]);
      addInput(created);
      showToast(`أُنشئت المادة وتولّد باركودها: ${created.id}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setCreatingInput(false);
    }
  }

  const parsedInputs = inputs
    .map((l) => ({ ...l, n: parseFloat(l.qty) || 0 }))
    .filter((l) => l.n > 0);

  const estimatedCost = parsedInputs.reduce((s, l) => s + avgCostFor(l.barcode) * l.n, 0);
  const outQty = parseFloat(outputQty) || 0;
  const unitCost = outQty > 0 ? estimatedCost / outQty : 0;

  const shortages = parsedInputs.filter((l) => l.n > availableFor(l.barcode));

  async function handleSave() {
    if (!appUser || !output) return;
    if (outQty <= 0) { showToast("أدخل كمية الإنتاج", "error"); return; }
    if (parsedInputs.length === 0) { showToast("أضف مادة خام واحدة على الأقل بكمية", "error"); return; }
    if (!editTarget && pickedSections.length === 0) {
      showToast("اختر القسم الذي يُضمّ إليه المنتج — بدونه لن يظهر عند الصرف", "error");
      return;
    }
    if (expiryDate && prodDate && expiryDate < prodDate) {
      showToast("تاريخ الانتهاء يجب أن يكون بعد تاريخ الإنتاج", "error");
      return;
    }
    setSaving(true);
    try {
      if (editTarget) {
        await updateCostProduction(editTarget.id, {
          outputQty: outQty,
          inputs: parsedInputs.map((l) => ({ barcode: l.barcode, qty: l.n })),
          productionDate: prodDate,
          expiryDate: expiryDate || null,
          notes: notes.trim() || null,
        });
        showToast("تم حفظ تعديل الإنتاج");
        closeModal();
        load();
        return;
      }
      await addCostProduction({
        outputBarcode: output.id,
        outputQty: outQty,
        inputs: parsedInputs.map((l) => ({ barcode: l.barcode, qty: l.n })),
        sectionIds: pickedSections,
        productionDate: prodDate,
        expiryDate: expiryDate || null,
        notes: notes.trim() || null,
        createdBy: appUser.uid,
      });
      showToast("تم تسجيل الإنتاج");
      setShowAdd(false);
      if (output.barcodeSource === "generated") {
        setLabelTarget({
          id: output.id, name: output.name,
          productionDate: prodDate, expiryDate: expiryDate || null,
        });
      }
      load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  /* حفظ المدخلات الحالية كخلطة قياسية لهذا المُنتَج */
  async function handleSaveRecipe() {
    if (!output || parsedInputs.length === 0 || outQty <= 0) return;
    setSaving(true);
    try {
      const recipe: RecipeLine[] = parsedInputs.map((l) => ({
        barcode: l.barcode, itemName: l.itemName, unit: l.unit, qty: l.n, perQty: outQty,
      }));
      await updateProductionRecipe(output.id, recipe);
      showToast(`حُفظت كخلطة قياسية لـ"${output.name}"`);
      load();
    } catch {
      showToast("حدث خطأ", "error");
    } finally {
      setSaving(false);
    }
  }

  const oq = outputSearch.trim();
  const outputChoices = (oq ? items.filter((i) => i.name.includes(oq) || i.id.includes(oq)) : items)
    .slice().sort(byKind("produced"));
  const iq = inputSearch.trim();
  const available = items.filter((i) => i.id !== output?.id && !inputs.some((l) => l.barcode === i.id))
    .slice().sort(byKind("raw"));
  const inputChoices = iq ? available.filter((i) => i.name.includes(iq) || i.id.includes(iq)) : available;

  return {
    showAdd, setShowAdd, editTarget, pickedSections, setPickedSections, sectionChannel, setSectionChannel, output, setOutput, outputSearch, setOutputSearch, outputQty, setOutputQty, inputs, setInputs, inputSearch, setInputSearch, prodDate, setProdDate, expiryDate, setExpiryDate, creatingOutput, newOutputUnit, setNewOutputUnit, newOutputKind, setNewOutputKind, creatingInput, newInputUnit, setNewInputUnit, notes, setNotes, saving, openAdd, openEdit, closeModal, availableFor, avgCostFor, pickOutput, openAddWithRecipe, producibility, createOutput, quickSetOutputKind, addInput, createInput, parsedInputs, estimatedCost, outQty, unitCost, shortages, handleSave, handleSaveRecipe, oq, outputChoices, iq, available, inputChoices,
  };
}

export type ProductionForm = ReturnType<typeof useProductionForm>;
