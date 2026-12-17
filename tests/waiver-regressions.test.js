const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const backend = fs.readFileSync(require.resolve('../netlify/functions/qb-waiver'), 'utf8');
const html = fs.readFileSync(require.resolve('../waiver.html'), 'utf8');
const uiSource = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const empty = () => ({data:[]});
const row = (id, kc, ordinal, extra={}) => ({3:{value:id},29:{value:kc},18:{value:ordinal},...extra});
function api(responses) {
  const calls=[];
  const context={exports:{},process:{env:{QB_RESEARCH_TOKEN:'test-token'}},fetch:async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    assert(responses.length,'Unexpected upstream request');
    const response=responses.shift();
    return {ok:response.ok!==false,json:async()=>response.body || response};
  }};
  vm.runInNewContext(backend,context);
  return {calls,async post(input){const response=await context.exports.handler({httpMethod:'POST',body:JSON.stringify(input)});return {status:response.statusCode,...JSON.parse(response.body)};}};
}
const values = {kc_number:990002,pi:'Example, Alex',dlc:'MechE',ras:'Test reviewer'};
const log = (overrides={}) => ({mode:'log',kerberos:'example',fy:'2027',values:{...values,...overrides}});

test('rechecking an already logged second waiver does not turn it into a third',async()=>{
  const h=api([{data:[row(1,990000,1),row(2,990002,2)]}]);
  const result=await h.post({mode:'count',kerberos:'example',kc_number:'990002',fy:'2027'});
  assert.equal(result.count,1);assert.equal(result.approvedCount,2);
  assert.equal(result.waiverOrdinal,2);assert.equal(result.alreadyLogged,true);
  assert.match(h.calls[0].body.where,/Approved/);assert.match(h.calls[0].body.where,/2027/);
});
test('a genuinely new third waiver remains third',async()=>{
  const h=api([{data:[row(1,990000,1),row(2,990001,2)]}]);
  const result=await h.post({mode:'count',kerberos:'example',kc_number:990002});
  assert.equal(result.waiverOrdinal,3);assert.equal(result.alreadyLogged,false);
});
test('saved ordinal stays stable when later proposals have also been approved',async()=>{
  const h=api([{data:[row(1,990000,1),row(2,990002,2),row(3,990003,3)]}]);
  assert.equal((await h.post({mode:'count',kerberos:'example',kc_number:990002})).waiverOrdinal,2);
});
test('blank and placeholder departments are rejected before any QuickBase call',async()=>{
  for(const dlc of ['', ' ', 'TBD', '[department]', 'unknown', 'N/A']) {
    const h=api([]); const result=await h.post(log({dlc}));
    assert.equal(result.status,400);assert.equal(result.field,'dlc');assert.equal(h.calls.length,0);
  }
});
test('count and duplicate-query failures prevent a write rather than guessing',async()=>{
  for(const responses of [[{ok:false,body:{}}],[empty(),{ok:false,body:{}}]]) {
    const h=api(responses);assert.equal((await h.post(log())).status,502);
    assert(h.calls.every(c=>c.url.endsWith('/records/query')));
  }
});
test('saving a second waiver verifies both its department and ordinal',async()=>{
  const persisted=row(2,990002,2,{8:{value:'MechE'},33:{value:'example'},6:{value:'2027'}});
  const h=api([empty(),{data:[row(1,990000,1)]},{data:[persisted]},{data:[persisted]}]);
  const result=await h.post(log());
  assert.equal(result.status,200);assert.equal(result.verified,true);assert.equal(result.waiverOrdinal,2);
  assert.equal(h.calls[2].body.data[0][8].value,'MechE');assert.equal(h.calls[2].body.data[0][18].value,2);
});
test('a successful HTTP response with a missing saved department is not success',async()=>{
  const h=api([empty(),empty(),{data:[]},{data:[row(2,990002,1,{33:{value:'example'},6:{value:'2027'}})]}]);
  assert.equal((await h.post(log())).status,502);
});
test('duplicate logging returns the original saved ordinal without writing again',async()=>{
  const h=api([{data:[row(2,990002,2,{6:{value:'2027'}})]}]);
  const result=await h.post(log());assert.equal(result.duplicate,true);assert.equal(result.waiverOrdinal,2);assert.equal(h.calls.length,1);
});

function ui(responses=[]) {
  const elements={},calls=[],opened=[];
  const element=id=>elements[id] ||= {value:'',innerHTML:'',textContent:'',style:{},checked:false,focus(){this.focused=true;},reportValidity(){return !!this.value;}};
  const context={Office:{onReady(){},context:{mailbox:{item:{displayReplyAllForm:body=>opened.push(body)}}}},
    document:{getElementById:element},fetch:async(url,init)=>{
      calls.push(JSON.parse(init.body));assert(responses.length,'Unexpected fetch');
      const response=responses.shift();if(response instanceof Promise)return response;
      return {ok:response.ok!==false,json:async()=>response};
    }};
  vm.runInNewContext(uiSource,context);
  context.lastResult={waiver:{values:{...values,kerberos:'example'},items:{}}};
  for(const [id,value] of Object.entries({kerbField:'example',approveKerbField:'example',rasField:'Test reviewer',waiverDepartment:'MechE'}))element(id).value=value;
  return {context,elements,element,calls,opened};
}
test('a third-to-second recheck removes the old final-waiver wording',()=>{
  const h=ui();h.context.applyWaiverMilestone({waiverOrdinal:3,fy:'2027'},h.context.lastResult.waiver);
  assert.match(h.context.currentApprovalBody,/3rd waiver/);
  h.context.applyWaiverMilestone({waiverOrdinal:2,fy:'2027',alreadyLogged:true},h.context.lastResult.waiver);
  assert.doesNotMatch(h.context.currentApprovalBody,/3rd|final one/);
  assert.match(h.elements.milestoneNotice.innerHTML,/#2/);
});
test('both approval and standalone logging block a missing department',async()=>{
  const h=ui();h.element('waiverDepartment').value='';
  await h.context.openReplyAllAndLog();await h.context.logWaiver();
  assert.equal(h.opened.length,0);assert.equal(h.calls.length,0);assert.equal(h.elements.waiverDepartment.focused,true);
});
test('approval reply uses the saved ordinal, not the preview or a prior count',async()=>{
  const h=ui([{count:2,waiverOrdinal:3,fy:'2027'},{logged:false,duplicate:true,waiverOrdinal:2,fy:'2027',message:'Already logged'}]);
  h.context.applyWaiverMilestone({waiverOrdinal:3,fy:'2027'},h.context.lastResult.waiver);
  await h.context.openReplyAllAndLog();
  assert.equal(h.opened.length,1);assert.doesNotMatch(h.opened[0],/3rd|final one/);
  assert.equal(h.calls[0].kc_number,990002);assert.equal(h.calls[1].values.dlc,'MechE');
});
test('failed save never opens an approval with an unverified count',async()=>{
  const h=ui([{count:1,waiverOrdinal:2,fy:'2027'},{ok:false,error:'Save failed'}]);
  await h.context.openReplyAllAndLog();assert.equal(h.opened.length,0);
});
test('checklist count refresh also updates the draft preview',async()=>{
  const h=ui([{count:1,waiverOrdinal:2,fy:'2027',alreadyLogged:true}]);
  h.context.applyWaiverMilestone({waiverOrdinal:3,fy:'2027'},h.context.lastResult.waiver);
  await h.context.checkWaiverLimit();assert.doesNotMatch(h.context.currentApprovalBody,/3rd|final one/);
  assert.match(h.elements.limitResult.innerHTML,/already logged as #2/);
});
test('a late preview response cannot overwrite a newer count',async()=>{
  let release;const pending=new Promise(resolve=>release=resolve);
  const h=ui([pending]);const request=h.context.checkWaiverMilestone('example',h.context.lastResult.waiver);
  h.context.applyWaiverMilestone({waiverOrdinal:2,fy:'2027'},h.context.lastResult.waiver);
  release({ok:true,json:async()=>({waiverOrdinal:3,fy:'2027'})});await request;
  assert.doesNotMatch(h.context.currentApprovalBody,/3rd|final one/);
});
test('missing extracted department is flagged and rendered as an editable required field',()=>{
  const h=ui();const waiver={values:{dlc:''},items:{dlc:{present:true}},overall:'complete'};
  const rendered=h.context.renderWaiver(waiver);
  assert.equal(waiver.items.dlc.present,false);assert.match(rendered,/Department \/ unit \(required to save\)/);
  assert.match(rendered,/id='waiverDepartment'[^>]*required/);assert.match(rendered,/Incomplete/);
});
test('the Parley result cannot mark an empty extracted department complete',async()=>{
  const source=fs.readFileSync(require.resolve('../netlify/functions/parley-waiver-check'),'utf8');
  const result={waiver:{items:Object.fromEntries(['principal_investigator','project_title','sponsor_name','dlc','due_date','ras_contact','late_reason'].map(key=>[key,{present:true}])),values:{dlc:''},overall:'complete'}};
  const context={exports:{},process:{env:{PARLEY_RESEARCH_API_KEY:'test-key'}},fetch:async()=>({ok:true,text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify(result)}}]})})};
  vm.runInNewContext(source,context);
  const response=await context.exports.handler({httpMethod:'POST',body:JSON.stringify({body:'Synthetic waiver request'})});
  const waiver=JSON.parse(response.body).result.waiver;
  assert.equal(waiver.items.dlc.present,false);assert.equal(waiver.overall,'incomplete');assert.equal(waiver.all_required_present,false);
});
test('malformed successful count responses are rejected rather than treated as zero',async()=>{
  const h=api([{body:{}}]);assert.equal((await h.post({mode:'count',kerberos:'example'})).status,502);
});
test('a changed count between review and saving requires a recheck without writing',async()=>{
  const h=api([empty(),{data:[row(1,990000,1),row(2,990001,2)]}]);
  assert.equal((await h.post(log({expected_ordinal:2}))).status,409);
  assert(h.calls.every(c=>c.url.endsWith('/records/query')));
});
test('a fourth-waiver draft still requires an explicitly confirmed exception',async()=>{
  const h=ui([{count:3,waiverOrdinal:4,fy:'2027'}]);
  await h.context.openReplyAllAndLog();assert.equal(h.calls.length,1);assert.equal(h.opened.length,0);
  assert.match(h.elements.approveLogResult.innerHTML,/BLOCKED/);
});
