import assert from "node:assert/strict";
import type { Firestore } from "firebase-admin/firestore";

export function voucherFixture(){
  const records=new Map<string,Record<string,unknown>>();let number=0;
  const snap=(path:string)=>({id:path.split("/").at(-1)!,ref:ref(path),exists:records.has(path),data:()=>records.get(path)});
  const ref=(path:string)=>({path,id:path.split("/").at(-1)!,get:async()=>snap(path),set:async(data:Record<string,unknown>)=>{records.set(path,data)},update:async(data:Record<string,unknown>)=>{records.set(path,{...records.get(path),...data})},delete:async()=>{records.delete(path)}});
  function query(name:string,filters:[string,string,unknown][]=[],orders:[string,string][]=[],limit=Infinity,after:unknown[]=[]):unknown {
    return {path:name,select:()=>query(name,filters,orders,limit,after),doc:(id=`auto_${++number}`)=>ref(`${name}/${id}`),where:(field:string,op:string,value:unknown)=>query(name,[...filters,[field,op,value]],orders,limit,after),orderBy:(field:unknown,dir="asc")=>query(name,filters,[...orders,[typeof field==="string"?field:"__name__",dir]],limit,after),limit:(n:number)=>query(name,filters,orders,n,after),startAfter:(...v:unknown[])=>query(name,filters,orders,limit,v),get:async()=>{
      let list=[...records].filter(([p])=>p.startsWith(name+"/")&&p.split("/").length===2).map(([p])=>snap(p));
      const val=(d:ReturnType<typeof snap>,field:string)=>field==="__name__"?d.id:d.data()?.[field];
      list=list.filter(d=>filters.every(([f,op,v])=>op==="=="?val(d,f)===v:op==="array-contains"?(val(d,f) as unknown[]|undefined)?.includes(v):op===">="?String(val(d,f))>=String(v):op==="<="?String(val(d,f))<=String(v):false));
      list.sort((a,b)=>{for(const [f,dir]of orders){const x=val(a,f),y=val(b,f);if(x!==y)return(String(x)<String(y)?-1:1)*(dir==="desc"?-1:1)}return 0});
      if(after.length)list=list.filter(d=>{for(let i=0;i<orders.length;i++){const x=val(d,orders[i][0]),y=after[i];if(x!==y)return orders[i][1]==="desc"?String(x)<String(y):String(x)>String(y)}return false});
      const docs=list.slice(0,limit);return{docs,size:docs.length,empty:!docs.length};
    }};
  }
  let queue=Promise.resolve();
  const db={collection:query,getAll:async(...refs:ReturnType<typeof ref>[])=>refs.map(r=>snap(r.path)),runTransaction:<T>(fn:(tx:unknown)=>Promise<T>)=>{
    const run=queue.then(async()=>{const writes:(()=>void)[]=[];let writing=false;
      const tx={get:async(r:ReturnType<typeof ref>)=>{assert.equal(writing,false,"all reads before financial writes");return r.path.split("/").length===2?snap(r.path):r.get()},set:(r:ReturnType<typeof ref>,d:Record<string,unknown>)=>{writing=true;writes.push(()=>{records.set(r.path,d)})},update:(r:ReturnType<typeof ref>,d:Record<string,unknown>)=>{writing=true;writes.push(()=>{assert.ok(records.has(r.path));records.set(r.path,{...records.get(r.path),...d})})},delete:(r:ReturnType<typeof ref>)=>{writing=true;writes.push(()=>{records.delete(r.path)})}};
      const result=await fn(tx);writes.forEach(w=>w());return result;});queue=run.then(()=>undefined,()=>undefined);return run;
  }} as unknown as Firestore;
  records.set("expense_settings/config",{types:[{name:"عمال",kind:"labor"}]});
  for(const id of["a","b","c"])records.set("concerts/"+id,{name:"حفلة "+id,clientName:"عميل "+id,status:"confirmed",concertNumber:id.charCodeAt(0),vatRate:5});
  records.set("contracts/contract",{name:"عقد المدارس",status:"active",terms:[]});
  return{db,records};
}
