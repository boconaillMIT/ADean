const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../netlify/functions/parley-commitment-extract'),'utf8');
function api(){const calls=[];const context={exports:{},process:{env:{PARLEY_FINANCE_API_KEY:'test-key'}},console,fetch:async(url,opts)=>{calls.push(JSON.parse(opts.body));return {ok:true,text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify({values:{amount:125000},flags:[]})}}]})};}};vm.runInNewContext(source,context);return {calls,post:async input=>context.exports.handler({httpMethod:'POST',body:JSON.stringify(input)})};}
test('extraction includes separately labeled attachment evidence without truncating it',async()=>{
 const h=api(),attachment='Signed terms: $125,000 over two fiscal years.';
 const response=await h.post({body:'Please see the signed letter.',attachment_text:attachment});
 assert.equal(response.statusCode,200);const prompt=h.calls[0].messages[0].content;
 assert(prompt.includes('PASTED ATTACHMENT TEXT:\n"""\n'+attachment));assert.match(prompt,/not merely a greeting/);
});
test('attachment-only evidence is accepted and the optional textbox preserves email-only extraction',async()=>{
 for(const input of [{body:'',attachment_text:'School funding: $125,000.'},{body:'School funding: $125,000.'}])assert.equal((await api().post(input)).statusCode,200);
});
test('invalid or oversized attachment input is rejected before calling the model',async()=>{
 for(const [input,status] of [[{body:'Email',attachment_text:{}},400],[{body:'Email',attachment_text:'x'.repeat(50000)},413]]){
 const h=api();assert.equal((await h.post(input)).statusCode,status);assert.equal(h.calls.length,0);
 }
});
function ui(){const nodes={},calls=[];let ready;const get=id=>nodes[id] ||= {value:'',style:{},classList:{toggle(){}},listeners:{},addEventListener(k,fn){this.listeners[k]=fn;}};
 const context={CommitmentSchedule:require('../commitment-schedule'),document:{getElementById:get},Office:{onReady(fn){ready=fn;},CoercionType:{Text:'text'},AsyncResultStatus:{Succeeded:'ok'},context:{mailbox:{item:{subject:'Synthetic commitment',body:{getAsync(type,cb){cb({status:'ok',value:'See attached signed terms.'});}}}}}},fetch:async(url,opts)=>{
 const data=JSON.parse(opts.body);calls.push({url,data});return {ok:true,json:async()=>url.includes('parley-')?{result:{values:{name:'Synthetic award',amount:125000},flags:[]}}:data.mode==='choices'?{choices:{}}:data.mode==='payment-options'?{paymentFields:[{id:13,properties:{choices:[]}}]}:{duplicate:false,matches:[]}};
 }};vm.runInNewContext(fs.readFileSync(require.resolve('../commitment.html'),'utf8').split('<script>')[1].split('</script>')[0],context);ready();return {context,get,calls};}
test('textbox evidence reaches extraction and duplicate checks and survives extraction',async()=>{
 const h=ui();await new Promise(setImmediate);h.get('attachmentText').value='Signed attachment: $125,000 for Exampleton, Riley.';
 h.context.runExtract();await new Promise(setImmediate);
 const extract=h.calls.find(c=>c.url.includes('parley-'));assert.equal(extract.data.attachment_text,h.get('attachmentText').value);
 const check=h.calls.find(c=>c.data.mode==='check');assert(check.data.sourceText.includes(h.get('attachmentText').value));
 assert.equal(h.get('f_amount').value,125000);assert(h.get('attachmentText').value.includes('Signed attachment'));
});
test('editing the attachment invalidates the old extracted form and duplicate acknowledgement',async()=>{
 const h=ui();await new Promise(setImmediate);h.context.reviewToken='old-review';h.get('formWrap').style.display='block';
 h.get('attachmentText').listeners.input();assert.equal(h.context.reviewToken,null);assert.equal(h.get('formWrap').style.display,'none');assert.match(h.get('status').textContent,/Extract again/);
});
