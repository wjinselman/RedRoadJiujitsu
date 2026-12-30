import {previousMonth,summarizeExpected,renderReport} from './billing-report.js?v=rr-20261230';
import {BILLING_CATEGORIES,money,needsBillingReview,monthlyCents,gymDate,defaultCategory,exempt,summarizePayments,status,familyPayerChoices,familyPayerProfile} from './billing-model.js?v=rr-20261230';

import {profiles,billingMembers,billingReady,memberBilling,paymentsForMonth,loadBillingProfiles} from './billing-store.js?v=rr-20261230';


const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let reportVersion=0,printMarkup='';

export function fillBillingForm(form,member,roster){

  const saved=profiles.get(member.email),review=needsBillingReview(member,saved);
  const profile=review?null:saved,category=profile?.category||defaultCategory(member);
  const paid=form.elements.paid,date=form.elements.paidOn;
  const state={saved,review,member,category,touched:false};
  form._billingState=state;
  const touch=()=>{state.touched=true;};

  const select=form.elements.billingCategory,payer=form.elements.familyPayer;

  select.innerHTML=Object.entries(BILLING_CATEGORIES).map(([key,value])=>`<option value="${key}">${escape(value.label)} — ${key==='family-payer'?'up to ':''}${money(value.cents)}</option>`).join('');

  select.value=category;

  const directory=[...new Map([...billingMembers.values(),...roster].map(person=>[person.email,person])).values()];
  const choices=familyPayerChoices(directory,profiles,member.email);
  payer.innerHTML='<option value="">Select the family payer</option>'+choices.map(person=>`<option value="${escape(person.email)}">${escape(person.name||person.email)} (${escape(person.email)})</option>`).join('');

  payer.value=profile?.payerEmail||'';

  paid.checked=!review&&memberBilling(member).current;
  date.value=profile?.manualStatusOnly?'':profile?.paidOn||'';
  const familyRate=form.elements.familyRate;
    familyRate.value=profile?.category==='family-payer' && profile.familyCents!==0
    ? (monthlyCents('family-payer',profile)/100).toFixed(2):'';
  const confirmReview=form.elements.confirmBillingReview;
  confirmReview.checked=false;
  confirmReview.closest('label').hidden=!review;
  confirmReview.required=review;
  if(review){paid.checked=false;date.value='';}

  const hint=form.querySelector('[data-billing-help]');

  const update=()=>{

    const covered=select.value==='family-covered';
    familyRate.closest('[data-family-rate]').hidden=select.value!=='family-payer';
    familyRate.disabled=select.value!=='family-payer';
    familyRate.required=select.value==='family-payer' && (form.elements.plan.value!=='Parent / Payer'||(profile?.category==='family-payer'&&profile.familyCents!==0));

    payer.closest('[data-family-payer]').hidden=!covered;
    form.elements.paidOn.closest('.billing-paid-on').hidden=covered;

    payer.required=covered;select.disabled=!billingReady;payer.disabled=!billingReady||!covered;

    form.elements.paid.disabled=!billingReady||covered;

    const isExempt=form.elements.coachAccess.checked||form.elements.paymentExempt.checked;

    if(select.value==='family-payer'&&!familyRate.value){
      paid.disabled=true;date.disabled=true;
    }else date.disabled=!billingReady||covered;
    if(covered){

      const p=familyPayerProfile(directory.find(person=>person.email===payer.value),profiles.get(payer.value));

      const state=status({}, {category:'family-covered'},p);

      form.elements.paid.checked=state.current;

      hint.textContent=!choices.length?'First save an active member as Family Plan - Payer in the roster.':'Covered by the selected family payer. $0 is added for this member. '+(state.paidThrough?'Paid through '+state.paidThrough+'; next due '+state.nextDue+'.':'Payment dates come from the payer.');

    }else if(select.value==='family-payer'&&!familyRate.value){
      hint.textContent='Confirm the total here, or save a new non-training parent without dues and confirm in Families.';
    }else{

      const state=memberBilling(member);

      hint.textContent=!billingReady?'Billing unavailable. Refresh the roster before changing payments.':isExempt?'Dues exempt: no payment will be recorded.':

        `${money(monthlyCents(select.value,{familyCents:familyRate.value?Math.round(Number(familyRate.value)*100):undefined}))} per month. Paid / Unpaid is a manual status. Enter a Paid on date to cover that calendar month; status becomes Past Due after month-end. `+

        (state.paidThrough?`Currently paid through ${state.paidThrough}.`:state.current?'No paid date is set; the Paid status stays manual.':'No paid date is set.');

    }

  };

  // Replace form-specific handlers each time Edit opens; never stack listeners.

  select.onchange=()=>{touch();paid.checked=false;date.value='';update();};

  payer.onchange=()=>{touch();update();};

  date.oninput=date.onchange=()=>{touch();if(date.value)paid.checked=true;update();};
  paid.onchange=()=>{touch();if(!paid.checked)date.value='';update();};
  familyRate.oninput=()=>{update();};

  form.elements.coachAccess.onchange=()=>{touch();update();};

  form.elements.paymentExempt.onchange=()=>{touch();update();};

  form.elements.plan.onchange=()=>{
    if(!member.email)select.value=defaultCategory({plan:form.elements.plan.value});
    update();
  };

  update();

}

export function billingIntent(form){

  if(!billingReady)throw Error('Billing unavailable. Publish the billing rules and refresh the roster before saving.');

  const {saved,member,review,touched}=form._billingState;
  const fields=form.elements,category=fields.billingCategory.value;
  const email=(member.email||fields.email.value).trim().toLowerCase();
  const prior=member.email?saved:profiles.get(email);
  const reviewed=review?fields.confirmBillingReview.checked:!member.email&&!!prior;
  if(review&&!reviewed)throw Error('Review prior billing before saving this member.');
  if(!member.email && prior && !window.confirm('This email has prior billing history. Start a new enrollment without reusing coverage? Receipts stay on file.'))throw Error('Review this email before adding the member.');
  const plan=fields.plan.value;
  if(!category.startsWith('family-') && !fields.coachAccess.checked && !fields.paymentExempt.checked &&
     defaultCategory({plan})!==category && (!member.email||member.plan!==plan||touched) &&
     !window.confirm('The program and billing rate differ. Keep '+plan+' at '+BILLING_CATEGORIES[category].label+' pricing?'))throw Error('Review the class program and billing category.');
  const familyCents=category==='family-payer'?Math.round(Number(fields.familyRate.value)*100):undefined;
  if(category==='family-payer' && !familyCents && (plan!=='Parent / Payer'||(prior?.category==='family-payer'&&prior.familyCents!==0&&!reviewed)))throw Error('Confirm household dues up to $300.');
  const keepBilling=!!member.email&&!!prior&&!review&&!touched;
  const wantsPaid=keepBilling?prior.paid:fields.paid.checked;
  const paidOn=keepBilling||category==='family-covered'?'':fields.paidOn.value;
  if(paidOn&&paidOn.slice(0,7)!==gymDate().slice(0,7)&&
    !window.confirm('This payment covers '+paidOn.slice(0,7)+'. It will not pay the current month. Continue?'))throw Error('Check the payment date.');
  if(paidOn&&!wantsPaid&&category!=='family-covered')throw Error('Check Paid before saving the date.');
  return {category,payerEmail:fields.familyPayer.value,wantsPaid,paidOn,familyCents,reviewed,keepBilling,expectedRevision:prior?.revision||0};

}

export function billingText(member){

  const s=memberBilling(member),p=profiles.get(member.email);

  return s.label+(s.paidThrough?' · Through '+s.paidThrough+' · Due '+s.nextDue:'')+(p?.category==='family-covered'?' · '+p.payerEmail:'');

}

export function invalidateReport(){

  ++reportVersion;printMarkup='';

  const print=document.querySelector('#billing-print');if(print)print.disabled=true;

  const result=document.querySelector('#billing-report-results');if(result)result.replaceChildren();

  const message=document.querySelector('#billing-report-status');if(message)message.textContent='Choose a month and load the report.';

}

export function setupBillingReport(canManage,onStatusChange=()=>{}){
  const panel=document.querySelector('#staff-billing');if(!panel)return;
  panel.hidden=!canManage;document.querySelector('#staff-billing-link').hidden=!canManage;invalidateReport();
  const month=document.querySelector('#billing-month');month.value=gymDate().slice(0,7);
  month.onchange=invalidateReport;
  document.querySelector('#billing-load').onclick=async()=>{
    if(!canManage)return;
    const version=++reportVersion,selected=month.value,today=gymDate();
    const message=document.querySelector('#billing-report-status'),button=document.querySelector('#billing-load');
    printMarkup='';document.querySelector('#billing-print').disabled=true;document.querySelector('#billing-report-results').replaceChildren();
    button.disabled=true;message.textContent='Loading dues and manually recorded payments…';
    try{
      const previous=previousMonth(selected);
      const loading=loadBillingProfiles();
    onStatusChange();
    const snapshot=await loading;
    if(!snapshot)throw Error('Roster changed. Reload the report.');
    onStatusChange(snapshot);
      if(version!==reportVersion)return;
      const expected=summarizeExpected([...snapshot.members.values()],snapshot.profiles);
    const [rows,previousRows]=await Promise.all([paymentsForMonth(selected),paymentsForMonth(previous)]);
      if(version!==reportVersion)return;
      rows.sort((a,b)=>a.paidOn.localeCompare(b.paidOn)||a.payerName.localeCompare(b.payerName));
      const data={selected,previous,rows,previousRows,expected,today};
      document.querySelector('#billing-report-results').innerHTML=renderReport(data);
      printMarkup='<h1>Red Road — Monthly Dues</h1>'+renderReport(data,true);
      message.textContent='Report ready. Expected dues are shown first.';
      document.querySelector('#billing-print').disabled=false;
    }catch(error){ window.RRDiagnostics?.report(error,'billing-load');if(version===reportVersion)message.textContent='Report could not load. '+(error.message||'Try again.');}
    finally{button.disabled=false;if(version===reportVersion)onStatusChange();}
  };
  document.querySelector('#billing-print').onclick=()=>{
    if(!printMarkup)return;
    const frame=document.createElement('iframe');frame.title='Printable monthly dues report';frame.style.cssText='position:fixed;width:1px;height:1px;bottom:0;border:0';
    frame.onload=()=>{frame.contentWindow.addEventListener('afterprint',()=>frame.remove(),{once:true});frame.contentWindow.focus();frame.contentWindow.print();};
    frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><title>Red Road Monthly Dues</title><style>body{font:12px Arial;color:#111;padding:20px}h1{font-size:22px}h3{font-size:16px;margin:20px 0 8px}p{line-height:1.45}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{padding:7px;border:1px solid #bbb;text-align:left;overflow-wrap:anywhere}thead{display:table-header-group}tr,.billing-metrics,.billing-comparison{break-inside:avoid}.billing-metrics{display:flex;gap:14px}.billing-metric{flex:1;padding:14px;border:1px solid #aaa}.billing-metric>span,.billing-metric>strong{display:block}.billing-metric>strong{font-size:26px;margin:8px 0}.billing-footnote,.billing-report-head p{color:#444;font-size:11px}.billing-bar-heading{display:flex;justify-content:space-between;margin:12px 0 5px}.billing-bar-heading small{margin-left:6px}.billing-bar-track{height:13px;background:#eee;border:1px solid #aaa}.billing-bar{height:100%;background:#a60c20;print-color-adjust:exact;-webkit-print-color-adjust:exact}.billing-bar.previous{background:#777}.billing-email{display:block;font-weight:normal;font-size:10px}.billing-exempt-list{list-style:none;padding:0}.billing-exempt-list li{display:flex;gap:12px;border-bottom:1px solid #ccc;padding:6px}.billing-exempt-list li span:first-child{flex:1}.billing-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}@page{margin:14mm}</style></head><body>'+printMarkup+'</body></html>';
    document.body.append(frame);
  };
}
