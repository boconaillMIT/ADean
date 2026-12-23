const {test,afterEach}=require('node:test');const assert=require('node:assert/strict');
const {findMatches,issueReview,validReview}=require('../netlify/functions/lib/commitment-duplicates');const {handler}=require('../netlify/functions/qb-commitment');
const original=global.fetch;afterEach(()=>{global.fetch=original;delete process.env.QB_FINANCE_TOKEN;});
const record=(id=7)=>({3:{value:id},6:{value:'FY27'},11:{value:125000},12:{value:'EXAMPLE'},14:{value:'EXAMPLE Resilient Systems Lab'},26:{value:'Active'},28:{value:'Exampleton, Riley'}});
const values={name:'Seed funding for new initiative',person:'Riley Exampleton',department:'EXAMPLE',amount:250000};
const event=b=>({httpMethod:'POST',body:JSON.stringify({...(b.mode==='create'?{paymentSchedule:[{fy:'FY2027',amount:b.values.amount}]}:{}),...b})}),read=r=>JSON.parse(r.body);
const paymentFields=()=>[11,12,13,24,25,42].map(id=>({id,properties:{...(id===13?{choices:[]}:{}),...(id===24?{choices:['Projected']}:{}),...(id===42?{masterTableId:'bs2metn5i'}:{})}}));
function mock(rows=[record()]){let writes=0,payments=[];process.env.QB_FINANCE_TOKEN='fictional-test-key';global.fetch=async(url,opts)=>{if(url.includes('/fields?'))return {ok:true,json:async()=>paymentFields()};const body=JSON.parse(opts.body);if(url.endsWith('/query')){const data=body.from==='bs2mgyyvx'?payments:rows;return {ok:true,json:async()=>({data,metadata:{totalRecords:data.length}})};}if(body.to==='bs2metn5i')writes++;else payments=body.data.map((row,i)=>({...row,3:{value:100+i}}));return {ok:true,text:async()=>JSON.stringify({metadata:{createdRecordIds:[9]}})};};return ()=>writes;}
test('different name and project-total amount still flags the same recipient; greeting alone does not',()=>{const a=findMatches(values,[record()]);assert.equal(a[0].recordId,7);assert(a[0].reasons.includes('Same commitment person'));assert(!a[0].reasons.includes('Same amount'));assert.equal(findMatches({...values,person:''},[record()],'Dear Riley Exampleton, support for this lab').length,0);assert.equal(findMatches({name:'Unrelated activity',person:'Elsewhere, Morgan',department:'OTHER',amount:12},[record()]).length,0);});
test('review acknowledgement expires and is bound to proposed values and current candidate details',()=>{const matches=findMatches(values,[record()]),token=issueReview(values,matches,'email','key',1000);assert(validReview(token,values,matches,'email','key',2000));assert(!validReview(token,{...values,amount:1},matches,'email','key',2000));assert(!validReview(token,values,[{...matches[0],status:'Closed'}],'email','key',2000));assert(!validReview(token,values,matches,'email','key',602000));assert(!validReview(token+'x',values,matches,'email','key',2000));});
test('check mode never writes; bare force cannot bypass candidates; valid reviewed create rechecks before one insert',async()=>{const writes=mock();const check=read(await handler(event({mode:'check',values})));assert(check.duplicate);assert.equal(writes(),0);assert(read(await handler(event({mode:'create',values,force:true}))).duplicate);assert.equal(writes(),0);const created=read(await handler(event({mode:'create',values,force:true,reviewToken:check.reviewToken})));assert(created.created);assert.equal(writes(),1);});
test('failed, malformed and incomplete duplicate queries always stop creation, including legacy force requests',async()=>{process.env.QB_FINANCE_TOKEN='test-key';for(const response of [{ok:false},{ok:true,json:async()=>({data:[]})},{ok:true,json:async()=>({data:[],metadata:{totalRecords:1}})}]){let calls=0;global.fetch=async()=>{calls++;return response;};const r=await handler(event({mode:'create',values,force:true}));assert.equal(r.statusCode,500);assert.equal(calls,1);}});
test('complete pagination is checked and matching on later pages prevents insertion',async()=>{process.env.QB_FINANCE_TOKEN='test-key';let calls=0;global.fetch=async(url,opts)=>{assert(url.endsWith('/query'));const skip=JSON.parse(opts.body).options.skip;calls++;return {ok:true,json:async()=>({data:skip?[record()]:[record(8)],metadata:{totalRecords:2}})};};const r=read(await handler(event({mode:'create',values})));assert.equal(r.matches.length,2);assert.equal(calls,2);});
test('a successful complete lookup with no candidates permits one ordinary creation',async()=>{const writes=mock([]),r=read(await handler(event({mode:'create',values})));assert(r.created);assert.equal(writes(),1);});
test('copied deans, greetings and signatures cannot produce recipient matches',()=>{
 const dean=record(1);dean[28]={value:'Administrator, Morgan'};dean[14]={value:'FY23 Faculty Retention'};
 const recipient=record(2);
 const source='Hi Morgan and Alex, FYI. From: Riley Exampleton. To: Morgan Administrator. Cc: Alex Reviewer. I confirm my commitment to remain. Signed retention letter attached.';
 const matches=findMatches({...values,name:'Exampleton retention',person:'Exampleton, Riley'},[dean,recipient],source);
 assert.deepEqual(matches.map(m=>m.recordId),[2]);
 assert.equal(findMatches({name:'Retention',person:'',department:'EXAMPLE',amount:125000},[dean],source).length,0);
});
test('same department and amount do not independently flag unrelated commitments',()=>{
 assert.equal(findMatches({name:'Unrelated equipment purchase',person:'',department:'EXAMPLE',amount:125000},[record()]).length,0);
});
test('generic retention words and fiscal years are insufficient title evidence',()=>{
 const existing=record();existing[14]={value:'FY27 Faculty Retention Support'};
 assert.equal(findMatches({name:'FY27 Faculty Retention Support',person:''},[existing]).length,0);
});
test('distinctive project titles still match when there is no named beneficiary',()=>{
 const existing=record();existing[14]={value:'Quantum sensor equipment installation'};
 const matches=findMatches({name:'Quantum sensor equipment',person:''},[existing]);assert.equal(matches.length,1);
 assert(matches[0].reasons.includes('Similar commitment name'));
});
