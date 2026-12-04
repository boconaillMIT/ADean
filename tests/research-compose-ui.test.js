const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../research-compose-rules');
const source = fs.readFileSync(require.resolve('../research-compose.js'), 'utf8');

function harness() {
  const elements = {}, calls = [], inserts = [];
  let subject = 'PI-status request', body = 'Synthetic current request\n\nOriginal signature', ready, insertFailure = false, onFetch, cc = [], detectedType = 'one_time_pi', ccFailure = false;
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.listeners = {}; this.disabled = false; this.hidden = false; this.value = ''; }
    set textContent(value) { this.text = value; this.children = []; }
    get textContent() { return this.text || ''; }
    replaceChildren(...children) { this.children = children; this.text = ''; }
    appendChild(child) { this.children.push(child); return child; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    trigger(name) { return this.listeners[name]?.(); }
  }
  function get(id) { return elements[id] ||= new Element('div'); }
  get('requestType').value = 'one_time_pi'; get('requesterType').value = 'standard';
  const item = { subject: { getAsync: cb => cb({ status: 'ok', value: subject }) }, cc: { getAsync: cb => cb(ccFailure ? { status: 'failed', error: { message: 'Cc unavailable' } } : { status: 'ok', value: cc }) }, body: {
    getAsync: (format, cb) => cb({ status: 'ok', value: body }),
    prependAsync: (text, options, cb) => {
      if (insertFailure) { cb({ status: 'failed', error: { message: 'Insertion failed' } }); return; }
      inserts.push({ text, options }); body = text + body; cb({ status: 'ok' });
    }
  } };
  const context = { ResearchDraftRules: rules, AbortController, setTimeout, clearTimeout,
    document: { getElementById: get, createElement: tag => new Element(tag) },
    Office: { onReady: fn => { ready = fn; }, AsyncResultStatus: { Succeeded: 'ok' }, CoercionType: { Text: 'text' }, context: { mailbox: { item } } },
    fetch: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) }); if (onFetch) onFetch();
      const result = { request_types: rules.typesFor(get('requestType').value === 'auto' ? detectedType : get('requestType').value) };
      for (const type of result.request_types) {
        result[type] = { requester_type: get('requesterType').value, items: Object.fromEntries(rules.required[type === 'waiver' ? 'waiver' : get('requesterType').value].map(key => [key, { present: !['career_trajectory', 'late_reason'].includes(key), note: '' }])) };
        if (type === 'waiver') result[type].items.pi_cc = { present: false, note: 'Copy the PI.' };
      }
      return { ok: true, json: async () => ({ result }) };
    }
  };
  vm.runInNewContext(source, context); ready();
  return { elements, calls, inserts, context, body: () => body,
    changeBody: text => { body = text; }, changeCc: list => { cc = list; }, detectType: type => { detectedType = type; }, failCc: () => { ccFailure = true; }, failInsert: flag => { insertFailure = flag; }, duringFetch: fn => { onFetch = fn; },
    review: () => get('reviewBtn').trigger('click'), insert: () => get('insertBtn').trigger('click') };
}

test('review is read-only; explicit insertion preserves original text and signature', async () => {
  const h = harness(), original = h.body();
  await h.review();
  assert.equal(h.inserts.length, 0);
  assert.equal(h.calls[0].body.review_mode, 'compose');
  assert.equal(h.elements.insertBtn.disabled, false);
  assert.match(h.elements.preview.textContent, /Career Trajectory:/);
  await h.insert();
  assert.equal(h.inserts.length, 1);
  assert.equal(h.inserts[0].options.coercionType, 'text');
  assert(h.body().endsWith(original));
  assert.equal(h.elements.insertBtn.disabled, true);
  await h.insert(); assert.equal(h.inserts.length, 1);
});

test('changed drafts cannot receive stale prompts', async () => {
  const h = harness(); await h.review(); h.changeBody('Updated career trajectory is already here.');
  await h.insert();
  assert.equal(h.inserts.length, 0);
  assert.match(h.elements.status.textContent, /draft has changed/);
  assert.equal(h.elements.insertBtn.disabled, true);
});

test('editing during a model call discards the old review', async () => {
  const h = harness(); h.duringFetch(() => h.changeBody('New draft while review was running'));
  await h.review(); assert.equal(h.elements.insertBtn.disabled, true);
  assert.match(h.elements.status.textContent, /draft, Cc line, or attachment text changed during the check/);
});

test('failed insertion leaves the draft intact and allows retry', async () => {
  const h = harness(), original = h.body(); await h.review(); h.failInsert(true); await h.insert();
  assert.equal(h.body(), original); assert.equal(h.elements.insertBtn.disabled, false);
  assert.match(h.elements.status.textContent, /Insertion failed/);
  h.failInsert(false); await h.insert(); assert.equal(h.inserts.length, 1);
});

test('blank prompts are still flagged after insertion, without adding duplicates', async () => {
  const h = harness(); await h.review(); await h.insert(); await h.review();
  assert.equal(h.elements.insertBtn.disabled, true);
  assert.equal(h.elements.preview.textContent, 'No new prompts selected.');
  assert.equal(h.inserts.length, 1);
});

test('changing request type invalidates the old result and uses the selected checklist', async () => {
  const h = harness(); await h.review();
  h.elements.requestType.value = 'waiver'; h.elements.requestType.trigger('change');
  assert.equal(h.elements.insertBtn.disabled, true); assert.equal(h.elements.piCategory.hidden, true);
  await h.review(); assert.match(h.elements.preview.textContent, /Reason for Waiver:/);
  assert.doesNotMatch(h.elements.preview.textContent, /Career Trajectory/);
});

test('switching the active Outlook item prevents inserting into another message', async () => {
  const h = harness(); await h.review(); h.context.Office.context.mailbox.item = {};
  await h.insert(); assert.equal(h.inserts.length, 0);
  assert.match(h.elements.status.textContent, /open draft changed/);
});

test('pasted attachment text is included separately without changing the email body', async () => {
  const h = harness(), original = h.body();
  h.elements.attachmentText.value = 'Career Trajectory: Leading this project will develop independent research skills.';
  await h.review();
  assert.equal(h.calls[0].body.attachment_text, h.elements.attachmentText.value);
  assert.equal(h.calls[0].body.body, original);
  assert.equal(h.body(), original);
  await h.insert();
  assert(h.body().endsWith(original));
  assert(!h.body().includes('Leading this project will develop independent research skills.'));
  assert.match(h.elements.attachmentText.value, /Career Trajectory/);
});

test('editing pasted text invalidates the previous review immediately', async () => {
  const h = harness(); await h.review();
  h.elements.attachmentText.value = 'Updated document'; h.elements.attachmentText.trigger('input');
  assert.equal(h.elements.insertBtn.disabled, true);
  await h.insert(); assert.equal(h.inserts.length, 0);
});

test('editing attachment text during the model call discards the stale review', async () => {
  const h = harness(); h.elements.attachmentText.value = 'Original attachment';
  h.duringFetch(() => { h.elements.attachmentText.value = 'Updated attachment'; });
  await h.review(); assert.equal(h.elements.insertBtn.disabled, true);
  assert.match(h.elements.status.textContent, /attachment text changed during the check/);
});

test('insertion rechecks attachment text even when no input event fired', async () => {
  const h = harness(); await h.review(); h.elements.attachmentText.value = 'Updated attachment';
  await h.insert(); assert.equal(h.inserts.length, 0);
  assert.match(h.elements.status.textContent, /attachment text was edited/);
});

test('sender preview and inserted text end with PI failure resources and do not duplicate them', async () => {
  const h = harness(); await h.review();
  assert.match(h.elements.preview.textContent, /Helpful resources:/);
  assert.match(h.elements.preview.textContent, /18k6KYQePCa7umzT3RuIaufTxG6UFI13dtVshWh2gEBc/);
  assert.doesNotMatch(h.elements.preview.textContent, /1_iOb2SexEwkKpoS-kzdJSWtwozI0RrCVgJFFqdNB60g/);
  await h.insert(); await h.review();
  assert.equal(h.elements.insertBtn.disabled, true);
  assert.equal((h.body().match(/18k6KYQePCa7umzT3RuIaufTxG6UFI13dtVshWh2gEBc/g) || []).length, 1);
});

test('auto detection chooses the inferred checklist and shows the detected type', async () => {
  const h = harness(); h.elements.requestType.value = 'auto'; h.detectType('waiver');
  await h.review();
  assert.equal(h.calls[0].body.request_type, 'auto');
  assert(h.elements.results.children.some(child => child.textContent.includes('Reviewing: Proposal waiver')));
  assert.match(h.elements.preview.textContent, /Reason for Waiver:/);
  assert.doesNotMatch(h.elements.preview.textContent, /Career Trajectory:/);
  assert.equal(h.elements.piCategory.hidden, true);
});

test('combined requests ask for separate emails instead of inserting a combined checklist', async () => {
  const h = harness(); h.elements.requestType.value = 'auto'; h.detectType('both');
  await h.review();
  assert(h.elements.results.children.some(child => child.textContent.includes('two separate emails')));
  assert.equal(h.elements.insertBtn.disabled, true);
  await h.insert(); assert.equal(h.inserts.length, 0);
});

test('actual Cc recipients and explicit head confirmation are sent to the checker', async () => {
  const h = harness(); const cc = [{ displayName: 'Jamie Example', emailAddress: 'jamie@example.test' }];
  h.changeCc(cc); h.elements.headCcConfirmed.checked = true;
  await h.review();
  assert.deepEqual(h.calls[0].body.cc, cc);
  assert.equal(h.calls[0].body.head_cc_confirmed, true);
});

test('changing Cc clears head confirmation and prevents stale insertion', async () => {
  const h = harness(); h.changeCc([{ displayName: 'Jamie Example', emailAddress: 'jamie@example.test' }]);
  h.elements.headCcConfirmed.checked = true; await h.review();
  h.changeCc([{ displayName: 'Someone Else', emailAddress: 'else@example.test' }]);
  await h.insert();
  assert.equal(h.inserts.length, 0);
  assert.equal(h.elements.headCcConfirmed.checked, false);
  assert.match(h.elements.status.textContent, /Cc line changed/);
});

test('Cc read failure is surfaced instead of treating unread recipients as missing', async () => {
  const h = harness(); h.failCc(); await h.review();
  assert.equal(h.calls.length, 0);
  assert.match(h.elements.status.textContent, /Cc unavailable/);
});
