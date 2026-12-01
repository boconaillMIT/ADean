/* global Office, ResearchDraftRules */
(function () {
  'use strict';
  const rules = ResearchDraftRules;
  const el = id => document.getElementById(id);
  let item, snapshot = null, choices = [], busy = false;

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
    return { subject: subject || '', body: body || '' };
  }
  function selectedPrompts() {
    return choices.filter(choice => choice.checkbox.checked && !choice.checkbox.disabled).map(choice => choice.field);
  }
  function updatePreview() {
    const text = insertionText();
    el('preview').textContent = text || 'No new prompts selected.';
    el('insertBtn').disabled = busy || !snapshot || !text;
  }
  function insertionText() {
    return rules.insertionText(selectedPrompts(), snapshot ? snapshot.failedTypes : [], snapshot ? snapshot.body : '');
  }
  function paragraph(text, className) {
    const p = document.createElement('p'); p.textContent = text;
    if (className) p.className = className;
    return p;
  }
  function render(review) {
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
        checkbox.checked = !field.alreadyInserted; checkbox.disabled = field.alreadyInserted;
        checkbox.addEventListener('change', updatePreview);
        const name = document.createElement('span'); name.textContent = field.label;
        label.appendChild(checkbox); label.appendChild(name); row.appendChild(label);
        if (field.note) row.appendChild(paragraph(field.note));
        row.appendChild(paragraph(field.prompt, 'hint'));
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
      let response, data;
      try {
        response = await fetch('/.netlify/functions/parley-waiver-check', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ ...draft, attachment_text: attachmentText, review_mode: 'compose', request_type: selected.requestType, requester_type: selected.requesterType })
        });
        data = await response.json();
      } finally { clearTimeout(timeout); }
      if (!response.ok) throw new Error(data.error || 'The review service could not complete the check.');
      const review = rules.review(data.result, selected.requestType, selected.requesterType, draft.body);
      const current = await readDraft();
      if (current.subject !== draft.subject || current.body !== draft.body || el('attachmentText').value !== attachmentText) {
        throw new Error('The draft or attachment text changed during the check. Review again to check the latest text.');
      }
      snapshot = { ...draft, ...selected, attachmentText, failedTypes: review.groups.filter(group => group.missing.length).map(group => group.type) };
      render(review);
      status(review.count ? 'Review complete. Add the selected prompts or complete the missing information in your own words.' : 'Review complete. Check the details before sending.');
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
      if (current.subject !== reviewed.subject || current.body !== reviewed.body || el('attachmentText').value !== reviewed.attachmentText) {
        invalidate();
        throw new Error('The draft has changed or attachment text was edited since the review. Review again before inserting prompts.');
      }
      // Prepend adds content without replacing a selection, signature, or existing draft text.
      await officeCall(cb => item.body.prependAsync(text, { coercionType: Office.CoercionType.Text }, cb));
      invalidate();
      status('Prompts added at the top of the email. Fill in the bracketed text, then review again.');
    } catch (error) { status(error.message, true); }
    finally { setBusy(false); }
  }

  el('reviewBtn').addEventListener('click', runReview);
  el('insertBtn').addEventListener('click', insertPrompts);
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
  Office.onReady(() => {
    item = Office.context.mailbox && Office.context.mailbox.item;
    if (!item || !item.subject || typeof item.subject.getAsync !== 'function' || typeof item.body.prependAsync !== 'function') {
      status('Open a new email or reply, then launch Research Draft Review from the compose window.', true); return;
    }
    el('reviewBtn').disabled = false;
    status('Ready. Review your draft before sending.');
  });
})();
