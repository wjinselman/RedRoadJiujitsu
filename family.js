import {auth,db,firebaseConfigured,onAuthStateChanged,doc,getDocFromServer} from './firebase-client.js?v=54-member-nav';
import {myChildren,childLogin,checkInChild,normalize} from './family-store.js?v=rr-20261230';
import {monthInfo,fetchMonth,shiftMonth} from './attendance-month.js?v=rr-20261230';
import {currentClass,checkInNotice} from './class-schedule.js?v=rr-20261230';
import {attachWaiverPrint} from './waiver-pdf.js?v=54-member-nav';
const $=s=>document.querySelector(s),make=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};let generation=0,session=null,childOnly=false;
function valid(epoch){return epoch===generation&&session?.uid===auth.currentUser?.uid;}
// Update the class locally when a page stays open across a check-in window.
const refreshChecks=new Set();
function refreshClassTimes(){for(const refresh of refreshChecks)refresh();}
setInterval(refreshClassTimes,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshClassTimes();});
async function loadFamily(){if(!session)return;const epoch=generation;$('#refresh-family').disabled=true;$('#family-gate').textContent='Loading family profiles…';
 try{let children;const link=await childLogin(session.email);if(!valid(epoch))return;childOnly=!!link;if(link){const snap=await getDocFromServer(doc(db,'children',link.childId));children=snap.exists()?[{...snap.data(),id:snap.id}]:[];}else children=await myChildren(session);if(!valid(epoch))return;$('#add-child').hidden=childOnly;$('#family-intro').textContent=childOnly?'Your own rank and attendance. Check in during Kids BJJ or Judo.':'Your linked children. Check-in is available while your membership is active.';refreshChecks.clear();$('#children-list').replaceChildren();
 for(const child of children){const card=make('article','');card.className='child-card';card.append(make('h3',child.name),make('p',`${child.plan} · ${child.rank} · ${child.stripes} stripes`),make('p',child.status==='active'?(!child.payerEmail?'Ask staff to link the family payer before check-in.':child.familyActive===false?'Family membership inactive — contact staff.':'Parent linked · Approved for check-in.'):child.status==='pending'?'Waiver saved · Waiting for staff to confirm family coverage.':'Profile paused. Contact staff before training.'));
 if(child.loginEmail&&!childOnly)card.append(make('p',`Own-phone login approved: ${child.loginEmail}. Use Set Up Account with that email; no second enrollment is needed.`));
 const actions=make('div','');actions.className='family-actions';const status=make('p','');status.className='child-actions-status';status.setAttribute('role','status');
 const check=make('button',''),hours=make('p','');
 check.className='btn btn-red';check.type='button';
 let checking=false,done='';
 const refresh=()=>{
   const slot=currentClass({plan:'Kids'}),key=slot?slot.classDate+'_'+slot.classKey:'';
   if(done&&done!==key){done='';status.textContent='';}
   check.textContent=done?'Checked In':'Check In — '+(slot?.className||'Kids Class');
   check.disabled=checking||!!done||child.status!=='active'||!child.payerEmail||child.familyActive===false||!slot;
   hours.textContent=checkInNotice({plan:'Kids'});
 };
 refreshChecks.add(refresh);refresh();
 check.addEventListener('click',async()=>{
   const slot=currentClass({plan:'Kids'});
   if(!slot||checking||done||!valid(epoch))return refresh();
   checking=true;refresh();
   try{
     const fresh=await checkInChild(child);
     if(!valid(epoch))return;
     done=slot.classDate+'_'+slot.classKey;
     status.textContent=fresh?'Checked in.':'Already checked in for this class.';
   }catch(_){if(valid(epoch))status.textContent='Check-in could not be confirmed. Refresh before retrying.';}
   finally{checking=false;refresh();}
 });
 const waiver=make('button','View Signed Waiver');waiver.className='btn btn-dark';waiver.type='button';const print=make('div','');waiver.addEventListener('click',async()=>{waiver.disabled=true;try{const snap=await getDocFromServer(doc(db,'childWaivers',child.id));if(!valid(epoch))return;if(!snap.exists())throw Error();print.replaceChildren();attachWaiverPrint(snap.data(),print);}catch(_){if(valid(epoch))status.textContent='Waiver could not load. Please retry.'}finally{waiver.disabled=false}});
 const history=make('button','Attendance'),historyList=make('div','');
 history.type='button';history.className='btn btn-dark';
 let info=monthInfo(),request=0;
 async function showHistory(){
   const token=++request;
   history.disabled=true;historyList.textContent='Loading…';
   try{
     const rows=await fetchMonth(child.id,info,'childId');
     if(token!==request||!valid(epoch))return;
     const prev=make('button','Previous month'),next=make('button','Next month'),list=make('ul','');
     prev.type=next.type='button';prev.className=next.className='btn btn-dark';
     next.disabled=info.key>=monthInfo().key;
     prev.onclick=()=>{info=shiftMonth(info,-1);void showHistory();};
     next.onclick=()=>{info=shiftMonth(info,1);void showHistory();};
     rows.sort((a,b)=>b.classDate.localeCompare(a.classDate)).forEach(row=>list.append(make('li',row.classDate+' · '+row.className)));
     historyList.replaceChildren(make('p',info.label+' · '+rows.length+' classes'),prev,next,list);
   }catch(_){if(valid(epoch))historyList.textContent='Attendance could not load. Tap Attendance to retry.';}
   finally{history.disabled=false;}
 }
 history.onclick=()=>{info=monthInfo();void showHistory();};
 actions.append(check,history,waiver);card.append(hours,actions,status,historyList,print);$('#children-list').append(card);}
 if(!children.length)$('#children-list').append(make('p','Start with Add My Child. Each child gets a separate waiver, rank and attendance record.'));$('#family-gate').textContent='Signed in as '+session.email;
 }catch(_){if(valid(epoch))$('#family-gate').textContent='Family profiles could not load. Check your connection and ask staff to confirm the new rules were published.';}finally{if(valid(epoch))$('#refresh-family').disabled=false;}}
$('#add-child').onclick=()=>{$('#child-form-panel').hidden=false;$('#child-name').focus();};$('#cancel-child').onclick=()=>{$('#child-form-panel').hidden=true;};$('#refresh-family').onclick=loadFamily;
$('#child-form').onsubmit=async event=>{event.preventDefault();if(!session||childOnly)return;const dob=$('#child-dob').value,birth=new Date(dob+'T12:00:00'),now=new Date();let age=now.getFullYear()-birth.getFullYear();if(now.getMonth()<birth.getMonth()||(now.getMonth()===birth.getMonth()&&now.getDate()<birth.getDate()))age--;if(!Number.isFinite(age)||age<0||age>=18){$('#child-form-status').textContent='Use this form for children under 18.';return;}const loginEmail=normalize($('#child-login-email').value);if(loginEmail===normalize(session.email)){$('#child-form-status').textContent='Leave the child login blank when using your own account.';return;}try{sessionStorage.setItem('redroad:pendingChild',JSON.stringify({name:$('#child-name').value.trim(),dob,loginEmail,guardianUid:session.uid}));location.assign('waiver.html?child=1');}catch(_){$('#child-form-status').textContent='Allow tab storage before continuing.';}};
if(!firebaseConfigured||!auth)$('#family-gate').textContent='Sign-in is unavailable.';else onAuthStateChanged(auth,user=>{generation++;session=user&&!user.isAnonymous&&user.emailVerified?user:null;refreshChecks.clear();$('#children-list').replaceChildren();$('#child-form').reset();$('#child-form-panel').hidden=true;$('#family-app').hidden=!session;$('#family-login').hidden=!!session;$('#family-gate').textContent=session?'Loading…':'Sign in with your verified parent account to continue.';if(session)void loadFamily();});
