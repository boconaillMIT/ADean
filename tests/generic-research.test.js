const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createRequire}=require('node:module');
const rules=require('../generic-research/rules');
function fixture(type='one_time_pi',category='standard',missing=[]){
  const result={request_types:type==='both'?['waiver','one_time_pi']:[type],recipient_roles:{department_head:{name:'Jamie Example',email:'head@example.test'},waiver_pi:{name:'Alex Example',email:'pi@example.test'}}};
  for(const key of result.request_types)result[key]={requester_type:category,items:Object.fromEntries(rules.required[key==='waiver'?'waiver':category].map(field=>[field,{present:!missing.includes(field),note:'Please provide this detail.',...(field==='researcher_kerberos'?{value:'alexexample'}:{})}]))};
  return result;
}
const input=overrides=>({body:'Synthetic request text.',mode:'read',request_type:'auto',requester_type:'auto',cc:[],...overrides});
test('all PI categories require the researcher username and missing usernames never pass',()=>{
  for(const category of ['standard','incoming_faculty','emeritus']){
    const result=fixture('one_time_pi',category,['researcher_kerberos']);
    const review=rules.normalize(result,input());
    assert(review.groups[0].missing.some(field=>field.key==='researcher_kerberos'));
  }
});
test('an actually copied head counts as endorsement, while a copied unrelated person does not',()=>{
  const copied=rules.normalize(fixture('one_time_pi','standard',['endorsement']),input({cc:[{displayName:'Jamie Example',emailAddress:'head@example.test'}]}));
  assert(!copied.groups[0].missing.some(field=>field.key==='endorsement'));
  const unrelated=rules.normalize(fixture('one_time_pi','standard',['endorsement']),input({cc:[{displayName:'Someone Else',emailAddress:'else@example.test'}]}));
  assert(unrelated.groups[0].missing.some(field=>field.key==='endorsement'));
});
test('waivers check the actual PI copy and text cannot substitute for Cc',()=>{
  const missing=rules.normalize(fixture('waiver'),input({body:'PI on Cc: yes'}));
  assert(missing.groups[0].missing.some(field=>field.key==='pi_cc'));
  const copied=rules.normalize(fixture('waiver'),input({cc:[{displayName:'Alex Example',emailAddress:'pi@example.test'}]}));
  assert(!copied.groups[0].missing.some(field=>field.key==='pi_cc'));
});
test('combined requests remain inspectable on receipt but ask to split in compose mode',()=>{
  assert.equal(rules.normalize(fixture('both'),input()).splitRequired,false);
  assert.equal(rules.normalize(fixture('both'),input({mode:'compose'})).splitRequired,true);
});
test('blank prompts are still missing and incomplete model responses cannot become complete',()=>{
  const review=rules.normalize(fixture(),input({body:'Career trajectory: [provide details]'}));
  assert(review.groups[0].missing.some(field=>field.key==='career_trajectory'));
  const broken=fixture();delete broken.one_time_pi.items.budget;
  assert.throws(()=>rules.normalize(broken,input()),/omitted a checklist item/);
});
test('unit resource links start blank, allow only HTTPS, and do not duplicate',()=>{
  const review=rules.normalize(fixture('one_time_pi','standard',['career_trajectory']),input());
  assert.equal(rules.resourceLinks(review.groups).length,0);
  assert.throws(()=>rules.resourceLinks(review.groups,{policyUrl:'javascript:alert(1)'}),/https/);
  const settings={policyUrl:'https://example.test/policy',piTemplateUrl:'https://example.test/template'};
  const text=rules.promptText(review,settings,'');
  assert(text.includes(settings.policyUrl));
  assert(!rules.promptText(review,settings,text).includes(settings.policyUrl));
});
test('generated review text has no prefilled person, mailbox, approval, count or unit-specific cap',()=>{
  const review=rules.normalize(fixture('one_time_pi','standard',['career_trajectory']),input());
  const text=rules.missingText(review,{})+rules.summaryText(review);
  assert.doesNotMatch(text,/Plata|Desiree|dplata|soe-research|Quickbase|25%|9-month|one to two weeks/i);
  assert.match(text,/authorized reviewer/);
  assert.doesNotMatch(rules.emailHtml('<img src=x onerror=alert(1)>'),/<img/);
});
function backend(result=fixture(),options={}){
  const filename=require.resolve('../netlify/functions/parley-research-generic');
  const calls=[];
  const context={exports:{},require:createRequire(filename),process:{env:options.noKey?{}:{PARLEY_RESEARCH_API_KEY:'synthetic-key'}},AbortSignal,fetch:async(url,init)=>{
    calls.push({url,init});
    return {ok:!options.fail,json:async()=>({choices:[{message:{content:JSON.stringify(result)}}]})};
  }};
  vm.runInNewContext(fs.readFileSync(filename,'utf8'),context);
  return{calls,post:async body=>{const r=await context.exports.handler({httpMethod:'POST',body:JSON.stringify(body)});return{status:r.statusCode,...JSON.parse(r.body)};}};
}
test('the backend makes only one network call, to Parley, and excludes local approval rules',async()=>{
  const h=backend();const response=await h.post(input());
  assert.equal(response.status,200);assert.equal(h.calls.length,1);
  assert.equal(h.calls[0].url,'https://parley.api.mit.edu/v1/chat/completions');
  assert.match(JSON.parse(h.calls[0].init.body).messages[0].content,/Never enforce any particular school's effort cap/);
  assert.match(JSON.parse(h.calls[0].init.body).messages[0].content,/A plausible calendar date satisfies due_date for BOTH request types even when the time or time zone is not stated/);
  assert.doesNotMatch(JSON.stringify(response),/synthetic-key/);
});
test('bad input, missing credentials, service failures and partial checklists fail visibly',async()=>{
  const h=backend();for(const value of [null,[],{body:{}},input({cc:[{}]}),input({request_type:'unknown'})])assert.equal((await h.post(value)).status,400);
  assert.equal(h.calls.length,0);
  assert.equal((await backend(fixture(),{noKey:true}).post(input())).status,503);
  assert.equal((await backend(fixture(),{fail:true}).post(input())).status,502);
  assert.equal((await backend({request_types:['one_time_pi']}).post(input())).status,502);
});
test('generic browser code contains no database paths, fixed routing or automatic send API',()=>{
  const code=fs.readFileSync(require.resolve('../generic-research/review.js'),'utf8');
  assert.doesNotMatch(code,/qb-|quickbase|PLATA|FIXED_RAS|SOE_RESEARCH|sendAsync|displayReplyAllForm|dplata|soe-research/i);
  assert.deepEqual([...code.matchAll(/fetch\('([^']+)'/g)].map(match=>match[1]),['/.netlify/functions/parley-research-generic']);
});
const k99Input=extra=>input({body:'Please review the forwarded PI status request.\nReason: NIH K99/R00 career transition award.\nBudget: K99 phase $125K; R00 phase $249K per year.',...extra});
test('K99/R00 budget passes without effort in read and compose, while other missing checks remain',()=>{
  for(const mode of ['read','compose']) {
    const review=rules.normalize(fixture('one_time_pi','standard',['budget','salary_support','researcher_kerberos']),k99Input({mode}));
    const group=review.groups[0];
    assert(!group.missing.some(item=>item.key==='budget'));
    assert(group.missing.some(item=>item.key==='salary_support'));
    assert(group.missing.some(item=>item.key==='researcher_kerberos'));
    assert.match(group.mechanismNote,/K99\/R00 detected/);
    assert.match(rules.summaryText(review),/Present: Proposal budget/);
    assert.doesNotMatch(rules.promptText(review,{},''),/researcher’s effort/);
  }
});
test('K99 missing budget still fails and its inserted prompt requests budget alone',()=>{
  const review=rules.normalize(fixture(),k99Input({body:'NIH K99/R00 request. Salary support: $50000.'}));
  assert(review.groups[0].missing.some(item=>item.key==='budget'));
  assert.match(rules.promptText(review,{},''),/Proposal budget: \[state the proposal budget\]/);
});
test('K99 accepts verbatim budget evidence from prose or pasted attachments but never invented evidence',()=>{
  const result=fixture('one_time_pi','standard',['budget']);
  result.one_time_pi.items.budget_amount={present:true,value:'the proposal requests $125000'};
  const review=rules.normalize(result,input({body:'NIH K99 request.',attachment_text:'For year one, the proposal requests $125000.'}));
  assert(!review.groups[0].missing.some(item=>item.key==='budget'));
  const invented=rules.normalize(result,input({body:'NIH K99 request with no budget stated.'}));
  assert(invented.groups[0].missing.some(item=>item.key==='budget'));
});
test('ordinary PI requests and waivers retain their original checklist',()=>{
  const review=rules.normalize(fixture('one_time_pi','standard',['budget']),input({body:'NIH R01 proposal. Budget: $125000.'}));
  assert(review.groups[0].missing.some(item=>item.key==='budget'));
  assert.equal(review.groups[0].mechanismNote,'');
  const waiver=rules.normalize(fixture('waiver'),k99Input());
  assert.equal(waiver.groups[0].mechanismNote,'');
});


test('configured guidance and template URLs become embedded document titles',()=>{
  const review=rules.normalize(fixture('one_time_pi','standard',['career_trajectory']),input());
  const settings={policyUrl:'https://example.test/policy?tab=one&view=full',piTemplateUrl:'https://example.test/template#section'};
  const links=rules.resourceLinks(review.groups,settings);
  const html=rules.emailHtml(rules.missingText(review,settings),links);
  assert.match(html,/<a href="https:\/\/example.test\/policy\?tab=one&amp;view=full">PI \/ Co-PI guidance<\/a>/);
  assert.match(html,/<a href="https:\/\/example.test\/template#section">PI \/ Co-PI request template<\/a>/);
  assert.doesNotMatch(html,/guidance:<br>/);
  assert.equal(rules.promptText(review,settings,html).includes('Helpful resources:'),false);
});
test('waiver links, edited text, CRLF and unconfigured URLs preserve their destinations',()=>{
  const group={type:'waiver',missing:[{}]};
  const links=rules.resourceLinks([group],{waiverTemplateUrl:'https://example.test/waiver'});
  const html=rules.emailHtml('My edited introduction.\r\nWaiver request template:\r\nhttps://example.test/waiver\r\nhttps://other.test/untouched',links);
  assert.match(html,/My edited introduction/);
  assert.match(html,/<a href="https:\/\/example.test\/waiver">Waiver request template<\/a>/);
  assert.match(html,/<a href="https:\/\/other.test\/untouched">https:\/\/other.test\/untouched<\/a>/);
});
test('link rendering escapes user text, labels and URL attributes',()=>{
  const url='https://example.test/?x="unsafe"&y=one';
  const html=rules.emailHtml('<img src=x onerror=alert(1)> '+url,[{url,label:'<script>unsafe</script>'}]);
  assert.doesNotMatch(html,/<img|<script>|href="[^"]*"unsafe/);
  assert.match(html,/&lt;img/);assert.match(html,/&lt;script&gt;/);assert.match(html,/&quot;unsafe&quot;&amp;y=one/);
});
