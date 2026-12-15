(function (root, factory) {
  const rules = factory(typeof module === 'object' && module.exports ? require('./research-request-resources') : root.ResearchRequestResources);
  if (typeof module === 'object' && module.exports) module.exports = rules;
  else root.ResearchDraftRules = rules;
})(typeof globalThis === 'object' ? globalThis : this, function (resources) {
  'use strict';
  // Keep these presence checks aligned with waiver.html and parley-waiver-check.js.
  const required = {
    waiver: ['principal_investigator', 'project_title', 'sponsor_name', 'dlc', 'due_date', 'ras_contact', 'late_reason'],
    standard: ['researcher_name', 'researcher_kerberos', 'endorsement', 'reason_needed', 'career_trajectory', 'mentor_relationship', 'proposal_title', 'sponsor', 'budget', 'salary_support', 'due_date', 'oversight_individual', 'research_landscape'],
    incoming_faculty: ['researcher_name', 'researcher_kerberos', 'proposal_title', 'sponsor', 'due_date', 'visiting_appointment', 'work_authorization'],
    emeritus: ['researcher_name', 'researcher_kerberos', 'proposal_title', 'sponsor', 'due_date', 'emeritus_confirmation']
  };
  const fields = {
    principal_investigator: ['Principal Investigator', 'enter the PI’s full name'],
    project_title: ['Proposal Title', 'enter the full proposal title'],
    sponsor_name: ['Sponsor', 'name the sponsor'],
    dlc: ['Department / Lab / Center', 'identify the submitting department, lab, or center'],
    due_date: ['Sponsor Deadline', 'provide the date, time, and time zone'],
    ras_contact: ['RAS Contact', 'name the RAS-side proposal reviewer; this is distinct from the departmental research administrator'],
    late_reason: ['Reason for Waiver', 'explain why the proposal will arrive after the RAS five-business-day review deadline'],
    researcher_name: ['Researcher Name', 'enter the proposed PI/Co-PI’s full name'],
    researcher_kerberos: ['Researcher Kerberos', 'enter the proposed PI/Co-PI’s MIT Kerberos username, not the sender’s or mentor’s'],
    endorsement: ['Department / Lab Head Endorsement', 'copy the department / lab head, or include their endorsement; an email endorsement is sufficient'],
    pi_cc: ['PI on Cc', 'add the proposal PI to the email’s Cc line, then review again'],
    reason_needed: ['Reason PI Status Is Needed', 'explain why this researcher needs one-time PI/Co-PI status for this proposal'],
    career_trajectory: ['Career Trajectory', 'describe how leading this proposal supports the researcher’s career development and future research goals'],
    mentor_relationship: ['Mentor Relationship', 'identify the mentor and describe the established mentor/mentee relationship'],
    proposal_title: ['Proposal Title', 'enter the full proposal title'],
    sponsor: ['Sponsor', 'name the sponsor'],
    budget: ['Budget and Scope', 'state the proposed budget, the researcher’s effort, and the scope of their role'],
    salary_support: ['Salary Support', 'state the researcher’s salary support from this proposal, including the amount or duration; explicitly state if none'],
    oversight_individual: ['Oversight Individual', 'name the person responsible for oversight of the researcher and project'],
    research_landscape: ['Research Landscape', 'explain how this work fits within the department or lab’s existing research and priorities'],
    visiting_appointment: ['Incoming / Visiting Appointment', 'confirm the incoming or visiting MIT appointment and its dates'],
    work_authorization: ['Work Authorization', 'confirm the relevant work authorization; state if confirmation is pending'],
    emeritus_confirmation: ['Appointment Status', 'confirm emeritus, post-tenure, retired, or post-retirement status']
  };
  const typeLabels = { waiver: 'Proposal waiver', one_time_pi: 'One-time PI / Co-PI status' };

  function typesFor(selection) {
    if (selection === 'both') return ['waiver', 'one_time_pi'];
    if (selection === 'waiver' || selection === 'one_time_pi') return [selection];
    throw new Error('Choose a request type.');
  }

  function promptFor(key) {
    const [label, instruction] = fields[key];
    return label + ': [' + instruction + ']';
  }

  function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function hasBlankPrompt(key, body) {
    const label = escapeRegExp(fields[key][0]);
    // Our inserted prompts (including partially edited text still in brackets) are incomplete.
    return new RegExp('^\\s*' + label + ':\\s*(?:\\[[^\\r\\n]*\\]|TBD|TODO|N/?A|\\.{3}|…)?\\s*$', 'im').test(body);
  }

  function review(result, selection, requesterType, body) {
    if (!result || !Array.isArray(result.request_types)) throw new Error('The review response was incomplete. Please try again.');
    if (!Object.hasOwn(required, requesterType) || requesterType === 'waiver') throw new Error('Choose a PI requester category.');
    const detectedTypes = [...new Set(result.request_types)];
    if (detectedTypes.some(type => !['waiver', 'one_time_pi'].includes(type))) throw new Error('The request type could not be identified. Choose a type and review again.');
    if (result.combined_request === true || detectedTypes.length === 2) return { groups: [], count: 0, splitRequired: true, detectedTypes };
    const chosenTypes = selection === 'auto' ? detectedTypes : typesFor(selection);
    if (!chosenTypes.length) throw new Error('Couldn’t identify the request type. Choose waiver or PI status and review again.');
    const groups = chosenTypes.map(type => {
      const data = result[type];
      if (!result.request_types.includes(type) || !data || !data.items) throw new Error('The review did not cover the selected request type. Please try again.');
      if (type === 'one_time_pi' && data.requester_type !== requesterType) throw new Error('The PI category did not match your selection. Please review again.');
      const keys = type === 'waiver' ? [...required.waiver, 'pi_cc'] : required[requesterType];
      const missing = [];
      for (const key of keys) {
        const item = data.items[key];
        if (!item || typeof item.present !== 'boolean') throw new Error('The review omitted a checklist item. Please try again.');
        if (!item.present || hasBlankPrompt(key, body)) {
          missing.push({ type, key, label: fields[key][0], prompt: promptFor(key),
            alreadyInserted: hasBlankPrompt(key, body), actionOnly: key === 'pi_cc',
            note: typeof item.note === 'string' ? item.note.slice(0, 600) : '' });
        }
      }
      return { type, label: typeLabels[type], total: keys.length, missing };
    });
    return { groups, count: groups.reduce((sum, group) => sum + group.missing.length, 0), detectedTypes, splitRequired: false };
  }

  function insertionText(items, failedTypes = [], existingBody = '') {
    // A combined request may share Sponsor, Proposal Title and Sponsor Deadline.
    const lines = [...new Set(items.filter(item => !item.alreadyInserted && !item.actionOnly).map(item => item.prompt))];
    const footer = resources.text(failedTypes, existingBody);
    if (footer) lines.push(footer);
    return lines.length ? lines.join('\n\n') + '\n\n' : '';
  }

  function insertionHtml(items, failedTypes = [], existingBody = '') {
    const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const prompts = [...new Set(items.filter(item => !item.alreadyInserted && !item.actionOnly).map(item => item.prompt))];
    const content = prompts.map(prompt => '<p>' + escape(prompt) + '</p>').join('') + resources.html(failedTypes, existingBody);
    return content ? '<div>' + content + '</div><br>' : '';
  }

  return { insertionHtml, required, fields, typeLabels, typesFor, promptFor, hasBlankPrompt, review, insertionText };
});
