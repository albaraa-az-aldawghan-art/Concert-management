/* أنواع التحليلات المشتركة بين الخادم والواجهة.
   كل المبالغ بالريال (مقرّبة لمنزلتين)، والأشهر بصيغة yyyy-mm. */

export type AnalyticsSectionKey =
  | "overview" | "concerts" | "restaurant" | "contracts"
  | "inventory" | "expenses" | "profit";

export const ANALYTICS_SECTIONS: { key: AnalyticsSectionKey; label: string; feature: string }[] = [
  { key: "overview",   label: "نظرة شاملة",        feature: "an_overview" },
  { key: "concerts",   label: "الحفلات",            feature: "an_concerts" },
  { key: "restaurant", label: "المطعم",             feature: "an_restaurant" },
  { key: "contracts",  label: "التعاقدات",          feature: "an_contracts" },
  { key: "inventory",  label: "المخزون والمشتريات", feature: "an_inventory" },
  { key: "expenses",   label: "المصروفات",          feature: "an_expenses" },
  { key: "profit",     label: "الربحية",            feature: "an_profit" },
];

export interface AnalyticsRange { from: string; to: string }

export interface NamedAmount { name: string; value: number; count?: number }
export interface MonthAmount { month: string; value: number }

/* ── نظرة شاملة ── */
export type DepartmentKey = "concerts" | "restaurant" | "contracts" | "general";
export interface DepartmentTotals {
  key: DepartmentKey;
  label: string;
  /** المطعم لا إيراد مسجَّلاً له، فتبقى القيمة null بدل صفر مضلِّل */
  revenue: number | null;
  cost: number;
  profit: number | null;
}
export interface OverviewSection {
  departments: DepartmentTotals[];
  totals: { revenue: number; cost: number; profit: number | null };
  monthly: { month: string; revenue: number; cost: number }[];
  /** الأقسام التي لم تدخل الحساب لعدم وجود صلاحية لها */
  excluded: DepartmentKey[];
}

/* ── الحفلات ── */
export interface ConcertRow {
  id: string; number: number | null; name: string; client: string;
  date: string; status: string;
  gross: number; net: number; collected: number; remaining: number;
  overdue: boolean;
  costs?: number; profit?: number; margin?: number;
}
export interface ConcertsSection {
  kpis: {
    count: number; gross: number; net: number; vat: number;
    collected: number; remaining: number; collectionRate: number;
    overdueAmount: number; overdueCount: number; average: number;
    cancelledCount: number; people: number;
  };
  byStatus: { status: string; count: number; gross: number }[];
  booked: MonthAmount[];
  bookedCount: MonthAmount[];
  collections: MonthAmount[];
  byMethod: NamedAmount[];
  topClients: NamedAmount[];
  weekdays: number[];
  rows: ConcertRow[] | null;
  rowsTruncated: boolean;
}

/* ── المطعم ── */
export interface RestaurantSection {
  kpis: {
    total: number; stock: number; vouchers: number; operations: number;
    items: number; monthlyAverage: number;
  };
  monthly: { month: string; stock: number; vouchers: number }[];
  byDepartment: NamedAmount[];
  topItems: { name: string; barcode: string; unit: string; qty: number; value: number }[] | null;
  weekly: MonthAmount[];
}

/* ── التعاقدات ── */
export interface ContractRow {
  id: string; number: number | null; name: string; status: string;
  agreed: number; sales: number; collected: number; cost: number;
  expenses: number; net: number; days: number; variance: number;
}
export interface ContractsSection {
  kpis: {
    active: number; total: number; agreed: number; sales: number;
    collected: number; cost: number; expenses: number; net: number;
    days: number; variance: number;
  };
  monthly: { month: string; sales: number; cost: number }[];
  byMethod: NamedAmount[];
  topContracts: NamedAmount[];
  rows: ContractRow[] | null;
}

/* ── المخزون والمشتريات ── */
export interface InventorySection {
  kpis: {
    stockValue: number; items: number; lowStock: number;
    purchases: number; damage: number; purchaseInvoices: number;
  };
  purchases: MonthAmount[];
  damage: MonthAmount[];
  suppliers: NamedAmount[];
  topValue: { name: string; unit: string; balance: number; value: number }[];
  low: { name: string; unit: string; balance: number; minimum: number }[];
  damagedItems: NamedAmount[];
  damageReasons: NamedAmount[];
}

/* ── المصروفات ── */
export interface ExpensesSection {
  kpis: { total: number; concerts: number; vouchers: number; count: number; average: number };
  monthly: { month: string; transport: number; labor: number; other: number; vouchers: number }[];
  byType: NamedAmount[];
  byDepartment: NamedAmount[];
  topRecipients: NamedAmount[];
}

/* ── الربحية ── */
export interface ProfitRow {
  id: string; number: number | null; name: string; client: string; date: string;
  net: number; hall: number; raw: number; expenses: number;
  costs: number; profit: number; margin: number;
}
export interface ProfitSection {
  kpis: {
    net: number; costs: number; profit: number; margin: number;
    hall: number; raw: number; expenses: number;
    cancelledLoss: number; damage: number; losingCount: number; count: number;
  };
  monthly: { month: string; net: number; costs: number; profit: number }[];
  best: NamedAmount[];
  worst: NamedAmount[];
  rows: ProfitRow[] | null;
}

export interface AnalyticsResponse {
  generatedAt: string;
  range: AnalyticsRange;
  cached: boolean;
  /** هل يملك المستخدم رؤية جداول التفصيل (أسماء العملاء والأصناف)؟ */
  detail: boolean;
  allowed: AnalyticsSectionKey[];
  overview?: OverviewSection;
  concerts?: ConcertsSection;
  restaurant?: RestaurantSection;
  contracts?: ContractsSection;
  inventory?: InventorySection;
  expenses?: ExpensesSection;
  profit?: ProfitSection;
}
