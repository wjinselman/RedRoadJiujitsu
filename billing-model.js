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
  return [...members.values()].filter(member=>member.email!==excludeEmail&&member.archived!==true&&member.enabled!==false&&member.active!==false&&!needsBillingReview(member,profiles.get(member.email))&&profiles.get(member.email)?.familyCents!==0&&familyPayerProfile(member,profiles.get(member.email)))
    .sort((a,b)=>String(a.name||a.email).localeCompare(String(b.name||b.email)));
}
// A previous enrollment can leave a billing profile under the same email.
export function needsBillingReview(member, profile) {
  const created=member?.createdAt?.toMillis?.(), updated=profile?.updatedAt?.toMillis?.();
  return Number.isFinite(created) && Number.isFinite(updated) && created>updated;
}
export function monthlyCents(category,profile){
  const cents=profile?.familyCents;
  return category==='family-payer' && Number.isInteger(cents) && cents>=0 && cents<=30000
    ? cents : (BILLING_CATEGORIES[category]?.cents||0);
}
export function status(member, profile, payer, today=gymDate()) {
  if(exempt(member))return {current:true,label:'Payment Exempt',paidThrough:'',nextDue:''};
  if(!profile)return {current:member.paid===true,label:member.paid?'Paid · date not set':'Past Due',paidThrough:'',nextDue:''};
  if(needsBillingReview(member,profile))return {current:false,review:true,label:'Billing review needed',paidThrough:'',nextDue:''};
  const covered=profile.category==='family-covered';
  const effective=covered?(payer?.category==='family-payer'?payer:null):profile;
  if(effective?.category==='family-payer' && effective.familyCents===0)return {current:false,pending:true,label:'Awaiting household rate',paidThrough:'',nextDue:''};
  if(effective?.manualStatusOnly===true){
    const current=effective.paid===true;
    return {current,label:covered?(current?'Paid through family':'Family payment due'):(current?'Paid · date not set':'Past Due'),paidThrough:'',nextDue:''};
  }
  // Keep today's status independent of advance payments and gaps between months.
  const month=today.slice(0,7);
  const matches=effective?.coverageMonths?.includes(month) ??
    ((!effective?.paidOn || effective.paidOn.slice(0,7)<=month) && (!effective?.paidThrough || effective.paidThrough>=today));
  const current=!!effective?.paid && matches;
  const dates={paidThrough:effective?.paidThrough||'',nextDue:effective?.nextDue||''};
  if(effective?.paid&&!effective.coverageMonths?.length&&effective.paidOn?.slice(0,7)>month){
    return {current:false,label:(covered?'Family due':'Due')+' · Prepaid for '+effective.paidOn.slice(0,7),paidThrough:'',nextDue:''};
  }
  if(effective?.coverageMonths?.length && effective.paid){
    const future=effective.coverageMonths.filter(key=>key>month);
    if(current){
      let period=paymentPeriod(month+'-01');
      for(const key of future)if(key===period.nextDue.slice(0,7))period=paymentPeriod(period.nextDue);
      dates.paidThrough=period.paidThrough;dates.nextDue=period.nextDue;
    }else if(future.length){
      return {current:false,label:(covered?'Family due':'Due')+' · Prepaid for '+future.join(', '),paidThrough:'',nextDue:''};
    }
  }
  return {current,...dates,label:covered?(current?'Paid through family':'Family payment due'):(current?(dates.paidThrough?'Paid':'Paid · date not set'):'Past Due')};
}
export function planSave({member,oldMember,profile,payer,category,payerEmail,wantsPaid,paidOn='',today=gymDate(),
  receipts,action='record',targetId='',familyCents,reviewed=false,keepBilling=false}){
  if(!Object.hasOwn(BILLING_CATEGORIES,category))throw Error('Choose a billing category.');
  const covered=category==='family-covered';
  if(covered && (!payerEmail || payerEmail===member.email || payer?.category!=='family-payer'))throw Error('Choose a different member saved as Family Plan — Payer.');
  if(needsBillingReview(oldMember||member,profile) && !reviewed)throw Error('Use Edit to review this returning member before recording payment.');
  if(category==='family-payer'&&familyCents!=null && (!Number.isInteger(familyCents)||familyCents<0||familyCents>30000))
    throw Error('Confirm a household rate up to $300.');
  if(keepBilling && profile && !reviewed){
    if(profile.category==='family-payer' && familyCents===0 && profile.familyCents!==0)throw Error('Keep a confirmed household rate up to $300.');
    const next={...profile,revision:profile.revision+1};
    if(profile.category==='family-payer' && familyCents!=null)next.familyCents=familyCents;
    return {profile:next,receipt:null};
  }
  const prior=reviewed?null:profile;
  const changed=prior ? prior.category!==category || prior.payerEmail!==(covered?payerEmail:'') : !!oldMember && defaultCategory(oldMember)!==category;
  const wasCurrent=status(oldMember||{paid:false},prior,payer,today).current;
  if(changed && !covered && wantsPaid && wasCurrent && !exempt(member))throw Error('For a billing-category change, uncheck Paid and save first. Then mark Paid to record the new rate.');
  if(covered||exempt(member))paidOn='';
  if(paidOn&&!wantsPaid)throw Error('Check Paid to record a payment, or clear the date for a manual status.');
  const next={category,payerEmail:covered?payerEmail:'',paid:!covered&&!!wantsPaid,
    paidOn,paidThrough:'',nextDue:'',manualStatusOnly:!paidOn,
    sequence:profile?.sequence||0,revision:(profile?.revision||0)+1};
  if(category==='family-payer'){
    const cents=familyCents??prior?.familyCents;
    if(cents===0&&(paidOn||wantsPaid))throw Error('Confirm household dues in Families before recording a payment.');
    if(cents!=null){
      next.familyCents=cents;
    }
  }
  if(!paidOn)return {profile:next,receipt:null};
  const period=paymentPeriod(paidOn),month=paidOn.slice(0,7);
  const existing=(receipts||[]).filter(row=>row.payerEmail===member.email && row.paidOn.slice(0,7)===month);
  const same=existing.find(row=>row.paidOn===paidOn);
  const target=existing.find(row=>row.id===targetId);
  let receipt=null,correction=null;
  if(reviewed && existing.length)throw Error('Save the new enrollment without a date first. Then review existing receipts using the payment badge.');
  if(action==='correct'){
    if(!target)throw Error('Select a receipt in this month to correct.');
    if(target.paidOn===paidOn)throw Error('Choose a different day in the same month.');
    correction={receiptId:target.id,payerEmail:member.email,originalDate:target.originalDate||target.paidOn,
      priorDate:target.paidOn,paidOn,periodStart:period.periodStart,revision:next.revision};
  }else if(action==='additional'||(!same && !(receipts===undefined && paidOn===prior?.paidOn && prior?.paid))){
    if(action==='additional'&&!existing.length)throw Error('There is no other receipt for that month. Use Record payment.');
    if(action!=='additional'&&(existing.length || (receipts===undefined && prior?.paidOn?.slice(0,7)===month && prior?.paid))){
      throw Error('Already recorded this month. Use the payment badge to correct the day or confirm another payment.');
    }
    next.sequence++;
    receipt={payerEmail:member.email,payerName:member.name,category,amountCents:monthlyCents(category,next),paidOn,...period,sequence:next.sequence};
  }
  // Past entries never shorten later coverage. Carry only unexpired months plus the latest historical month.
  const previous=prior?.paid && !changed && !prior.manualStatusOnly ? prior.coverageMonths || [prior.paidOn?.slice(0,7)] : [];
  const months=[...new Set([...previous,month].filter(Boolean))].sort();
  const latest=months.at(-1);
  const through=latest===month?period:paymentPeriod(prior.paidOn);
  next.paidOn=latest===month?paidOn:prior.paidOn;
  next.paidThrough=through.paidThrough;
  next.nextDue=through.nextDue;
  const open=months.filter(key=>key>=today.slice(0,7));
  if(open.length>1)next.coverageMonths=open;
  return {profile:next,receipt,correction};
}
export function summarizePayments(rows){
  const totals=Object.fromEntries(Object.keys(BILLING_CATEGORIES).filter(k=>k!=='family-covered').map(k=>[k,0]));
  let total=0;
  for(const row of rows){if(Object.hasOwn(totals,row.category)){totals[row.category]+=row.amountCents;total+=row.amountCents;}}
  return {totals,total};
}

// Resolve display dates only. Receipts remain immutable in storage and in memory.
export function applyCorrections(receipts,corrections) {
  const rows=receipts.map(r=>({...r}));
  const latest=new Map();
  for(const change of corrections){
    if((latest.get(change.receiptId)?.revision||0)<change.revision)latest.set(change.receiptId,change);
  }
  for(const row of rows){
    const change=latest.get(row.id);
    if(change && change.payerEmail===row.payerEmail && change.originalDate===row.paidOn){
      row.originalDate=row.paidOn;
      row.paidOn=change.paidOn;
    }
  }
  return rows;
}
