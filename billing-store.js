import {db,auth,doc,getDocFromServer,getDocsFromServer,collection,query,where,limit,startAfter,serverTimestamp,onAuthStateChanged} from './firebase-client.js?v=54-member-nav';
import {runTransaction} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';
import {status,planSave,gymDate,familyPayerProfile,needsBillingReview,applyCorrections} from './billing-model.js?v=rr-20261230';
export const profiles=new Map();
export const billingMembers=new Map();
export let billingReady=false;
let billingGeneration=0;
if(auth) onAuthStateChanged(auth,()=>{billingGeneration++;profiles.clear();billingMembers.clear();billingReady=false;});
export async function loadBillingProfiles(firstMembersPage=null){
  const generation=++billingGeneration;
  billingReady=false;
  const result=new Map();let cursor;
  for(;;){
    const page=await getDocsFromServer(query(collection(db,'billingProfiles'),...(cursor?[startAfter(cursor)]:[]),limit(250)));
    if(generation!==billingGeneration)return;
    page.docs.forEach(s=>result.set(s.id,s.data()));
    if(page.docs.length<250)break;
    cursor=page.docs.at(-1);
  }
  const members=new Map();cursor=null;
  for(;;){
    const page=(!cursor && firstMembersPage) ? await firstMembersPage : await getDocsFromServer(query(collection(db,'members'),...(cursor?[startAfter(cursor)]:[]),limit(250)));
    if(generation!==billingGeneration)return;
    page.docs.forEach(s=>members.set(s.id,{...s.data(),email:s.id}));
    if(page.docs.length<250)break;cursor=page.docs.at(-1);
  }
  profiles.clear();billingMembers.clear();
  for(const [k,v] of result)profiles.set(k,v);
  for(const [k,v] of members)billingMembers.set(k,v);
  billingReady=true;
  return {members,profiles:result};
}
export async function loadMyBilling(email){
  const generation=++billingGeneration;profiles.clear();
  const snap=await getDocFromServer(doc(db,'billingProfiles',email));
  if(generation!==billingGeneration)return;
  if(!snap.exists()){profiles.delete(email);return;}
  const profile=snap.data();profiles.set(email,profile);
  if(profile.category==='family-covered' && profile.payerEmail){
    const payer=await getDocFromServer(doc(db,'billingProfiles',profile.payerEmail));
    if(generation!==billingGeneration)return;
    if(payer.exists())profiles.set(profile.payerEmail,payer.data());else profiles.delete(profile.payerEmail);
  }
}
export function memberBilling(member){
  const p=profiles.get(member.email);
  return status(member,p,profiles.get(p?.payerEmail));
}
export async function ensureNoCoveredMembers(email){
  const children=await getDocsFromServer(query(collection(db,'children'),where('payerEmail','==',email),limit(1)));
  if(children.docs.length)throw Error('Reassign linked children in Families before changing or removing their payer.');
  let cursor;
  for (;;) {
    const linked=await getDocsFromServer(query(collection(db,'billingProfiles'),where('category','==','family-covered'),where('payerEmail','==',email),...(cursor?[startAfter(cursor)]:[]),limit(250)));
    for(const child of linked.docs)if((await getDocFromServer(doc(db,'members',child.id))).exists())throw Error('Reassign covered family members before changing or removing their payer.');
    if(linked.docs.length<250)break;cursor=linked.docs.at(-1);
  }
}
export async function saveWithBilling(payload,previous,intent,directoryChange){
  if(!billingReady)throw Error('Billing could not load. Refresh the roster before saving a payment.');
  const actor=auth.currentUser?.email?.toLowerCase();
  if(!actor)throw Error('Please sign in again.');
  const email=payload.email,memberRef=doc(db,'members',email),profileRef=doc(db,'billingProfiles',email);
  const expectedRevision=intent.expectedRevision??(profiles.get(email)?.revision||0);
  const receipts=intent.paidOn && intent.wantsPaid && !intent.keepBilling && intent.category!=='family-covered'
    ? await receiptsForDate(email,intent.paidOn) : [];
  if(intent.category!=='family-payer')await ensureNoCoveredMembers(email);
  if(auth.currentUser?.email?.toLowerCase()!==actor||!billingReady)throw Error('Refresh billing before saving.');
  let writtenProfile,initializedPayer=null;
  const result=await runTransaction(db,async tx=>{
    const fresh=await tx.get(memberRef);
    const profileSnap=await tx.get(profileRef);
    const profile=profileSnap.exists()?profileSnap.data():null;
    if((profile?.revision||0)!==expectedRevision)throw Error('Payment details changed in another session. Refresh the roster and review before saving again.');
    if(!previous && fresh.exists())throw Error('This member already exists. Refresh the roster and use Edit.');
    if(previous && !fresh.exists())throw Error('This member was removed. Refresh the roster.');
    const live=fresh.exists()?fresh.data():null;
    if(!previous && profile && !intent.reviewed)throw Error('This address has prior billing history. Review it before adding this member.');
    const changes={};
    for(const [key,value] of Object.entries(payload)){
      if(key==='createdAt' && live)continue;
      if(key==='updatedAt'){changes[key]=serverTimestamp();continue;}
      if(!previous || JSON.stringify(value)!==JSON.stringify(previous[key])){
        if(previous && JSON.stringify(live[key])!==JSON.stringify(previous[key]))throw Error('This member changed in another session. Refresh the roster before saving.');
        changes[key]=value;
      }
    }
    let payer=null,payerToCreate=null;
    if(intent.category==='family-covered'){
      const payerSnap=await tx.get(doc(db,'billingProfiles',intent.payerEmail));
      const payerMember=await tx.get(doc(db,'members',intent.payerEmail));
      if(!payerMember.exists() || payerMember.data().archived!==false || !payerMember.data().active || !payerMember.data().enabled)throw Error('Select an active, enabled family payer.');
      payer=familyPayerProfile(payerMember.data(),payerSnap.exists()?payerSnap.data():null);
      if(payer?.familyCents===0||needsBillingReview(payerMember.data(),payer))throw Error('Review the family payer and confirm dues first.');
      if(payer&&!payerSnap.exists())payerToCreate={...payer,updatedAt:serverTimestamp(),updatedBy:actor};
    }
    const planned=planSave({member:payload,oldMember:live,profile,payer,...intent,receipts,today:gymDate()});
    const newProfile={...planned.profile,updatedAt:serverTimestamp(),updatedBy:actor};
    const receiptId=email+'_'+String(newProfile.sequence).padStart(6,'0');
    // All reads precede writes. Member status, coverage dates and the receipt
    // commit together; failed or competing saves cannot create partial payments.
    if(payerToCreate)tx.set(doc(db,'billingProfiles',intent.payerEmail),payerToCreate);
    tx.set(memberRef,changes,{merge:true});
    tx.set(profileRef,newProfile);
    if(planned.receipt)tx.set(doc(db,'payments',receiptId),{...planned.receipt,createdAt:serverTimestamp(),recordedBy:actor});
    if(directoryChange){if(directoryChange.data)tx.set(directoryChange.ref,directoryChange.data);else tx.delete(directoryChange.ref);}
    writtenProfile=newProfile;initializedPayer=payerToCreate;
    return planned.receipt;
  });
  if(auth.currentUser?.email?.toLowerCase()===actor){profiles.set(email,writtenProfile);billingMembers.set(email,payload);if(initializedPayer)profiles.set(intent.payerEmail,initializedPayer);}
  return result;
}
async function readRows(name,filters){
  const rows=[];let cursor;
  for(;;){
    const page=await getDocsFromServer(query(collection(db,name),...filters,...(cursor?[startAfter(cursor)]:[]),limit(250)));
    page.docs.forEach(s=>rows.push({...s.data(),id:s.id}));
    if(page.docs.length<250)return rows;
    cursor=page.docs.at(-1);
  }
}
async function readLedger(filters,month,payerEmail){
  const scoped=payerEmail?[where('payerEmail','==',payerEmail)]:[];
  const [rows,corrections]=await Promise.all([
    readRows('payments',[...filters,...scoped]),
    readRows('paymentCorrections',[where('periodStart','==',month+'-01'),...scoped])
  ]);
  return applyCorrections(rows,corrections);
}
// Equality filters use the existing periodStart field. Every app payment also
// advances the profile revision checked inside the transaction after this read.
export function receiptsForDate(email,paidOn){
  const month=paidOn.slice(0,7);
  return readLedger([where('periodStart','==',month+'-01')],month,email);
}
export async function paymentsForMonth(month){
  if(!/^\d{4}-\d{2}$/.test(month))throw Error('Choose a report month.');
  const [y,m]=month.split('-').map(Number);
  if(m<1||m>12)throw Error('Choose a valid month.');
  const end=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
  return readLedger([where('paidOn','>=',month+'-01'),where('paidOn','<',end)],month);
}
