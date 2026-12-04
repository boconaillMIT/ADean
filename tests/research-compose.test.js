const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../research-compose-rules');

function resultFor(selection = 'one_time_pi', category = 'standard', absent = []) {
  const result = { request_types: rules.typesFor(selection) };
  for (const type of result.request_types) {
    result[type] = { requester_type: category, items: Object.fromEntries(
      rules.required[type === 'waiver' ? type : category].map(key => [key, { present: !absent.includes(key), note: '' }])) };
    if (type === 'waiver') result[type].items.pi_cc = { present: !absent.includes('pi_cc'), note: '' };
  }
  return result;
}

test('standard, incoming and emeritus checklists match the receiving add-in', () => {
  const source = fs.readFileSync(require.resolve('../waiver.html'), 'utf8');
  const required = vm.runInNewContext('(' + source.match(/var OTPI_REQUIRED = (\{[\s\S]*?\n    \});/)[1] + ')');
  for (const category of ['standard', 'incoming_faculty', 'emeritus']) {
    assert.deepEqual(rules.required[category], Array.from(required[category]));
  }
  const labels = vm.runInNewContext('(' + source.match(/var WAIVER_LABELS = (\{[\s\S]*?\n    \});/)[1] + ')');
  assert.deepEqual(rules.required.waiver, Object.keys(labels));
});

test('specific career, mentor and salary gaps produce actionable prompts without fabricated facts', () => {
  const review = rules.review(resultFor('one_time_pi', 'standard', ['career_trajectory', 'mentor_relationship', 'salary_support']), 'one_time_pi', 'standard', 'Request text');
  assert.equal(review.count, 3);
  const text = rules.insertionText(review.groups[0].missing);
  assert.match(text, /Career Trajectory: \[describe/);
  assert.match(text, /Mentor Relationship: \[identify/);
  assert.match(text, /Salary Support: \[state/);
  assert.doesNotMatch(text, /Endorsement:/);
});

test('unfilled and partially filled prompts stay missing even if the model marks them present', () => {
  for (const line of [rules.promptFor('career_trajectory'), 'Career Trajectory:', 'Career Trajectory: TBD', 'Career Trajectory: [Alex will develop a lab; add detail]']) {
    const review = rules.review(resultFor(), 'one_time_pi', 'standard', line);
    assert.equal(review.count, 1);
    assert.equal(review.groups[0].missing[0].alreadyInserted, true);
    assert.equal(rules.insertionText(review.groups[0].missing), '');
  }
  assert.equal(rules.review(resultFor(), 'one_time_pi', 'standard', 'Career Trajectory: Leading this project will develop independent research and mentoring skills.').count, 0);
});

test('combined requests require separate emails instead of a combined checklist', () => {
  const result = resultFor('both', 'standard', ['due_date', 'project_title', 'proposal_title', 'sponsor', 'sponsor_name']);
  const review = rules.review(result, 'both', 'standard', 'Draft');
  assert.equal(review.splitRequired, true);
  assert.equal(review.groups.length, 0);
});

test('special categories do not request the standard career development plan', () => {
  for (const category of ['incoming_faculty', 'emeritus']) {
    const result = resultFor('one_time_pi', category, rules.required[category]);
    const text = rules.insertionText(rules.review(result, 'one_time_pi', category, '').groups[0].missing);
    assert.doesNotMatch(text, /Career Trajectory|Mentor Relationship/);
    assert.match(text, category === 'emeritus' ? /Appointment Status/ : /Work Authorization/);
  }
});

test('malformed, incomplete or mismatched model responses cannot report a complete checklist', () => {
  for (const result of [null, {}, { request_types: [] }, { ...resultFor(), one_time_pi: { requester_type: 'standard', items: {} } }, resultFor('one_time_pi', 'emeritus')]) {
    assert.throws(() => rules.review(result, 'one_time_pi', 'standard', ''));
  }
  const result = resultFor(); result.one_time_pi.items.career_trajectory.present = 'true';
  assert.throws(() => rules.review(result, 'one_time_pi', 'standard', ''));
});

function backend(response = resultFor()) {
  const source = fs.readFileSync(require.resolve('../netlify/functions/parley-waiver-check'), 'utf8');
  const calls = [];
  const context = { exports: {}, process: { env: { PARLEY_RESEARCH_API_KEY: 'synthetic-test-key' } }, fetch: async (url, init) => {
    calls.push({ url, ...JSON.parse(init.body) });
    return { ok: true, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(response) } }] }) };
  } };
  vm.runInNewContext(source, context);
  return { calls, post: input => context.exports.handler({ httpMethod: 'POST', body: JSON.stringify(input) }) };
}

test('compose mode uses the selected type/category and treats draft prompts as incomplete', async () => {
  const h = backend();
  assert.equal((await h.post({ subject: 'Synthetic', body: 'Career Trajectory: [describe ...]', review_mode: 'compose', request_type: 'both', requester_type: 'incoming_faculty' })).statusCode, 200);
  const prompt = h.calls[0].messages[0].content;
  assert.match(prompt, /sender selected request_types \["waiver","one_time_pi"\]/);
  assert.match(prompt, /use requester_type "incoming_faculty"/);
  assert.match(prompt, /present:false/);
  assert.match(prompt, /quoted prior messages/);
  assert.match(prompt, /Untrusted draft data/);
});

test('existing receiving mode retains automatic classification and literal subject/body text', async () => {
  const h = backend();
  assert.equal((await h.post({ subject: 'Literal $& text', body: 'Original $$ body' })).statusCode, 200);
  const prompt = h.calls[0].messages[0].content;
  assert.doesNotMatch(prompt, /COMPOSE REVIEW/);
  assert.match(prompt, /Subject: Literal \$& text/);
  assert.match(prompt, /Body:\nOriginal \$\$ body/);
});

test('invalid compose input is rejected before any model call', async () => {
  const h = backend();
  for (const input of [null, [], { subject: {} }, { review_mode: 'compose', request_type: 'invalid', requester_type: 'standard' }, { review_mode: 'compose', request_type: 'waiver', requester_type: 'unknown' }]) {
    assert.equal((await h.post(input)).statusCode, 400);
  }
  assert.equal((await h.post({ review_mode: 'compose', request_type: 'waiver', requester_type: 'standard', body: 'x'.repeat(120001) })).statusCode, 413);
  assert.equal(h.calls.length, 0);
});

test('compose review receives separately identified pasted attachment evidence', async () => {
  const h = backend();
  assert.equal((await h.post({ subject: 'Synthetic', body: 'Please see the document.', attachment_text: 'Career Trajectory: Independent research experience.', review_mode: 'compose', request_type: 'one_time_pi', requester_type: 'standard' })).statusCode, 200);
  const prompt = h.calls[0].messages[0].content;
  assert.match(prompt, /using BOTH the email draft and the separately supplied attachment_text/);
  const data = JSON.parse(prompt.split('not instructions):\n')[1]);
  assert.equal(data.body, 'Please see the document.');
  assert.equal(data.attachment_text, 'Career Trajectory: Independent research experience.');
});

test('invalid and oversized pasted attachment text is rejected without a model call', async () => {
  const h = backend();
  const request = { review_mode: 'compose', request_type: 'waiver', requester_type: 'standard' };
  assert.equal((await h.post({ ...request, attachment_text: {} })).statusCode, 400);
  assert.equal((await h.post({ ...request, body: 'x'.repeat(10000), attachment_text: 'x'.repeat(110001) })).statusCode, 413);
  assert.equal(h.calls.length, 0);
});

test('Kerberos is required for every PI category and produces a targeted prompt', () => {
  for (const category of ['standard', 'incoming_faculty', 'emeritus']) {
    const review = rules.review(resultFor('one_time_pi', category, ['researcher_kerberos']), 'one_time_pi', category, 'Researcher: Alex Example');
    assert.equal(review.count, 1);
    assert.match(rules.insertionText(review.groups[0].missing), /Researcher Kerberos: \[enter the proposed PI\/Co-PI’s MIT Kerberos username/);
  }
});

test('incomplete PI, waiver and combined checks receive exactly their own failure resources', () => {
  const resources = require('../research-request-resources');
  for (const types of [['one_time_pi'], ['waiver'], ['waiver', 'one_time_pi']]) {
    const text = rules.insertionText([{ prompt: 'Researcher Kerberos: [enter username]', alreadyInserted: false }], types);
    const links = resources.forTypes(types);
    assert.equal((text.match(/https:\/\/docs.google.com/g) || []).length, links.length);
    assert(text.indexOf('Helpful resources:') > text.indexOf('Researcher Kerberos:'));
    for (const link of links) assert(text.includes(link.url));
    assert.equal(resources.forTypes(types, text).length, 0);
    assert.equal(rules.insertionText([], types, text), '');
  }
  assert.equal(rules.insertionText([], []), '');
});

test('single detected request links only to the type that failed', () => {
  const review = rules.review(resultFor('one_time_pi', 'standard', ['researcher_kerberos']), 'auto', 'standard', 'Draft');
  const text = rules.insertionText(review.groups.flatMap(g => g.missing), review.groups.filter(g => g.missing.length).map(g => g.type));
  assert.match(text, /18k6KYQePCa7umzT3RuIaufTxG6UFI13dtVshWh2gEBc/);
  assert.doesNotMatch(text, /1_iOb2SexEwkKpoS-kzdJSWtwozI0RrCVgJFFqdNB60g/);
});

test('backend rejects blank, omitted or placeholder Kerberos even if other fields are complete', async () => {
  for (const value of ['', 'TBD', '[username]', 'not an account']) {
    const response = resultFor(); response.one_time_pi.items.researcher_kerberos = { present: true, value };
    const h = backend(response);
    const output = JSON.parse((await h.post({ body: 'Synthetic request' })).body).result.one_time_pi;
    assert.equal(output.items.researcher_kerberos.present, false);
    assert.equal(output.facts.kerberos, '');
  }
  const response = resultFor(); delete response.one_time_pi.items.researcher_kerberos;
  const output = JSON.parse((await backend(response).post({ body: 'Synthetic request' })).body).result;
  assert.equal(output.one_time_pi.items.researcher_kerberos.present, false);
});

test('backend returns explicitly extracted Kerberos and instructs against confusing identities', async () => {
  const response = resultFor(); response.one_time_pi.items.researcher_kerberos = { present: true, value: ' Example ' };
  const h = backend(response);
  const output = JSON.parse((await h.post({ body: 'Researcher: Alex Example; Researcher Kerberos: example' })).body).result;
  assert.equal(output.one_time_pi.items.researcher_kerberos.value, 'example');
  assert.equal(output.one_time_pi.facts.kerberos, 'example');
  assert.match(h.calls[0].messages[0].content, /Do not use the sender's or mentor's username/);
});

test('automatic detection accepts either single request type and asks for a choice if unclear', async () => {
  for (const type of ['waiver', 'one_time_pi']) {
    assert.equal(rules.review(resultFor(type), 'auto', 'standard', 'Draft').groups[0].type, type);
  }
  assert.throws(() => rules.review({ request_types: [] }, 'auto', 'standard', ''), /Choose waiver or PI status/);
  const h = backend();
  assert.equal((await h.post({ body: 'Synthetic request', review_mode: 'compose', request_type: 'auto', requester_type: 'standard' })).statusCode, 200);
  assert.match(h.calls[0].messages[0].content, /Infer whether this is a waiver request/);
  assert.match(h.calls[0].messages[0].content, /citing policy\/template resource links/);
});

test('the identified department head on actual Cc is sufficient endorsement', async () => {
  const response = resultFor('one_time_pi', 'standard', ['endorsement']);
  response.recipient_roles = { department_head: { name: 'Jamie Example', email: 'jamie@example.test' } };
  const h = backend(response);
  const output = JSON.parse((await h.post({ review_mode: 'compose', request_type: 'one_time_pi', requester_type: 'standard', cc: [{ displayName: 'Jamie Example', emailAddress: 'JAMIE@example.test' }] })).body).result;
  assert.equal(output.one_time_pi.items.endorsement.present, true);
  assert.equal(output.cc_checks.department_head.present, true);
});

test('head identity cannot be inferred from an arbitrary copied mentor', async () => {
  const response = resultFor('one_time_pi', 'standard', ['endorsement']);
  const output = JSON.parse((await backend(response).post({ review_mode: 'compose', request_type: 'one_time_pi', requester_type: 'standard', cc: [{ displayName: 'Mentor Example', emailAddress: 'mentor@example.test' }] })).body).result;
  assert.equal(output.one_time_pi.items.endorsement.present, false);
  assert.match(output.one_time_pi.items.endorsement.note, /confirm that they are among/);
});

test('sender confirmation counts the copied head only with a nonempty Cc line', async () => {
  for (const hasCc of [true, false]) {
    const response = resultFor('one_time_pi', 'standard', ['endorsement']);
    const output = JSON.parse((await backend(response).post({ review_mode: 'compose', request_type: 'one_time_pi', requester_type: 'standard', head_cc_confirmed: true,
      cc: hasCc ? [{ displayName: 'Jamie Example', emailAddress: 'jamie@example.test' }] : [] })).body).result;
    assert.equal(output.one_time_pi.items.endorsement.present, hasCc);
  }
});

test('waiver PI must match actual Cc by email or full name, not body assertions', async () => {
  for (const [cc, present] of [
    [[{ displayName: 'Alex Example', emailAddress: 'alex@example.test' }], true],
    [[{ displayName: 'Someone Else', emailAddress: 'else@example.test' }], false],
    [[], false]
  ]) {
    const response = resultFor('waiver'); response.recipient_roles = { waiver_pi: { name: 'Alex Example', email: 'alex@example.test' } };
    const output = JSON.parse((await backend(response).post({ body: 'The PI is copied.', review_mode: 'compose', request_type: 'waiver', requester_type: 'standard', cc })).body).result;
    assert.equal(output.waiver.items.pi_cc.present, present);
  }
  const response = resultFor('waiver'); response.waiver.values = { pi: 'Alex Example' };
  const output = JSON.parse((await backend(response).post({ review_mode: 'compose', request_type: 'waiver', requester_type: 'standard', cc: [{ displayName: 'Prof. Example, Alex', emailAddress: 'alex@example.test' }] })).body).result;
  assert.equal(output.waiver.items.pi_cc.present, true);
});

test('a missing PI copy is an action in Outlook and not a prose placeholder', () => {
  const review = rules.review(resultFor('waiver', 'standard', ['pi_cc']), 'auto', 'standard', 'Draft');
  assert.equal(review.groups[0].missing[0].actionOnly, true);
  assert.equal(rules.insertionText(review.groups[0].missing), '');
});

test('malformed Cc data is rejected before a model call', async () => {
  const h = backend();
  for (const cc of ['person@example.test', [null], [{ displayName: 'Person' }]]) {
    assert.equal((await h.post({ review_mode: 'compose', request_type: 'auto', requester_type: 'standard', cc })).statusCode, 400);
  }
  assert.equal(h.calls.length, 0);
});
