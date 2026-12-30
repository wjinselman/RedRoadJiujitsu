const KIDS_DAYS = ['Wed', 'Fri'];
const KIDS_HOURS = 'Kids BJJ check-in opens Wednesday and Friday, 5:45–7:00 PM Central. Judo opens Monday and Thursday at 5:45 PM.';
export const CLASS_HOURS = 'Central time: Kids Wednesday and Friday, 5:45–7:00 PM. Judo Monday and Thursday, 5:45–7:00 PM. Women’s No-Gi Tuesday, 5:45–7:00 PM. Adults Monday through Friday, 6:45–8:00 PM.';
export function classGroup(record) {
  const plan = String(record?.plan || '').toLowerCase();
  if (record?.developerTest || plan.includes('family')) return ['kids','adult'].includes(record?.selectedProgram) ? record.selectedProgram : null;
  if (plan.includes('judo')) return 'judo';
  if (plan.includes('kid')) return 'kids';
  if (['adult','coach','military','service','first responder'].some(value => plan.includes(value))) return 'adult';
  return null;
}
export function gymTime(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(p=>[p.type,p.value]));
  return {minutes:Number(p.hour)*60+Number(p.minute),weekday:p.weekday,classDate:p.year+'-'+p.month+'-'+p.day};
}
export function classOptions(record,now=new Date()){
  const {minutes,weekday,classDate}=gymTime(now);
  const group=classGroup(record);
  if(!group || ['Sat','Sun'].includes(weekday))return [];
  const options=[];
  function add(className,classKey){
    options.push({classDate,className,classKey:classKey||className.toLowerCase().replace(/[^a-z0-9]+/g,'-')});
  }
  if(minutes>=1065 && minutes<1140){
    if(['Mon','Thu'].includes(weekday))add('Judo');
    if(group==='kids' && KIDS_DAYS.includes(weekday))add(weekday==='Fri'?'Kids No-Gi':'Kids Jiu Jitsu');
    if(group==='adult' && weekday==='Tue')add("Women's No-Gi",'womens-no-gi');
  }
  if(group==='adult' && minutes>=1125 && minutes<1200){
    add(['Tue','Fri'].includes(weekday)?'Adult No-Gi':'Adult Jiu Jitsu');
  }
  return options;
}
export function currentClass(record, now=new Date()){
  const options=classOptions(record,now);
  if(options.length===1)return options[0];
  return options.find(option=>option.classKey===record?.selectedClass)||null;
}
export function checkInNotice(record, now=new Date()) {
  if (!record) return 'Check-in is only available during scheduled class times, starting 15 minutes before class. '+CLASS_HOURS;
  const group=classGroup(record);
  if (!group) return record.developerTest || String(record.plan||'').toLowerCase().includes('family') ? 'Choose Kids or Adult class to check in.' : 'Your account needs a Kids, Adult or Judo program assigned. Ask a coach for help.';
  if(group==='judo') return currentClass(record,now) ? 'Check-in is open for Judo.' : 'Judo check-in opens Monday and Thursday, 5:45–7:00 PM Central. Class runs 6:00–7:00 PM.';
  const slot=currentClass(record,now);
  if(slot) return 'Check-in is open for '+slot.className+'.';
  if(classOptions(record,now).length>1)return 'Two classes are open. Choose the class you are attending.';
  if (group === 'kids') return KIDS_HOURS;
  const t=gymTime(now);
  if(!['Sat','Sun'].includes(t.weekday) && t.minutes<1125) return 'Adult class check-in opens at 6:45 PM Central.';
  return 'Adult class check-in is closed. '+CLASS_HOURS;
}
