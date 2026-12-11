const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../waiver.html'),'utf8').match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function harness(category='emeritus',missing=[]) {
  const elements={},replies=[],newMessages=[],writes=[];
  const element=id=>elements[id] ||= {innerHTML:'',value:'',textContent:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;}};
  const context={Office:{onReady(){},context:{mailbox:{item:{displayReplyAllForm(html){replies.push(html);}}}}},document:{getElementById:element},fetch(...args){writes.push(args);throw Error('Unexpected write');}};
  vm.runInNewContext(source,context);
  const o={requester_type:category,items:Object.fromEntries(Array.from(context.OTPI_REQUIRED[category==='post-tenure'?'emeritus':category],key=>[key,{present:!missing.includes(key)}])),facts:{proposed_pi:'Alex <Example>',sponsor:'Example Foundation',proposal_title:'Sample proposal',status_label:'post-tenure'}};
  context.lastResult={one_time_pi:o};
  context.showNewMessagePreview=(...args)=>newMessages.push(args);
  return {context,elements,element,replies,newMessages,writes,o};
}
test('post-tenure and emeritus show direct approval instead of the Plata route',()=>{
  for(const category of ['emeritus','post-tenure']) {
    const h=harness(category);h.context.render({result:h.context.lastResult});
    assert.match(h.elements.draftArea.innerHTML,/id='oApprove'/);
    assert.doesNotMatch(h.elements.draftArea.innerHTML,/oPlata|recommend to Prof/);
    assert.equal(typeof h.elements.oApprove.listeners.click,'function');
    assert.equal(h.replies.length,0);assert.equal(h.writes.length,0);
    h.elements.oApprove.listeners.click();
    assert.match(h.elements.previewWrap.innerHTML,/One-time PI\/Co-PI status is approved/);
    assert.match(h.elements.previewWrap.innerHTML,/Alex &lt;Example&gt;/);
    assert.equal(h.replies.length,0);
    h.elements.openBtn.listeners.click();
    assert.equal(h.replies.length,1);assert.equal(h.writes.length,0);assert.equal(h.newMessages.length,0);
  }
});
test('standard and incoming requests retain recommendation and cannot use direct approval',()=>{
  for(const category of ['standard','incoming_faculty']) {
    const h=harness(category);h.context.render({result:h.context.lastResult});
    assert.match(h.elements.draftArea.innerHTML,/id='oPlata'/);
    assert.doesNotMatch(h.elements.draftArea.innerHTML,/id='oApprove'/);
    h.context.draftOtpiApproval();
    assert.match(h.elements.previewWrap.innerHTML,/post-tenure \/ emeritus requests only/);
    assert.equal(h.replies.length,0);
  }
});
test('incomplete post-tenure checklists cannot draft approval',()=>{
  const h=harness('emeritus',['researcher_kerberos']);h.context.draftOtpiApproval();
  assert.match(h.elements.previewWrap.innerHTML,/Required information is still missing/);
  assert.doesNotMatch(h.elements.previewWrap.innerHTML,/Open approval/);
});
test('old recommendation handler also directs post-tenure to approval and complete return advice uses approval',()=>{
  const h=harness();h.context.draftOtpiPlata();
  assert.equal(h.newMessages.length,0);assert.match(h.elements.previewWrap.innerHTML,/Open approval reply-all/);
  h.context.draftOtpiReturn();assert.match(h.elements.previewWrap.innerHTML,/approval reply-all action/);
  assert.doesNotMatch(h.elements.previewWrap.innerHTML,/Plata/);
});
