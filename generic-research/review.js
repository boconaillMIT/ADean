/* global Office, GenericResearchRules */
(function(){
  'use strict';
  const rules=GenericResearchRules,el=id=>document.getElementById(id);
  const linkKeys=['policyUrl','piTemplateUrl','waiverTemplateUrl'];
  let item,initialId,mode='read',lastCcKey=null,busy=false,latest=null,school='GENERIC';
  function status(text,error=false){el('status').textContent=text;el('status').className=error?'error':'';}
  function invalidate(){latest=null;el('results').replaceChildren();el('actions').hidden=true;el('draftText').value='';el('draftPreview').replaceChildren();}
  function officeCall(invoke){return new Promise((resolve,reject)=>invoke(result=>result.status===Office.AsyncResultStatus.Succeeded?resolve(result.value):reject(new Error(result.error?.message||'Outlook could not complete the action.'))));}
  function settings(){
    const values=Object.fromEntries(linkKeys.map(key=>[key,el(key).value.trim()]));
    const profile=rules.schools.profile(school);
    if(profile.vprBaseline && values.policyUrl===profile.policyUrl)values.policyLabel=school==='VPR'?'VPR PI / Co-PI guidance':'VPR reference guidance (confirm school requirements)';
    return values;
  }
  function busyState(value){busy=value;for(const key of ['checkBtn','requestType','requesterType','missingBtn','summaryBtn','replyBtn','newBtn','insertBtn'])el(key).disabled=value;}
  async function readMessage(){
    if(Office.context.mailbox.item!==item||(initialId&&item.itemId&&item.itemId!==initialId))throw new Error('The open message changed. Close and reopen the add-in.');
    if(!initialId&&item.itemId)initialId=item.itemId;
    const subject=mode==='compose'?await officeCall(cb=>item.subject.getAsync(cb)):item.subject||'';
    const body=await officeCall(cb=>item.body.getAsync(Office.CoercionType.Text,cb));
    const bodyFormat=mode==='compose'?await officeCall(cb=>item.body.getTypeAsync(cb)):Office.CoercionType.Text;
    const bodyHtml=bodyFormat===Office.CoercionType.Html?await officeCall(cb=>item.body.getAsync(Office.CoercionType.Html,cb)):'';
    const rawCc=mode==='compose'?await officeCall(cb=>item.cc.getAsync(cb)):item.cc;
    if(!Array.isArray(rawCc))throw new Error('Could not read the Cc recipients. Reopen the add-in and try again.');
    const cc=rawCc.map(p=>({displayName:p.displayName||'',emailAddress:p.emailAddress||''})).sort((a,b)=>(a.emailAddress+a.displayName).localeCompare(b.emailAddress+b.displayName));
    const ccKey=JSON.stringify(cc);
    if(lastCcKey!==null&&lastCcKey!==ccKey)el('headCopied').checked=false;
    lastCcKey=ccKey;
    el('ccSummary').textContent=cc.length?'Cc: '+cc.map(p=>p.displayName||p.emailAddress).join('; '):'No resolved Cc recipients.';
    return {subject,body:body||'',bodyHtml:bodyHtml||'',bodyFormat,cc,mode,school,cv_provided:el('cvProvided').checked===true,attachment_text:el('attachmentText').value,request_type:el('requestType').value,requester_type:el('requesterType').value,head_cc_confirmed:el('headCopied').checked===true};
  }
  const fingerprint=value=>JSON.stringify(value);
  function p(text,className){const element=document.createElement('p');element.textContent=text;if(className)element.className=className;return element;}
  function draftHtml(text) { return rules.emailHtml(text,rules.resourceLinks(latest.review.groups,settings())); }
  function updatePreview(){
    if(!latest){el('draftPreview').replaceChildren();return;}
    try{el('draftPreview').innerHTML=draftHtml(el('draftText').value);}catch(error){el('draftPreview').textContent=error.message;}
  }
  function render(review){
    if(review.policyNote)el('results').appendChild(p(review.policyNote,'hint'));
    if(!review.groups.length){el('results').appendChild(p('Could not identify a waiver or PI-status request. Choose a request type above and check again.','verdict'));return;}
    if(review.splitRequired){el('results').appendChild(p('This draft appears to request both a waiver and PI status. Send the requests in separate emails and review each one.','verdict'));return;}
    el('results').appendChild(p(review.missingCount?review.missingCount+' missing or unclear checklist items':review.localRulesConfigured?'All checklist items appear present.':'General checklist items appear present. Confirm additional school requirements.','verdict'+(review.missingCount?'':' complete')));
    el('cvConfirmation').hidden=!rules.schools.profile(school).cvRequired || !review.groups.some(group=>group.type==='one_time_pi');
    for(const group of review.groups){
      const heading=document.createElement('h2');heading.textContent=group.label;el('results').appendChild(heading);
      if(group.type==='one_time_pi')el('results').appendChild(p('Category: '+({standard:'Developing researcher',incoming_faculty:'Incoming / visiting faculty',emeritus:'Emeritus / post-tenure / retired faculty'}[group.category]),'hint'));
      if(group.mechanismNote)el('results').appendChild(p(group.mechanismNote,'hint'));
      const list=document.createElement('ul');
      for(const field of group.items){const row=document.createElement('li');row.className='item';const title=document.createElement('span');title.className=field.present?'present':'missing';title.textContent=(field.present?'✓ ':'• ')+field.label;row.appendChild(title);if(!field.present)row.appendChild(p(field.note));list.appendChild(row);}
      el('results').appendChild(list);
    }
    el('actions').hidden=false;
    if(mode==='read'){
      el('draftText').value=review.missingCount?rules.missingText(review,settings()):rules.summaryText(review);
      el('missingBtn').disabled=!review.missingCount;
    }else{
      el('draftText').value=rules.promptText(review,settings(),latest.message.body+'\n'+latest.message.bodyHtml);
      el('insertBtn').disabled=!el('draftText').value.trim();
    }
    updatePreview();
  }
  async function check(){
    if(busy)return;invalidate();busyState(true);status('Reading the request…');
    try{
      const message=await readMessage();
      rules.resourceLinks([{type:'waiver',missing:[{}]},{type:'one_time_pi',missing:[{}]}],settings());
      status('Checking with MIT Parley…');
      const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),60000);
      const {bodyHtml,bodyFormat,...requestData}=message;
      let response,data;
      try{response=await fetch('/.netlify/functions/parley-research-generic',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify(requestData)});data=await response.json();}finally{clearTimeout(timer);}
      if(!response.ok)throw new Error(data.error||'The review failed.');
      if(!data.review||!Array.isArray(data.review.groups))throw new Error('The review response was incomplete.');
      if(data.review.school!==school)throw new Error('The school on the review did not match your selection. Reopen the add-in and check again.');
      if(fingerprint(await readMessage())!==fingerprint(message))throw new Error('The message or supplied text changed during review. Check again.');
      latest={message,review:data.review};
      render(data.review);
      status('Review complete. Confirm the facts and apply your unit’s policies.');
    }catch(error){invalidate();status(error.name==='AbortError'?'The check timed out. Please try again.':error.message,true);}
    finally{
      busyState(false);
      if(latest&&latest.review.groups.length&&!latest.review.splitRequired){el('missingBtn').disabled=!latest.review.missingCount;el('insertBtn').disabled=!el('draftText').value.trim();}
    }
  }
  async function ensureCurrent(){
    if(!latest)throw new Error('Check the request before creating a draft.');
    if(fingerprint(await readMessage())!==fingerprint(latest.message)){invalidate();throw new Error('The message, Cc line or supplied text changed. Check again before drafting.');}
    const text=el('draftText').value.trim();
    if(!text)throw new Error('Add draft text first.');
    if(text.length>20000)throw new Error('Shorten the draft text before opening it in Outlook.');
    return text;
  }
  async function draft(kind){
    if(busy)return;busyState(true);
    try{
      const text=await ensureCurrent();
      if(kind==='insert'){
        if(mode!=='compose')throw new Error('Open a composed email to insert prompts.');
        const format=latest.message.bodyFormat;
        await officeCall(cb=>item.body.prependAsync(format===Office.CoercionType.Html?draftHtml(text)+'<br><br>':text+'\n\n',{coercionType:format},cb));
        invalidate();status(format===Office.CoercionType.Html?'Text inserted. Complete the prompts and review again.':'Text inserted as plain text. Switch the email to HTML format for embedded links, then review again.');
      }else if(kind==='reply'){
        if(mode!=='read')throw new Error('Open a received email to draft a reply.');
        item.displayReplyForm(draftHtml(text));status('Reply opened to the original sender. Review and send it yourself.');
      }else{
        if(mode!=='read')throw new Error('Open a received email to create a new review-summary draft.');
        // All recipient fields are deliberately absent. The user chooses recipients.
        Office.context.mailbox.displayNewMessageForm({subject:'Review: '+latest.message.subject,htmlBody:draftHtml(text)});
        status('New draft opened with no recipients selected. Choose recipients and review before sending.');
      }
    }catch(error){status(error.message,true);}finally{busyState(false);if(latest){el('missingBtn').disabled=!latest.review.missingCount;el('insertBtn').disabled=!el('draftText').value.trim();}}
  }
  el('checkBtn').addEventListener('click',check);
  el('missingBtn').addEventListener('click',()=>{if(latest)try{el('draftText').value=rules.missingText(latest.review,settings());updatePreview();}catch(error){status(error.message,true);}});
  el('summaryBtn').addEventListener('click',()=>{if(latest){el('draftText').value=rules.summaryText(latest.review);updatePreview();}});
  el('replyBtn').addEventListener('click',()=>draft('reply'));el('newBtn').addEventListener('click',()=>draft('new'));el('insertBtn').addEventListener('click',()=>draft('insert'));
  el('draftText').addEventListener('input',()=>{updatePreview();el('insertBtn').disabled=busy||!el('draftText').value.trim();});
  for(const key of ['requestType','requesterType','headCopied'])el(key).addEventListener('change',()=>{invalidate();status('Options changed. Check the request again.');});
  el('attachmentText').addEventListener('input',()=>{invalidate();status('Attachment text changed. Check again.');});
  el('cvProvided').addEventListener('change',()=>{invalidate();status('CV confirmation changed. Check again.');});
  function loadSchoolLinks(){
    let saved={};try{saved=JSON.parse(localStorage.getItem('generic-research-review-links:'+school)||'{}');}catch{/* Storage is optional. */}
    for(const key of linkKeys)el(key).value=typeof saved[key]==='string'?saved[key]:(key==='policyUrl'?rules.schools.profile(school).policyUrl:'');
  }
  for(const key of linkKeys)el(key).addEventListener('input',()=>{updatePreview();try{localStorage.setItem('generic-research-review-links:'+school,JSON.stringify(settings()));}catch{/* Storage is optional. */}});
  if(typeof Office==='undefined'){status('Install this add-in in Outlook, then open it on a request or draft.',true);return;}
  Office.onReady(async()=>{
    if(typeof ResearchSchoolPicker!=='undefined'){
      const preference=await ResearchSchoolPicker.init('generic');if(preference.redirected)return;school=preference.school;
    }
    loadSchoolLinks();
    el('cvConfirmation').hidden=!rules.schools.profile(school).cvRequired;
    item=Office.context.mailbox?.item;
    if(!item||!item.body){status('Open this add-in on an Outlook email or draft.',true);return;}
    initialId=item.itemId;mode=item.subject&&typeof item.subject.getAsync==='function'?'compose':'read';
    el('replyBtn').hidden=mode==='compose';el('newBtn').hidden=mode==='compose';el('missingBtn').hidden=mode==='compose';el('summaryBtn').hidden=mode==='compose';el('insertBtn').hidden=mode!=='compose';
    el('checkBtn').textContent=mode==='compose'?'Review this draft':'Check this request';
    el('actionHint').textContent=mode==='compose'?'Only the text above is inserted. Complete any bracketed prompts before sending.':'Reply opens to the original sender. New email leaves all recipient fields blank. You review and send any draft.';
    el('checkBtn').disabled=false;status('Ready. Select Check to review the current email.');
  });
})();
