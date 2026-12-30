const {test}=require('node:test');
const assert=require('node:assert/strict');
const {defaultCategory,planSave,status}=require('../billing-model.js');
test('Parent payer and Judo shortcuts agree with Edit and a repeated date adds no receipt',()=>{
  for(const [plan,expected,cents] of [['Parent / Payer','family-payer',30000],['Judo Only','judo',8000],['Kids','kids',9000],['Adult','adult',13500],['Military','service',10000]]){
    const member={name:'Student',email:'student@example.invalid',plan};
    const category=defaultCategory(member);
    assert.equal(category,expected);
    const input={member,category,wantsPaid:true,paidOn:'2026-12-21',today:'2026-12-21'};
    const {receipt,profile}=planSave(input);
    assert.equal(receipt.amountCents,cents);
    assert.equal(receipt.nextDue,'2027-01-01');
    assert.equal(planSave({...input,profile}).receipt,null);
    const covered={category:'family-covered',payerEmail:member.email};
    if(category==='family-payer'){
      assert.equal(status({},covered,profile,'2026-12-31').current,true);
      assert.equal(status({},covered,profile,'2027-01-01').current,false);
      assert.equal(planSave({...input,member:{email:'other@example.invalid'},...covered,payer:profile}).receipt,null);
    }
  }
});

test('Backfills, advances, and gaps leave the correct months covered for both payer and family',()=>{
  const member={email:'family@example.invalid',plan:'Parent / Payer',name:'Parent'};
  const input={member,category:'family-payer',familyCents:18000,wantsPaid:true,today:'2026-12-15'};
  const advance=planSave({...input,paidOn:'2027-02-10'}).profile;
  assert.equal(status(member,advance,null,input.today).current,false);
  assert.equal(status(member,advance,null,input.today).paidThrough,'');
  let profile=planSave({...input,paidOn:'2026-12-05',profile:advance}).profile;
  profile=planSave({...input,paidOn:'2026-11-11',profile}).profile;
  assert.equal(status(member,profile,null,input.today).paidThrough,'2026-12-31');
  assert.equal(status(member,profile,null,'2027-01-03').current,false);
  assert.equal(status({},{category:'family-covered'},profile,'2027-02-28').current,true);
  const filled=planSave({...input,paidOn:'2027-01-25',profile});
  assert.equal(filled.receipt.amountCents,18000);
  assert.equal(status(member,filled.profile,null,input.today).paidThrough,'2027-02-28');
  assert.equal(status(member,filled.profile,null,'2027-03-01').current,false);
  assert.throws(()=>planSave({...input,profile,keepBilling:true,familyCents:30001}),/300/);
});

test('Confirmed household rate is counted once across alerts, developer estimates, report and print',()=>{
  const {applyCorrections}=require('../billing-model.js');
  const {summarize}=require('../dev-metrics.js');
  const {summarizeExpected,renderReport}=require('../billing-report.js');
  const {activePaymentAlerts}=require('../admin-alerts.js');
  const members=['Parent','First','Second','Pending','Coach'].map((name,i)=>({name,plan:'Adult',enabled:true,active:true,
    email:name+'@example.invalid',coachAccess:i===4}));
  const billing=members.map(({email},i)=>({id:email,paid:false,...(i===1||i===2?
    {category:'family-covered',payerEmail:members[0].email}:
    {category:'family-payer',familyCents:i===3?0:18000})}));
  const profiles=new Map(billing.map(p=>[p.id,p])),today='2026-12-23';
  const alerts=activePaymentAlerts(members,profiles,today);
  assert.equal(alerts.length,1);assert.equal(alerts[0].editEmail,members[0].email);
  assert.match(alerts[0].description,/First, Second/);
  const expected=summarizeExpected(members,profiles);
  assert.equal(expected.count,1);assert.equal(expected.total,18000);
  const raw=['a','b'].map(id=>({id,payerEmail:members[0].email,payerName:'Parent',category:'family-payer',amountCents:18000,paidOn:'2026-12-08'}));
  const rows=applyCorrections(raw,[{receiptId:'b',payerEmail:members[0].email,originalDate:'2026-12-08',paidOn:'2026-12-09',revision:5}]);
  assert.equal(raw[1].paidOn,'2026-12-08');assert.equal(rows[1].paidOn,'2026-12-09');
  const dev=summarize({members,billing,payments:rows},today);
  assert.equal(dev.due.length,1);assert.equal(dev.dueCents,18000);assert.equal(dev.collected,36000);
  for(const print of [true,false]){
    const result=renderReport({selected:'2026-12',previous:'2026-11',rows,previousRows:[],expected,today},print);
    assert.match(result,/Review multiple entries for 1 payer/);assert.match(result,/\$360\.00/);
    assert.match(result,/Corrected from 2026-12-08/);assert.match(result,/2026-12-09/);
  }
});
