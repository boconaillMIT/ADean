const {test,afterEach}=require('node:test');
const assert=require('node:assert/strict');
const Schedule=require('../commitment-schedule');
const {handler}=require('../netlify/functions/qb-commitment');
const Payments=require('../netlify/functions/lib/commitment-payments');
const original=global.fetch;
afterEach(()=>{global.fetch=original;delete process.env.QB_FINANCE_TOKEN;});
const plan=[{fy:'2027',amount:50000,date:'',type:''},{fy:'2028',amount:75000,date:'',type:'Budget Transfer'}];
const values={name:'Synthetic lab commitment',person:'Exampleton, Riley',amount:125000,department:'EXAMPLE'};
const event=body=>({httpMethod:'POST',body:JSON.stringify(body)});
const post=async body=>{const r=await handler(event(body));return {status:r.statusCode,...JSON.parse(r.body)};};
function mock({partial=false,failRead=false,invalidSchema=false}={}){
 const calls=[],parents=[],payments=[];let paymentAttempts=0;
 process.env.QB_FINANCE_TOKEN='synthetic-key';
 global.fetch=async(url,options)=>{
  const body=options.body?JSON.parse(options.body):null;calls.push({url,body});
  if(url.includes('/fields?'))return {ok:true,json:async()=>[11,12,13,24,25,42].map(id=>({id,properties:{formula:'',...(id===13?{choices:['Budget Transfer']}:{}),...(id===24?{choices:['Projected','Actual']}:{}),...(id===42?{masterTableId:invalidSchema?'other':'bs2metn5i'}:{})}}))};
  if(url.endsWith('/records/query')){
   if(body.from==='bs2mgyyvx'){
    if(failRead)throw Error('Service unavailable');
    return {ok:true,json:async()=>({data:payments,metadata:{totalRecords:payments.length}})};
   }
   const rows=body.where?parents:[];return {ok:true,json:async()=>({data:rows,metadata:{totalRecords:rows.length}})};
  }
  assert(url.endsWith('/records'));
  if(body.to==='bs2metn5i'){
   const row={...body.data[0],3:{value:100}};parents.push(row);return {ok:true,text:async()=>JSON.stringify({metadata:{createdRecordIds:[100]}})};
  }
  assert.equal(body.to,'bs2mgyyvx');paymentAttempts++;
  const rows=partial&&paymentAttempts===1?body.data.slice(0,1):body.data;
  for(const row of rows)payments.push({...row,3:{value:200+payments.length}});
  return {ok:!partial||paymentAttempts>1};
 };
 return {calls,parents,payments,get paymentAttempts(){return paymentAttempts;}};
}
test('fiscal-year projections need no invented payment date',()=>{
 const p=Schedule.validate(plan,125000);assert.equal(p[0].fy,'FY2027');assert.equal(p[0].date,'');
 assert.equal(Schedule.validate([{fy:'FY27',amount:'1,000.01'}],'1000.01')[0].amount,1000.01);
});
test('equal split preserves every cent and leaves dates unspecified',()=>{
 const p=Schedule.split(100,'FY27',3);assert.deepEqual(p.map(r=>r.amount),[33.33,33.33,33.34]);assert(p.every(r=>r.date===''));
 assert.deepEqual(p.map(r=>r.fy),['FY2027','FY2028','FY2029']);
});
test('blank, mismatched, fractional-cent, invalid-FY and inconsistent-date schedules are rejected',()=>{
 for(const rows of [[],[{fy:'',amount:125000}],[{fy:'2027',amount:-1}],[{fy:'2027',amount:1.001}],[{fy:'2027',amount:100}],[{fy:'2027',amount:125000,date:'2027-07-01'}],[{fy:'2027',amount:125000,date:'2027-02-30'}]])assert.throws(()=>Schedule.validate(rows,125000));
 assert.equal(Schedule.validate([{fy:'2027',amount:125000,date:'2026-07-01'}],125000)[0].date,'2026-07-01');
});
test('creation without a complete schedule is blocked before any write or lookup',async()=>{
 const h=mock();const r=await post({mode:'create',values});assert.equal(r.status,400);assert.equal(h.calls.length,0);
});
test('creates one parent and linked Projected payments with correct FYs and amounts',async()=>{
 const h=mock();const r=await post({mode:'create',values,paymentSchedule:plan});
 assert.equal(r.status,200);assert.equal(r.scheduleCreated,true);assert.equal(h.parents.length,1);assert.equal(h.payments.length,2);
 assert.deepEqual(r.paymentIds,[200,201]);
 for(const [i,p] of h.payments.entries()){
  assert.equal(p[42].value,100);assert.equal(p[24].value,'Projected');assert.equal(p[25].value,'FY'+(27+i));assert.equal(p[12].value,plan[i].amount);assert.equal(p[11],undefined);assert.equal(p[14],undefined);
 }
});
test('unavailable schema and invalid payment types stop before parent creation',async()=>{
 for(const [settings,p] of [[{invalidSchema:true},plan],[{},[{fy:'2027',amount:125000,type:'Not a payment type'}]]]){
  const h=mock(settings);const r=await post({mode:'create',values,paymentSchedule:p});assert.equal(r.status,500);assert.equal(h.parents.length,0);
 }
});
test('partial save returns the created parent and retries only the missing payment',async()=>{
 const h=mock({partial:true});const first=await post({mode:'create',values,paymentSchedule:plan});
 assert.equal(first.status,207);assert.equal(first.created,true);assert.equal(first.scheduleCreated,false);assert(first.recoveryToken);assert.equal(h.parents.length,1);assert.equal(h.payments.length,1);
 const recovered=await post({mode:'complete-schedule',recoveryToken:first.recoveryToken});
 assert.equal(recovered.status,200);assert.equal(recovered.scheduleCreated,true);assert.equal(h.parents.length,1);assert.equal(h.payments.length,2);
 const writes=h.calls.filter(c=>c.body?.to==='bs2mgyyvx');assert.equal(writes[1].body.data.length,1);assert.equal(writes[1].body.data[0][25].value,'FY28');
 const again=await post({mode:'complete-schedule',recoveryToken:first.recoveryToken});assert.equal(again.scheduleCreated,true);assert.equal(h.paymentAttempts,2);assert.equal(h.parents.length,1);
});
test('failed payment verification reports partial completion, never full success',async()=>{
 const h=mock({failRead:true});const r=await post({mode:'create',values,paymentSchedule:plan});
 assert.equal(r.status,207);assert.equal(r.scheduleCreated,false);assert.equal(h.parents.length,1);assert.equal(h.paymentAttempts,0);
});
test('retry rejects changed parent amounts and tampered receipts without new writes',async()=>{
 const h=mock({partial:true});const first=await post({mode:'create',values,paymentSchedule:plan});h.parents[0][11].value=126000;
 assert.equal((await post({mode:'complete-schedule',recoveryToken:first.recoveryToken})).status,500);assert.equal(h.paymentAttempts,1);
 assert.throws(()=>Payments.readReceipt(first.recoveryToken+'x','synthetic-key'));
});
test('retry refuses to add a schedule over unexpected existing payment records',async()=>{
 const h=mock({partial:true});const first=await post({mode:'create',values,paymentSchedule:plan});h.payments[0][12].value=1;
 const r=await post({mode:'complete-schedule',recoveryToken:first.recoveryToken});assert.equal(r.scheduleCreated,false);assert.equal(h.paymentAttempts,1);
});
