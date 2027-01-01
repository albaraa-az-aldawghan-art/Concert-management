// Local browser fixtures only, injected at bundle time by test-platform-ui.mjs.
export const navigation = `
  const nav = {push: p => window.destination = p, replace: p => window.destination = p, back: () => {}, refresh: () => {}};
  const params = new URLSearchParams(location.search);
  export const usePathname=()=>location.pathname, useSearchParams=()=>params, useRouter=()=>nav;
  export const useParams=()=>({id:'demo',roleId:'demo',uid:'demo'});
`;
export const auth = `
  const segment = location.pathname.split('/')[1];
  const feature = new URLSearchParams(location.search).get("only");
  const role = (feature && "custom") || ({employee:'employee', supervisor:'supervisor', kitchen:'kitchen', 'warehouse-manager':'warehouse_manager'})[segment] || 'admin';
  const user={uid:'demo',role,name:'حساب اختبار الواجهة',email:'test@example.invalid'};
  const context={appUser:segment==='login'?null:user,firebaseUser:user,customRole:null,loading:false,
    can:()=>true,feat:(_,key)=>feature ? feature===key : !window.hiddenFeatures?.includes(key),homePath:()=>'/admin'};
  export const useAuth=()=>context;
`;
export const firestore = `
  class Timestamp {
    constructor(seconds) {this.seconds=seconds;this.nanoseconds=0}
    static fromDate(d){return Timestamp.fromMillis(d.getTime())}
    static fromMillis(ms){return new Timestamp(Math.floor(ms/1000))}
    static now(){return Timestamp.fromMillis(Date.now())}
    toDate(){return new Date(this.toMillis())}
    toMillis(){return this.seconds*1000}
  }
  const stamp=Timestamp.now();
  const general={createdAt:stamp,createdBy:'demo',id:'demo',name:'بيانات تجريبية لاختبار العرض',date:stamp};
  const data={
    users:{...general,uid:'demo',role:'employee',email:'employee@example.invalid'},
    custom_roles:{...general,permissions:{finances:['receipts_view','expenses_view']}},
    concerts:{...general,name:'مناسبة تجريبية',concertNumber:342,clientName:'عميل تجريبي',peopleCount:'150',venueName:'قاعة المناسبات',price:143200.5,deposit:4500,clientPhone:'0500000000',employeeIds:['demo'],supervisorIds:['demo'],status:'confirmed',vatRate:15},
    contracts:{...general,contractNumber:13,status:'active',startDate:'2026-01-01',endDate:'2027-01-01',terms:[],totalValue:43000,paid:2400,vatRate:15},
    // مجموعة بعدة مستندات تُكتب قائمة — كل عنصر بمعرّفه
    cost_items:[
      {...general,id:'RICE',kind:'raw',barcode:'RICE',unit:'كجم',purchaseUnit:'كيس',purchaseToIssue:10,balance:25,minimumStock:4,sections:['restaurant'],barcodeSource:'supplier',totalIn:40,totalOut:15,totalInValue:370},
      {...general,id:'MIX1',name:'خلطة أرز جاهزة',kind:'produced',unit:'قدر',barcodeSource:'generated',totalIn:6,totalOut:1,totalInValue:222,minimumStock:2,salesSections:['demo'],productionDate:'2026-12-01',expiryDate:'2026-12-04',
        productionRecipe:[{barcode:'RICE',itemName:'بيانات تجريبية لاختبار العرض',unit:'كجم',qty:5,perQty:1}]},
      {...general,id:'SALE1',name:'عصير طازج',kind:'sale',unit:'كوب',barcodeSource:'generated',totalIn:0,totalOut:0,salesChannel:'restaurant'}
    ],
    cost_production:{...general,outputBarcode:'MIX1',outputName:'خلطة أرز جاهزة',outputUnit:'قدر',outputQty:3,inputs:[{barcode:'RICE',itemName:'بيانات تجريبية لاختبار العرض',unit:'كجم',qty:15,unitCost:9.25,totalCost:138.75}],totalCost:138.75,unitCost:46.25,productionDate:'2026-12-01',expiryDate:'2026-12-04',notes:null},
    packages:{...general,items:[{itemName:'وجبة',barcode:'RICE',quantity:2}],materials:[]},
    warehouse_items:{...general,barcode:'CHAIR',type:"internal",totalCount:220,availableCount:120},
    // سجلات الحفلة — تملأ أقسام صفحة الحفلة كلها لا بطاقتها العلوية وحدها
    concert_items:{...general,concertId:'demo',itemId:'demo',itemName:'كرسي',type:'internal',count:40,unitCost:3.5,totalCost:140,assignedToEmployeeId:null,assignedToEmployeeName:null,deliveryStatus:'pending',returnStatus:'pending',stockHeld:true},
    concert_food:{...general,concertId:'demo',categoryId:'demo',categoryName:'مقبلات',selectedOption:'بيانات تجريبية لاختبار العرض',costItemBarcode:'RICE',packageId:null,quantity:12,notes:null},
    concert_payments:{...general,concertId:'demo',method:'bank_transfer',amount:2500.75,date:'2026-12-10',cardType:null,receiverName:null,bankName:'مصرف تجريبي',senderName:'عميل تجريبي',hasInvoice:true,invoiceNumber:'INV-77'},
    concert_logs:{...general,concertId:'demo',description:'تعديل سعر الحفلة',field:'price',oldValue:'140000',newValue:'143200.5'},
    concert_expenses:{...general,concertId:'demo',concertNumber:342,clientName:'عميل تجريبي',type:'نقل',kind:'transport',description:'سيارة نقل',supplierName:'مورد تجريبي',amount:800,vatIncluded:true,invoiceDate:'2026-12-09'},
    cost_outgoing:{...general,channel:'concert',itemBarcode:'RICE',itemName:'بيانات تجريبية لاختبار العرض',unit:'كجم',quantity:6,unitPrice:9.25,totalCost:55.5,departmentName:'المطبخ',concertId:'demo',concertName:'مناسبة تجريبية',manualConcertName:null,dispenseDate:'2026-12-08'},
    missing_items:{...general,concertId:'demo',concertName:'مناسبة تجريبية',itemId:'demo',itemName:'كرسي',missingCount:2,type:'internal',reportedBy:'demo',reportedByName:'موظف اختبار',reportedAt:stamp},
    sales_sections:{...general,channel:'concerts',order:1,itemOrder:['RICE']},
    expense_settings:{...general,types:[{name:'نقل',kind:'transport'},{name:'عمالة',kind:'labor'}]},
    cost_settings:{...general,units:['كجم','حبة'],departments:[{name:'المطبخ'}]}
  };
  const rows=name=>Array.isArray(data[name])?data[name]:data[name]?[data[name]]:[];
  const snapshot=(name,id='demo')=>{const all=rows(name);const row=all.find(r=>r.id===id)??all[0];return {id:row?.id??id,exists:()=>!!row,data:()=>row}};
  window.fixtureReads=[];
  const read=async name=>{window.fixtureReads.push(name);
    if(name==='concerts'&&location.search.includes('offline')&&!window.recovered)throw Error('temporary test error');
    const docs=rows(name).map(r=>snapshot(name,r.id));return {docs,empty:!docs.length,size:docs.length,forEach:fn=>docs.forEach(fn)}};
  module.exports={Timestamp,collection:(db,name)=>name,query:name=>name,orderBy:()=>null,where:()=>null,limit:()=>null,
    doc:(db,name,id)=>({name,id}),getDoc:async ref=>snapshot(ref.name,ref.id),getDocs:read,getDocsFromCache:read,
    // القراءة الحية تمرّر خيارات قبل الدالة، وتنتظر metadata وdocChanges — آخر دالة هي المستمع
    onSnapshot:(ref,...rest)=>{const [fn,fail]=rest.filter(x=>typeof x==='function');const metadata={fromCache:false,hasPendingWrites:false};
      if(ref&&typeof ref==='object'&&ref.name)fn({...snapshot(ref.name,ref.id),metadata});
      else read(ref).then(snap=>fn({...snap,metadata,docChanges:()=>snap.docs.map(doc=>({type:'added',doc}))}),error=>fail?.(error));
      return ()=>{}}};
`;
export function prepareFixtures() {
  const v = {id:'v1',date:'2026-12-15',department:'restaurant',state:'posted',method:'cash',amount:1250000,gross:1250000,net:1250000,tax:0,vatMode:"none",vatRate:15,createdBy:'demo',events:[],allocations:[],description:'بيان تجريبي'};
  window.fetch=async (input,options)=>{
    const {pathname:p,searchParams:q}=new URL(input,location.href);
    (window.apiCalls??=[]).push(p);
    let body={rows:[],entries:[],nextCursor:null,items:[],names:[],creators:[{id:'demo',name:'موظف اختبار'}]};
    if(p==='/api/admin/last-signin')body={lastSignIn:{demo:v.date}};
    if(p==='/api/contracts/demo/days')body={days:[],items:[],month:q.get('month'),openingStock:{},totals:{sales:0,soldQty:0,closingStock:0,cost:0,expenses:0,profit:0}};
    if(p.startsWith('/api/customers')||p.includes('export/keys')) body=[];
    if(p==='/api/notifications')body.rows=[{id:'note',number:'MR-00000000-0000-0000-0000-000000000000',section:'restaurant',requestId:'demo'}];
    if(p==='/api/expense-vouchers'&&!q.has('report')&&!q.has('restaurantCosts'))body={...body,types:[{name:'مصروفات أخرى',kind:'other'}],rows:[{...v,number:'PV-2026-000123',type:'ضيافة',recipient:'المستلم التجريبي'}]};
    if(p==='/api/receipt-vouchers'){
      const second=q.has('cursor')&&q.get('cursor')==='page2';
      if(q.has('choices')){
        body.rows=[{id:'paid',targetName:'حفلة تجريبية',amount:750.25,date:'2026-12-01',method:'card',cardType:'mada'}];
      } else if(options?.method==='POST'){
        window.submitted=JSON.parse(options.body);
        return Response.json({error:'تعذر الحفظ التجريبي'},{status:409});
      } else {
        body.rows=[{...v,number:second?'RV-2026-000122':'RV-2026-000123',payer:'اسم العميل التجريبي',receivedBy:'موظف الاختبار'}];
        body.nextCursor=second?null:'page2';
      }
    }
    if(p==='/api/costs/material-requests')body={...body,employees:[],rows:[{id:'demo',number:'MR-00000000-0000-0000-0000-000000000000',source:'manual',state:'open',section:'concerts',createdBy:'demo',requestDate:v.date,createdAt:v.date,lines:[{name:'أرز',unit:'كجم',requested:10,received:0,cancelled:0}]}]};
    return Response.json(body);
  };
}
