const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require.resolve('../netlify/functions/qb-pi-status'), 'utf8');
const request = overrides => ({ kerberos: 'example', researcher: 'Example, Alex', mentor: 'Mentor, Pat',
  firstName: 'Alex', lastName: 'Example', dateOfRequest: '2026-10-15', emailDate: '2026-10-14',
  emailSubject: "PI request for O'Brien", emailBody: 'Synthetic email only',
  decision: 'approved', decisionDate: '2026-10-15', effortPercent: 25, totalProposalValue: 150000,
  proposalTitle: 'Test proposal', proposalNumber: '123', sponsor: 'Example sponsor', department: 'Example department',
  reason: 'Test reason', notes: 'Post-tenure; reviewer confirmed decision.', ...overrides });
function harness(responses = [], token = 'mock-token') {
  const calls = [];
  const context = { exports: {}, process: { env: token ? { QB_RESEARCH_TOKEN: token } : {} },
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
      assert(responses.length, 'Unexpected upstream call');
      const r = responses.shift();
      if (r instanceof Error) throw r;
      return { ok: r.ok !== false, json: async () => r.body };
    } };
  vm.runInNewContext(source, context);
  return { calls, async post(value = request()) {
    const result = await context.exports.handler({ httpMethod: 'POST', body: JSON.stringify(value) });
    return { status: result.statusCode, ...JSON.parse(result.body) };
  }, handler: context.exports.handler };
}
const departments = () => ({ body: { properties: { choices: ['Example department', 'Mechanical Engineering'] } } });
const empty = () => ({ body: { data: [] } });
const created = () => ({ body: { data: [{ 3: { value: 101 } }] } });
const verified = (overrides={}) => ({ body: { data: [{ 3: { value: 101 }, 56: { value: 'example' }, 22:{value:'Example, Alex'},54:{value:'Alex'},53:{value:'Example'},20:{value:'Mentor, Pat'},11:{value:'Approved'},37:{value:true},8:{value:'2026-10-15'},...overrides }] } });

test('saves the PI-status table, maps screenshot fields, verifies before success', async () => {
  const h = harness([empty(), departments(), created(), verified()]);
  const result = await h.post();
  assert.equal(result.status, 200); assert.equal(result.verified, true); assert.equal(result.recordId, 101);
  assert.equal(h.calls.length, 4);
  assert.equal(h.calls[0].body.from, 'bsskfjj57');
  assert(h.calls[0].body.where.includes("O\\'Brien"));
  const write = h.calls[2];
  assert.equal(write.body.to, 'bsskfjj57');
  assert.equal(write.headers.Authorization, 'QB-USER-TOKEN mock-token');
  const record = write.body.data[0];
  for (const [id, value] of [[11,'Approved'],[8,'2026-10-15'],[20,'Mentor, Pat'],[22,'Example, Alex'],[38,true],[37,true],[54,'Alex'],[53,'Example'],[7,0.25],
    [10,150000],[41,'Test proposal'],[23,'123'],[28,'Example sponsor'],[29,'Example department'],[42,'Test reason'],
    [15,'Synthetic email only'],[16,'2026-10-14'],[56,'example']]) assert.equal(record[id].value,value,'field '+id);
  assert.equal(record[51], undefined); assert.equal(record[52], undefined);
  assert.equal(h.calls[3].body.where, '{3.EX.101}');
});
test('pending never writes approval or a decision date, even with supplied dates', async () => {
  const h = harness([empty(),departments(),created(),verified()]);
  assert.equal((await h.post(request({ decision:'pending' }))).status,200);
  const record=h.calls[2].body.data[0];
  assert.equal(record[37],undefined); assert.equal(record[8],undefined);
  assert.match(record[14].value,/decision: pending/);
});
test('manual not-approved decision writes false, not an approval', async () => {
  const h = harness([empty(),departments(),created(),verified({11:{value:'Denied'},37:{value:false}})]);
  assert.equal((await h.post(request({decision:'denied'}))).status,200);
  assert.equal(h.calls[2].body.data[0][37].value,false);
});
test('an existing request is returned without a write', async () => {
  const h=harness([{body:{data:[{3:{value:55}}]}}]);
  const r=await h.post();
  assert.equal(r.duplicate,true); assert.equal(r.recordId,55); assert.equal(h.calls.length,1);
});
test('a failed or malformed duplicate check prevents creation', async () => {
  for(const response of [{ok:false,body:{}},{body:{}},new Error('Network unavailable')]) {
    const h=harness([response]);
    assert.equal((await h.post()).status,502); assert.equal(h.calls.length,1);
  }
});
test('record errors and unsuccessful verification never report success', async () => {
  for(const responses of [
    [empty(),departments(),{body:{metadata:{lineErrors:{1:['Required field missing']}}}}],
    [empty(),departments(),{body:{data:[]}}],
    [empty(),departments(),created(),empty()],
    [empty(),departments(),created(),{ok:false,body:{}}],
    [empty(),departments(),created(),{body:{data:[{3:{value:101},56:{value:'different'}}]}}]
  ]) {
    const h=harness(responses); const r=await h.post();
    assert.equal(r.status,502); assert.equal(r.created,undefined); assert.match(r.error,/before retrying/);
  }
});
test('validates required fields, reviewer choice, dates and numeric ranges before networking', async () => {
  for(const overrides of [{kerberos:''},{kerberos:'alex@mit.edu'},{researcher:''},{mentor:''},{emailSubject:''},
    {decision:''},{decision:'auto'},{decisionDate:''},{dateOfRequest:'2026-02-30'}, {emailDate:'nonsense'},
    {proposalStart:'2026-13-01'}, {effortPercent:101},{effortPercent:-1},{totalProposalValue:-1}]) {
    const h=harness(); assert.equal((await h.post(request(overrides))).status,400); assert.equal(h.calls.length,0);
  }
});
test('missing credentials and unsupported methods make no upstream request', async () => {
  const h=harness([],null);
  assert.match((await h.post()).error,/QB_RESEARCH_TOKEN/);
  assert.equal((await h.handler({httpMethod:'GET'})).statusCode,405);
  assert.equal((await h.handler({httpMethod:'OPTIONS'})).statusCode,204);
  assert.equal((await h.handler({httpMethod:'POST',body:'{'})).statusCode,400);
  assert.equal((await h.post(null)).status,400); assert.equal(h.calls.length,0);
});

test('new department pauses before writing and returns existing choices', async () => {
  const h=harness([empty(),departments()]);
  const r=await h.post(request({department:'Robotics Labb'}));
  assert.equal(r.status,409); assert.equal(r.departmentConfirmationRequired,true);
  assert.equal(r.department,'Robotics Labb'); assert(r.choices.includes('Mechanical Engineering'));
  assert.equal(h.calls.length,2); assert(!h.calls.some(c=>c.url.endsWith('/records')));
});
test('only exact confirmation permits the new department', async () => {
  const h=harness([empty(),departments(),created(),verified()]);
  const r=await h.post(request({department:'New Department',confirmedDepartment:'New Department'}));
  assert.equal(r.created,true); assert.equal(h.calls[2].body.data[0][29].value,'New Department');
  for(const confirmedDepartment of [true,'Old Department','new department']) {
    const denied=harness([empty(),departments()]);
    assert.equal((await denied.post(request({department:'New Department',confirmedDepartment}))).status,409);
    assert.equal(denied.calls.length,2);
  }
});
test('existing departments reuse canonical spelling and spacing', async () => {
  const h=harness([empty(),departments(),created(),verified()]);
  assert.equal((await h.post(request({department:'  mechanical   ENGINEERING  '}))).created,true);
  assert.equal(h.calls[2].body.data[0][29].value,'Mechanical Engineering');
});
test('a corrected value that is also new requires its own confirmation', async () => {
  const h=harness([empty(),departments()]);
  const r=await h.post(request({department:'Corrected New Unit',confirmedDepartment:'Original New Unit'}));
  assert.equal(r.departmentConfirmationRequired,true); assert.equal(r.department,'Corrected New Unit');
});
test('failed or malformed department lookup prevents a write, even with confirmation', async () => {
  for(const response of [{ok:false,body:{}},{body:{}},{body:{properties:{choices:[{}]}}},new Error('Network unavailable')]) {
    const h=harness([empty(),response]);
    const r=await h.post(request({department:'New Unit',confirmedDepartment:'New Unit'}));
    assert.equal(r.status,502); assert.equal(h.calls.length,2); assert.equal(r.created,undefined);
  }
});
test('blank optional department does not add a choice or require confirmation', async () => {
  const h=harness([empty(),created(),verified()]);
  assert.equal((await h.post(request({department:''}))).created,true);
  assert.equal(h.calls[1].body.data[0][29],undefined);
});


test('a missing or mismatched report status, approval, date or name never reports success',async()=>{
  for(const [field,value] of [[11,''],[37,false],[8,'2026-10-14'],[22,'Alex Example'],[54,''],[53,''],[20,'Different, Mentor']]) {
    const h=harness([empty(),departments(),created(),verified({[field]:{value}})]);
    const result=await h.post();assert.equal(result.status,502);assert.equal(result.verified,undefined);assert.equal(result.recordId,101);
  }
});
test('an existing matching request requires explicit confirmation then updates and preserves notes',async()=>{
  const existing=()=>({body:{data:[{3:{value:55},2:{value:'revision-one'},14:{value:'Original notes must remain.'},11:{value:'Awaiting Maria approval'}}]}});
  const first=harness([existing()]);const confirmation=await first.post();
  assert.equal(confirmation.updateConfirmationRequired,true);assert.equal(first.calls.length,1);assert.equal(confirmation.revision,'revision-one');
  const h=harness([existing(),departments(),{body:{data:[{3:{value:55}}]}},verified({3:{value:55}})]);
  const result=await h.post(request({confirmedRecordId:55,confirmedRevision:'revision-one'}));
  assert.equal(result.status,200);assert.equal(result.updated,true);assert.equal(result.created,false);assert.equal(result.verified,true);
  const write=h.calls[2].body;assert.equal(write.mergeFieldId,3);assert.equal(write.data[0][3].value,55);
  assert.match(write.data[0][14].value,/^Original notes must remain/);assert.match(write.data[0][14].value,/decision: approved/);
  assert.equal(write.data[0][11].value,'Approved');
});
test('a changed existing record, multiple matches or missing names cannot write',async()=>{
  const h=harness([{body:{data:[{3:{value:55},2:{value:'new-revision'}}]}}]);
  assert.equal((await h.post(request({confirmedRecordId:55,confirmedRevision:'old-revision'}))).updateConfirmationRequired,true);assert.equal(h.calls.length,1);
  const many=harness([{body:{data:[{3:{value:55}},{3:{value:56}}]}}]);assert.equal((await many.post()).status,409);assert.equal(many.calls.length,1);
  for(const overrides of [{researcher:'Alex Example',firstName:'',lastName:''},{firstName:'Different'},{researcher:'Example, Alex; Co-PI: Other, Jamie'},{researcher:'Example, Alex (NO MIT APPOINTMENT)'},{mentor:'Pat Mentor; co-PI Alex Example'}]) {
    const invalid=harness();assert.equal((await invalid.post(request(overrides))).status,400);assert.equal(invalid.calls.length,0);
  }
});
