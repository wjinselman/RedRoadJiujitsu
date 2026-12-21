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
