/* ═══════════════════════════════════════════════════════════════
   منطق التكاليف على الخادم — المصدر الوحيد لكل رقم يمسّ المخزون.

   كل دالة هنا تُجري معاملة واحدة: تقرأ ثم تتحقّق ثم تكتب. العميل
   يرسل ما يريد فعله لا نتيجته، فلا يستطيع كتابة رصيد أو قيمة من عنده.

   قاعدة التكلفة: totalInValue = قيمة ما في اليد. ترتفع بالوارد
   والإنتاج وتنخفض بالصرف والتالف، فالمتوسط = القيمة ÷ الرصيد.
   ═══════════════════════════════════════════════════════════════ */

/* الكود مقسّم حسب العملية في lib/server/costs/:
   shared (أدوات مشتركة) · incoming (الوارد) · outgoing (المنصرف)
   production (الإنتاج) · damage (التالف) · items (أصناف التكاليف)
   هذا الملف يعيد تصدير الدوال العامة كما كانت، فلا يتغيّر أي استيراد. */

export { recipeUsesItem, renameRecipeItem, costItemNameKey } from "./costs/shared";
export { svcAddIncoming, svcAddIncomingInvoice, svcDeleteIncoming } from "./costs/incoming";
export { assertChannel, svcAddOutgoing, svcDeleteOutgoing, svcSettleOutgoing, svcAdjustOutgoingQty, svcSetOutgoingDamage } from "./costs/outgoing";
export { svcAddProduction, svcUpdateProduction, svcDeleteProduction } from "./costs/production";
export { svcAddStoreDamage, svcDeleteDamage } from "./costs/damage";
export { svcCreateItem, svcUpdateItem, svcDeleteItem } from "./costs/items";
