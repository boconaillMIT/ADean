const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../commitment.html'),'utf8');
function harness({partial=false}={}){
 const nodes={},calls=[];let ready;
 function get(id){if(nodes[id])return nodes[id];let content='';const node={value:'',checked:false,style:{},disabled:false,listeners:{},classList:{toggle(){}},addEventListener(event,fn){this.listeners[event]=fn;}};nodes[id]=node;
 Object.defineProperty(node,'innerHTML',{get(){return content;},set(value){content=value;if(id==='paymentRows'){
  for(const match of value.matchAll(/<input id='(pay_\d+_\w+)'[^>]*\bvalue='([^']*)'/g))get(match[1]).value=match[2];
  for(const match of value.matchAll(/<select id='(pay_\d+_type)'>([\s\S]*?)<\/select>/g))get(match[1]).value=/<option value='([^']*)' selected>/.exec(match[2])?.[1]||'';
 }}});return node;}
 const context={CommitmentSchedule:require('../commitment-schedule'),document:{getElementById:get},Office:{onReady(fn){ready=fn;}},Intl,fetch:async(url,options)=>{
  const data=JSON.parse(options.body);calls.push(data);let result;
  if(data.mode==='choices')result={choices:{6:['FY27'],12:['EXAMPLE']}};
  else if(data.mode==='payment-options')result={paymentFields:[{id:13,properties:{choices:['Budget Transfer']}}]};
  else if(data.mode==='check')result={duplicate:false};
  else result={created:true,recordId:100,url:'https://mit.quickbase.com/db/bs2metn5i?a=dr&rid=100',scheduleCreated:!partial||data.mode==='complete-schedule',paymentIds:[200,201],...(partial&&data.mode==='create'?{recoveryToken:'synthetic-recovery',error:'Partial schedule'}:{})};
  return {ok:true,json:async()=>result,text:async()=>JSON.stringify(result)};
 }};
 vm.runInNewContext(html.split('<script>')[1].split('</script>')[0],context);ready();
 return {context,get,calls};
}
const tick=()=>new Promise(setImmediate);
async function fill(h){await tick();h.context.fillForm({name:'Synthetic commitment',person:'Exampleton, Riley',amount:125000,fyStart:'FY27',years:2},[],[{fy:'FY2027',amount:50000},{fy:'FY2028',amount:75000,type:'Budget Transfer'}]);await tick();}
test('reviewed FY payments are included with creation and verified success is shown',async()=>{
 const h=harness();await fill(h);assert.match(h.get('scheduleTotal').textContent,/matches the commitment/);
 h.context.createCommitment(false);await tick();const create=h.calls.find(c=>c.mode==='create');assert.equal(create.paymentSchedule.length,2);assert.equal(create.paymentSchedule[1].amount,75000);
 assert.match(h.get('createResult').innerHTML,/2 projected payment\(s\) saved and verified/);assert.equal(h.get('createBtn').disabled,true);
});
test('mismatched totals block creation in the pane',async()=>{
 const h=harness();await fill(h);h.get('pay_0_amount').value='1';h.context.createCommitment(false);await tick();assert(!h.calls.some(c=>c.mode==='create'));assert.match(h.get('createResult').innerHTML,/must add up/);
});
test('partial completion offers payment-only recovery and never repeats parent creation',async()=>{
 const h=harness({partial:true});await fill(h);h.context.createCommitment(false);await tick();assert.match(h.get('createResult').innerHTML,/do not create it again/);
 h.get('attachmentText').listeners.input();assert.match(h.get('createResult').innerHTML,/Retry missing/);
 await h.get('retryScheduleBtn').listeners.click();h.context.createCommitment(false);await tick();
 assert.equal(h.calls.filter(c=>c.mode==='create').length,1);assert.equal(h.calls.filter(c=>c.mode==='complete-schedule').length,1);assert.match(h.get('createResult').innerHTML,/saved and verified/);
});
test('even split is an explicit action and does not invent payment dates',async()=>{
 const h=harness();await fill(h);h.get('splitPaymentsBtn').listeners.click();const rows=h.context.readPaymentRows();assert.equal(rows.length,2);assert.equal(Number(rows[0].amount),62500);assert.equal(rows[0].date,'');
});
test('multi-year commitments without explicit terms do not put the whole amount in the first FY',async()=>{
 const h=harness();await tick();h.context.fillForm({name:'Synthetic multi-year',amount:125000,fyStart:'FY27',years:3},[]);
 assert.equal(h.get('pay_0_amount').value,'');h.context.createCommitment(false);await tick();assert(!h.calls.some(c=>c.mode==='create'));
});
