import { NextRequest } from "next/server";
import { ApiError, handle, requireCaller, requirePage, require_ } from "@/lib/server/guard";
import { approveReceipt, receiptList, saveReceipt, voidReceipt } from "@/lib/server/receipt-vouchers-core";
import { voucherId } from "@/lib/server/expense-vouchers-core";
import { exportExpenseDate } from "@/lib/server/expenses-export";
import { toLatinDigits } from "@/lib/utils";
import type { Query } from "firebase-admin/firestore";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) { return handle(async () => {
  const caller = await requireCaller(req), q = req.nextUrl.searchParams;
  requirePage(caller, "finances", "المالية"); require_(caller, "finances", "receipts_view", "عرض سندات القبض");
  if (q.has("id")) {
    const s = await caller.db.collection("receipt_vouchers").doc(voucherId(q.get("id"))).get();
    if (!s.exists) throw new ApiError("سند القبض غير موجود", 404);
    return {voucher:s.data()};
  }
  if (q.has("choices")) {
    require_(caller, "finances", "receipts_create", "إنشاء سند قبض");
    const department = q.get("choices");
    if (department !== "concerts" && department !== "contracts") throw new ApiError("قسم غير صحيح");
    const from = q.get("from") ? exportExpenseDate(q.get("from"), "من تاريخ") : "";
    const to = q.get("to") ? exportExpenseDate(q.get("to"), "إلى تاريخ") : "";
    if(from&&to&&from>to)throw new ApiError("نهاية الفترة تسبق بدايتها");
    let query:Query=caller.db.collection(department === "concerts" ? "concert_payments" : "contract_payments");
    if(from)query=query.where("date",">=",from);
    if(to)query=query.where("date","<=",to);
    const s = await query.orderBy("date", "desc").limit(501).get();
    if (s.size > 500) throw new ApiError("يوجد أكثر من 500 دفعة؛ حدد فترة أقصر");
    const key=department==="concerts"?"concertId":"contractId";
    const payments=s.docs.map(d=>({id:d.id,data:d.data()})).filter(({data})=>
      !data.receiptVoucherId && typeof data[key]==="string" && /^[a-zA-Z0-9_-]{1,120}$/.test(data[key]) &&
      (data.method==="cash"||data.method==="bank_transfer"||data.method==="card"&&["mada","visa"].includes(data.cardType)));
    const ids=[...new Set(payments.map(({data})=>data[key] as string))];
    const targets=new Map<string,string>();
    for(let i=0;i<ids.length;i+=100){
      const docs=await caller.db.getAll(...ids.slice(i,i+100).map(id=>caller.db.collection(department).doc(id)));
      for(const doc of docs)if(doc.exists)targets.set(doc.id,toLatinDigits(String(doc.data()?.name||doc.data()?.clientName||doc.id)));
    }
    return {rows:payments.filter(({data})=>targets.has(data[key])).map(({id,data})=>({
      id,date:data.date,amount:data.amount,method:data.method,cardType:data.cardType||"",targetName:targets.get(data[key]),
    }))};
  }
  return receiptList(caller.db,q);
}); }
export async function POST(req: NextRequest) { return handle(async () => {
  const body=await req.json(), caller=await requireCaller(req,body);
  requirePage(caller,"finances","المالية");
  require_(caller,"finances","receipts_view","عرض سندات القبض");
  const actions={save:"receipts_create",approve:"receipts_approve",void:"receipts_void"} as const;
  if(typeof body?.action!=="string"||!Object.hasOwn(actions,body.action))throw new ApiError("إجراء غير صحيح");
  require_(caller,"finances",actions[body.action as keyof typeof actions],"إدارة سند القبض");
  const id=voucherId(body.id);
  if(body.action==="save")return {voucher:await saveReceipt(caller.db,caller.uid,id,body.input??{},body.revision)};
  if(body.action==="approve")return {voucher:await approveReceipt(caller.db,caller.uid,id,body.revision)};
  return {voucher:await voidReceipt(caller.db,caller.uid,id,body.revision,body.reason)};
}); }
