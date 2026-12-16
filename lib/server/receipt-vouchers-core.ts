import { FieldPath, type Firestore, type Query } from "firebase-admin/firestore";
import { ApiError } from "./guard";
import { expenseHalalas, exportExpenseDate } from "./expenses-export";
import { voucherId } from "./expense-vouchers-core";
import { RECEIPT_METHODS, type ReceiptVoucher } from "../receipt-vouchers";
import { VOUCHER_DEPARTMENTS } from "../expense-vouchers";
import { toLatinDigits } from "../utils";

const text = (value:unknown,label:string,max=160,required=true) => {
  if(typeof value!=="string" || value.trim().length>max || required&&!value.trim())throw new ApiError(`${label}: قيمة غير صحيحة`);
  return toLatinDigits(value.trim());
};
export function cleanReceipt(input:Record<string,unknown>) {
  if(typeof input.department!=="string" || !Object.hasOwn(VOUCHER_DEPARTMENTS,input.department))throw new ApiError("قسم القبض غير صحيح");
  if(typeof input.method!=="string" || !Object.hasOwn(RECEIPT_METHODS,input.method))throw new ApiError("طريقة القبض غير صحيحة");
  const department=input.department as ReceiptVoucher["department"];
  const source=department==="concerts"?"concert_payment":department==="contracts"?"contract_payment":"manual";
  if(source!=="manual"&&!input.paymentId)throw new ApiError("اختر دفعة مسجّلة؛ معرّف الدفعة غير صحيح");
  const paymentId=source==="manual"?"":voucherId(input.paymentId);
  const gross=expenseHalalas(input.amount,"المبلغ");
  if(gross<=0)throw new ApiError("مبلغ سند القبض يجب أن يكون أكبر من صفر");
  return {date:exportExpenseDate(input.date,"تاريخ السند"),department,payer:text(input.payer,"اسم الدافع"),receivedBy:text(input.receivedBy,"اسم مستلم المبلغ"),method:input.method as ReceiptVoucher["method"],bankName:text(input.bankName??"","البنك",120,false),reference:text(input.reference??"","المرجع",120,false),description:text(input.description??"","البيان",500,false),gross,source:source as ReceiptVoucher["source"],paymentId};
}
function paymentCollection(source:ReceiptVoucher["source"]){return source==="concert_payment"?"concert_payments":"contract_payments";}
function targetCollection(source:ReceiptVoucher["source"]){return source==="concert_payment"?"concerts":"contracts";}
export function paymentMethod(method:string,cardType?:string|null):ReceiptVoucher["method"] {
  if(method==="cash"||method==="bank_transfer")return method;
  if(method==="card"&&(cardType==="mada"||cardType==="visa"))return cardType;
  throw new ApiError("وسيلة الدفعة المسجلة غير معروفة");
}
export async function saveReceipt(db:Firestore,uid:string,id:string,input:Record<string,unknown>,revision:unknown){
  const clean=cleanReceipt(input),ref=db.collection("receipt_vouchers").doc(voucherId(id)),now=new Date().toISOString();
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref),old=snap.data() as ReceiptVoucher|undefined;
    if(old&&(old.state!=="draft"||old.revision!==revision))throw new ApiError("تغير السند؛ أعد فتحه",409);
    let targetId="",targetName="";
    if(clean.source!=="manual"){
      const p=await tx.get(db.collection(paymentCollection(clean.source)).doc(clean.paymentId));
      if(!p.exists)throw new ApiError("الدفعة غير موجودة",404);
      const data=p.data()!,amount=expenseHalalas(data.amount,"قيمة الدفعة");
      if(amount!==clean.gross || data.date!==clean.date || paymentMethod(data.method,data.cardType)!==clean.method)throw new ApiError("تاريخ السند أو المبلغ أو وسيلة القبض لا تطابق الدفعة المسجلة");
      if(data.receiptVoucherId&&data.receiptVoucherId!==id)throw new ApiError("الدفعة مرتبطة بسند قبض آخر");
      targetId=voucherId(data[clean.source==="concert_payment"?"concertId":"contractId"]);
      const target=await tx.get(db.collection(targetCollection(clean.source)).doc(targetId));
      if(!target.exists)throw new ApiError("سجل الحفلة أو العقد غير متاح",404);
      targetName=toLatinDigits(String(target.data()?.name||target.data()?.clientName||targetId));
    }
    const voucher:ReceiptVoucher={...clean,id,state:"draft",number:null,revision:(old?.revision??0)+1,targetId,targetName,createdBy:old?.createdBy??uid,createdAt:old?.createdAt??now,updatedAt:now,events:old?.events??[]};
    tx.set(ref,voucher);return voucher;
  });
}
export async function approveReceipt(db:Firestore,uid:string,id:string,revision:unknown){
  const ref=db.collection("receipt_vouchers").doc(voucherId(id));
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref);if(!snap.exists)throw new ApiError("السند غير موجود",404);
    const v=snap.data() as ReceiptVoucher;if(v.state==="posted")return v;
    if(v.state!=="draft"||v.revision!==revision)throw new ApiError("تغير السند؛ أعد فتحه",409);
    let paymentRef:FirebaseFirestore.DocumentReference|undefined;
    if(v.source!=="manual"){
      paymentRef=db.collection(paymentCollection(v.source)).doc(v.paymentId);
      const payment=await tx.get(paymentRef);if(!payment.exists)throw new ApiError("الدفعة حُذفت؛ لا يمكن اعتماد السند",409);
      const p=payment.data()!;
      if(p.receiptVoucherId&&p.receiptVoucherId!==id)throw new ApiError("الدفعة مرتبطة بسند قبض آخر",409);
      if(expenseHalalas(p.amount,"قيمة الدفعة")!==v.gross||p.date!==v.date||paymentMethod(p.method,p.cardType)!==v.method)throw new ApiError("تغيرت بيانات الدفعة؛ راجع السند",409);
      const targetId=p[v.source==="concert_payment"?"concertId":"contractId"];
      if(targetId!==v.targetId)throw new ApiError("تغيرت جهة الدفعة؛ راجع السند",409);
      const target=await tx.get(db.collection(targetCollection(v.source)).doc(voucherId(targetId)));
      if(!target.exists)throw new ApiError("حُذف سجل الحفلة أو العقد؛ لا يمكن اعتماد السند",409);
    }
    const counterRef=db.collection("counters").doc(`receipt_vouchers_${v.date.slice(0,4)}`),counter=await tx.get(counterRef);
    const seq=(counter.data()?.value??0)+1;if(!Number.isSafeInteger(seq)||seq<1||seq>99999999)throw new ApiError("تعذر ترقيم سند القبض");
    const posted:ReceiptVoucher={...v,state:"posted",number:`RV-${v.date.slice(0,4)}-${String(seq).padStart(6,"0")}`,revision:v.revision+1,approvedBy:uid,updatedAt:new Date().toISOString(),events:[...v.events,{at:new Date().toISOString(),by:uid,action:"approve",reason:"اعتماد قبض موثق"}]};
    tx.set(counterRef,{value:seq});tx.set(ref,posted);if(paymentRef)tx.update(paymentRef,{receiptVoucherId:id});return posted;
  });
}

/** Use the document ID to break ties on busy dates. Filter after reading date
 * batches so a department filter does not require a new Firestore index. */
export async function receiptList(db:Firestore, params:URLSearchParams) {
  const from=params.get("from")?exportExpenseDate(params.get("from"),"من تاريخ"):"";
  const to=params.get("to")?exportExpenseDate(params.get("to"),"إلى تاريخ"):"";
  if(from&&to&&from>to)throw new ApiError("نهاية الفترة تسبق بدايتها");
  const department=params.get("department")||"";
  if(department&&!Object.hasOwn(VOUCHER_DEPARTMENTS,department))throw new ApiError("قسم غير صحيح");
  const size=Number(params.get("pageSize")||500);
  if(!Number.isInteger(size)||size<1||size>500)throw new ApiError("حجم صفحة غير صحيح");
  let query:Query=db.collection("receipt_vouchers").orderBy("date","desc").orderBy(FieldPath.documentId(),"desc");
  if(from)query=query.where("date",">=",from);
  if(to)query=query.where("date","<=",to);
  const cursor=params.get("cursor");
  if(cursor){
    try{
      const c=JSON.parse(Buffer.from(cursor,"base64url").toString());
      query=query.startAfter(exportExpenseDate(c.date,"الفهرس"),voucherId(c.id));
    }catch{throw new ApiError("فهرس الصفحة غير صحيح")}
  }
  const rows:ReceiptVoucher[]=[];
  const batchSize=department?Math.max(size+1,100):size+1;
  for(;;){
    const snap=await query.limit(batchSize).get();
    for(const doc of snap.docs){
      const v=doc.data() as ReceiptVoucher;
      if(department&&v.department!==department)continue;
      if(rows.length===size){
        const last=rows[size-1];
        return {rows,nextCursor:Buffer.from(JSON.stringify({date:last.date,id:last.id})).toString("base64url")};
      }
      rows.push({...v,id:doc.id});
    }
    if(snap.size<batchSize)return {rows,nextCursor:null};
    const last=snap.docs.at(-1)!;
    query=query.startAfter(last.data().date,last.id);
  }
}
export async function voidReceipt(db:Firestore,uid:string,id:string,revision:unknown,reason:unknown){
  const why=text(reason,"سبب الإلغاء",500),ref=db.collection("receipt_vouchers").doc(voucherId(id));
  return db.runTransaction(async tx=>{
    const snap=await tx.get(ref);if(!snap.exists)throw new ApiError("السند غير موجود",404);
    const v=snap.data() as ReceiptVoucher;if(v.state!=="posted"||v.revision!==revision)throw new ApiError("السند تغير أو ليس معتمدًا",409);
    const paymentRef=v.source!=="manual"?db.collection(paymentCollection(v.source)).doc(v.paymentId):null;
    const payment=paymentRef?await tx.get(paymentRef):null;
    const updated:ReceiptVoucher={...v,state:"void",revision:v.revision+1,updatedAt:new Date().toISOString(),events:[...v.events,{at:new Date().toISOString(),by:uid,action:"void",reason:why}]};
    tx.set(ref,updated);
    if(paymentRef&&payment?.data()?.receiptVoucherId===id)tx.update(paymentRef,{receiptVoucherId:null});
    return updated;
  });
}
