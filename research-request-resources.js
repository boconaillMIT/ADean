(function (root, factory) {
  const resources = factory();
  if (typeof module === 'object' && module.exports) module.exports = resources;
  else root.ResearchRequestResources = resources;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const links = {
    one_time_pi: [
      { label: 'SOE one-time PI / Co-PI guidance', url: 'https://docs.google.com/document/d/18k6KYQePCa7umzT3RuIaufTxG6UFI13dtVshWh2gEBc/edit?tab=t.0' },
      { label: 'One-time PI / Co-PI request template', url: 'https://docs.google.com/document/d/1msMQ09IcUaWfM7fMuBaggu9zCQ9p4fQUAVg0_iTJRZQ/edit?tab=t.0#heading=h.4f3kikobaxgv' }
    ],
    waiver: [
      { label: 'Proposal waiver request template', url: 'https://docs.google.com/document/d/1_iOb2SexEwkKpoS-kzdJSWtwozI0RrCVgJFFqdNB60g/edit?tab=t.0' }
    ]
  };
  function forTypes(types, existingText = '') {
    const selected = [];
    for (const type of new Set(types)) {
      for (const link of links[type] || []) {
        if (!existingText.includes(link.url) && !selected.some(item => item.url === link.url)) selected.push(link);
      }
    }
    return selected;
  }
  function text(types, existingText) {
    const selected = forTypes(types, existingText);
    return selected.length ? 'Helpful resources:\n' + selected.map(link => link.label + ':\n' + link.url).join('\n\n') : '';
  }
  function html(types, existingText = '') {
    const selected = forTypes(types, existingText);
    return selected.length ? '<p>Helpful resources:</p><ul>' + selected.map(link => '<li><a href="' + link.url + '">' + link.label + '</a></li>').join('') + '</ul>' : '';
  }
  return { forTypes, text, html };
});
