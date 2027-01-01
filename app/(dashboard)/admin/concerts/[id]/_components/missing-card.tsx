"use client";

import { Card } from "@/components/ui/card";
import { MissingItem } from "@/types";
import { AlertTriangle } from "lucide-react";

/** المفقودات المبلَّغ عنها في الحفلة */
export function MissingCard({ missing }: {
  missing: MissingItem[];
}) {


  const internalMissing = missing.filter((m) => m.type === "internal");
  const externalMissing = missing.filter((m) => m.type === "external");
  return (
    <>
      {/* Missing Items */}
      {missing.length > 0 && (
        <Card className="border-red-200">
          <h3 className="font-bold text-red-700 mb-3 flex items-center gap-2">
            <AlertTriangle size={16} />
            المفقودات ({missing.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { label: "داخلي", data: internalMissing },
              { label: "خارجي", data: externalMissing },
            ].map(({ label, data }) =>
              data.length > 0 ? (
                <div key={label}>
                  <p className="text-xs font-semibold text-slate-500 mb-2">{label}</p>
                  <div className="space-y-2">
                    {data.map((m) => (
                      <div key={m.id} className="flex justify-between bg-red-50 rounded-lg px-3 py-2">
                        <span className="text-sm text-slate-800">{m.itemName}</span>
                        <span className="text-sm font-bold text-red-600">{m.missingCount}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null
            )}
          </div>
        </Card>
      )}
    </>
  );
}
