import {status,BILLING_CATEGORIES,defaultCategory,gymDate} from './billing-model.js?v=rr-20261230';

export function activePaymentAlerts(members,profiles,today=gymDate()) {
  const alerts=members.filter(member=>member.active===true && member.archived!==true).flatMap(member=>{
    const profile=profiles.get(member.email),payer=profiles.get(profile?.payerEmail);
    const state=status(member,profile,payer,today);
    if(state.current||state.pending)return [];
    const covered=profile?.category==='family-covered';
    return [{email:member.email,name:member.name||member.email,
      category:BILLING_CATEGORIES[profile?.category||defaultCategory(member)].label,
      paidThrough:state.paidThrough,nextDue:state.nextDue,
      editEmail:covered?profile.payerEmail:member.email,covered,
      description:state.review?'Returning member — review prior billing before recording payment.':covered?'Family payment due — record payment on the family payer only.':state.nextDue?'Payment due '+state.nextDue+'.':'No current payment recorded.'}];
  });
  const byPayer=new Map();
  for(const alert of alerts){
    const key=alert.editEmail;
    const group=byPayer.get(key)||{primary:null,children:[]};
    if(alert.covered)group.children.push(alert);
    else group.primary=alert;
    byPayer.set(key,group);
  }
  const grouped=[];
  for(const {primary,children} of byPayer.values()){
    const item=primary||children[0];
    if(children.length){
      item.description+=' Covered members: '+children.map(x=>x.name).join(', ')+'.';
      item.covered=true;
    }
    grouped.push(item);
  }
  return grouped.sort((a,b)=>(a.nextDue||'9999').localeCompare(b.nextDue||'9999')||a.name.localeCompare(b.name));
}
