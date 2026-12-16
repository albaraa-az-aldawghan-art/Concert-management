import { NextRequest,NextResponse } from "next/server";
import { ApiError,requireCaller,requirePage,require_,withActivityResponse } from "@/lib/server/guard";
import { voucherId } from "@/lib/server/expense-vouchers-core";
import { renderReceiptPdf } from "@/lib/server/receipt-voucher-pdf";
import type { ReceiptVoucher } from "@/lib/receipt-vouchers";
export const dynamic="force-dynamic";
export const maxDuration=60;
export async function POST(req:NextRequest){return withActivityResponse(async()=>{try{
  const caller=await requireCaller(req);requirePage(caller,"finances","المالية");require_(caller,"finances","receipts_view","عرض سندات القبض");require_(caller,"finances","receipts_print","طباعة سند قبض");
  const body=await req.json(),s=await caller.db.collection("receipt_vouchers").doc(voucherId(body.id)).get();
  if(!s.exists)throw new ApiError("السند غير موجود",404);const v=s.data() as ReceiptVoucher;if(v.state!=="posted")throw new ApiError("تُطبع سندات القبض المعتمدة فقط");
  const creator=await caller.db.collection("users").doc(v.createdBy).get();
  const buffer=await renderReceiptPdf(v,String(creator.data()?.name||v.createdBy));return new NextResponse(new Uint8Array(buffer) as BodyInit,{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${v.number}.pdf"`,"Cache-Control":"no-store"}});
}catch(e){return NextResponse.json({error:e instanceof ApiError?e.message:"تعذر إنشاء سند PDF"},{status:e instanceof ApiError?e.status:500});}});}
