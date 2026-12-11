const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const schools=require('../research-schools');
const rules=require('../generic-research/rules');

function fixture(school='VPR',category='standard',type='one_time_pi'){
  return {request_types:[type],[type]:{requester_type:category,items:Object.fromEntries(schools.checklist(rules.required,school,type==='waiver'?'waiver':category).map(key=>[key,{present:true,value:key==='researcher_kerberos'?'alexexample':'',note:''}]))},recipient_roles:{}};
}
const input=school=>({school,body:'Synthetic request for Alex Example.',mode:'compose',cc:[]});

test('school choices are fixed and the existing default is SOE',()=>{
  assert.deepEqual(schools.options,['SOE','SHASS','Sloan','SCC','SA&P','VPR','Provost’s Office']);
  assert.equal(schools.profile().id,'SOE');
  assert.throws(()=>schools.profile('unknown'));
  for(const category of ['standard','incoming_faculty','emeritus','waiver'])assert.deepEqual(schools.checklist(rules.required,'SOE',category),rules.required[category]);
});

test('CV is required for every SHASS and VPR PI category but not for waivers',()=>{
  for(const school of ['SHASS','VPR'])for(const category of ['standard','incoming_faculty','emeritus']){
    const result=rules.normalize(fixture(school,category),input(school));
    assert(result.groups[0].missing.some(field=>field.key==='cv'));
    const confirmed=rules.normalize(fixture(school,category),{...input(school),cv_provided:true});
    assert(!confirmed.groups[0].missing.some(field=>field.key==='cv'));
    const waiver=rules.normalize(fixture(school,category,'waiver'),input(school));
    assert(!waiver.groups[0].items.some(field=>field.key==='cv'));
  }
  for(const school of ['SOE','Sloan','SCC','SA&P','Provost’s Office'])assert(!schools.checklist(rules.required,school,'standard').includes('cv'));
});

test('CV document text counts, but a bare attachment reference or invented excerpt does not',()=>{
  for(const school of ['SHASS','VPR']){
    const result=fixture(school);
    const evidence='Curriculum Vitae for Alex Example. Education: PhD in Engineering. Publications: Synthetic Sensors.';
    result.one_time_pi.items.cv={present:true,value:evidence};
    assert(!rules.normalize(result,{...input(school),attachment_text:evidence}).groups[0].missing.some(field=>field.key==='cv'));
    assert(rules.normalize(result,{...input(school),attachment_text:'CV attached.'}).groups[0].missing.some(field=>field.key==='cv'));
  }
});

test('non-SOE schools use the VPR-based list without presenting unverified local policy as configured',()=>{
  for(const school of ['SHASS','Sloan','SCC','SA&P','VPR','Provost’s Office']){
    const keys=schools.checklist(rules.required,school,'standard');
    assert(keys.includes('researcher_position'));assert(keys.includes('space_resources_oversight'));
    assert(!keys.includes('mentor_relationship'));assert(!keys.includes('research_landscape'));assert(!keys.includes('salary_support'));
    assert.equal(schools.profile(school).localRulesConfigured,school==='VPR');
    if(school!=='VPR')assert.match(schools.profile(school).note,/starting checklist|provisional/);
  }
});

function preferences(options={}){
  const values=options.storage||new Map(),elements={},redirects=[];
  const saved=options.roaming||{};
  class Element{
    constructor(){this.children=[];this.listeners={};this.style={};this.value='';this.textContent='';}
    set id(value){this._id=value;elements[value]=this;}get id(){return this._id;}
    replaceChildren(){this.children=[];}
    appendChild(child){this.children.push(child);return child;}
    addEventListener(name,fn){this.listeners[name]=fn;}
    setAttribute(name,value){this[name]=value;}
  }
  elements.schoolPicker=new Element();
  const context={ResearchSchools:schools,URL,
    document:{getElementById:id=>elements[id],createElement:()=>new Element()},
    location:{href:options.url||'https://waivercheck.netlify.app/research-compose.html',replace:url=>redirects.push(url)},
    localStorage:{getItem:key=>values.get(key)||null,setItem:(key,value)=>{if(options.storageFails)throw Error('Storage blocked');values.set(key,value);},removeItem:key=>values.delete(key)},
    Office:{AsyncResultStatus:{Succeeded:'ok'},context:{mailbox:{userProfile:{emailAddress:options.account||'a@example.test'},item:{subject:options.mode==='read'?'Received subject':{getAsync(){}}}},...(options.noRoaming?{}:{roamingSettings:{get:key=>saved[key],set:(key,value)=>{saved[key]=value;},saveAsync:cb=>cb(options.roamingFails?{status:'failed',error:{message:'Sync unavailable'}}:{status:'ok'})}})}}};
  let source=fs.readFileSync(require.resolve('../research-school-settings'),'utf8');
  if(options.selectionDisabled)source=source.replace('const schoolSelectionEnabled = true;', 'const schoolSelectionEnabled = false;');
  vm.runInNewContext(source,context);
  return{picker:context.ResearchSchoolPicker,context,elements,redirects,saved,values};
}

test('first launch keeps the SOE page and shows all school choices',async()=>{
  const h=preferences();const state=await h.picker.init('soe-compose');
  assert.equal(state.school,'SOE');assert.equal(state.redirected,false);assert.equal(h.redirects.length,0);
  assert.equal(h.elements.schoolSelect.value,'SOE');assert.equal(h.elements.schoolSelect.children.length,7);
});

test('school preference saves through Outlook and is restored on the next launch',async()=>{
  const h=preferences();await h.picker.save('SHASS');assert.equal(h.saved.researchReviewSchool,'SHASS');
  const again=preferences({roaming:h.saved,storage:h.values});assert.equal(again.picker.load(),'SHASS');
  await again.picker.init('soe-compose');assert.equal(again.redirects[0],'/generic-research/index.html?school=SHASS');
});

test('trial rollback restores the original SOE pane even with a saved or explicit other school',async()=>{
  const h=preferences({selectionDisabled:true,roaming:{researchReviewSchool:'VPR'},url:'https://waivercheck.netlify.app/waiver.html?school=SHASS',mode:'read'});
  const state=await h.picker.init('soe-read');assert.equal(state.school,'SOE');assert.equal(state.redirected,false);assert.equal(h.elements.schoolSelect,undefined);
  const other=preferences({selectionDisabled:true,roaming:{researchReviewSchool:'VPR'},mode:'read'});
  await other.picker.init('generic');assert.equal(other.redirects[0],'/waiver.html');
});

test('changing the picker saves and routes without changing another user’s default',async()=>{
  const h=preferences({noRoaming:true});await h.picker.init('soe-compose');
  h.elements.schoolSelect.value='VPR';await h.elements.schoolSelect.listeners.change();
  assert.equal(h.redirects[0],'/generic-research/index.html?school=VPR');
  assert.equal(preferences({noRoaming:true,storage:h.values,account:'b@example.test'}).picker.load(),'SOE');
});

test('local fallback survives a failed roaming save even when Outlook still has an old preference',async()=>{
  const h=preferences({roamingFails:true,roaming:{researchReviewSchool:'SOE'}});await h.picker.save('VPR');
  assert.equal(preferences({roaming:{researchReviewSchool:'SOE'},storage:h.values}).picker.load(),'VPR');
});

test('unsavable preferences produce an error instead of claiming a saved change',async()=>{
  const h=preferences({storageFails:true,roamingFails:true});await assert.rejects(h.picker.save('Sloan'));
});

test('routing returns SOE to the original page for the current Outlook mode',async()=>{
  for(const mode of ['read','compose']){
    const h=preferences({mode,url:'https://waivercheck.netlify.app/generic-research/index.html'});
    await h.picker.init('generic');assert.equal(h.redirects[0],mode==='read'?'/waiver.html':'/research-compose.html');
  }
});

test('invalid stored school never selects another school by accident',()=>{
  assert.equal(preferences({roaming:{researchReviewSchool:'garbage'}}).picker.load(),'SOE');
});

function backend(result=fixture()){
  const filename=require.resolve('../netlify/functions/parley-research-generic');
  const calls=[];const context={exports:{},require:createRequire(filename),process:{env:{PARLEY_RESEARCH_API_KEY:'synthetic-key'}},AbortSignal,
    fetch:async(url,init)=>{calls.push(JSON.parse(init.body));return{ok:true,json:async()=>({choices:[{message:{content:JSON.stringify(result)}}]})};}};
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),context);
  return{calls,post:async value=>{const r=await context.exports.handler({httpMethod:'POST',body:JSON.stringify(value)});return{status:r.statusCode,...JSON.parse(r.body)};}};
}

test('backend uses the selected school list and rejects unknown schools before calling Parley',async()=>{
  const h=backend();const result=await h.post({...input('VPR'),request_type:'one_time_pi',requester_type:'standard'});
  assert.equal(result.status,200);assert.equal(result.review.school,'VPR');
  assert.match(h.calls[0].messages[0].content,/Selected school\/office: VPR/);
  assert(result.review.groups[0].missing.some(field=>field.key==='cv'));
  const bad=backend();assert.equal((await bad.post(input('unknown'))).status,400);assert.equal(bad.calls.length,0);
});

test('the original manifest retains its identity and supports both read and compose windows',()=>{
  const manifest=fs.readFileSync(require.resolve('../manifest.xml'),'utf8');
  assert.match(manifest,/<Id>4b6c2e1a-9f3d-4c7a-8e21-7c1a9f0d0001<\/Id>/);
  assert.match(manifest,/MessageReadCommandSurface/);assert.match(manifest,/MessageComposeCommandSurface/);
  const sender=fs.readFileSync(require.resolve('../research-review-manifest.xml'),'utf8');
  assert.match(sender,/<Id>1da22b90-85d0-4c65-b71c-5d23017c6e42<\/Id>/);
});
