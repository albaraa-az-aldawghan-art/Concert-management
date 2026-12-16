import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import { build } from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import puppeteer from 'puppeteer-core';

const fixture = `
window.features=new URLSearchParams(location.search).has('limited')?['mat_view']:['mat_view','mat_view_all','mat_create','mat_edit','mat_receive','mat_invoice','mat_overreceive','mat_cancel','mat_correct','mat_auto','mat_price','mat_assign','mat_print','mat_classify','mat_export'];
window.item={id:'RICE',name:'أرز مصري',unit:'كجم',purchaseUnit:'كيس',purchaseToIssue:10,balance:20,minimumStock:5,openQuantity:100,pendingInvoiceQuantity:0,autoEnabled:false,targetStock:0,sections:['restaurant','concerts']};
window.otherItem={...window.item,id:'OIL42',name:'زيت نباتي',sections:[]};
window.request={id:'req_1',number:'MR-req_1',createdBy:'tester',createdAt:'2026-11-14T09:00:00Z',updatedAt:'2026-11-14T09:00:00Z',requestDate:'2026-11-14',source:'manual',state:'open',lastReceivedAt:null,notes:'',lines:[{barcode:'RICE',name:'أرز مصري',unit:'كجم',purchaseUnit:'كيس',purchaseToIssue:10,enteredUnit:'stock',enteredQuantity:100,requested:100,received:0,posted:0,cancelled:0,balanceAtRequest:20,minimumAtRequest:5}]};
window.receipts=[];window.actions=[];window.reads=[];window.printActions=[];window.excelActions=[];
window.fetch=async(path,options)=>{if(path.endsWith('/export')){window.excelActions.push(JSON.parse(options.body));return new Response('X'.repeat(2000),{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}})}window.printActions.push(JSON.parse(options.body));return new Response('%PDF-1.4 fixture',{headers:{'Content-Type':'application/pdf'}})};
window.materialGet=async path=>{window.reads.push(path);const q=new URL('http://localhost'+path).searchParams;if(q.has('employees'))return{employees:[{id:'worker',name:'أحمد محمد'}]};if(q.has('choices'))return{items:[window.item,window.otherItem]};if(q.has('suppliers'))return{names:['المورد المسجل']};if(q.has('id'))return{request:window.request,receipts:window.receipts,nextReceiptCursor:null,items:[window.item]};return{rows:[window.request],nextCursor:null}};
window.materialPost=async(path,body)=>{if(path.endsWith('/export'))return{requests:Array.from({length:25},(_,i)=>({id:'export_'+i}))};window.actions.push(body);await new Promise(r=>setTimeout(r,30));const input=body.input;if(body.action==='classify'){window.item.sections=body.sections;return{id:body.barcode}}if(body.action==='assign'){window.request.assignedTo=body.assignedTo;window.request.assignedToName=body.assignedTo?'أحمد محمد':null;return{id:body.id}}if(body.action==='create'){window.request={...window.request,id:input.operationId,number:'MR-'+input.operationId,requestDate:input.requestDate,notes:input.notes,section:input.section,assignedTo:input.assignedTo,assignedToName:input.assignedTo?'أحمد محمد':null,state:'open',lines:input.lines.map(l=>({...window.request.lines[0],barcode:l.barcode,name:l.barcode==='RICE'?window.item.name:window.otherItem.name,section:l.section,sections:window.item.sections,enteredUnit:l.enteredUnit,enteredQuantity:l.quantity,requested:l.quantity*(l.enteredUnit==='purchase'?10:1),received:0,posted:0}))};return{id:window.request.id}}
if(body.action==='receive'){const lines=input.lines.map(l=>({...window.request.lines[0],quantity:l.quantity*(l.enteredUnit==='purchase'?10:1)}));window.receipts=[{id:'receipt_1',requestId:body.id,state:'awaiting_invoice',receivedDate:input.receivedDate,createdAt:new Date().toISOString(),createdBy:'tester',supplierName:input.supplierName,lines}];window.request.lines[0].received=lines[0].quantity;window.request.state='awaiting_invoice';window.item.pendingInvoiceQuantity=lines[0].quantity;return{id:'receipt_1'}}
if(body.action==='invoice'){window.receipts[0]={...window.receipts[0],state:'posted',invoiceNumber:input.invoiceNumber,invoiceDate:input.invoiceDate,lines:window.receipts[0].lines.map(l=>({...l,priceBeforeVat:input.prices[0].priceBeforeVat}))};window.request.lines[0].posted=window.request.lines[0].received;window.request.state='completed';window.item.balance+=window.request.lines[0].posted;window.item.pendingInvoiceQuantity=0;return{id:'receipt_1'}}return{id:body.id||body.barcode};};`;
const mocks={
  '/contexts/AuthContext.tsx':`export const useAuth=()=>({appUser:{uid:'tester',role:'custom'},can:p=>p==='costs',feat:(p,k)=>p==='costs'&&window.features.includes(k)});`,
  '/lib/api.ts':`export const api={get:path=>window.materialGet(path),post:(path,body)=>window.materialPost(path,body)};`,
  '/lib/firebase.ts':`export const auth={currentUser:{getIdToken:async()=>'TEST'}};`,
  '/lib/download-file.ts':`export const downloadBlob=(blob,filename)=>{window.download={size:blob.size,type:blob.type,filename}};`,
  '/components/ui/toast.tsx':`export const useToast=()=>({showToast:(message,type)=>window.toast={message,type}});`,
};
const built=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`import React from 'react';import{createRoot}from'react-dom/client';import Page from '@/app/(dashboard)/admin/costs/material-requests/page';createRoot(document.getElementById('root')).render(<Page/>);`},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'fixture',setup(b){b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({resolveDir:process.cwd(),loader:'tsx',contents:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`}));b.onLoad({filter:/\.(ts|tsx)$/},args=>{const path=args.path.replaceAll('\\','/');const key=Object.keys(mocks).find(k=>path.endsWith(k));if(key)return{loader:'tsx',contents:mocks[key]}})}}]});
const css=await postcss([tailwind()]).process(await fs.readFile('app/globals.css','utf8'),{from:process.cwd()+'/app/globals.css'});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<html dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.css}</style><div id="root"></div><script>${fixture}</script><script>${built.outputFiles[0].text}</script></html>`)});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {
  const page=await browser.newPage(),errors=[];page.setDefaultTimeout(5000);await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);page.on('pageerror',e=>errors.push(e.message));
  const click=async text=>{await page.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.getClientRects().length&&b.textContent.includes(t)&&!b.disabled),{},text);await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.textContent.includes(t)&&!b.disabled).click(),text)};
  const control=async(text,value,select=false)=>{
    await page.waitForFunction(({text,value,select})=>{const label=[...(document.querySelector('form')?.querySelectorAll('label')??[])].find(l=>l.textContent.trim().startsWith(text));const field=label&&document.getElementById(label.htmlFor);return field&&!field.disabled&&(!select||[...field.options].some(o=>o.value===value));},{},{text,value,select});
    return page.evaluate(({text,value,select})=>{const form=document.querySelector('form');const label=[...form.querySelectorAll('label')].find(l=>l.textContent.trim().startsWith(text));if(!label)throw Error('missing label '+text);const field=document.getElementById(label.htmlFor);if(select){field.value=value;field.dispatchEvent(new Event('change',{bubbles:true}))}else{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}))}},{text,value,select});
  };
  await fs.mkdir('tmp/material-requests',{recursive:true});
  for(const width of[1280,768,390,320]){
    await page.setViewport({width,height:width===320?568:width===390?844:1000,hasTouch:width<600,isMobile:width<600});await page.goto(`http://127.0.0.1:${server.address().port}/`);await click('طلب مواد جديد');await control('قسم المواد التي ستضيفها','contracts',true);
    await page.waitForSelector('[role="combobox"]:not([disabled])');await page.click('[role="combobox"]');await page.waitForSelector('[role="option"]');assert.equal(await page.$$eval('[role="option"]',es=>es.length),2);
    await control('بحث واختيار مادة','٤٢');await page.waitForFunction(()=>document.querySelector('[role="listbox"]').textContent.includes('OIL42'));assert.equal(await page.$$eval('[role="option"]',es=>es.length),1);
    await control('بحث واختيار مادة','غير موجود');await page.waitForFunction(()=>document.body.textContent.includes('لا توجد مواد مطابقة'));await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');assert.equal(await page.evaluate(()=>window.actions.length),0);
    await control('بحث واختيار مادة','ارز');await page.waitForSelector('[role="option"]');await page.screenshot({path:`tmp/material-requests/search-picker-${width}.png`});
    if(width<600)await page.tap('[role="option"]');else await page.keyboard.press('Enter');
    await click('إضافة');await control('كمية أرز','٢');assert.equal(await page.$eval('form label[for^="وحدة-طلب"]',label=>document.getElementById(label.htmlFor).value),'purchase');
    for(const destination of ['restaurant','concerts','general','restaurant']){await control('قسم المواد التي ستضيفها',destination,true);assert.equal(await page.$eval('form [data-latin-field="number"]',e=>e.value),'2');}
    await page.click('[role="combobox"]');await control('بحث واختيار مادة','RICE');await page.waitForFunction(()=>document.body.textContent.includes('لا توجد مواد مطابقة'));await page.keyboard.press('Escape');assert.ok(await page.$('form'));await page.screenshot({path:`tmp/material-requests/request-form-${width}.png`});await control('توجيه الطلب','worker',true);
    assert.ok((await page.$eval('form',e=>e.textContent)).includes('طلب مفتوح:'));
    const summary=await page.waitForSelector('form [aria-label^="ملخص "]');
    await summary.evaluate(node=>node.scrollIntoView({block:'center'}));
    assert.ok(await summary.evaluate(node=>{
      const {left,right}=node.getBoundingClientRect();
      return left>=0 && right<=innerWidth && node.scrollWidth<=node.clientWidth+1 &&
        [...node.querySelectorAll('span')].every(span=>{
          const rect=span.getBoundingClientRect();
          return rect.left>=left-1 && rect.right<=right+1;
        });
    }), 'The stock summary and open-order warning should fit without horizontal scrolling');
    await page.screenshot({path:`tmp/material-requests/summary-${width}.png`});
    assert.equal(await page.$eval('form [data-latin-field="number"]',e=>e.value),'2');
    await page.evaluate(()=>document.querySelector('button[aria-label="إغلاق"]').click());await page.waitForSelector('[role="alertdialog"]');await click('متابعة التعديل');assert.equal(await page.$eval('form [data-latin-field="number"]',e=>e.value),'2');
    await click('حفظ');await page.waitForFunction(()=>window.actions.some(a=>a.action==='create'));await page.waitForFunction(()=>!document.querySelector('form'));
    const created=await page.evaluate(()=>window.actions.find(a=>a.action==='create'));assert.equal(created.input.lines[0].quantity,2);assert.equal(created.input.lines[0].enteredUnit,'purchase');
    assert.equal(created.input.section,'restaurant');assert.equal(created.input.lines[0].section,'contracts');assert.equal(created.input.assignedTo,'worker');
    await click('طباعة PDF');await page.waitForFunction(()=>!!window.download);assert.deepEqual(await page.evaluate(()=>window.printActions[0]),{id:created.input.operationId});assert.equal(await page.evaluate(()=>window.download.type),'application/pdf');
    await click('توجيه الطلب');await control('الموظف الموجّه إليه','',true);await click('حفظ');await page.waitForFunction(()=>window.actions.some(a=>a.action==='assign')&&!document.querySelector('form'));assert.equal(await page.evaluate(()=>window.actions.find(a=>a.action==='assign').assignedTo),null);
    await click('تسجيل وصول مواد');await control('المورد','المورد المسجل',true);await control('الواصل من','2');await control('وحدة استلام','purchase',true);await page.screenshot({path:`tmp/material-requests/receive-${width}.png`});await click('حفظ الوصول بانتظار الفاتورة');await page.waitForFunction(()=>window.receipts.length===1&&!document.querySelector('form'));
    const received=await page.evaluate(()=>window.actions.find(a=>a.action==='receive'));assert.equal('invoice'in received.input,false);assert.equal(await page.evaluate(()=>window.item.balance),20);
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');await page.screenshot({path:`tmp/material-requests/pending-${width}.png`});await click('إضافة الفاتورة واعتماد الكمية');await control('رقم الفاتورة','INV-123');await control('سعر كيس','120');await click('اعتماد الفاتورة وإضافة المخزون');await page.waitForFunction(()=>window.request.state==='completed'&&!document.querySelector('form'));assert.equal(await page.evaluate(()=>window.item.balance),40);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.evaluate(()=>document.querySelector('button[aria-label="إغلاق"]').click());await click('PDF مجمّع');await page.waitForSelector('select[id="قسم-الطلبات"]');await page.select('select[id="قسم-الطلبات"]','concerts');await click('تنزيل PDF مجمّع');await page.waitForFunction(()=>window.printActions.length===2);assert.equal(await page.evaluate(()=>window.printActions[1].section),'concerts');
    await click('الطلب التلقائي');await control('المادة','RICE',true);
    await control('البحث في المواد','زيت');
    assert.equal(await page.$('input[role="switch"]'),null,'A filtered-out policy must not remain active');
    await control('البحث في المواد','أرز');await control('المادة','RICE',true);await page.click('input[role="switch"]');await control('الحد الأدنى','5');await control('الرصيد المستهدف','100');await click('حفظ');await page.waitForFunction(()=>window.actions.some(a=>a.action==='policy')&&!document.querySelector('form'));const policy=await page.evaluate(()=>window.actions.find(a=>a.action==='policy'));assert.deepEqual(policy.input,{enabled:true,minimumStock:5,targetStock:100});
    await click('أقسام المواد');await control('المادة المراد تصنيفها','RICE',true);await page.waitForSelector('fieldset input[type="checkbox"]',{timeout:5000});assert.equal(await page.$$eval('fieldset input:checked',es=>es.length),2);await page.$$eval('fieldset input',es=>es[2].click());await page.screenshot({path:`tmp/material-requests/classify-${width}.png`});await click('حفظ');await page.waitForFunction(()=>window.actions.some(a=>a.action==='classify')&&!document.querySelector('form'));assert.deepEqual(await page.evaluate(()=>window.actions.find(a=>a.action==='classify').sections),['restaurant','concerts','contracts']);
    await click('تصدير Excel');await page.waitForFunction(()=>document.body.textContent.includes('اختر أعمدة Excel'));await page.evaluate(()=>{const s=document.getElementById('الفترة-حسب');s.value='delivery';s.dispatchEvent(new Event('change',{bubbles:true}))});await click('إلغاء تحديد الأعمدة');
    await page.evaluate(()=>{for(const name of ['رقم الطلب','تاريخ الطلب','إجمالي الواصل حاليًا','المتبقي للتوريد حاليًا'])[...document.querySelectorAll('label')].find(l=>l.textContent.trim()===name).querySelector('input').click()});
    assert.equal(await page.$$eval('button',bs=>bs.find(b=>b.textContent.includes('تنزيل Excel')).disabled),true);await click('التحقق من الطلبات');await page.waitForFunction(()=>document.body.textContent.includes('25 طلبًا'));
    if(width<420)assert.ok(await page.$$eval('fieldset input[data-latin-field="date"]',fields=>fields.length===2&&fields.every(field=>field.clientWidth>160)),'Date inputs should show the whole date on a narrow phone');
    await page.screenshot({path:`tmp/material-requests/excel-dialog-${width}.png`});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.evaluate(()=>{const s=document.getElementById('الفترة-حسب');s.value='request';s.dispatchEvent(new Event('change',{bubbles:true}))});await page.waitForFunction(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('تنزيل Excel')).disabled);
    await page.evaluate(()=>{const s=document.getElementById('الفترة-حسب');s.value='delivery';s.dispatchEvent(new Event('change',{bubbles:true}))});await click('التحقق من الطلبات');await page.waitForFunction(()=>document.body.textContent.includes('25 طلبًا'));
    await click('تنزيل Excel');await page.waitForFunction(()=>window.excelActions.length===1);const exported=await page.evaluate(()=>window.excelActions[0]);assert.equal(exported.filters.basis,'delivery');assert.deepEqual(exported.columns,['number','requestDate','received','remaining']);assert.equal(exported.requestIds.length,25);assert.equal(exported.summary,false);assert.equal(exported.arrivals,false);
    // Exercise one saved request with independent departments and units in the same form.
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await click('طلب مواد جديد');
    for(const [department,barcode,name,quantity,unit] of [
      ['restaurant','RICE','أرز','1.15','purchase'],
      ['concerts','OIL42','زيت','3','stock'],
    ]){
      await control('قسم المواد التي ستضيفها',department,true);
      await page.waitForSelector('[role="combobox"]:not([disabled])');
      await page.click('[role="combobox"]:not([disabled])');
      await control('بحث واختيار مادة',barcode);
      await page.waitForFunction(code=>{
        const options=document.querySelectorAll('[role="option"]');
        return options.length===1 && options[0].textContent.includes(code);
      },{},barcode);
      if(width<600)await page.tap('[role="option"]');else await page.keyboard.press('Enter');
      await click('إضافة');
      await control('كمية '+name,quantity);
      if(unit==='stock')await control('وحدة طلب '+name,unit,true);
    }
    await click('حفظ');
    await page.waitForFunction(()=>window.actions.some(a=>a.action==='create')&&!document.querySelector('form'));
    assert.deepEqual(await page.evaluate(()=>window.actions.find(a=>a.action==='create').input.lines),[
      {barcode:'RICE',quantity:1.15,enteredUnit:'purchase',section:'restaurant'},
      {barcode:'OIL42',quantity:3,enteredUnit:'stock',section:'concerts'},
    ]);
    await page.goto(`http://127.0.0.1:${server.address().port}/?limited=1`);await page.waitForFunction(()=>document.body.textContent.includes('فتح الطلب'));assert.equal(await page.$$eval('button',bs=>bs.some(b=>b.textContent.includes('طلب مواد جديد')||b.textContent.includes('الطلب التلقائي')||b.textContent.includes('تصدير Excel'))),false);await page.evaluate(()=>window.dispatchEvent(new CustomEvent('material-request-open',{detail:'req_1'})));await page.waitForFunction(()=>document.body.textContent.includes('تفاصيل طلب المواد'));assert.equal(await page.$$eval('button',bs=>bs.some(b=>b.textContent.includes('تسجيل وصول مواد')||b.textContent.includes('تعديل الطلب'))),false);
  }
  assert.deepEqual(errors,[]);console.log('PASS: desktop/mobile unified material picker, all raw materials in every department, name/barcode/Arabic-digit search, touch and keyboard selection, no duplicate additions or accidental submit, department changes preserve quantities, scoped PDF, assignment, receipts, permissions and no page overflow.');
} finally {await browser.close();await new Promise(r=>server.close(r));}
