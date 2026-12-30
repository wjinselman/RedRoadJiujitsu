/* The roster shortcut and Edit share the same receipt and coverage decisions. */
import {auth,db,doc,serverTimestamp} from './firebase-client.js?v=54-member-nav';
import {runTransaction} from 'https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js';
import {profiles,billingReady,receiptsForDate} from './billing-store.js?v=rr-20261230';
import {money,monthlyCents,defaultCategory,exempt,gymDate,paymentPeriod,planSave} from './billing-model.js?v=rr-20261230';

/** Record a date using Edit's existing billing model, without touching other member fields. */
export async function saveMemberPaidDate(member,role,paidOn,expectedRevision=profiles.get(member?.email)?.revision||0,{action='record',targetId=''}={}){
  if(!['owner','developer'].includes(role))throw Error('Owner or Developer access is required.');
  if(!billingReady)throw Error('Refresh the roster before setting a payment date.');
  if(!member?.email)throw Error('This member was not found. Refresh the roster.');
  paymentPeriod(paidOn); // Validate before any network request; do not silently select today.
  const email=member.email;
  const actor=auth.currentUser?.email?.toLowerCase();
  if(!actor)throw Error('Please sign in again.');
  const receipts=await receiptsForDate(email,paidOn);
  if(auth.currentUser?.email?.toLowerCase()!==actor||!billingReady)throw Error('Refresh billing before saving.');
  const result=await runTransaction(db,async tx=>{
    const memberRef=doc(db,'members',email),profileRef=doc(db,'billingProfiles',email);
    const fresh=await tx.get(memberRef),billing=await tx.get(profileRef);
    if(!fresh.exists())throw Error('This member was removed. Refresh the roster.');
    const live=fresh.data(),profile=billing.exists()?billing.data():null;
    if((profile?.revision||0)!==expectedRevision || live.paid!==member.paid){
      throw Error('Payment details changed in another session. Cancel, refresh the roster, and try again.');
    }
    if(live.archived===true||exempt(live))throw Error('Exempt or archived accounts do not need a payment date.');
    const category=profile?.category||defaultCategory(live);
    if(category==='family-covered')throw Error('Set the date on the family payer. This member is covered automatically.');
    if(live.plan==='Family'&&!profile)throw Error('Use Edit once to choose the class program and family billing category.');
    // The same planSave used by Edit preserves month-end coverage and receipt rules.
    const planned=planSave({member:{...live,email,paid:true},oldMember:live,profile,payer:null,
      category,payerEmail:'',wantsPaid:true,paidOn,receipts,action,targetId,today:gymDate()});
    const next={...planned.profile,updatedAt:serverTimestamp(),updatedBy:actor};
    // Read first, then commit the member status, billing profile and optional receipt together.
    // No name, belt, waiver, access, attendance, PIN or directory fields are overwritten.
    tx.set(memberRef,{paid:true,updatedAt:serverTimestamp()},{merge:true});
    tx.set(profileRef,next);
    if(planned.receipt){
      const receiptId=email+'_'+String(next.sequence).padStart(6,'0');
      tx.set(doc(db,'payments',receiptId),{...planned.receipt,createdAt:serverTimestamp(),recordedBy:actor});
    }
    if(planned.correction){
      tx.set(doc(db,'paymentCorrections',email+'_'+next.revision),{
        ...planned.correction,createdAt:serverTimestamp(),recordedBy:actor
      });
    }
    return {profile:next,member:{...live,paid:true},receipt:planned.receipt,correction:planned.correction};
  });
  // A failed transaction must never make the roster look successfully saved.
  if(auth.currentUser?.email?.toLowerCase()===actor)profiles.set(email,result.profile);
  return result;
}

/** Bind once. Opening/choosing/cancelling never writes; only Save calls onSave. */
export function createPaidDatePicker({onSave,restoreFocus=()=>{}}){
  const dialog=document.querySelector('#paid-date-dialog');
  if(!dialog)return null;
  const form=dialog.querySelector('form');
  const date=form.elements.paidOn;
  const save=dialog.querySelector('#paid-date-save');
  const cancel=dialog.querySelector('#paid-date-cancel');
  const name=dialog.querySelector('#paid-date-member');
  const coverage=dialog.querySelector('#paid-date-coverage');
  const message=dialog.querySelector('#paid-date-message');
  const choice=form.elements.paymentAction;
  const review=dialog.querySelector('#paid-date-review');
  let selection=null,busy=false,opener=null,request=0,month='',rows=[],loaded=false;

  async function checkMonth(){
    const key=date.value.slice(0,7);
    if(!selection || !date.value || (month===key && loaded))return preview();
    const token=++request;
    month=key;loaded=false;rows=[];review.hidden=true;preview();
    try{
      const found=await receiptsForDate(selection.email,date.value);
      if(token!==request||!selection)return;
      rows=found;loaded=true;
      choice.replaceChildren(new Option('Record or reuse this date','record'));
      for(const row of rows){
        choice.add(new Option('Correct '+row.paidOn+' · '+money(row.amountCents)+' (#'+row.sequence+')','correct:'+row.id));
      }
      if(rows.length)choice.add(new Option('Record another payment of '+money(selection.amount),'additional'));
      review.hidden=!rows.length;
      preview();
    }catch(_){
      if(token===request)message.textContent='Could not verify prior payments. Reopen the date picker to retry.';
    }
  }

  function preview(){
    message.textContent='';message.removeAttribute('data-error');
    if(!date.value){coverage.textContent='Choose a date. Nothing changes until you press Save date.';save.disabled=true;return;}
    try{
      const period=paymentPeriod(date.value);
      if(!loaded){coverage.textContent='Checking this month’s payments…';save.disabled=true;return;}
      const same=rows.find(row=>row.paidOn===date.value);
      const correcting=choice.value.startsWith('correct:');
      const duplicate=rows.length && choice.value==='record' && !same;
      const existing=rows.reduce((sum,row)=>sum+row.amountCents,0);
      const adding=!correcting && (!same || choice.value==='additional');
      coverage.textContent='Month total '+money(existing)+' → '+money(existing+(adding&&!duplicate?selection.amount:0))+'. ';
      if(duplicate)coverage.textContent+='Choose which receipt to correct or confirm another payment.';
      else if(correcting)coverage.textContent+='Only the date changes. The original receipt stays on file.';
      else if(!adding)coverage.textContent+='Reuse this payment. No new receipt.';
      else coverage.textContent+='Record '+money(selection.amount)+' for '+period.periodStart.slice(0,7)+'.';
      if(month<gymDate().slice(0,7))coverage.textContent+=' This is a past month.';
      if(month>gymDate().slice(0,7))coverage.textContent+=' This covers a future month only.';
      save.disabled=busy||Boolean(duplicate);
    }catch(error){ window.RRDiagnostics?.report(error,'portal');coverage.textContent=error.message;save.disabled=true;}
  }
  function showCalendar(){
    // Keep this inside the user's click/keyboard gesture. Unsupported browsers
    // retain a normal, focused date input with their own calendar affordance.
    if(typeof date.showPicker==='function'){try{date.showPicker();}catch(_){/* Native input remains usable. */}}
  }
  function setBusy(value){
    busy=value;date.disabled=value;choice.disabled=value;cancel.disabled=value;save.disabled=value||!date.value||!loaded;
    save.textContent=value?'Saving…':'Save date';
    form.setAttribute('aria-busy',String(value));
  }
  date.addEventListener('input',()=>{++request;loaded=false;review.hidden=true;save.disabled=true;});
  date.addEventListener('change',checkMonth);
  date.addEventListener('blur',()=>{if(!busy&&!loaded&&date.value)void checkMonth();});
  choice.addEventListener('change',preview);
  date.addEventListener('click',showCalendar);
  cancel.addEventListener('click',()=>{if(!busy)dialog.close();});
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  dialog.addEventListener('close',()=>{
    const email=selection?.email;
    ++request;selection=null;month='';loaded=false;rows=[];
    if(opener?.isConnected)opener.focus({preventScroll:true});
    else if(email)restoreFocus(email);
    opener=null;
  });
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||!selection||!loaded||month!==date.value.slice(0,7)||save.disabled||!form.reportValidity())return;
    try{paymentPeriod(date.value);}catch(error){ window.RRDiagnostics?.report(error,'portal');message.textContent=error.message;message.dataset.error='true';return;}
    const intent={email:selection.email,expectedRevision:selection.expectedRevision,paidOn:date.value,
      action:choice.value.split(':')[0],targetId:choice.value.slice('correct:'.length)};
    setBusy(true);message.removeAttribute('data-error');message.textContent='Saving payment date…';
    try{
      await onSave(intent);
      setBusy(false);
      dialog.close();
    }catch(error){ window.RRDiagnostics?.report(error,'portal');
      setBusy(false);
      message.textContent=error?.message||'Could not save the date. Please try again.';
      message.dataset.error='true';
    }
  });
  return {
    open({email,memberName,currentDate='',expectedRevision=0,trigger=null,member}){
      if(busy||dialog.open)return;
      const profile=profiles.get(email);
      selection={email,expectedRevision,amount:monthlyCents(profile?.category||defaultCategory(member),profile)};opener=trigger;
      form.reset();name.textContent=memberName||email;date.value=currentDate;
      setBusy(false);review.hidden=true;void checkMonth();
      dialog.showModal();
      date.focus({preventScroll:true});
      showCalendar();
    }
  };
}
