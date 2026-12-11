/* global Office, ResearchSchools */
(function (root) {
  'use strict';
  // Trial rollback: set false to restore SOE-only panes, ignoring saved school choices.
  const schoolSelectionEnabled = true;
  const settingName = 'researchReviewSchool';
  function localKey() {
    const account = root.Office?.context?.mailbox?.userProfile?.emailAddress || 'this-profile';
    return 'mit-research-review.school.v1:' + account.toLowerCase();
  }
  function load() {
    try {
      const pending = root.localStorage?.getItem(localKey() + ':pending');
      if (ResearchSchools.valid(pending)) return pending;
    } catch { /* Roaming settings may still work. */ }
    try {
      const saved = root.Office?.context?.roamingSettings?.get(settingName);
      if (ResearchSchools.valid(saved)) return saved;
    } catch { /* Device storage is a fallback, not a requirement. */ }
    try {
      const saved = root.localStorage?.getItem(localKey());
      if (ResearchSchools.valid(saved)) return saved;
    } catch { /* No saved setting means SOE. */ }
    return 'SOE';
  }
  async function save(school) {
    if (!ResearchSchools.valid(school)) throw new Error('Choose a supported school or office.');
    let localSaved = false;
    try { root.localStorage?.setItem(localKey(), school); root.localStorage?.setItem(localKey() + ':pending', school); localSaved = !!root.localStorage; } catch { /* Roaming settings may still work. */ }
    const roaming = root.Office?.context?.roamingSettings;
    if (roaming?.set && roaming?.saveAsync) {
      try {
        roaming.set(settingName, school);
        await new Promise((resolve, reject) => roaming.saveAsync(result => result.status === root.Office.AsyncResultStatus.Succeeded
          ? resolve() : reject(new Error(result.error?.message || 'Outlook could not save the school preference.'))));
        try { root.localStorage?.removeItem(localKey() + ':pending'); } catch { /* Roaming save succeeded. */ }
        return { roaming: true, local: localSaved };
      } catch (error) { if (!localSaved) throw error; }
    }
    if (!localSaved) throw new Error('The school could not be saved. Storage is unavailable.');
    return { roaming: false, local: true };
  }
  function destination(school, mode) {
    if (school === 'SOE') return mode === 'compose' ? '/research-compose.html' : '/waiver.html';
    return '/generic-research/index.html?school=' + encodeURIComponent(school);
  }
  async function init(page) {
    const item = root.Office?.context?.mailbox?.item;
    const mode = item?.subject && typeof item.subject.getAsync === 'function' ? 'compose' : 'read';
    let explicit;
    try { explicit = new URL(root.location.href).searchParams.get('school'); } catch { /* A normal launch has no explicit override. */ }
    const school = schoolSelectionEnabled ? (ResearchSchools.valid(explicit) ? explicit : load()) : 'SOE';
    const targetPage = school === 'SOE' ? 'soe-' + mode : 'generic';
    if (page !== targetPage) {
      root.location.replace(destination(school, mode));
      return { school, redirected: true };
    }
    const container = root.document.getElementById('schoolPicker');
    if (container) {
      container.replaceChildren();
      if (!schoolSelectionEnabled) return { school, redirected: false };
      container.style.cssText = 'display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;margin:0 0 8px;font-size:12px;color:var(--muted,#666)';
      const label = root.document.createElement('label'); label.htmlFor = 'schoolSelect'; label.textContent = 'School / office';
      label.style.cssText = 'margin:0;font-size:12px;font-weight:normal';
      const select = root.document.createElement('select'); select.id = 'schoolSelect';
      select.style.cssText = 'width:auto;max-width:100%;min-height:28px;padding:3px 22px 3px 6px;font:inherit;color:var(--fg,inherit);background:var(--bg,#fff);border:1px solid var(--line,#d6dbe1);border-radius:4px;margin:0';
      for (const id of ResearchSchools.options) {
        const option = root.document.createElement('option'); option.value = id; option.textContent = id === 'SOE' ? 'SOE (default)' : id; select.appendChild(option);
      }
      select.value = school;
      const note = root.document.createElement('p'); note.className = 'hint'; note.textContent = ResearchSchools.profile(school).note;
      note.hidden = school === 'SOE'; note.style.cssText = 'flex-basis:100%;margin:2px 0 0;font-size:12px';
      const feedback = root.document.createElement('p'); feedback.className = 'hint'; feedback.setAttribute('role', 'status');
      feedback.hidden = true; feedback.style.cssText = 'flex-basis:100%;margin:2px 0 0;font-size:12px';
      select.addEventListener('change', async () => {
        const selected = select.value;
        select.disabled = true; feedback.hidden = false; feedback.textContent = 'Saving your school preference…';
        try {
          const result = await save(selected);
          feedback.textContent = result.roaming ? 'School preference saved in Outlook.' : 'School preference saved on this device.';
          root.location.replace(destination(selected, mode));
        } catch (error) { select.value = school; feedback.textContent = error.message; select.disabled = false; }
      });
      container.appendChild(label); container.appendChild(select); container.appendChild(note); container.appendChild(feedback);
    }
    return { school, redirected: false };
  }
  root.ResearchSchoolPicker = { load, save, destination, init };
})(typeof globalThis === 'object' ? globalThis : this);
