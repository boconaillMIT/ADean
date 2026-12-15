/* global Office, ResearchDraftRules */
(function () {
  'use strict';
  const rules = ResearchDraftRules;
  const el = id => document.getElementById(id);
  let item, snapshot = null, choices = [], busy = false, lastCcKey = null;

  function status(text, error) {
    el('status').textContent = text;
    el('status').className = error ? 'error' : '';
  }
  function invalidate() {
    snapshot = null;
    choices = [];
    el('results').replaceChildren();
    el('insertArea').hidden = true;
    el('insertBtn').disabled = true;
  }
  function selection() {
    return { requestType: el('requestType').value, requesterType: el('requesterType').value };
  }
  function setBusy(value) {
    busy = value;
    el('reviewBtn').disabled = value;
    el('requestType').disabled = value;
    el('requesterType').disabled = value;
    updatePreview();
  }
  function officeCall(invoke) {
    return new Promise((resolve, reject) => {
      invoke(result => result.status === Office.AsyncResultStatus.Succeeded
        ? resolve(result.value) : reject(new Error(result.error && result.error.message || 'Outlook could not complete the action.')));
    });
  }
  async function readDraft() {
    if (Office.context.mailbox.item !== item) throw new Error('The open draft changed. Close and reopen this review panel.');
    const subject = await officeCall(cb => item.subject.getAsync(cb));
    const body = await officeCall(cb => item.body.getAsync(Office.CoercionType.Text, cb));
    const bodyFormat = await officeCall(cb => item.body.getTypeAsync(cb));
    const bodyHtml = bodyFormat === Office.CoercionType.Html ? await officeCall(cb => item.body.getAsync(Office.CoercionType.Html, cb)) : '';
    if (!item.cc || typeof item.cc.getAsync !== 'function') throw new Error('Could not read the Cc line. Reopen the add-in in an Outlook compose window.');
    const recipients = await officeCall(cb => item.cc.getAsync(cb));
    const cc = (recipients || []).map(recipient => ({ displayName: recipient.displayName || '', emailAddress: recipient.emailAddress || '' }));
    cc.sort((a, b) => (a.emailAddress + a.displayName).localeCompare(b.emailAddress + b.displayName));
    const ccKey = JSON.stringify(cc);
    if (lastCcKey !== null && ccKey !== lastCcKey) el('headCcConfirmed').checked = false;
    lastCcKey = ccKey;
    el('ccSummary').textContent = cc.length ? 'Cc: ' + cc.map(recipient => recipient.displayName || recipient.emailAddress).join('; ') : 'No resolved Cc recipients. Add recipients in Outlook and resolve their names before reviewing.';
    return { subject: subject || '', body: body || '', bodyHtml: bodyHtml || '', bodyFormat, cc, ccKey, head_cc_confirmed: el('headCcConfirmed').checked === true };
  }
  function sameDraft(current, reviewed) {
    return current.subject === reviewed.subject && current.body === reviewed.body && current.bodyHtml === reviewed.bodyHtml && current.bodyFormat === reviewed.bodyFormat && current.ccKey === reviewed.ccKey && current.head_cc_confirmed === reviewed.head_cc_confirmed;
  }
  function selectedPrompts() {
    return choices.filter(choice => choice.checkbox.checked && !choice.checkbox.disabled).map(choice => choice.field);
  }
  function updatePreview() {
    const text = insertionText();
    if (text) el('preview').innerHTML = insertionHtml();
    else el('preview').textContent = 'No new prompts selected.';
    el('insertBtn').disabled = busy || !snapshot || !text;
  }
  function insertionText() {
    return rules.insertionText(selectedPrompts(), snapshot ? snapshot.failedTypes : [], snapshot ? snapshot.body + '\n' + snapshot.bodyHtml : '');
  }
  function insertionHtml() {
    return rules.insertionHtml(selectedPrompts(), snapshot ? snapshot.failedTypes : [], snapshot ? snapshot.body + '\n' + snapshot.bodyHtml : '');
  }
  function paragraph(text, className) {
    const p = document.createElement('p'); p.textContent = text;
    if (className) p.className = className;
    return p;
  }
  function render(review) {
    if (review.splitRequired) {
      const notice = paragraph('This email appears to request both a waiver and PI / Co-PI status. Please send two separate emails, then review each request.', 'verdict');
      el('results').appendChild(notice);
      el('insertArea').hidden = true;
      return;
    }
    const detected = paragraph('Reviewing: ' + review.groups.map(group => group.label).join(', ') + '. Change Request type above if this is incorrect.', 'hint');
    el('results').appendChild(detected);
    el('piCategory').hidden = review.detectedTypes[0] === 'waiver';
    const verdict = paragraph(review.count
      ? review.count + ' missing or incomplete checklist ' + (review.count === 1 ? 'item' : 'items')
      : 'All checklist items appear present in the supplied text.');
    verdict.className = 'verdict' + (review.count ? '' : ' complete');
    el('results').appendChild(verdict);
    for (const group of review.groups) {
      const heading = document.createElement('h2'); heading.textContent = group.label;
      el('results').appendChild(heading);
      if (!group.missing.length) {
        el('results').appendChild(paragraph('No missing items found for this request.'));
        continue;
      }
      const list = document.createElement('ul'); list.className = 'missing';
      for (const field of group.missing) {
        const row = document.createElement('li');
        const label = document.createElement('label');
        const checkbox = document.createElement('input'); checkbox.type = 'checkbox';
        checkbox.checked = !field.alreadyInserted && !field.actionOnly; checkbox.disabled = field.alreadyInserted || field.actionOnly;
        checkbox.addEventListener('change', updatePreview);
        const name = document.createElement('span'); name.textContent = field.label;
        label.appendChild(checkbox); label.appendChild(name); row.appendChild(label);
        if (field.note) row.appendChild(paragraph(field.note));
        row.appendChild(paragraph(field.actionOnly ? 'Add the proposal PI to Cc in Outlook, then review again.' : field.prompt, 'hint'));
        if (field.alreadyInserted) row.appendChild(paragraph('A blank prompt is already in the draft. Fill it in before reviewing again.', 'existing'));
        list.appendChild(row); choices.push({ checkbox, field });
      }
      el('results').appendChild(list);
    }
    el('insertArea').hidden = !review.count;
    updatePreview();
  }

  async function runReview() {
    if (busy) return;
    invalidate(); setBusy(true); status('Reading the current draft…');
    const selected = selection();
    const attachmentText = el('attachmentText').value;
    try {
      const draft = await readDraft();
      if (!draft.subject.trim() && !draft.body.trim() && !attachmentText.trim()) {
        throw new Error('Write some request text or paste attachment text, then review again.');
      }
      status('Checking the draft with MIT Parley…');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60000);
      const { bodyHtml, bodyFormat, ...reviewData } = draft;
      let response, data;
      try {
        response = await fetch('/.netlify/functions/parley-waiver-check', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ ...reviewData, attachment_text: attachmentText, review_mode: 'compose', request_type: selected.requestType, requester_type: selected.requesterType })
        });
        data = await response.json();
      } finally { clearTimeout(timeout); }
      if (!response.ok) throw new Error(data.error || 'The review service could not complete the check.');
      const review = rules.review(data.result, selected.requestType, selected.requesterType, draft.body);
      const current = await readDraft();
      if (!sameDraft(current, draft) || el('attachmentText').value !== attachmentText) {
        throw new Error('The draft, Cc line, or attachment text changed during the check. Review again to check the latest text.');
      }
      snapshot = review.splitRequired ? null : { ...draft, ...selected, attachmentText, failedTypes: review.groups.filter(group => group.missing.length).map(group => group.type) };
      render(review);
      status(review.splitRequired ? 'Separate the two requests before continuing.' : review.count ? 'Review complete. Add the selected prompts or complete the missing information in your own words.' : 'Review complete. Check the details before sending.');
    } catch (error) {
      invalidate();
      status(error.name === 'AbortError' ? 'The review timed out. Please try again.' : error.message, true);
    } finally { setBusy(false); }
  }

  async function insertPrompts() {
    if (busy || !snapshot) return;
    const text = insertionText();
    if (!text) return;
    const reviewed = snapshot;
    setBusy(true); status('Checking the draft before inserting…');
    try {
      const current = await readDraft();
      if (!sameDraft(current, reviewed) || el('attachmentText').value !== reviewed.attachmentText) {
        invalidate();
        throw new Error('The draft has changed, the Cc line changed, or attachment text was edited since the review. Review again before inserting prompts.');
      }
      // Prepend adds content without replacing a selection, signature, or existing draft text.
      const content = current.bodyFormat === Office.CoercionType.Html ? insertionHtml() : text;
      await officeCall(cb => item.body.prependAsync(content, { coercionType: current.bodyFormat }, cb));
      invalidate();
      status(current.bodyFormat === Office.CoercionType.Html
        ? 'Prompts added at the top of the email. Fill in the bracketed text, then review again.'
        : 'Prompts added as plain text. Switch the email to HTML format to use embedded resource links, then review again.');
    } catch (error) { status(error.message, true); }
    finally { setBusy(false); }
  }

  el('reviewBtn').addEventListener('click', runReview);
  el('insertBtn').addEventListener('click', insertPrompts);
  el('headCcConfirmed').addEventListener('change', () => {
    invalidate(); status('Cc confirmation changed. Review again to update the endorsement check.');
  });
  el('attachmentText').addEventListener('input', () => {
    invalidate();
    status('Attachment text changed. Review again to include the latest text.');
  });
  for (const id of ['requestType', 'requesterType']) el(id).addEventListener('change', () => {
    invalidate();
    el('piCategory').hidden = el('requestType').value === 'waiver';
    status('Ready. Review the draft using the selected checklist.');
  });
  if (typeof Office === 'undefined') { status('Open this add-in while composing an email in Outlook.', true); return; }
  Office.onReady(async () => {
    if (typeof ResearchSchoolPicker !== 'undefined' && (await ResearchSchoolPicker.init('soe-compose')).redirected) return;
    item = Office.context.mailbox && Office.context.mailbox.item;
    if (!item || !item.subject || typeof item.subject.getAsync !== 'function' || typeof item.body.prependAsync !== 'function') {
      status('Open a new email or reply, then launch Research Draft Review from the compose window.', true); return;
    }
    el('reviewBtn').disabled = false;
    status('Ready. Review your draft before sending.');
  });
})();
