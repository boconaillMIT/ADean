const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const resources = require('../research-request-resources');
const html = fs.readFileSync(require.resolve('../waiver.html'), 'utf8');
const source = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function hq() {
  let preview = '';
  const context = { Office: { onReady() {} }, ResearchRequestResources: resources, document: { getElementById() { return {}; } } };
  vm.runInNewContext(source, context);
  context.showReplyPreview = html => { preview = html; };
  return { context, preview: () => preview };
}
test('HQ return-for-revision includes Kerberos and both PI resources for every category', () => {
  for (const category of ['standard', 'incoming_faculty', 'emeritus']) {
    const h = hq();
    h.context.lastResult = { one_time_pi: { requester_type: category, items: Object.fromEntries(Array.from(h.context.OTPI_REQUIRED[category], key => [key, { present: key !== 'researcher_kerberos' }])) } };
    h.context.draftOtpiReturn();
    const reply = h.preview();
    assert.match(reply, /Researcher's Kerberos/);
    for (const link of resources.forTypes(['one_time_pi'])) assert(reply.includes('href="' + link.url + '"'));
    assert.doesNotMatch(reply, /1_iOb2SexEwkKpoS-kzdJSWtwozI0RrCVgJFFqdNB60g/);
    assert(reply.indexOf('Helpful resources:') > reply.indexOf('Please revise and resubmit'));
  }
});
test('HQ waiver missing-information reply includes the waiver template only', () => {
  const h = hq(); h.context.lastResult = { waiver: { items: { ras_contact: { present: false } } } };
  h.context.draftWaiverMissing();
  assert(h.preview().includes(resources.forTypes(['waiver'])[0].url));
  assert.doesNotMatch(h.preview(), /18k6KYQePCa7umzT3RuIaufTxG6UFI13dtVshWh2gEBc/);
});
test('HQ does not create a return-for-revision reply for a complete PI request', () => {
  const h = hq();
  h.context.lastResult = { one_time_pi: { requester_type: 'standard', items: Object.fromEntries(Array.from(h.context.OTPI_REQUIRED.standard, key => [key, { present: true }])) } };
  h.context.draftOtpiReturn(); assert.equal(h.preview(), '');
});
