export const BILLING_CATEGORIES = {
  judo:{label:'Judo Only',cents:8000},
  adult:{label:'Adult',cents:13500}, kids:{label:'Kids',cents:9000}, service:{label:'First Responder / LEO / Military',cents:10000},
  'family-payer':{label:'Family Plan — Payer',cents:30000}, 'family-covered':{label:'Family Plan — Covered Member',cents:0}
};
export const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export function gymDate(now = new Date()) {
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function paymentPeriod(start) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw Error('Invalid payment date.');
  const [y,m,d]=start.split('-').map(Number);
  const selected=new Date(Date.UTC(y,m-1,d));
  if(selected.toISOString().slice(0,10)!==start)throw Error('Choose a valid payment date.');
  const next=new Date(Date.UTC(y,m,1));
  const nextDue=next.toISOString().slice(0,10);
  next.setUTCDate(0);
  return {periodStart:`${start.slice(0,7)}-01`,paidThrough:next.toISOString().slice(0,10),nextDue};
}
export function defaultCategory(member) {
  const plan=String(member.plan||'').toLowerCase();
  if(plan.includes('judo'))return 'judo';
  if(plan.includes('kid'))return 'kids';
  if(/military|responder|leo|service/.test(plan))return 'service';
  if(plan.includes('family')||plan==='parent / payer')return 'family-payer';
  return 'adult';
}
export const exempt = member => member?.coachAccess===true || member?.paymentExempt===true;
// Older Family memberships predate billingProfiles. Keep their recorded Paid
// flag without inventing a payment date or receipt. An explicit profile wins.
export function familyPayerProfile(member,profile){
  if(profile)return profile.category==='family-payer'?profile:null;
  if(!member||defaultCategory(member)!=='family-payer')return null;
  return {category:'family-payer',payerEmail:'',paid:member.paid===true,paidOn:'',paidThrough:'',nextDue:'',manualStatusOnly:true,sequence:0,revision:1};
}
export function familyPayerChoices(roster,profiles,excludeEmail=''){
  const members=new Map(roster.map(member=>[member.email,member]));
  return [...members.values()].filter(member=>member.email!==excludeEmail&&member.archived!==true&&familyPayerProfile(member,profiles.get(member.email)))
    .sort((a,b)=>String(a.name||a.email).localeCompare(String(b.name||b.email)));
}
export function status(member, profile, payer, today=gymDate()) {
  if(exempt(member))return {current:true,label:'Payment Exempt',paidThrough:'',nextDue:''};
  if(!profile)return {current:member.paid===true,label:member.paid?'Paid · date not set':'Past Due',paidThrough:'',nextDue:''};
  const covered=profile.category==='family-covered';
  const effective=covered?(payer?.category==='family-payer'?payer:null):profile;
  if(effective?.manualStatusOnly===true){
    const current=effective.paid===true;
    return {current,label:covered?(current?'Paid through family':'Family payment due'):(current?'Paid · date not set':'Past Due'),paidThrough:'',nextDue:''};
  }
  const current=!!effective?.paid && (!effective.paidThrough || effective.paidThrough>=today);
  const dates={paidThrough:effective?.paidThrough||'',nextDue:effective?.nextDue||''};
  return {current,...dates,label:covered?(current?'Paid through family':'Family payment due'):(current?(dates.paidThrough?'Paid':'Paid · date not set'):'Past Due')};
}
export function planSave({member,oldMember,profile,payer,category,payerEmail,wantsPaid,paidOn='',today=gymDate()}) {
  if(!BILLING_CATEGORIES[category])throw Error('Choose a billing category.');
  const covered=category==='family-covered';
  if(covered && (!payerEmail || payerEmail===member.email || payer?.category!=='family-payer'))throw Error('Choose a different member saved as Family Plan — Payer.');
  const changed=(profile ? profile.category!==category || profile.payerEmail!==(covered?payerEmail:'') : !!oldMember && defaultCategory(oldMember)!==category);
  const wasCurrent=status(oldMember||{paid:false},profile,payer,today).current;
  if(changed && !covered && wantsPaid && wasCurrent && !exempt(member))throw Error('For a billing-category change, uncheck Paid and save first. Then mark Paid to record the new rate.');
  const recordPayment=!covered && !exempt(member) && wantsPaid && !!paidOn && paidOn!==profile?.paidOn;
  const next={category,payerEmail:covered?payerEmail:'',paid:covered?false:!!wantsPaid,
    paidOn:paidOn||'',paidThrough:'',nextDue:'',manualStatusOnly:!paidOn,
    sequence:profile?.sequence||0,revision:(profile?.revision||0)+1};
  let receipt=null;
  if(paidOn){
    const period=paymentPeriod(paidOn);
    Object.assign(next,{paidThrough:period.paidThrough,nextDue:period.nextDue});
  }
  if(recordPayment){
    next.sequence++;
    receipt={payerEmail:member.email,payerName:member.name,category,amountCents:BILLING_CATEGORIES[category].cents,paidOn,...paymentPeriod(paidOn),sequence:next.sequence};
  }
  if(covered){next.paid=false;next.paidOn='';next.paidThrough='';next.nextDue='';next.manualStatusOnly=true;}
  return {profile:next,receipt};
}
export function summarizePayments(rows){
  const totals=Object.fromEntries(Object.keys(BILLING_CATEGORIES).filter(k=>k!=='family-covered').map(k=>[k,0]));
  let total=0;
  for(const row of rows){if(Object.hasOwn(totals,row.category)){totals[row.category]+=row.amountCents;total+=row.amountCents;}}
  return {totals,total};
}
