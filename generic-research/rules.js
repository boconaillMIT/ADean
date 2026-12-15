(function (root, factory) {
  const api = factory(typeof module === 'object' && module.exports ? require('../research-schools') : root.ResearchSchools);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GenericResearchRules = api;
})(typeof globalThis === 'object' ? globalThis : this, function (schools) {
  'use strict';
  const fields = {
    researcher_name: ['Researcher name', 'provide the proposed PI/Co-PI’s full name'],
    researcher_kerberos: ['Researcher Kerberos', 'provide the proposed researcher’s MIT username'],
    endorsement: ['Department / lab head endorsement', 'copy the department/lab head or include their endorsement'],
    reason_needed: ['Reason PI status is needed', 'explain why this researcher needs PI/Co-PI status for the proposal'],
    career_trajectory: ['Career trajectory', 'describe how the project supports the researcher’s career development'],
    mentor_relationship: ['Mentor relationship', 'identify the mentor and describe the established mentoring relationship'],
    proposal_title: ['Proposal title', 'provide the full proposal title'],
    sponsor: ['Sponsor', 'name the sponsor'],
    budget: ['Budget and effort', 'state the proposal budget and researcher’s effort'],
    salary_support: ['Salary support', 'state the researcher’s salary support from this proposal, including if none'],
    due_date: ['Sponsor deadline', 'provide the sponsor’s deadline date'],
    oversight_individual: ['Oversight individual', 'identify who will oversee the researcher and project'],
    research_landscape: ['Research context', 'describe how the work relates to the unit’s existing research'],
    visiting_appointment: ['Incoming / visiting appointment', 'confirm the appointment and relevant dates'],
    work_authorization: ['Work authorization', 'confirm the relevant work authorization or note what needs confirmation'],
    emeritus_confirmation: ['Appointment status', 'confirm the researcher’s emeritus, post-tenure or retired status'],
    principal_investigator: ['Principal investigator', 'identify the proposal PI'],
    dlc: ['Department / lab / center', 'identify the submitting unit'],
    ras_contact: ['RAS contact', 'name the RAS-side proposal reviewer, rather than the departmental administrator'],
    late_reason: ['Reason for waiver', 'explain why the proposal cannot meet the normal review deadline'],
    pi_cc: ['PI on Cc', 'add the proposal PI to the actual Cc line, then check again'],
    cv: ['Researcher CV / biosketch / résumé', 'include the researcher’s CV, biosketch or résumé; confirm it is included or paste its text for review'],
    researcher_position: ['Researcher position', 'state the researcher’s current position or appointment'],
    space_resources_oversight: ['Space, resources and oversight', 'confirm the conditions for space, resources and oversight have been met']
  };
  const required = {
    waiver: ['principal_investigator', 'proposal_title', 'sponsor', 'dlc', 'due_date', 'ras_contact', 'late_reason', 'pi_cc'],
    standard: ['researcher_name', 'researcher_kerberos', 'endorsement', 'reason_needed', 'career_trajectory', 'mentor_relationship', 'proposal_title', 'sponsor', 'budget', 'salary_support', 'due_date', 'oversight_individual', 'research_landscape'],
    incoming_faculty: ['researcher_name', 'researcher_kerberos', 'proposal_title', 'sponsor', 'due_date', 'visiting_appointment', 'work_authorization'],
    emeritus: ['researcher_name', 'researcher_kerberos', 'proposal_title', 'sponsor', 'due_date', 'emeritus_confirmation']
  };
  const labels = { waiver: 'Proposal waiver', one_time_pi: 'One-time PI / Co-PI status' };
  function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function copied(identity, cc) {
    if (!identity) return false;
    const email = String(identity.email || '').trim().toLowerCase();
    const key = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w && !['prof','professor','dr'].includes(w)).sort().join(' ');
    const name = key(identity.name);
    return cc.some(person => email ? person.emailAddress.toLowerCase() === email : name.split(' ').length >= 2 && key(person.displayName) === name);
  }
  function k99Request(input) {
    return /\bK\s*99\b/i.test([input.subject,input.body,input.attachment_text].filter(Boolean).join('\n'));
  }
  function statedBudget(input, item) {
    const text=[input.body,input.attachment_text].filter(Boolean).join('\n');
    const amount=/\$\s*\d[\d,.]*(?:\s*[kKmM])?|\bUSD\s*\d[\d,.]*/;
    // Accept only verbatim extracted evidence, or an explicitly labeled budget line.
    const value=String(item?.value || '').trim();
    if(item?.present===true && value && text.includes(value) && amount.test(value))return true;
    return text.split(/\r?\n/).some(line=>/^\s*(?:proposal\s+|total\s+)?budget\s*:/i.test(line) && amount.test(line));
  }
  function normalize(result, input) {
    const school = schools.profile(input.school || 'GENERIC');
    if (!result || !Array.isArray(result.request_types) || result.request_types.some(type => !Object.hasOwn(labels,type))) throw new Error('The review response could not be read. Please try again.');
    const types = [...new Set(result.request_types)];
    const groups = [];
    const cc = input.cc || [], roles = result.recipient_roles || {};
    for (const type of types) {
      const data = result[type];
      if (!data || !data.items) throw new Error('The review omitted a request checklist. Please try again.');
      const category = type === 'waiver' ? 'waiver' : data.requester_type;
      if (!Object.hasOwn(required,category) || (type === 'one_time_pi' && category === 'waiver')) throw new Error('The PI requester category could not be read. Please try again.');
      if (type === 'waiver') data.items.pi_cc = { present: copied(roles.waiver_pi,cc), note: 'The proposal PI must be on the actual Cc line.' };
      else {
        const identifier = data.items.researcher_kerberos || {};
        const username = String(identifier.value || '').trim().toLowerCase();
        const present = identifier.present === true && /^[a-z0-9_-]+$/.test(username) && !['tbd','todo','unknown','pending'].includes(username);
        data.items.researcher_kerberos = { present, value: present ? username : '', note: 'Use the proposed researcher’s username, not the sender’s or mentor’s.' };
        if (copied(roles.department_head,cc) || (input.head_cc_confirmed === true && cc.length > 0)) data.items.endorsement = { present:true, note:'' };
      }
      const k99 = type==='one_time_pi' && k99Request(input);
      if(type === 'one_time_pi' && school.cvRequired) {
        const cv = data.items.cv || {};
        const evidence = typeof cv.value === 'string' ? cv.value.trim() : '';
        const pasted = cv.present === true && evidence.length >= 40 && (input.attachment_text || '').includes(evidence) && /curriculum\s+vitae|\bcv\b|biosketch|r[eé]sum[eé]|education|publications|professional\s+experience/i.test(input.attachment_text || '');
        data.items.cv = {present: input.cv_provided === true || pasted, note: 'Include the researcher’s CV, biosketch or résumé. Confirm it is included or paste its text; a mention of an attachment alone does not verify it.'};
      }
      if(k99 && category==='standard') {
        data.items.budget = {present:statedBudget(input,data.items.budget_amount),note:'Provide the proposal budget. A separate researcher effort level is not required for this K99/R00 pre-check.'};
      }
      const items = schools.checklist(required, school.id, category).map(key => {
        const item = data.items[key];
        if (!item || typeof item.present !== 'boolean') throw new Error('The review omitted a checklist item. Please try again.');
        const [label, instruction] = (k99 || school.vprBaseline) && key==='budget' ? ['Proposal budget','state the proposal budget'] : fields[key];
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const blank = new RegExp('^\\s*'+escaped+':\\s*(?:\\[[^\\r\\n]*\\]|TBD|TODO|\\.{3}|…)?\\s*$','im').test(input.body || '');
        return { key,label,present:item.present && !blank, note:item.present && !blank ? '' : String(item.note || instruction).slice(0,600), prompt:label+': ['+instruction+']', actionOnly:key==='pi_cc' || key==='cv', alreadyInserted:blank };
      });
      groups.push({type,label:labels[type],category,mechanismNote:k99?'K99/R00 detected. A separate researcher effort level is not required for this pre-check. Other completeness checks still apply.':'',summary:typeof data.summary==='string'?data.summary.slice(0,1500):'',items,missing:items.filter(item => !item.present)});
    }
    return {school:school.id,policyNote:school.note,localRulesConfigured:school.localRulesConfigured,groups,missingCount:groups.reduce((total,g)=>total+g.missing.length,0),splitRequired:input.mode==='compose' && types.length>1};
  }
  function resourceLinks(groups,settings={}) {
    const output = [];
    const add = (label,url) => { if(!url)return; let parsed;try{parsed=new URL(url);}catch{throw new Error('Guidance links must be valid HTTPS URLs.');} if(parsed.protocol!=='https:')throw new Error('Guidance links must start with https://.');if(!output.some(x=>x.url===parsed.href))output.push({label,url:parsed.href}); };
    for(const group of groups.filter(group=>group.missing.length)) {
      if(group.type==='one_time_pi'){add(settings.policyLabel || 'PI / Co-PI guidance',settings.policyUrl);add('PI / Co-PI request template',settings.piTemplateUrl);}
      if(group.type==='waiver')add('Waiver request template',settings.waiverTemplateUrl);
    }
    return output;
  }
  function resourcesText(groups,settings,existing='') {
    const links=resourceLinks(groups,settings).filter(link=>!existing.includes(link.url)&&!existing.includes(escapeHtml(link.url)));
    return links.length ? '\n\nHelpful resources:\n'+links.map(link=>link.label+':\n'+link.url).join('\n\n') : '';
  }
  function missingText(review,settings) {
    const lines=review.groups.flatMap(group=>group.missing.map(item=>'- '+item.label+': '+item.note));
    return 'Hello,\n\nThank you for the research request. Please provide or clarify the following information so the request can proceed to review:\n\n'+lines.join('\n')+'\n\nPlease reply with the missing details.'+resourcesText(review.groups,settings)+'\n\nThank you,';
  }
  function summaryText(review) {
    return 'Research request review\n\n'+review.groups.map(group=>group.label+'\n'+(group.mechanismNote?group.mechanismNote+'\n':'')+(group.summary?group.summary+'\n\n':'')+group.items.map(item=>(item.present?'Present: ':'Missing / unclear: ')+item.label+(item.present?'':' — '+item.note)).join('\n')).join('\n\n')+'\n\nThis is a completeness check. The authorized reviewer should confirm the facts and apply the unit’s policies before making a decision.';
  }
  function promptText(review,settings,body) {
    const prompts=[...new Set(review.groups.flatMap(group=>group.missing.filter(item=>!item.actionOnly&&!item.alreadyInserted).map(item=>item.prompt)))];
    return prompts.join('\n\n')+resourcesText(review.groups,settings,body)+(prompts.length?'\n\n':'');
  }
  function emailHtml(text, links = []) {
    const source=String(text).replace(/\r\n/g,'\n');
    let output='',last=0;
    const formatted=value=>escapeHtml(value).replace(/\n/g,'<br>');
    for(const match of source.matchAll(/https:\/\/[^\s<>]+/g)) {
      const url=match[0],link=links.find(link=>link.url===url);
      let before=source.slice(last,match.index);
      if(link && before.endsWith(link.label+':\n'))before=before.slice(0,-(link.label.length+2));
      output+=formatted(before)+'<a href="'+escapeHtml(url)+'">'+escapeHtml(link?link.label:url)+'</a>';
      last=match.index+url.length;
    }
    return '<div>'+output+formatted(source.slice(last))+'</div>';
  }
  return {schools,fields,required,labels,escapeHtml,copied,normalize,resourceLinks,resourcesText,missingText,summaryText,promptText,emailHtml};
});
