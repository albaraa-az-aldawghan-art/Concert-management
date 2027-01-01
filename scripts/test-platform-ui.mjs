// Offline UI sweep. Real page components, layouts and styles with isolated data and navigation.
import {build} from 'esbuild';
import postcss from 'postcss';
import tailwind from '@tailwindcss/postcss';
import {createServer} from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import {auth, firestore, navigation, prepareFixtures} from './platform-fixtures.mjs';
import {checkMobile} from './platform-mobile.mjs';
import {snapshot} from './platform-snapshot.mjs';

// --dark: نفس الفحص بالوضع الداكن (الاختيار محفوظ كما يحفظه زر الترويسة)
const dark=process.argv.includes('--dark');
const output=dark?'tmp/platform-qa-dark':'tmp/platform-qa';
await fs.mkdir(output,{recursive:true});
const pages=(await fs.readdir('app',{recursive:true})).filter(f=>path.basename(f)==='page.tsx').map(f=>{
  const file=f.replaceAll('\\','/');
  const route=('/'+file).replace(/\/\([^)]+\)/g,'').replace(/\/page\.tsx$/,'').replace(/\[.*?\]/g,'demo')||'/';
  return {file,route};
});
const mocks = {
  'firebase/firestore':firestore, 'next/navigation':navigation,
  'next/link':'export default function Link({prefetch,replace,scroll,...props}) {return <a {...props}/>}',
  'next/dynamic':'export default () => () => <div data-map/>',
  'next/image':'export default function Image({fill,priority,unoptimized,...props}) {return <img {...props}/>}',
};
const entry=`
  import {createRoot} from 'react-dom/client';
  import Dashboard from '@/app/(dashboard)/layout';
  import Admin from '@/app/(dashboard)/admin/layout';
  import {Providers} from '@/app/providers';
  ${pages.map(({file},i)=>'import Page'+i+' from "@/app/'+file+'";').join('\n')}
  const Page={${pages.map(({route},i)=>JSON.stringify(route)+':Page'+i).join(',')}}[location.pathname];
  let content=<Page/>;
  if(location.pathname.startsWith('/admin'))content=<Admin>{content}</Admin>;
  if(${JSON.stringify(pages.filter(p=>p.file.startsWith('(dashboard)')).map(p=>p.route))}.includes(location.pathname))content=<Dashboard>{content}</Dashboard>;
  createRoot(document.getElementById('app')).render(<Providers>{content}</Providers>);
`;
const bundle=await build({stdin:{contents:entry,loader:'tsx',resolveDir:process.cwd()},bundle:true,format:'iife',
  write:false,outdir:output,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  loader:{'.png':'dataurl','.svg':'dataurl','.module.css':'local-css'},
  plugins:[{name:'offline',setup(b){
    b.onResolve({filter:/^(firebase\/firestore|next\/(link|navigation|image|dynamic))$/},({path})=>({path,namespace:'mock'}));
    b.onLoad({filter:/.*/,namespace:'mock'},({path})=>({contents:mocks[path],loader:'tsx',resolveDir:process.cwd()}));
    b.onLoad({filter:/[\\/]contexts[\\/]AuthContext\.tsx$/},()=>({contents:auth+'; export const AuthProvider=({children})=>children;',loader:'tsx'}));
    b.onLoad({filter:/[\\/]lib[\\/]firebase\.ts$/},()=>({contents:"export const auth={currentUser:{uid:'demo',getIdToken:async()=>'TEST'},authStateReady:async()=>{}},db={};export default {};"}));
  }}]});
const css=await postcss([tailwind()]).process(await fs.readFile('app/globals.css','utf8'),{from:path.resolve('app/globals.css')});
// app/layout.tsx يستورد ملف الوضع الداكن بعد globals.css
const darkCss=await postcss([tailwind()]).process(await fs.readFile('app/theme-dark.css','utf8'),{from:path.resolve('app/theme-dark.css')});
const assets=new Map([['/bundle.js', ['application/javascript',bundle.outputFiles.find(f=>f.path.endsWith('.js')).contents]],['/logo.jpg',['image/jpeg',await fs.readFile('public/logo.jpg')]]]);
let fonts='';
for(const weight of [400,700])for(const subset of ['arabic','latin']){
  const file='cairo-'+subset+'-'+weight+'-normal.woff2';
  assets.set('/'+file,['font/woff2',await fs.readFile('node_modules/@fontsource/cairo/files/'+file)]);
  fonts+='@font-face{font-family:Cairo;font-weight:'+weight+';src:url(/'+file+') format("woff2");unicode-range:'+(subset==='latin'?'U+0000-00FF':'U+0600-06FF,U+0750-077F,U+08A0-08FF,U+FB50-FDFF,U+FE70-FEFF')+'}';
}
assets.set('/style.css',['text/css',css.css+darkCss.css+(bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'')+fonts]);
const html='<!doctype html><html lang="ar-SA-u-ca-gregory-nu-latn" dir="rtl" class="h-full'+(dark?' dark':'')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"></head><body class="h-full bg-slate-50 antialiased"><div id="app"></div><script src="/bundle.js"></script></body></html>';
const server=createServer((req,res)=>{
  const [type,body]=assets.get(req.url)||['text/html',html];
  res.writeHead(200,{'Content-Type':type,'Cache-Control':type==='text/html'?'no-cache':'max-age=3600','Content-Security-Policy':"default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'none'"});
  res.end(body);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const results=[];
const queue=pages.filter(({route})=>!process.env.QA_FILTER||new RegExp(process.env.QA_FILTER).test(route));
const viewport=(width,height)=>({width,height,isMobile:width<1024,hasTouch:width<1024,deviceScaleFactor:1});
let browser;
try{
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  async function sweep(){
    const page=await browser.newPage();
    await page.evaluateOnNewDocument(prepareFixtures);
    if(dark)await page.evaluateOnNewDocument(()=>{try{localStorage.setItem('alfarij-theme','dark')}catch{/* about:blank */}});
    const errors=new Set();
    page.on('pageerror',error=>errors.add(error.message));
    while(queue.length){
      const {route}=queue.shift();
      const name=route.replaceAll('/','-').slice(1)||'home';
      errors.clear();
      await page.setViewport(viewport(320,640));
      await page.goto(origin+route);
      for(const [width,height] of [[320,640],[375,667],[390,844],[430,932],[768,1024],[1024,768],[1440,900],[1920,1080]]){
        await page.setViewport(viewport(width,height));
        await page.evaluate(async delay=>{await new Promise(r=>setTimeout(r,delay));await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));},width===320||width===1024?180:30);
        const metrics=await page.evaluate(()=>{
          const main=document.querySelector('main')||document.body;
          const text=main.innerText.trim();
          const overflow=document.documentElement.scrollWidth-document.documentElement.clientWidth;
          const elements=[...main.querySelectorAll('*')].filter(el=>{
            const rect=el.getBoundingClientRect();
            if(rect.width<2||rect.left>=-1&&rect.right<=document.documentElement.clientWidth+1)return false;
            for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement)if(getComputedStyle(p).overflowX!=='visible')return false;
            return true;
          }).slice(0,4).map(e=>[e.tagName,String(e.className).slice(0,100),e.textContent.slice(0,30)]);
          const invalid=text.match(/\b(?:undefined|NaN|Infinity|Invalid Date)\b|\[object Object\]/)?.[0];
          return {overflow,elements,invalid,preview:text.slice(0,120),destination:window.destination,empty:!text&&!window.destination};
        });
        const bad=!!metrics.invalid||metrics.empty||metrics.overflow>1||metrics.elements.length>0||errors.size>0||(route==='/'&&metrics.destination!=='/admin');
        results.push({route,width,...metrics,errors:[...errors],bad});
        if(width===390||width===1440||bad)await page.screenshot({path:output+'/'+name+'-'+width+'.png'});
      }
    }
    await page.close();
  }
  // QA_SNAPSHOT=ملف: لقطة سلوك الصفحات المختارة بدل الفحص العام (scripts/platform-snapshot.mjs)
  if(process.env.QA_SNAPSHOT){await snapshot(browser,origin,prepareFixtures,queue.map(p=>p.route),process.env.QA_SNAPSHOT);queue.length=0;}
  else if(!process.argv.includes('--mobile-only'))await Promise.all([sweep(),sweep(),sweep()]);
  if(results.length){
    await fs.writeFile(output+'/report.json',JSON.stringify(results,null,2));
    const bad=results.filter(m=>m.bad);
    console.log(results.length+' checks, '+bad.length+' failures');
    for(const route of new Set(bad.map(r=>r.route))){
      const group=bad.filter(r=>r.route===route);
      console.log(route,group.map(r=>r.width).join(','),group[0].errors.join(','),group[0].invalid||group[0].elements[0]||'');
    }
    if(bad.length)process.exitCode=1;
  }
  if(!process.env.QA_SNAPSHOT)await checkMobile(browser,origin,prepareFixtures,output);
}finally{await browser?.close();server.close();}
