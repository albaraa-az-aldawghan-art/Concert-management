import { AsyncLocalStorage } from "node:async_hooks";
import type { DocumentReference } from "firebase-admin/firestore";

/**
 * ref: سجل النشاط الجاري. written: مسارات المستندات التي كتبها الطلب، وscopes: حفلة كل مسار
 * (lib/server/write-tracker.ts). versions: مستند الإصدارات كما قرأه الطلب (lib/server/shared-reads.ts).
 */
export const activityContext = new AsyncLocalStorage<{
  ref?: DocumentReference;
  written?: Set<string>;
  scopes?: Map<string, string>;
  versions?: Promise<unknown>;
}>();

export async function finishActivity(status: "success" | "failed") {
  const ref = activityContext.getStore()?.ref;
  if (!ref) return;
  // Keep the pending record if finalization fails. Do not report a committed
  // financial operation as failed and encourage the user to submit it twice.
  for (let attempt = 0; attempt < 3; attempt++) {
    try { await ref.update({ status }); return; } catch { /* retry same record */ }
  }
  console.error("Activity finalization failed", ref.id);
}
