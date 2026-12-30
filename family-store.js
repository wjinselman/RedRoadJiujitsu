import {auth,db,doc,getDocFromServer,getDocsFromServer,collection,query,where,limit,startAfter,serverTimestamp} from './firebase-client.js?v=54-member-nav';
import {runTransaction} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';
import {needsBillingReview} from './billing-model.js?v=rr-20261230';
import {currentClass,checkInNotice} from './class-schedule.js?v=rr-20261230';
export const normalize=value=>String(value||'').trim().toLowerCase();
export function requireParent(){const user=auth?.currentUser;if(!user?.emailVerified||user.isAnonymous)throw Error('Sign in with a verified email first.');return user;}
export async function childLogin(email){const snap=await getDocFromServer(doc(db,'childLogins',normalize(email)));return snap.exists()?snap.data():null;}
export async function myChildren(user=requireParent()){
 const children=[];let cursor;
 do{const page=await getDocsFromServer(query(collection(db,'children'),where('guardianUid','==',user.uid),...(cursor?[startAfter(cursor)]:[]),limit(50)));children.push(...page.docs.map(s=>({...s.data(),id:s.id})));if(page.docs.length<50)break;cursor=page.docs.at(-1);}while(true);
 if(!children.length)return children;
 if(!children.some(child=>child.payerEmail===normalize(user.email)))return children;
 const parent=await getDocFromServer(doc(db,'members',normalize(user.email))),record=parent.exists()?parent.data():null;
 const familyActive=record?.active===true&&record?.enabled===true&&record?.archived!==true;
 return children.map(child=>({...child,familyActive:child.payerEmail===normalize(user.email)?familyActive:undefined}));
}
export async function childKey(uid,name,dob){const bytes=new TextEncoder().encode(uid+'|'+normalize(name).replace(/\s+/g,' ')+'|'+dob);const hash=await crypto.subtle.digest('SHA-256',bytes);return 'child-'+[...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export async function saveChildAndWaiver(draft,waiver){
 const user=requireParent();if(draft.guardianUid!==user.uid||normalize(waiver.email)!==normalize(user.email))throw Error('The parent sign-in changed. Return to My Family.');
 if(!waiver.minor||waiver.participantName!==draft.name||waiver.dob!==draft.dob)throw Error('The waiver must match the child you are adding.');
 if(normalize(waiver.electronicSignature)!==normalize(waiver.guardianName))throw Error('The signature must match the parent or guardian name.');
 const id=await childKey(user.uid,draft.name,draft.dob);
 await runTransaction(db,async tx=>{const ref=doc(db,'children',id);const existing=await tx.get(ref);if(existing.exists())throw Error('This child already has a profile. Open My Family to continue.');
 tx.set(ref,{name:draft.name,dob:draft.dob,guardianUid:user.uid,guardianEmail:normalize(user.email),requestedLoginEmail:normalize(draft.loginEmail),loginEmail:'',status:'pending',payerEmail:'',plan:'Kids',rank:'Rank pending',stripes:0,waiverReceiptId:waiver.receiptId,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),reviewedBy:''});
 tx.set(doc(db,'childWaivers',id),{...waiver,signerUid:user.uid,createdAt:serverTimestamp()});});return id;
}
export async function checkInChild(child){const user=requireParent(),slot=currentClass({plan:'Kids'});if(!slot)throw Error(checkInNotice({plan:'Kids'}));
 const attendanceId=slot.classDate+'_'+child.id+'_'+slot.classKey;
 return runTransaction(db,async tx=>{const ref=doc(db,'attendance',attendanceId),existing=await tx.get(ref);if(existing.exists())return false;tx.set(ref,{memberEmail:child.id,memberName:child.name,childId:child.id,className:slot.className,classDate:slot.classDate,checkedInAt:serverTimestamp(),checkedInBy:normalize(user.email),source:'guardian'});return true;});
}
export async function approveChild(child,{parentEmail,loginEmail,rank,stripes,status,familyCents,expectedRevision,confirmAdultPayer=false}){
 const user=requireParent(),parent=normalize(parentEmail),login=normalize(loginEmail);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parent))throw Error('Select an active Family Plan payer.');
 return runTransaction(db,async tx=>{const ref=doc(db,'children',child.id);const current=await tx.get(ref);if(!current.exists())throw Error('Child profile was removed. Refresh.');const live=current.data();
 if(live.updatedAt?.toMillis?.()!==child.updatedAt?.toMillis?.())throw Error('This child was changed in another session. Refresh before saving.');
 if(live.loginEmail&&live.loginEmail!==login)throw Error('The approved login cannot be changed here. Keep it to preserve account access.');
 const account=await tx.get(doc(db,'members',parent)),billing=await tx.get(doc(db,'billingProfiles',parent));
 const payer=billing.data();
 const parentProfile=account.data();
 const mixed=parentProfile?.plan==='Family' && payer?.category==='adult' && parent===normalize(live.guardianEmail) &&
   !parentProfile.coachAccess && !parentProfile.paymentExempt && !live.payerEmail && status==='active';
 if(mixed&&!confirmAdultPayer)throw Error('Confirm the switch from individual adult dues to the household total.');
 const canConvert=mixed||(parentProfile?.plan==='Parent / Payer' && payer?.category==='kids');
 if(parentProfile?.active!==true||parentProfile?.enabled!==true||parentProfile?.archived!==false||(!canConvert&&payer?.category!=='family-payer'))throw Error('Save the active payer in the roster as Family Plan - Payer, then refresh Families.');
 if(needsBillingReview(parentProfile,payer))throw Error('Review this returning member in the roster before assigning children.');
 if(status==='paused'&&parent!==live.payerEmail)throw Error('Resume the child before changing the payer.');
  const confirming=status==='active'&&(live.status!=='active'||parent!==live.payerEmail);
 if(confirming){
   if(expectedRevision!==payer.revision)throw Error('The household changed. Refresh Families and review the new total.');
   if(!Number.isInteger(familyCents)||familyCents<=0||familyCents>30000)throw Error('Confirm the monthly household amount up to $300.');
 }
 if(login){if(login===live.guardianEmail)throw Error('Leave child login blank when sharing the parent’s phone.');const existingMember=await tx.get(doc(db,'members',login)),link=await tx.get(doc(db,'childLogins',login));if(existingMember.exists())throw Error('This email already has a member profile. Keep that record and use its existing Family-covered billing; do not duplicate it here.');if(link.exists()&&link.data().childId!==child.id)throw Error('This login is already linked to another child.');}
 if(confirming)tx.set(doc(db,'billingProfiles',parent),{
   ...payer,category:'family-payer',payerEmail:'',familyCents,revision:payer.revision+1,
   updatedBy:normalize(user.email),updatedAt:serverTimestamp()
 });
 tx.set(ref,{...live,payerEmail:parent,loginEmail:login,status,rank,stripes:Number(stripes),reviewedBy:normalize(user.email),updatedAt:serverTimestamp()});if(login)tx.set(doc(db,'childLogins',login),{childId:child.id});});
}
