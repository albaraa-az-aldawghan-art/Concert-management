import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {build}from'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import puppeteer from 'puppeteer-core';
const fixture=`window.features=new URLSearchParams(location.search).has('limited')?['expenses_view']:['expenses_view','expenses_create','expenses_approve','expenses_void','expenses_settle','expenses_print','expenses_export'];window.actions=[];window.voucher=null;window.apiGet=async path=>{const q=new URL('http://localhost'+path).searchParams;if(q.has('types'))return{types:[{name:'عمال',kind:'labor'},{name:'أخرى',kind:'other'}]};if(q.has('choices'))return{rows:q.get('choices')==='invoices'?[{id:'invoice',name:'فاتورة المورد',date:'2026-11-21',amount:100}]:['a','b','c'].map((id,i)=>({id,name:'حفلة '+id,number:i+1,date:'2026-11-21'}))};return{rows:window.voucher?[window.voucher]:[],nextCursor:null}};window.apiPost=async(path,body)=>{window.actions.push(body);await new Promise(r=>setTimeout(r,50));if(body.action==='save'){const i=body.input,n=Math.round(i.amount*100),tax=i.vatMode==='inclusive'?n-Math.round(n/(1+i.vatRate/100)):i.vatMode==='exclusive'?Math.round(n*i.vatRate/100):0,gross=i.vatMode==='exclusive'?n+tax:n;window.voucher={...i,createdBy:'tester',id:body.id,revision:1,state:'draft',number:null,amount:n,gross,net:gross-tax,tax,refunded:0,allocations:(i.targetIds.length?i.targetIds:[i.department]).map((id,index)=>({id,name:'حفلة '+id,number:'',gross:Math.floor(gross/(i.targetIds.length||1))+(index<gross%(i.targetIds.length||1)?1:0),net:Math.floor(gross/(i.targetIds.length||1))+(index<gross%(i.targetIds.length||1)?1:0),tax:0})),events:[]};}if(body.action==='approve'){window.voucher={...window.voucher,revision:2,state:'posted',number:'PV-2026-000001',events:[{at:'2026-11-21',by:'tester',action:'approve',reason:'اعتماد'}]};}if(body.action==='settle'){window.voucher={...window.voucher,revision:3,refunded:10000,allocations:window.voucher.allocations.map(a=>a.id===body.input.target?{...a,gross:a.gross-10000,net:a.net-10000,settlement:'refunded'}:a)};}return{voucher:window.voucher}};window.fetch=async(path,opts)=>{window.pdfRequest={path,...opts};return new Response('%PDF-1.4 fixture',{headers:{'Content-Type':'application/pdf'}})};`;
const mocks={
 '/contexts/AuthContext.tsx':`export const useAuth=()=>({appUser:{uid:'tester',role:'custom'},can:p=>p==='finances',feat:(p,k)=>p==='finances'&&window.features.includes(k)});`,
 '/contexts/NavigationGuardContext.tsx':`const guard={register:g=>{window.guard=g;return()=>{}},request:a=>a(),requestLocal:a=>a()};export const useNavigationGuard=()=>guard;`,
 '/lib/api.ts':`export const api={get:p=>window.apiGet(p),post:(p,b)=>window.apiPost(p,b)};`,
 '/lib/firebase.ts':`export const db={};export const auth={currentUser:{getIdToken:async()=>'TEST'}};`,
 '/lib/download-file.ts':`export const downloadBlob=(blob,filename)=>window.download={size:blob.size,type:blob.type,filename};`,
};
const built=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`import React from'react';import{createRoot}from'react-dom/client';import{ActorsProvider}from'@/components/ui/actor';import Page from'@/app/(dashboard)/admin/finances/expenses/page';createRoot(document.getElementById('root')).render(<ActorsProvider><Page/></ActorsProvider>);`},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'fixture',setup(b){
  b.onResolve({filter:/^firebase\/firestore$/},args=>args.importer.endsWith('actor.tsx')?{path:args.path,namespace:'actors'}:undefined);
  b.onLoad({filter:/.*/,namespace:'actors'},()=>({loader:'js',contents:`
    export const collection=(_db,name)=>name;
    export const getDocs=async name=>({docs:name==='users'?[{id:'tester',data:()=>({name:'منشئ تجريبي',role:'employee'})}]:[]});
  `}));
  b.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({resolveDir:process.cwd(),loader:'tsx',contents:`import React from'react';export default function Link({children,...p}){return <a {...p}>{children}</a>}`}));b.onLoad({filter:/\.(ts|tsx)$/},args=>{const p=args.path.replaceAll('\\','/'),key=Object.keys(mocks).find(k=>p.endsWith(k));if(key)return{loader:'tsx',contents:mocks[key]}})}}]});
const css=await postcss([tailwind()]).process(await fs.readFile('app/globals.css','utf8'),{from:process.cwd()+'/app/globals.css'});
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html;charset=utf-8');res.end(`<html dir="rtl"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.css}</style><div id="root"></div><script>${fixture}</script><script>${built.outputFiles[0].text}</script></html>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await puppeteer.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
const click=async text=>{await page.waitForFunction(t=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes(t)&&!b.disabled),{},text);await page.evaluate(t=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(t)&&!b.disabled).click(),text)};
const field=async(text,value)=>{await page.evaluate(({text,value})=>{const matches=selector=>[...document.querySelectorAll(selector)].find(l=>l.textContent.trim().startsWith(text)),l=matches('form label')||matches('label'),e=l?.querySelector('input,select,textarea');if(!e)throw Error('missing field '+text);Object.getOwnPropertyDescriptor(e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,value);e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input',{bubbles:true}));},{text,value});};
await fs.mkdir('tmp/expense-vouchers',{recursive:true});
for(const width of[1280,390]){
  await page.setViewport({width,height:1000});await page.goto(`http://127.0.0.1:${server.address().port}/`);await click('إنشاء سند صرف');await field('اسم المستلم','مستلم تجريبي');await field('نوع المصروف','عمال');await field('تصنيف التكلفة','labor');await field('القسم','concerts');await page.waitForFunction(()=>[...document.querySelectorAll('label')].some(l=>l.textContent.includes('حفلة a')));
  await field('المبلغ (ريال)','٥٠٠');await page.waitForFunction(()=>document.querySelector('input[data-latin-field="number"]').value==='500');
  for(const name of['حفلة a','حفلة b','حفلة c'])await page.evaluate(name=>[...document.querySelectorAll('label')].find(l=>l.textContent.includes(name)).querySelector('input[type=checkbox]').click(),name);
  await page.waitForFunction(()=>document.querySelector('form').textContent.includes('166.67')&&document.querySelector('form').textContent.includes('166.66'));
  await field('مصدر المصروف','inventory');await page.waitForFunction(()=>[...document.querySelectorAll('option')].some(o=>o.value==='invoice'));await field('فاتورة الوارد المعتمدة','invoice');
  assert.equal(await page.$$eval('form input[type=checkbox]:checked',es=>es.length),3);assert.equal(await page.$eval('input[data-latin-field="number"]',e=>e.value),'100');
  await field('مصدر المصروف','direct');await field('المبلغ (ريال)','500');await page.waitForFunction(()=>document.querySelector('form').textContent.includes('166.66'));
  assert.equal(await page.evaluate(()=>window.guard.dirty),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.evaluate(()=>document.getAnimations().forEach(a=>a.finish()));await page.screenshot({path:`tmp/expense-vouchers/create-${width}.png`});
  await page.click('[aria-label="إغلاق"]');await page.waitForSelector('[role="alertdialog"]');await click('متابعة التعديل');assert.equal(await page.$eval('input[data-latin-field="number"]',e=>e.value),'500');
  await click('حفظ مسودة السند');await page.waitForFunction(()=>window.voucher?.state==='draft');await page.waitForFunction(()=>!document.querySelector('form'));assert.equal(await page.evaluate(()=>window.actions.filter(a=>a.action==='approve').length),0);
  await page.waitForFunction(()=>document.body.innerText.includes('منشئ السند')&&document.body.innerText.includes('منشئ تجريبي'));
  await click('اعتماد الصرف المدفوع');await page.waitForFunction(()=>window.voucher.state==='posted');await page.waitForFunction(()=>document.body.textContent.includes('PV-2026-000001'));
  assert.equal(await page.evaluate(()=>{const summary=document.querySelector('[aria-label="بيانات سند الصرف"]'),distribution=document.querySelector('[aria-label="توزيع السند"]');return !!summary&&!!distribution&&['تاريخ السند','طريقة الدفع','المبلغ الأصلي','الصافي','الضريبة'].every(label=>summary.textContent.includes(label))&&getComputedStyle(distribution.querySelector('.overflow-y-auto')).maxHeight==='256px'}),true);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('[aria-label="مبالغ السند"] > div')].length===3&&[...document.querySelectorAll('[aria-label="مبالغ السند"] > div')].every(cell=>{const heading=cell.querySelector('span').getBoundingClientRect(),amount=cell.querySelector('b').getBoundingClientRect(),box=cell.getBoundingClientRect();return Math.abs((heading.left+heading.right)/2-(amount.left+amount.right)/2)<1&&amount.left>=box.left&&amount.right<=box.right})),true);
  await page.evaluate(()=>document.getAnimations().forEach(a=>a.finish()));await page.screenshot({path:`tmp/expense-vouchers/approved-${width}.png`});
  await click('تنزيل سند PDF');await page.waitForFunction(()=>!!window.download);assert.equal(await page.evaluate(()=>window.download.filename),'PV-2026-000001.pdf');
  await click('تسوية مصروف عند إلغاء حفلة');await field('الحفلة','a');await field('المعالجة','refunded');await field('المسترد الفعلي','100');await field('السبب','استرداد فعلي بعد إلغاء الحفلة');await click('تأكيد المعالجة');await page.waitForFunction(()=>window.voucher.refunded===10000);
  assert.equal(await page.evaluate(()=>window.actions.find(a=>a.action==='settle').input.amount),100);
  await page.evaluate(()=>{const original=window.apiPost;window.apiPost=async(path,body)=>body.action==='void'?{voucher:window.voucher={...window.voucher,state:'void',revision:4}}:original(path,body)});
  await click('إلغاء قيد خاطئ');await field('السبب','تصحيح قيد');await click('تأكيد المعالجة');await page.waitForFunction(()=>document.querySelector('[role="note"]')?.textContent.includes('ملغى بقيد عكسي'));
  assert.equal(await page.evaluate(()=>{const note=document.querySelector('[role="note"]').getBoundingClientRect(),money=document.querySelector('[aria-label="مبالغ السند"]').getBoundingClientRect();return note.top>=money.bottom&&note.width>0}),true);
  await page.screenshot({path:`tmp/expense-vouchers/void-${width}.png`});
  await page.goto(`http://127.0.0.1:${server.address().port}/?limited=1`);await page.waitForFunction(()=>document.body.textContent.includes('سجل السندات'));assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.includes('إنشاء سند صرف'))),false);
  await page.evaluate(()=>{window.filterQueries=[];const original=window.apiGet;window.apiGet=path=>{window.filterQueries.push(path);return original(path)}});
  await field('القسم','concerts');await field('نوع المصروف','حلى');await field('طريقة الدفع','bank_transfer');await field('حالة السند','posted');
  await page.waitForFunction(()=>window.filterQueries.some(path=>{const q=new URL('http://localhost'+path).searchParams;return q.get('department')==='concerts'&&q.get('type')==='حلى'&&q.get('method')==='bank_transfer'&&q.get('state')==='posted'}));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}
assert.deepEqual(errors,[]);console.log('Voucher UI passed at 1280/390px: create control, Arabic-to-Latin input, exact shares, dirty exit, draft before approval, PDF download, refund flow, and restricted employee controls.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
