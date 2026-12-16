"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Page<T> = { rows: T[]; nextCursor?: string | null; limited?: boolean };

// Never display or select rows returned for a previous department, date or page.
export function useVoucherRows<T>(url: string | null, version: number | string = 0) {
  const key = JSON.stringify([url, version]);
  const [result, setResult] = useState<(Page<T> & { key: string; error?: string }) | null>(null);
  if (result && result.key !== key) setResult(null);

  useEffect(() => {
    if (!url) return;
    let live = true;
    api.get<Page<T>>(url).then(page => {
      if (live) setResult({ ...page, key });
    }).catch(error => {
      if (live) setResult({ key, rows: [], error: error instanceof Error ? error.message : "تعذر جلب السجلات" });
    });
    return () => { live = false; };
  }, [url, key]);

  return {
    rows: result?.rows ?? [],
    next: result?.nextCursor ?? null,
    limited: result?.limited,
    error: result?.error ?? "",
    loading: !!url && !result,
  };
}
