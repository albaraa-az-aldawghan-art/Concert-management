// Real report components and permission resolver. All reads are isolated fixtures.
import assert from "node:assert/strict";
import { build } from "esbuild";
import puppeteer from "puppeteer-core";
import { createServer } from "node:http";

const fixtures = {
  "/contexts/AuthContext.tsx": `
    import { canAccess, canFeature } from "@/lib/permissions";
    const params = new URLSearchParams(location.search);
    const appUser = {role: params.has("admin") ? "admin" : "custom"};
    const role = {permissions: params.has("denied") ? {} : {[params.get("page")]: params.getAll("allow")}};
    export const useAuth = () => ({appUser, can: p => canAccess(appUser, role, p),
      feat: (p,k) => canFeature(appUser, role, p, k)});
  `,
  "/contexts/SystemContext.tsx": "export const useSystem = () => ({feature: () => true, loading: false});",
  "/lib/firebase.ts": "export const auth = {}, db = {};",
  "/lib/api.ts": "export const api = {get: async () => {window.reads++; return {rows: []}}};",
  "/lib/firestore/concerts.ts": `
    import { Timestamp } from "firebase/firestore";
    export async function getConcerts() {
      window.reads++;
      const date = Timestamp.now();
      return [{date, id:"active", name:"العميل النشط", price:11500, vatRate:15, deposit:1289, internalItemsValue:777, status:"confirmed"},
        {date, id:"old", name:"حفلة ملغاة", status:"cancelled", refundAmount:456}];
    }
  `,
  "/lib/firestore/costs.ts": `
    const now = new Date();
    const dispenseDate = [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),"01"].join("-");
    export async function getCostOutgoing(){
      window.reads++;
      return [{id:"raw", concertId:"active",totalCost:1234},
        {id:"restaurant",channel:"restaurant",itemName:"صنف خاص",departmentName:"قسم خاص",dispenseDate,
         itemBarcode:"CODE123",quantity:10,unit:"كيس",createdBy:"tester",totalCost:3421}];
    }
    export const getCostDamages = async () => [{totalCost:989}];
    export const getCostSettings = async () => ({units:[],departments:[]});
    export const getCostItems = async () => [];
  `,
  "/lib/firestore/expenses.ts": "export const getAllExpenses=async()=>[], expenseNetAmount=()=>0;",
  "/lib/firestore/sales.ts": "export const getSectionsOfChannel=async()=>[];",
  "/components/ui/toast.tsx": "export const useToast=()=>({showToast:()=>{}});",
  "/components/ui/actor.tsx": "export const Actor=()=> <span>موظف خاص</span>;",
};

const bundle = await build({
  stdin: {loader:"tsx", resolveDir:process.cwd(), contents:`
    import { createRoot } from "react-dom/client";
    import Profit from "@/app/(dashboard)/admin/profitability/page";
    import Restaurant from "@/app/(dashboard)/admin/restaurant/page";
    window.reads = 0;
    createRoot(document.getElementById("root")).render(new URLSearchParams(location.search).get("page")==="profitability"?<Profit/>:<Restaurant/>);
  `},
  bundle:true, write:false, jsx:"automatic", define:{"process.env.NODE_ENV":'"production"'},
  plugins:[{name:"report-fixtures", setup(b){
    b.onResolve({filter:/^next\/link$/},()=>({path:"link",namespace:"fixture"}));
    b.onLoad({filter:/.*/,namespace:"fixture"},()=>({loader:"tsx",contents:"export default props => <a {...props}/>",resolveDir:process.cwd()}));
    b.onLoad({filter:/\.tsx?$/},({path})=>{
      const key = Object.keys(fixtures).find(k=>path.replaceAll("\\","/").endsWith(k));
      if(key)return {loader:"tsx",contents:fixtures[key],resolveDir:process.cwd()};
    });
  }}],
});
const server = createServer((req,res)=>{
  res.writeHead(200, {"Content-Security-Policy":"connect-src 'none'", "Content-Type":req.url==="/main.js"?"application/javascript":"text/html;charset=utf-8"});
  res.end(req.url==="/main.js"?bundle.outputFiles[0].contents:'<!doctype html><html dir="rtl"><div id="root"></div><script src="/main.js"></script>');
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
let browser;
try {
  browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe"});
  const page=await browser.newPage(), errors=[];
  page.setDefaultTimeout(5000);
  page.on("pageerror",e=>errors.push(e.message));
  const tests={
    profitability:{pf_revenue:["11,500","10,000","1,289","456"],pf_costs:["1,234","989"],pf_profit:["8,766","88%"],pf_internal:["777"]},
    restaurant:{rf_by_dept:["قسم خاص"],rf_by_item:["صنف خاص","CODE123"],rf_ops:["موظف خاص"]},
  };
  let checks=0;
  for (const [report,fields] of Object.entries(tests)){
    const permissions=Object.keys(fields);
    for (const selection of ["denied", "admin", ...Array.from({length:2**permissions.length},(_,n)=>permissions.filter((_,i)=>n&(1<<i)))]){
      const query=new URLSearchParams({page:report});
      if(Array.isArray(selection))selection.forEach(f=>query.append("allow",f));
      else query.set(selection,"1");
      await page.goto("http://127.0.0.1:"+server.address().port+"/?"+query);
      const marker=selection==="denied"?"غير مصرح":report==="profitability"?"العميل النشط":"3,421";
      await page.waitForFunction(text=>document.body.innerText.includes(text),{},marker);
      checks++;
      if(selection==="denied"){
        assert.equal(await page.evaluate(()=>window.reads),0);
        continue;
      }
      const allowed=selection==="admin"?permissions:selection;
      const visible=()=>page.evaluate(()=>document.body.innerText);
      function check(text){
        for(const [key,values] of Object.entries(fields))for(const value of values){
          assert.equal(text.includes(value),allowed.includes(key),query+" / "+value);
        }
      }
      check(await visible());
      if(report==="profitability"){
        await page.click("tbody tr");
        if(allowed.length)await page.waitForSelector('button[aria-label="إغلاق"]');
        else assert.equal(await page.$('button[aria-label="إغلاق"]'),null);
        check(await visible());
      }
    }
  }
  assert.deepEqual(errors,[]);
  console.log("PASS",checks,"report views including every custom field combination, blocked pages and admin access");
}finally{
  await browser?.close();
  server.close();
}
