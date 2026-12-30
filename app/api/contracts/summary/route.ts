import { NextRequest } from "next/server";
import { handle, require_, requireCaller, requirePage } from "@/lib/server/guard";
import { summarizeContractDays } from "@/lib/contract-operating-summary";
import { sharedCollection } from "@/lib/server/shared-reads";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handle(async () => {
    const caller = await requireCaller(req);
    requirePage(caller, "contracts", "عرض التعاقدات");
    require_(caller, "contracts", "cf_value", "عرض أرقام التعاقدات");
    const snapshot = await sharedCollection(caller.db, "contract_days");
    return summarizeContractDays(snapshot.docs.map((doc) => doc.data()));
  });
}
