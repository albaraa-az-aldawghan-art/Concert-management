"use client";

import { useState, type SetStateAction } from "react";

// Reset before rendering a new result set, so a stale page never appears empty.
export function useFilteredPage(...filters: unknown[]) {
  const [current, setCurrent] = useState({ filters, page: 1 });
  if (filters.length !== current.filters.length || filters.some((v, i) => !Object.is(v, current.filters[i]))) {
    setCurrent({ filters, page: 1 });
  }
  function setPage(next: SetStateAction<number>) {
    setCurrent(prev => ({ ...prev, page: typeof next === "function" ? next(prev.page) : next }));
  }
  return [current.page, setPage] as const;
}
