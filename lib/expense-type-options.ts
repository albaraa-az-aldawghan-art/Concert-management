import type { ExpenseType } from "@/types";

export const DEFAULT_EXPENSE_TYPES: ExpenseType[] = [
  { name: "إيجار سيارات", kind: "transport" },
  { name: "نقل وشحن", kind: "transport" },
  { name: "إيجار عمالة", kind: "labor" },
  { name: "أخرى", kind: "other" },
];

export function expenseTypeOptions(value: unknown): ExpenseType[] {
  if (!Array.isArray(value) || !value.length) return DEFAULT_EXPENSE_TYPES;
  return value.filter((item): item is ExpenseType =>
    !!item && typeof item.name === "string" && !!item.name.trim() &&
    ["transport", "labor", "other"].includes(item.kind));
}
