// Run after npm run build. Use a fresh browser with no sign-in or outside traffic.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import next from "next";
import puppeteer from "puppeteer-core";

const app = next({dev:false, hostname:"127.0.0.1"});
await app.prepare();
const server=createServer(app.getRequestHandler());
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try {
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on("request",request=>{
    const url=new URL(request.url());
    if(url.origin===origin||["data:","blob:"].includes(url.protocol))void request.continue();
    else void request.abort();
  });
  for(const [route,width] of [["/login",320],["/",390],["/admin/finances/receipts",390],["/admin/finances/expenses",1440],["/admin/costs/material-requests",768],["/kitchen",390],["/warehouse-manager",1024],["/supervisor",390],["/employee",390]]){
    await page.setViewport({width,height:800,isMobile:width<768,hasTouch:width<768});
    const response=await page.goto(origin+route,{waitUntil:"domcontentloaded"});
    assert.equal(response.status(),200,route);
    await page.waitForFunction(()=>location.pathname==="/login"&&document.querySelector("input[type=password]"),{timeout:10000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,route);
    assert.deepEqual(errors,[]);
    console.log("Guest",route,width,"OK");
  }
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await app.close();
}
