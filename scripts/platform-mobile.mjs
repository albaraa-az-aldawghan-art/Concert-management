import assert from 'node:assert/strict';

// Exercise actual touch events, including scroll-to-save and failed draft submission.
export async function checkMobile(browser, origin, prepare, output) {
  const page = await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.evaluateOnNewDocument(prepare);
  async function tap(text, parent='main'){
    const button = await page.waitForFunction((text,root)=>[...document.querySelectorAll(root+' button')].find(el=>el.textContent.trim()===text&&!el.disabled&&el.offsetWidth),{},text,parent);
    await button.asElement().tap();
    await button.dispose();
  }
  async function visit(route){
    await page.goto(origin+route);
    await page.waitForSelector('main h1');
  }
  const dialog='[data-modal-panel]';
  const settle=()=>page.evaluate(async()=>{await document.fonts.ready;document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).forEach(a=>a.finish());await new Promise(r=>requestAnimationFrame(r));});
  async function panel(name,width){
    await page.waitForSelector(dialog);
    await settle();
    assert.doesNotMatch(await page.$eval(dialog,el=>el.innerText),/\b(?:undefined|NaN|Infinity|Invalid Date)\b|\[object Object\]/,name);
    const metrics=await page.$eval(dialog,el=>{
      const r=el.getBoundingClientRect();
      return {left:r.left,right:r.right,bottom:r.bottom,top:r.top,height:innerHeight,overflow:el.scrollWidth-el.clientWidth};
    });
    assert.ok(metrics.left>=-1&&metrics.right<=width+1&&metrics.top>=-1&&metrics.bottom<=metrics.height+1&&metrics.overflow<=1,name+' '+JSON.stringify(metrics));
    await page.screenshot({path:output+'/'+name+'-'+width+'.png'});
  }
  async function closePanel(discard=false){
    await page.tap(dialog+' [aria-label="إغلاق"]');
    if(discard)await tap('إلغاء التغييرات','[role=alertdialog]');
    await page.waitForSelector(dialog,{hidden:true});
  }
  try{
    for(const width of [320,390]){
      await page.setViewport({width,height:width===320?568:844,isMobile:true,hasTouch:true});
      await visit('/admin');
      await page.tap('.fixed[aria-label="فتح القائمة"]');
      await page.waitForSelector('[aria-label="إغلاق القائمة"]');
      await settle();
      await page.tap('[aria-label="إغلاق القائمة"]');
      await page.waitForSelector('[aria-label="إغلاق القائمة"]',{hidden:true});
      await page.tap('[aria-label^="الإشعارات"]');
      await page.waitForSelector('a[href$="?request=demo"]');
      await page.tap('a[href$="?request=demo"]');
      await page.waitForFunction(()=>window.destination==='/admin/costs/material-requests?request=demo');
      await visit('/admin/costs/material-requests');
      for(const action of ['طلب مواد جديد','PDF مجمّع','تصدير Excel']){
        await tap(action);
        await panel('materials-'+action,width);
        await closePanel();
      }
      for(const [kind,word] of [['expenses','صرف'],['receipts','قبض']]){
        await visit('/admin/finances/'+kind);
        await tap('فتح السند');
        await panel(kind+'-details',width);
        await closePanel();
        for (const format of ['PDF','Excel']){
          await tap(format+' سندات القبض والصرف');
          await panel(kind+'-'+format,width);
          assert.equal(await page.$$eval(dialog+' fieldset:first-of-type input:checked',els=>els.length),2);
          await closePanel();
        }
        if(kind==='receipts'){
          await tap('التالي');
          await page.waitForFunction(()=>document.querySelector('tbody')?.innerText.includes('000122'));
          await tap('السابق');
          await page.waitForFunction(()=>document.querySelector('tbody')?.innerText.includes('000123'));
        }
        await tap('إنشاء سند '+word);
        await panel(kind+'-create',width);
        if(kind==='receipts'){
          await page.select(dialog+' form select','concerts');
          await page.waitForSelector(dialog+' option[value="paid"]');
          await page.select(dialog+' form select:has(option[value="paid"])','paid');
          const amount=await page.$eval(dialog+' input[data-latin-field="number"]',el=>[el.value,el.disabled]);
          assert.deepEqual(amount,['750.25',true]);
          await page.type(dialog+' form label:has(input[maxlength="160"]):nth-child(2) input','مستلم');
          await tap('حفظ مسودة السند',dialog);
          await page.waitForSelector(dialog+' [role="alert"]');
          assert.equal(await page.evaluate(()=>window.submitted.input.method),'mada');
          assert.equal(await page.evaluate(()=>window.submitted.input.paymentId),'paid');
          assert.match(await page.$eval(dialog+' [role="alert"]',el=>el.textContent),/تعذر الحفظ/);
        } else {
          await page.type(dialog+' form input[maxlength="120"]','اختبار');
        }
        await page.setViewport({width,height:360,isMobile:true,hasTouch:true});
        await page.$eval(dialog,el=>{el.scrollTop=el.scrollHeight;});
        await settle();
        assert.equal(await page.$eval(dialog+' button[type="submit"]',el=>el.getBoundingClientRect().bottom<=innerHeight+1),true);
        await page.tap(dialog+' [aria-label="إغلاق"]');
        await page.waitForSelector('[role=alertdialog]');
        await tap('متابعة التعديل','[role=alertdialog]');
        await page.waitForSelector('[role=alertdialog]',{hidden:true});
        await page.tap(dialog+' [aria-label="إغلاق"]');
        await tap('إلغاء التغييرات','[role=alertdialog]');
        await page.waitForSelector(dialog,{hidden:true});
        assert.notEqual(await page.evaluate(()=>document.body.style.overflow),'hidden');
        await page.setViewport({width,height:640,isMobile:true,hasTouch:true});
      }
      for(const path of ['/admin/warehouse','/warehouse-manager/warehouse']){
        await page.goto(origin+path);
        const edit='main button[aria-label^="تعديل بيانات تجريبية"]';
        await page.waitForSelector(edit,{visible:true});
        await page.tap(edit);
        await panel('warehouse-'+path.split('/')[1],width);
        const available=dialog+' input[readonly]';
        const total=dialog+' input[id$="الإجمالي"]';
        assert.equal(await page.$eval(available,el=>el.value),'120');
        for(const [input,expected] of [['250','150'],['100','0'],['80','أقل من المحجوز']]){
          await page.$eval(total,el=>el.select());
          await page.keyboard.press('Backspace');
          await page.type(total,input);
          assert.equal(await page.$eval(available,el=>el.value),expected,path);
        }
        await closePanel(true);
        await tap('إضافة مادة');
        await page.waitForSelector(total);
        await page.type(total,'5');
        assert.equal(await page.$eval(available,el=>el.value),'5');
        await closePanel(true);
      }
      console.log('Touch flows passed at '+width+'px');
    }
    for (const action of ['create','edit','delete','view']) {
      await page.goto(origin+'/admin/packages?only='+action);
      await page.waitForFunction(()=>document.querySelector('main')?.innerText.includes('وجبة'));
      const actions = await page.evaluate(()=>[
        document.querySelector('main').innerText.includes('بكج جديد'),
        !!document.querySelector('main [aria-label="تعديل البكج"]'),
        !!document.querySelector('main [aria-label="حذف البكج"]'),
      ]);
      assert.deepEqual(actions,['create','edit','delete'].map(grant=>action===grant));
    }
    for (const [path,key,action] of [['incoming','in','فاتورة شراء جديدة'],['production','prod','تسجيل إنتاج'],['damage','dmg','تسجيل تالف من المستودع'],['outgoing','out','']]) {
      for(const scope of ['add','view']){
        await page.goto(origin+'/admin/costs/'+path+'?only='+key+'_'+scope);
        await page.waitForSelector('main h2');
        await settle();
        const viewed=await page.evaluate(name=>window.fixtureReads.includes('cost_'+name),path);
        assert.equal(viewed,scope==='view',path+' '+scope+' records');
        if(action)assert.equal(await page.evaluate(text=>document.querySelector('main').innerText.includes(text),action),scope==='add',path+' '+scope+' button');
      }
    }
    await page.goto(origin+'/admin?offline');
    await page.waitForSelector('main [role=alert]');
    await page.evaluate(()=>{window.recovered=true;});
    await tap('إعادة المحاولة');
    await page.waitForSelector('main h1');
    for (const grant of ['view','sf_signin']) {
      await page.goto(origin+'/admin/users?only='+grant);
      await page.waitForFunction(()=>document.querySelector('main')?.innerText.includes('بيانات تجريبية'));
      await settle();
      assert.equal(await page.evaluate(()=>window.apiCalls?.includes('/api/admin/last-signin')||false),grant==='sf_signin');
    }
    console.log('Retry, staff, package and inventory actions passed');
    await page.evaluateOnNewDocument(()=>{window.hiddenFeatures=['expenses_view','receipts_print'];});
    await page.goto(origin+'/admin/finances/receipts');
    await tap('Excel سندات القبض والصرف');
    await page.waitForSelector(dialog);
    assert.equal(await page.$$eval(dialog+' fieldset:first-of-type input:checked',els=>els.length),1);
    assert.doesNotMatch(await page.$eval('main',el=>el.innerText),/PDF سندات/);
    assert.deepEqual(errors,[]);
  }finally{
    await page.screenshot({path:output+'/last-mobile.png'});
    await page.close();
  }
}
