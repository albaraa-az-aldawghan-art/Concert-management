"use client";

import { useState, useCallback } from "react";

// Measure the actual print preview column, including changes to sidebar width.
export function useSheetPreview(width: number) {
  const [zoom, setZoom] = useState(1);
  const container = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const measure = () => setZoom(Math.min(1, node.clientWidth / width));
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(node);
    return () => observer.disconnect();
  }, [width]);
  return { container, zoom };
}
