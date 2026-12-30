const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(path.join(__dirname,'../family-admin.js'),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
async function setup({fail=false,role='owner',paused=false,additional=0,mixed=false}={}){
 const dom=new JSDOM('<a id="staff-family-link" href="#staff-family">Families</a><section id="staff-family"></section>',{url:'https://test.invalid/owner.html',runScripts:'outside-only'});
 const w=dom.window, calls=[];
 const children=[{id:'a',name:'Alex Sample',guardianEmail:' PARENT@example.invalid ',status:'active',rank:'White',stripes:0},{id:'b',name:'Blair Sample',guardianEmail:'parent@example.invalid',status:'active',rank:'Grey',stripes:1}];
 if(paused){children[0].status='paused';children[0].payerEmail='parent@example.invalid';}
 for(let i=0;i<additional;i++)children.push({...children[1],id:'c'+i,name:'Sibling '+i,payerEmail:'parent@example.invalid'});
 const members=[{id:'parent@example.invalid',name:'Parent Sample'},{id:'other@example.invalid',name:'Other Parent'}];
 if(mixed)members[0].plan='Family';
 const auth={currentUser:{uid:'owner'}};
 const exports={auth,db:{},collection:(_,name)=>name,query:name=>name,limit:()=>{},startAfter:()=>{},getDocsFromServer:async name=>{if(fail)throw Error();return {docs:(name==='children'?children:name==='billingProfiles'?members.map(m=>({id:m.id,category:mixed&&m.plan==='Family'?'adult':'family-payer',revision:1})):members.map(m=>({...m,active:true,enabled:true,archived:false}))).map(c=>({id:c.id,data:()=>c}))};},doc:(_,collection,id)=>({collection,id}),getDocFromServer:async ref=>{calls.push({waiver:ref.id});return {exists:()=>true,data:()=>({})};},approveChild:async(child,payload)=>{calls.push({id:child.id,payload});Object.assign(children.find(c=>c.id===child.id),payload,{payerEmail:payload.parentEmail});},attachWaiverPrint:(_,node)=>node.textContent='Test waiver'};
 const context=dom.getInternalVMContext();const mock=new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v]of Object.entries(exports))this.setExport(k,v);},{context});const module=new vm.SourceTextModule(source,{context});await module.link(()=>mock);await module.evaluate();await module.namespace.showFamilyAdmin({role});return {dom,w,d:w.document,api:module.namespace,calls,auth};
}

test('siblings group by normalized guardian; section, family and editor collapse independently',async()=>{
 const e=await setup(),d=e.d;assert.equal(d.querySelectorAll('.family-group').length,1);assert.equal(d.querySelectorAll('.family-child-row').length,2);assert.equal(d.querySelector('.family-parent strong').textContent,'Parent Sample');
 const panel=d.querySelector('.family-panel');assert.equal(panel.open,false);d.querySelector('#staff-family-link').click();assert.equal(panel.open,true);
 const group=d.querySelector('.family-group');group.querySelector('summary').click();assert.equal(group.open,false);group.querySelector('summary').click();assert.equal(group.open,true);
 const editor=d.querySelector('.family-child-editor');assert.equal(editor.open,false);editor.querySelector('summary').click();assert.equal(editor.open,true);panel.querySelector('summary').click();assert.equal(panel.open,false);assert.equal(e.calls.length,0);e.dom.window.close();
});
test('changing payer retains guardian, confirms rate and preserves sibling drafts',async()=>{
 const e=await setup(),d=e.d;d.querySelector('#staff-family-link').click();
 const forms=[...d.querySelectorAll('form')];const sibling=forms[1].elements.namedItem('rank');sibling.value='Yellow';sibling.dispatchEvent(new e.w.Event('input',{bubbles:true}));
 const siblingPayer=forms[1].elements.parentEmail;
 siblingPayer.value='other@example.invalid';siblingPayer.dispatchEvent(new e.w.Event('change',{bubbles:true}));
 forms[1].elements.householdRate.value='90';
 const payer=forms[0].elements.namedItem('parentEmail');payer.value='other@example.invalid';payer.dispatchEvent(new e.w.Event('change',{bubbles:true}));const amount=forms[0].elements.householdRate;assert.equal(amount.required,true);assert.equal(amount.placeholder,'$90 suggested');amount.value='90';forms[0].dispatchEvent(new e.w.Event('submit',{cancelable:true}));await tick();await tick();
 assert.equal(e.calls.length,1);assert.equal(e.calls[0].id,'a');assert.equal(e.calls[0].payload.parentEmail,'other@example.invalid');assert.equal(e.calls[0].payload.familyCents,9000);assert.equal(d.querySelectorAll('.family-group').length,1);assert.equal(d.querySelector('form[data-child-id="a"] [name=parentEmail]').value,'other@example.invalid');assert.equal(d.querySelector('form[data-child-id="b"] [name=rank]').value,'Yellow');const rate=d.querySelector('form[data-child-id="b"] [name=householdRate]');
 assert.equal(rate.value,'');assert.equal(rate.placeholder,'$180 suggested');
 assert.equal(d.querySelector('.family-panel').open,true);assert.match(d.body.textContent,/Changes saved/);e.dom.window.close();
});
test('waivers target child IDs and disallowed roles clear the directory',async()=>{const e=await setup();e.d.querySelector('.family-child-actions>button').click();await tick();assert.equal(e.calls[0].waiver,'a');await e.api.showFamilyAdmin({role:'coach'});assert.equal(e.d.querySelector('#staff-family').hidden,true);assert.equal(e.d.querySelectorAll('.family-child-row').length,0);e.dom.window.close();});
test('load failure shows retry and no fabricated family',async()=>{const e=await setup({fail:true});assert.equal(e.d.querySelectorAll('.family-group').length,0);assert.match(e.d.querySelector('[role=status]').textContent,/could not load/);e.dom.window.close();});


test('Paused rank edits keep check-in paused and resuming requires a new capped rate',async()=>{
  const e=await setup({paused:true,additional:3});
  try{
    const form=()=>e.d.querySelector('form[data-child-id="a"]');
    const rank=form().elements.rank;
    rank.value='Yellow';rank.dispatchEvent(new e.w.Event('change',{bubbles:true}));
    assert.equal(form().elements.householdRate.disabled,true);
    form().dispatchEvent(new e.w.Event('submit',{cancelable:true}));await tick();await tick();
    assert.equal(e.calls[0].payload.status,'paused');
    const resume=form().elements.resume;resume.checked=true;resume.dispatchEvent(new e.w.Event('change',{bubbles:true}));
    const rate=form().elements.householdRate;
    assert.equal(rate.required,true);assert.equal(rate.value,'');assert.equal(rate.placeholder,'$300 suggested');
    rate.value='301';assert.equal(form().checkValidity(),false);
    rate.value='280';assert.equal(form().checkValidity(),true);
    form().dispatchEvent(new e.w.Event('submit',{cancelable:true}));await tick();await tick();
    assert.equal(e.calls[1].payload.status,'active');assert.equal(e.calls[1].payload.familyCents,28000);
  }finally{e.dom.window.close();}
});

test('Active unlinked siblings show staff the missing step without changing existing adult dues',async()=>{
  const e=await setup({mixed:true});
  try{
    assert.equal(e.d.querySelectorAll('.family-link-status.is-linked').length,0);
    assert.match(e.d.querySelector('.family-link-status').textContent,/Payer link needed/);
    const form=e.d.querySelector('form[data-child-id="a"]');
    assert.equal(form.elements.confirmAdultPayer.required,true);
    form.elements.householdRate.value='225';
    form.elements.householdRate.dispatchEvent(new e.w.Event('change',{bubbles:true}));
    assert.equal(form.checkValidity(),false);assert.equal(e.calls.length,0);
    form.elements.confirmAdultPayer.checked=true;
    assert.equal(form.checkValidity(),true);
    form.dispatchEvent(new e.w.Event('submit',{cancelable:true}));await tick();await tick();
    assert.equal(e.calls.length,1);assert.equal(e.calls[0].payload.confirmAdultPayer,true);
    assert.equal(e.calls[0].payload.familyCents,22500);
  }finally{e.dom.window.close();}
});
