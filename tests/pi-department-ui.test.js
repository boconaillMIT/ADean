const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const html = fs.readFileSync(require.resolve('../waiver.html'), 'utf8');
const source = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function harness() {
  const elements = {}, requests = [];
  class Element {
    constructor(tag = 'div') { this.tagName = tag; this.children = []; this.listeners = {}; this.value = ''; this.disabled = false; }
    set id(value) { this._id = value; elements[value] = this; }
    get id() { return this._id; }
    set textContent(value) { this.text = value; this.children = []; }
    get textContent() { return this.text || ''; }
    replaceChildren(...children) { this.children = children; this.text = ''; }
    appendChild(child) { this.children.push(child); return child; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    setAttribute(name, value) { this[name] = value; }
    scrollIntoView() {}
    focus() { this.focused = true; }
    reportValidity() { return true; }
    click() { return this.listeners.click?.({ preventDefault() {} }); }
  }
  const context = { Office: { onReady() {} }, document: {
    getElementById(id) { if (!elements[id]) { const element = new Element(); element.id = id; } return elements[id]; },
    createElement(tag) { return new Element(tag); }
  }, fetch: async (url, options) => {
    requests.push(JSON.parse(options.body));
    return { ok: true, status: 200, json: async () => ({ created: true, message: 'Saved' }) };
  } };
  vm.runInNewContext(source, context);
  context.lastResult = { one_time_pi: {} }; context.lastRequestEmail = { body: 'Synthetic source' };
  for (const [id, value] of Object.entries({ piKerberos: 'example', piResearcher: 'Example, Alex', piMentor: 'Mentor, Pat', piDepartment: 'Robotics Labb', piDecision: 'pending', piRequested: '2026-10-19', piEmailDate: '2026-10-19', piSubject: 'Synthetic request' })) context.document.getElementById(id).value = value;
  context.confirmPiDepartment({ department: 'Robotics Labb', choices: ['Mechanical Engineering'] });
  return { context, elements, requests };
}
test('asking about a new department sends no write request', () => {
  const h = harness();
  assert.equal(h.requests.length, 0);
  assert.match(h.elements.piSaveResult.children[0].textContent, /Robotics Labb/);
  assert.match(h.elements.piSaveResult.children[0].textContent, /lab within an existing department/);
});
test('Yes confirms only the exact proposed department', async () => {
  const h = harness(); await h.elements.piSaveResult.children[1].click();
  assert.equal(h.requests[0].department, 'Robotics Labb'); assert.equal(h.requests[0].confirmedDepartment, 'Robotics Labb');
});
test('No opens a correction box and saves the corrected department without stale consent', async () => {
  const h = harness(); await h.elements.piSaveResult.children[2].click();
  assert.equal(h.requests.length, 0);
  assert.equal(h.elements.piDepartmentCorrection.focused, true);
  assert.equal(h.elements.piDepartmentChoices.children[0].value, 'Mechanical Engineering');
  h.elements.piDepartmentCorrection.value = 'Mechanical Engineering';
  await h.elements.piSaveResult.children[2].click();
  assert.equal(h.requests[0].department, 'Mechanical Engineering'); assert.equal(h.requests[0].confirmedDepartment, undefined);
});
test('changing the department before Yes does not confirm the new value', async () => {
  const h = harness(); h.elements.piDepartment.value = 'Another Unit';
  await h.elements.piSaveResult.children[1].click();
  assert.equal(h.requests[0].department, 'Another Unit'); assert.equal(h.requests[0].confirmedDepartment, undefined);
});


test('researcher first and last names prefill separately and preserve compound names',()=>{
 const h=harness();
 for(const [display,first,last] of [['Simchi-Levi, David','David','Simchi-Levi'],['Jung, Seungwon','Seungwon','Jung'],['Van Broekhoven, Scott','Scott','Van Broekhoven']]) {
   const name=h.context.piPersonParts(display);assert.equal(name.first,first);assert.equal(name.last,last);assert.equal(name.display,last+', '+first);
   const html=h.context.renderPiSave({facts:{proposed_pi:display}});
   assert(html.includes('value="'+first+'"')||html.includes("value='"+first+"'"));assert(html.includes('value="'+last+'"')||html.includes("value='"+last+"'"));
 }
});
test('model-extracted first and last names format the combined choice without guessing missing parts',()=>{
 const h=harness();
 const name=h.context.piPersonParts('Alex van Example','Alex','van Example');assert.equal(name.display,'van Example, Alex');
 assert.equal(h.context.piPersonParts('Unknown Single Name').first,'');
 const annotated=h.context.piPersonParts('Olsen, Bradley (Lead PI); Co-PIs: Hammond, Paula; Swager, Timothy');
 assert.equal(annotated.display,'Olsen, Bradley');assert.match(annotated.notes,/Co-PIs: Hammond, Paula; Swager, Timothy/);
});
test('editing either name representation keeps the separate fields and combined name consistent',()=>{
 const h=harness();h.elements.piResearcher.value='Jung, Seungwon';h.context.syncPiNamesFromCombined();
 assert.equal(h.elements.piFirst.value,'Seungwon');assert.equal(h.elements.piLast.value,'Jung');
 h.elements.piFirst.value='Alex';h.elements.piLast.value='van Example';h.context.syncPiNameFromParts();assert.equal(h.elements.piResearcher.value,'van Example, Alex');
});
