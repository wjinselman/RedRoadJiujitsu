// Exercise the shipped classWindow helper at fixed dates through an emulator-only test endpoint.
// Only the local emulator substitutes fixed class times. Timestamp checks on writes still use request.time.
const {test,before,after}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,Timestamp,serverTimestamp,runTransaction}=require('firebase/firestore');let env;
before(async()=>{assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^127\.0\.0\.1:\d{1,5}$/,'isolated emulator required');const rules=fs.readFileSync(path.join(__dirname,'../firestore.rules'),'utf8').replaceAll('classWindow(request.resource.data,request.time)',
    'classWindow(request.resource.data, timestamp.date(2026,12,request.resource.data.className == "Judo" ? 7 : 8) + duration.value(23,"h") + duration.value(55,"m"))')
  .replace('    // Explicit deny-by-default',`    match /clockTests/{id} { allow get: if classWindow(resource.data,resource.data.clock); }\n    // Explicit deny-by-default`);env=await initializeTestEnvironment({projectId:'demo-redroad-clock',firestore:{host:'127.0.0.1',port:Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]),rules}});});
after(async()=>env&&env.cleanup());
const cases=[
 ['Tuesday women opening','2026-12-08T23:45:00Z','2026-12-08',"Women's No-Gi",true],
 ['Tuesday women and adult overlap','2026-12-09T00:50:00Z','2026-12-08',"Women's No-Gi",true],
 ['Tuesday women closed','2026-12-09T01:00:00Z','2026-12-08',"Women's No-Gi",false],
 ['Thursday Judo','2026-12-11T00:10:00Z','2026-12-10','Judo',true],
 ['summer kids start','2026-09-30T22:45:00Z','2026-09-30','Kids Jiu Jitsu',true],
 ['summer kids early','2026-09-30T22:44:59Z','2026-09-30','Kids Jiu Jitsu',false],
 ['summer kids end','2026-10-01T00:00:00Z','2026-09-30','Kids Jiu Jitsu',false],
 ['summer adult start','2026-09-30T23:45:00Z','2026-09-30','Adult Jiu Jitsu',true],
 ['summer adult end','2026-10-01T01:00:00Z','2026-09-30','Adult Jiu Jitsu',false],
 ['winter adult start','2026-01-06T00:45:00Z','2026-01-05','Adult Jiu Jitsu',true],
 ['winter adult early','2026-01-05T23:45:00Z','2026-01-05','Adult Jiu Jitsu',false],
 ['Tuesday no gi','2026-09-15T23:50:00Z','2026-09-15','Adult No-Gi',true],
 ['Tuesday wrong class','2026-09-15T23:50:00Z','2026-09-15','Adult Jiu Jitsu',false],
 ['Friday no gi','2026-09-18T23:50:00Z','2026-09-18','Adult No-Gi',true],
 ['Saturday closed','2026-09-19T23:50:00Z','2026-09-19','Adult Jiu Jitsu',false],
 ['wrong date','2026-09-30T23:50:00Z','2026-10-01','Adult Jiu Jitsu',false],
 ['spring DST Monday','2026-03-09T23:45:00Z','2026-03-09','Adult Jiu Jitsu',true],
 ['before spring DST Friday','2026-03-07T00:45:00Z','2026-03-06','Adult No-Gi',true],
 ['fall DST Monday','2026-11-03T00:45:00Z','2026-11-02','Adult Jiu Jitsu',true],
 ['before fall DST Friday','2026-10-30T23:45:00Z','2026-10-30','Adult No-Gi',true],
 ['2027 summer','2027-06-01T23:50:00Z','2027-06-01','Adult No-Gi',true],
];
for(const [name,iso,classDate,className,allowed]of cases)test(name,async()=>{
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'clockTests',name),{clock:Timestamp.fromDate(new Date(iso)),classDate,className}));
 const operation=getDoc(doc(env.unauthenticatedContext().firestore(),'clockTests',name));await (allowed?assertSucceeds:assertFails)(operation);
});

const as=name=>env.authenticatedContext(name,{email:name+'@sample.invalid',email_verified:true}).firestore();
for(const [user,plan,canJudo,canWomen] of [
  ['adult','Adult',true,true],['parent','Parent / Payer',false,false],['kid','Kids',true,false],
  ['judo','Judo Only',true,false],['service','Military / First Responder',true,true]
])test('QR attendance for '+plan+' matches included classes',async()=>{
  const db=as(user),email=user+'@sample.invalid';
  await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'members',email),{plan,enabled:true,active:true,archived:false}));
  for(const [date,key,className,allowed] of [['2026-12-07','judo','Judo',canJudo],['2026-12-08','womens-no-gi',"Women's No-Gi",canWomen]]){
    const ref=doc(db,'attendance',date+'_'+email+'_'+key);
    const write=()=>setDoc(ref,{memberName:'Sample',memberEmail:email,checkedInAt:serverTimestamp(),checkedInBy:email,source:'member',className,classDate:date});
    await (allowed?assertSucceeds:assertFails)(write());
    if(allowed)await assertFails(write());
  }
});
test('Judo check-in on parent and child phones shares one visit, while pending and paused children wait',async()=>{
  const parent='parent@sample.invalid',login='young@sample.invalid',db=as('parent'),childDB=as('young');
  const ids=['a','b','c'].map(c=>'child-'+c.repeat(64));
  await env.withSecurityRulesDisabled(async ctx=>{
    const seed=ctx.firestore();
    await setDoc(doc(seed,'members',parent),{plan:'Parent / Payer',enabled:true,active:true,archived:false});
    await setDoc(doc(seed,'billingProfiles',parent),{category:'family-payer',familyCents:9000});
    for(const [i,status] of ['active','pending','paused'].entries()){
      await setDoc(doc(seed,'children',ids[i]),{name:'Sample Child',status,guardianUid:'parent',loginEmail:login,payerEmail:parent});
    }
  });
  const visit=(client,email,id)=>runTransaction(client,async tx=>{
    const ref=doc(client,'attendance','2026-12-07_'+id+'_judo');
    if((await tx.get(ref)).exists())return false;
    tx.set(ref,{memberName:'Sample Child',memberEmail:id,childId:id,checkedInBy:email,source:'guardian',classDate:'2026-12-07',className:'Judo',checkedInAt:serverTimestamp()});
    return true;
  });
  assert.equal(await visit(db,parent,ids[0]),true);assert.equal(await visit(childDB,login,ids[0]),false);
  await assertFails(visit(db,parent,ids[1]));await assertFails(visit(db,parent,ids[2]));
});
