(function (root, factory) {
  const schools = factory();
  if (typeof module === 'object' && module.exports) module.exports = schools;
  else root.ResearchSchools = schools;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const options = ['SOE', 'SHASS', 'Sloan', 'SCC', 'SA&P', 'VPR', 'Provost’s Office'];
  const vprPolicy = 'https://research.mit.edu/research-policies-and-procedures/policies-and-procedures-vpr-units/requesting-principal-and-other';
  function valid(id) { return options.includes(id); }
  function profile(id = 'SOE') {
    if (!valid(id) && id !== 'GENERIC') throw new Error('Choose a supported school or office.');
    return { id, label: id === 'GENERIC' ? 'General' : id, policyUrl: id !== 'SOE' && id !== 'GENERIC' ? vprPolicy : '',
      vprBaseline: id !== 'SOE' && id !== 'GENERIC',
      cvRequired: id === 'VPR' || id === 'SHASS', localRulesConfigured: id === 'SOE' || id === 'VPR',
      note: id === 'SOE' ? 'SOE is the default. Existing SOE checks and workflow are unchanged.'
        : id === 'VPR' ? 'VPR PI review checks for a CV, biosketch or résumé and a statement covering space, resources and oversight. Confirm any additional local requirements.'
        : id === 'SHASS' ? 'SHASS requires a CV, biosketch or résumé. Using VPR guidance as the starting checklist for other items; confirm SHASS’s local requirements.'
        : id === 'GENERIC' ? 'General completeness checklist. Confirm your unit’s local requirements.'
        : 'Using VPR guidance as a provisional starting checklist. Confirm this school’s local requirements with its research office.' };
  }
  function checklist(base, school, category) {
    if (school === 'SOE' || school === 'GENERIC' || category === 'waiver') return [...base[category]];
    const keys = ['researcher_name', 'researcher_kerberos', 'researcher_position', 'endorsement', 'reason_needed',
      'space_resources_oversight', 'proposal_title', 'sponsor', 'budget', 'due_date'];
    if (profile(school).cvRequired) keys.push('cv');
    if (category === 'standard') keys.splice(5, 0, 'career_trajectory');
    return keys;
  }
  return { options, valid, profile, checklist };
});
