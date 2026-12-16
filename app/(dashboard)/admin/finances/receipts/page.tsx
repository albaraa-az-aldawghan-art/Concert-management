"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { auth } from "@/lib/firebase";
import { useVoucherRows } from "@/lib/use-voucher-rows";
import { api } from "@/lib/api";
import { downloadBlob } from "@/lib/download-file";
import { riyadhDateString } from "@/lib/event-date";
import { toLatinDigits } from "@/lib/utils";
import { VOUCHER_DEPARTMENTS } from "@/lib/expense-vouchers";
import { RECEIPT_METHODS, type ReceiptVoucher } from "@/lib/receipt-vouchers";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigationGuard } from "@/contexts/NavigationGuardContext";
import { Actor } from "@/components/ui/actor";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { LatinInput } from "@/components/ui/latin-input";
import { VouchersExportDialog } from "@/components/ui/vouchers-export-dialog";

type Form={id:string;revision:number|null;date:string;department:ReceiptVoucher["department"];payer:string;receivedBy:string;method:ReceiptVoucher["method"];bankName:string;reference:string;description:string;amount:string;paymentId:string};
type Choice={id:string;date:string;amount:number;method:string;cardType:string;targetName:string};
const field="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm";
const label="block space-y-2 text-sm font-medium text-slate-700";
const money=(n:number)=>(n/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const fresh=():Form=>({id:crypto.randomUUID(),revision:null,date:riyadhDateString(new Date()),department:"general",payer:"",receivedBy:"",method:"cash",bankName:"",reference:"",description:"",amount:"",paymentId:""});
export default function ReceiptsPage(){
  const {can,feat}=useAuth(), guard=useNavigationGuard(), allowed=(key:string)=>feat("finances",key);
  const [form,setForm]=useState<Form|null>(null),[baseline,setBaseline]=useState(""),[detail,setDetail]=useState<ReceiptVoucher|null>(null),[choiceFrom,setChoiceFrom]=useState(""),[choiceTo,setChoiceTo]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[reload,setReload]=useState(0),[excel,setExcel]=useState(false),[pdf,setPdf]=useState(false),[reason,setReason]=useState("");
  const show=can("finances")&&allowed("receipts_view");
  const choicesDepartment=form?.department;
  const canCreate=allowed("receipts_create");
  const [from,setFrom]=useState(""), [to,setTo]=useState(""), [department,setDepartment]=useState("");
  const [cursors,setCursors]=useState<string[]>([]);
  const query=new URLSearchParams({from,to,department,pageSize:"20",cursor:cursors.at(-1)||""});
  const {rows,next,loading,error:listError}=useVoucherRows<ReceiptVoucher>(show?"/api/receipt-vouchers?"+query:null,reload);
  const linked=choicesDepartment==="concerts"||choicesDepartment==="contracts";
  const paymentQuery=canCreate&&linked?new URLSearchParams({choices:choicesDepartment,from:choiceFrom,to:choiceTo}):null;
  const payments=useVoucherRows<Choice>(paymentQuery?"/api/receipt-vouchers?"+paymentQuery:null,form?.id);
  const choices=payments.rows;
  function resetFilters(){
    setFrom("");setTo("");setDepartment("");setCursors([]);setReload(n=>n+1);
  }
  function clearPayment(){
    if(form?.paymentId)patch({paymentId:"",amount:"",payer:"",reference:"",bankName:"",method:"cash"});
    setError("");
  }
  function open(v?:ReceiptVoucher){const f:Form=v?{id:v.id,revision:v.revision,date:v.date,department:v.department,payer:v.payer,receivedBy:v.receivedBy,method:v.method,bankName:v.bankName,reference:v.reference,description:v.description,amount:String(v.gross/100),paymentId:v.paymentId}:fresh();setChoiceFrom(v?.paymentId?v.date:"");setChoiceTo(v?.paymentId?v.date:"");setReason("");setForm(f);setBaseline(JSON.stringify(f));setDetail(null);setError("")}
  function patch(p:Partial<Form>){setForm(f=>f?{...f,...p}:null)}
  async function save(){if(!form||busy)return false;
    if(linked&&!choices.some(c=>c.id===form.paymentId)){
      setError("اختر دفعة متاحة من الفترة المحددة");return false;
    }
    setBusy(true);setError("");try{const d=await api.post<{voucher:ReceiptVoucher}>("/api/receipt-vouchers",{action:"save",id:form.id,revision:form.revision,input:{...form,amount:Number(form.amount)}});setDetail(d.voucher);setForm(null);setReload(n=>n+1);return true}catch(e){setError(e instanceof Error?e.message:"تعذر حفظ السند");return false}finally{setBusy(false)}}
  useEffect(()=>{if(!form)return;return guard.register({dirty:JSON.stringify(form)!==baseline,busy,hasDraft:form.revision!==null,save,discard:async()=>setForm(null),title:"سند قبض غير محفوظ",saveLabel:"حفظ المسودة"})});
  async function mutate(action:"approve"|"void"){if(!detail||busy)return;setBusy(true);setError("");try{const d=await api.post<{voucher:ReceiptVoucher}>("/api/receipt-vouchers",{action,id:detail.id,revision:detail.revision,reason});setDetail(d.voucher);setReason("");setReload(n=>n+1)}catch(e){setError(e instanceof Error?e.message:"تعذر إكمال العملية")}finally{setBusy(false)}}
  async function print(v:ReceiptVoucher){setBusy(true);setError("");try{const user=auth.currentUser;if(!user)throw Error("أعد تسجيل الدخول");const response=await fetch("/api/receipt-vouchers/print",{method:"POST",headers:{Authorization:`Bearer ${await user.getIdToken()}`,"Content-Type":"application/json"},body:JSON.stringify({id:v.id})});if(!response.ok)throw Error((await response.json()).error||"تعذر تنزيل السند");downloadBlob(await response.blob(),`${v.number}.pdf`)}catch(e){setError(e instanceof Error?e.message:"تعذر تنزيل السند")}finally{setBusy(false)}}
  if(!show)return <div className="rounded-xl bg-white p-6">تحتاج صلاحية عرض سندات القبض.</div>;
  return <div className="space-y-5" dir="rtl"><Link href="/admin/finances" className="text-sm text-slate-500">العودة إلى المالية</Link><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">سندات القبض</h1><p className="text-sm text-slate-500">القبض المرتبط بحفلة أو عقد يوثق دفعة مسجلة ولا يضيف إيرادًا مرة ثانية.</p></div><div className="flex flex-wrap gap-2">{allowed("vouchers_export")&&<>{(allowed("receipts_print")||allowed("expenses_view")&&allowed("expenses_print"))&&<Button variant="outline" onClick={()=>setPdf(true)}>PDF سندات القبض والصرف</Button>}<Button variant="outline" onClick={()=>setExcel(true)}>Excel سندات القبض والصرف</Button></>}{allowed("receipts_create")&&<Button onClick={()=>open()}>إنشاء سند قبض</Button>}</div></header>{listError&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{listError}</p>}
  <section aria-label="فلاتر سندات القبض" className="grid items-end gap-4 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-4">
    <label className={label}>من تاريخ<LatinInput type="date" className={field} value={from} onChange={e=>{setFrom(e.target.value);setCursors([])}}/></label>
    <label className={label}>إلى تاريخ<LatinInput type="date" className={field} value={to} onChange={e=>{setTo(e.target.value);setCursors([])}}/></label>
    <label className={label}>القسم<select className={field} value={department} onChange={e=>{setDepartment(e.target.value);setCursors([])}}>
      <option value="">كل الأقسام</option>
      {Object.entries(VOUCHER_DEPARTMENTS).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></label>
    <Button variant="outline" onClick={resetFilters}>مسح الفلاتر / تحديث</Button>
  </section>
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm"><table className="voucher-register w-full min-w-[650px] text-right text-sm"><thead className="bg-slate-50"><tr>{["السند والتاريخ","الدافع","القسم","المبلغ","الحالة","منشئ السند","الإجراء"].map(h=><th className="p-3" key={h}>{h}</th>)}</tr></thead><tbody>{rows.map(v=><tr key={v.id} className="border-t"><td className="p-3"><b dir="ltr">{v.number||"مسودة"}</b><small className="block text-slate-400" dir="ltr">{v.date}</small></td><td data-label="الدافع" className="p-3">{v.payer}</td><td data-label="القسم" className="p-3">{VOUCHER_DEPARTMENTS[v.department]}</td><td data-label="المبلغ" className="p-3 font-semibold" dir="ltr">{money(v.gross)} SAR</td><td data-label="الحالة" className="p-3">{v.state==="posted"?"معتمد":v.state==="void"?"ملغى":"مسودة"}</td><td data-label="منشئ السند" className="p-3"><Actor uid={v.createdBy} showIcon={false}/></td><td className="p-3"><Button variant="outline" onClick={()=>{setError("");setReason("");setDetail(v)}}>فتح السند</Button></td></tr>)}</tbody></table>{loading&&<p className="p-6 text-center" role="status">جارٍ التحميل…</p>}{!loading&&!listError&&rows.length===0&&<p className="p-6 text-center text-slate-500">لا توجد سندات قبض.</p>}</div>
  <footer className="flex flex-wrap items-center justify-between gap-2">
    <Button size="sm" variant="outline" disabled={loading||!cursors.length} onClick={()=>setCursors(s=>s.slice(0,-1))}>السابق</Button>
    <span className="text-xs text-slate-500">صفحة {cursors.length+1}</span>
    <Button size="sm" variant="outline" disabled={loading||!next} onClick={()=>{if(next)setCursors(s=>[...s,next])}}>التالي</Button>
  </footer>
  {excel&&<VouchersExportDialog onClose={()=>setExcel(false)}/>}{pdf&&<VouchersExportDialog format="pdf" onClose={()=>setPdf(false)}/>}
  <Modal open={!!form} onClose={()=>{if(!busy)setForm(null)}} title={form?.revision?"تعديل مسودة سند قبض":"إنشاء سند قبض"} size="xl"><form onSubmit={e=>{e.preventDefault();void save()}} className="space-y-4">{form&&<><div className="grid gap-4 sm:grid-cols-2"><label className={label}>تاريخ السند<LatinInput type="date" className={field} disabled={linked} required value={form.date} onChange={e=>patch({date:e.target.value})}/></label><label className={label}>القسم<select className={field} value={form.department} onChange={e=>{clearPayment();setChoiceFrom("");setChoiceTo("");patch({department:e.target.value as Form["department"],paymentId:"",amount:""})}}>{Object.entries(VOUCHER_DEPARTMENTS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label></div>{(form.department==="concerts"||form.department==="contracts")&&<><div className="grid gap-3 sm:grid-cols-2"><label className={label}>دفعات من تاريخ<LatinInput type="date" className={field} value={choiceFrom} onChange={e=>{clearPayment();setChoiceFrom(e.target.value)}}/></label><label className={label}>دفعات إلى تاريخ<LatinInput type="date" className={field} value={choiceTo} onChange={e=>{clearPayment();setChoiceTo(e.target.value)}}/></label></div><label className={label}>الدفعة المسجلة *<select className={field} required disabled={payments.loading} value={form.paymentId} onChange={e=>{clearPayment();const c=choices.find(x=>x.id===e.target.value);patch({paymentId:e.target.value,...(c?{date:c.date,amount:String(c.amount),method:c.method==="card"?(c.cardType==="visa"?"visa":"mada"):c.method as Form["method"],payer:c.targetName}:{})})}}><option value="">{payments.loading?"جارٍ تحميل الدفعات…":choices.length?"اختر دفعة موثقة":"لا توجد دفعات متاحة"}</option>{choices.map(c=><option key={c.id} value={c.id}>{c.targetName} · {c.date} · {Number(c.amount).toLocaleString("en-US")} SAR</option>)}</select></label>{payments.error&&<p role="alert" className="text-red-700">{payments.error}</p>}</>}<div className="grid gap-4 sm:grid-cols-2"><label className={label}>اسم الدافع *<input className={field} required maxLength={160} value={form.payer} onChange={e=>patch({payer:toLatinDigits(e.target.value)})}/></label><label className={label}>مستلم المبلغ *<input className={field} required maxLength={160} value={form.receivedBy} onChange={e=>patch({receivedBy:toLatinDigits(e.target.value)})}/></label><label className={label}>المبلغ (ريال) *<LatinInput type="number" step="0.01" min="0.01" required className={field} value={form.amount} disabled={form.department==="concerts"||form.department==="contracts"} onChange={e=>patch({amount:e.target.value})}/></label><label className={label}>وسيلة القبض<select className={field} value={form.method} disabled={form.department==="concerts"||form.department==="contracts"} onChange={e=>patch({method:e.target.value as Form["method"]})}>{Object.entries(RECEIPT_METHODS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className={label}>البنك إن وجد<input className={field} maxLength={120} value={form.bankName} onChange={e=>patch({bankName:toLatinDigits(e.target.value)})}/></label><label className={label}>رقم المرجع أو العملية<input className={field} maxLength={120} value={form.reference} onChange={e=>patch({reference:toLatinDigits(e.target.value)})}/></label></div><label className={label}>بيان القبض<textarea className={field} maxLength={500} value={form.description} onChange={e=>patch({description:toLatinDigits(e.target.value)})}/></label><p className="text-xs text-slate-500">القبض العام أو المطعم يوثق السند فقط؛ أضف القيد في مصدر الإيرادات المخصص إذا أردت احتسابه في الملخص المالي.</p>{error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}<Button disabled={busy||payments.loading} type="submit">حفظ مسودة السند</Button></>}</form></Modal>
  <Modal open={!!detail} onClose={()=>{if(!busy)setDetail(null)}} title={detail?.number?`سند قبض ${detail.number}`:"مسودة سند قبض"} size="xl">{detail&&<div className="space-y-4 text-sm"><div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2"><p>التاريخ: <b dir="ltr">{detail.date}</b></p><p>القسم: <b>{VOUCHER_DEPARTMENTS[detail.department]}</b></p><p>الدافع: <b>{detail.payer}</b></p><p>المستلم: <b>{detail.receivedBy}</b></p><p>وسيلة القبض: <b>{RECEIPT_METHODS[detail.method]}</b></p><p>المبلغ: <b dir="ltr">{money(detail.gross)} SAR</b></p>{detail.bankName&&<p>البنك <b>{detail.bankName}</b></p>}<p>المرجع: <b>{detail.reference||"—"}</b></p><p>الحالة: <b>{detail.state==="posted"?"معتمد":detail.state==="void"?"ملغى":"مسودة"}</b></p><p className="sm:col-span-2"><Actor uid={detail.createdBy} prefix="منشئ السند"/></p>{detail.targetName&&<p className="sm:col-span-2">الحفلة / العقد: {detail.targetName}</p>}{detail.description&&<p className="sm:col-span-2">البيان: {detail.description}</p>}{detail.state==="void"&&<p className="sm:col-span-2">سبب الإلغاء {detail.events.find(e=>e.action==="void")?.reason||"—"}</p>}</div>{error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{error}</p>}<div className="flex flex-wrap gap-2">{detail.state==="draft"&&allowed("receipts_create")&&<Button variant="outline" onClick={()=>open(detail)}>تعديل المسودة</Button>}{detail.state==="draft"&&allowed("receipts_approve")&&<Button disabled={busy} onClick={()=>mutate("approve")}>اعتماد القبض</Button>}{detail.state==="posted"&&allowed("receipts_print")&&<Button disabled={busy} onClick={()=>print(detail)}>تنزيل PDF</Button>}</div>{detail.state==="posted"&&allowed("receipts_void")&&<div className="flex flex-col gap-2 sm:flex-row"><input className={field} maxLength={500} value={reason} placeholder="سبب إلغاء القيد" onChange={e=>setReason(toLatinDigits(e.target.value))}/><Button disabled={busy||!reason.trim()} onClick={()=>mutate("void")}>إلغاء القيد</Button></div>}</div>}</Modal></div>
}
