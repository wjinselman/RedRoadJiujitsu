const {chromium}=require('playwright');const fs=require('fs');const path=require('path');const assert=require('assert/strict');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.env.REDROAD_TEST_OUTPUT||path.join(__dirname,'results'));fs.mkdirSync(out,{recursive:true});
const mock=fs.readFileSync(path.join(root,'tests/firebase-mock.js'),'utf8').replace("{email:'owner@example.invalid',emailVerified:true}","null").replace('export const onAuthStateChanged=()=>()=>{};',"export const onAuthStateChanged=(_,cb)=>{queueMicrotask(()=>cb(auth.currentUser));return ()=>{};};");
(async()=>{const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});let checks=0;const results=[];
try{
 for(const width of [390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname==='www.gstatic.com'||/^\/firebase-(client|auth-client|kiosk-client)\.js$/.test(url.pathname))return route.fulfill({contentType:'application/javascript',body:mock});
   if(url.hostname!=='redroad.test')return route.fulfill({status:200,body:''});
   const file=path.join(root,decodeURIComponent(url.pathname));if(!file.startsWith(root)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:'Missing'});
   const ext=path.extname(file),mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2','.svg':'image/svg+xml','.pdf':'application/pdf'}[ext]||'application/octet-stream';
   return route.fulfill({contentType:mime,body:fs.readFileSync(file)});
  });
  for(const file of fs.readdirSync(root).filter(x=>x.endsWith('.html')&&x!=='admin-demo.html'&&!/^google[\da-f]+\.html$/i.test(x)&&!x.includes(' ('))){
   const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('https://redroad.test/'+file);await page.waitForTimeout(100);
   const layout=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,title:document.title}));
   results.push({file,width,errors,overflow:layout.scroll-layout.width});assert.equal(errors.length,0,file+' '+errors.join(';'));assert.ok(layout.scroll<=layout.width+2,`${file} ${width}: overflow ${layout.scroll-layout.width}`);checks+=2;
   if(file==='developer.html'){
    await page.evaluate(()=>{document.querySelector('#console').hidden=false;RRDiagnostics.showAdmin(true);});
    await page.locator('#diagnostics-card').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'dashboard-'+width+'.png'),fullPage:false});
    assert.equal(await page.locator('#diagnostics-card').isVisible(),true);checks++;
   }
   await page.close();
  }
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const email='staff@example.invalid';
    const user={uid:'sample',email,emailVerified:true,reload:async()=>{},getIdToken:async()=> 'mock'};
    window.__auth={currentUser:user,authStateReady:async()=>{}};
    const student={email,name:'Sample Adult',plan:'Adult',rank:'White Belt',stripes:0,archived:false,
      active:true,enabled:true,waiverSigned:true,paid:true,joinedAt:'2026-10-01'};
    const records={
      ['owners/'+email]:{enabled:true,name:'Sample Owner'},
      ['members/'+email]:student,
      ['billingProfiles/'+email]:{category:'adult',paid:true,manualStatusOnly:false,sequence:1,revision:2,
        payerEmail:'',paidOn:'2026-12-10',paidThrough:'2026-12-31',nextDue:'2027-01-01'},
      ['payments/'+email+'_000001']:{payerEmail:email,payerName:student.name,category:'adult',sequence:1,
        amountCents:13500,periodStart:'2026-12-01',paidOn:'2026-12-10',paidThrough:'2026-12-31'}
    };
    window.__fb={records,transactions:0,writes:[],reads:[]};
  });
  await page.clock.setFixedTime(new Date('2026-12-08T18:50:00-06:00'));
  await page.goto('https://redroad.test/owner.html#staff-members');
  const badge=page.locator('button[data-action="set-paid-date"]').first();
  await badge.click();
  await page.locator('#paid-date-value').fill('2026-12-11');
  await page.locator('#paid-date-value').blur();
  const save=page.locator('#paid-date-save'),action=page.locator('#paid-date-action');
  await action.waitFor();assert.equal(await save.isDisabled(),true);
  assert.ok(await page.locator('#paid-date-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+2));
  await action.selectOption('correct:staff@example.invalid_000001');
  assert.match(await page.locator('#paid-date-coverage').textContent(),/\$135\.00 → \$135\.00/);
  await save.click();await page.locator('#paid-date-dialog').waitFor({state:'hidden'});
  const state=await page.evaluate(()=>window.__fb.records);
  assert.equal(state['payments/staff@example.invalid_000001'].paidOn,'2026-12-10');
  assert.equal(Object.keys(state).filter(k=>k.startsWith('payments/')).length,1);
  assert.equal(state['paymentCorrections/staff@example.invalid_3'].paidOn,'2026-12-11');
  checks+=6;
  await page.evaluate(()=>{
    const email='parent@example.invalid',records=window.__fb.records;
    records['members/'+email]={email,name:'Sample Parent',plan:'Parent / Payer',archived:false,active:true,enabled:true,paid:false};
    records['billingProfiles/'+email]={category:'family-payer',familyCents:0,paid:false,revision:1,sequence:0};
    for(const id of ['a','b'])records['children/'+id]={name:'Child '+id,guardianEmail:email,guardianUid:'parent',
      rank:'Rank pending',stripes:0,payerEmail:'',status:'pending',loginEmail:'',plan:'Kids'};
  });
  await page.locator('#staff-family-link').click();
  await page.locator('#staff-family .family-toolbar button').click();
  for(const [id,total] of [['a',90],['b',180]]){
    const editor=page.locator('.family-child-editor[data-child-id="'+id+'"]');
    await editor.locator('summary').click();
    const amount=editor.locator('[name="householdRate"]');
    assert.equal(await amount.getAttribute('placeholder'),'$'+total+' suggested');
    assert.equal(await amount.inputValue(),'');
    await amount.fill('301');assert.equal(await amount.evaluate(x=>x.checkValidity()),false);
    await amount.fill(String(total));await editor.locator('button[type="submit"]').click();
    await page.locator('.family-child-row[data-child-id="'+id+'"] .is-linked').waitFor();
    assert.equal(await page.evaluate(()=>window.__fb.records['billingProfiles/parent@example.invalid'].familyCents),total*100);
    assert.equal(await page.evaluate(()=>Object.keys(window.__fb.records).filter(k=>k.startsWith('payments/')).length),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
    checks+=6;
  }
  await page.evaluate(()=>{
    const records=window.__fb.records,guardianEmail='mixed@example.invalid';
    records['members/'+guardianEmail]={name:'Example',email:guardianEmail,active:true,archived:false,enabled:true,plan:'Family',paid:false};
    records['billingProfiles/'+guardianEmail]={category:'adult',paid:false,revision:1,sequence:0};
    records['children/c']={name:'Sample',rank:'Rank pending',status:'active',guardianEmail,guardianUid:'guardian',stripes:0,payerEmail:'',loginEmail:''};
  });
  await page.locator('#staff-family .family-toolbar button').click();
  const link=page.locator('.family-child-editor[data-child-id="c"]');
  await link.locator('summary').click();
  await link.locator('[name="householdRate"]').fill('225');
  assert.equal(await link.locator('form').evaluate(f=>f.checkValidity()),false);
  assert.equal(await page.evaluate(()=>window.__fb.records['billingProfiles/mixed@example.invalid'].category),'adult');
  await link.locator('[name="confirmAdultPayer"]').check();
  await link.locator('button[type="submit"]').click();
  await page.locator('.family-child-row[data-child-id="c"] .is-linked').waitFor();
  assert.equal(await page.evaluate(()=>window.__fb.records['billingProfiles/mixed@example.invalid'].familyCents),22500);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
  checks+=4;
  await page.goto('https://redroad.test/checkin.html');
  const picker=page.locator('#checkin-slot'),checkIn=page.locator('#checkin-confirm-button');
  await picker.waitFor();assert.equal(await checkIn.isDisabled(),true);
  await picker.selectOption('womens-no-gi');
  assert.match(await checkIn.textContent(),/Women's No-Gi/);
  await checkIn.click();
  await page.waitForFunction(()=>window.__fb.writes.some(w=>w.ref?.group==='attendance'));
  const visits=await page.evaluate(()=>window.__fb.writes.filter(w=>w.ref?.group==='attendance'));
  assert.equal(visits.length,1);assert.equal(visits[0].data.className,"Women's No-Gi");
  assert.equal(errors.length,0,errors.join(' '));checks+=5;
  await page.close();
  await context.close();
 }
}finally{await browser.close();fs.writeFileSync(path.join(out,'browser-audit.json'),JSON.stringify({checks,results},null,2));}
console.log('Browser checks passed:',checks);
})().catch(e=>{console.error(e);process.exitCode=1;});
