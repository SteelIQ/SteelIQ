/**
 * Standards Library workspace
 * ---------------------------------------------------------------------
 * Presents the checked-in standards catalogue, project design basis,
 * implemented calculation coverage and explicit implementation gaps.
 * No copyrighted standard text is bundled here.
 */
(function (global) {
  'use strict';

  const Registry = global.App.DesignStandards;
  const state = global.App.state;
  const bus = global.App.bus;
  let searchTerm = '';
  let selectedStandardId = 'IS456-2000';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function badgeStatus(status) {
    if (status === 'implemented') return '<span class="status-pill status-good">Implemented</span>';
    if (status === 'partial') return '<span class="status-pill status-partial">Partial</span>';
    return '<span class="status-pill status-off">Not implemented</span>';
  }
  function standardStatus(status) {
    if (status === 'published') return '<span class="status-pill status-good">Published listing</span>';
    return '<span class="status-pill status-partial">Reference / verify</span>';
  }
  function render() {
    const root = document.getElementById('standards-body');
    if (!root) return;
    const project = state.project;
    const profile = Registry.profileFor(project.designCode || 'IS 456 : 2000');
    const filtered = Registry.listStandards().filter((standard) => `${standard.number} ${standard.title} ${standard.subject}`.toLowerCase().includes(searchTerm.toLowerCase()));
    let selected = Registry.getStandard(selectedStandardId) || Registry.getStandard('IS456-2000');
    if (!selectedStandardId) selected = Registry.getStandard('IS456-2000');

    root.innerHTML = `
      <div class="module-page">
        <header class="module-heading">
          <div><div class="eyebrow">ENGINEERING REFERENCE &amp; RULE COVERAGE</div><h2>IS Codes &amp; Design Standards</h2><p>A versioned catalogue linked to calculation rules. A listed standard does not imply that every clause has been implemented.</p></div>
        </header>

        <section class="module-card standards-basis-card">
          <div class="module-card-head"><div><h3>Project design basis</h3><p>Choose the structural design basis for new columns. Existing members retain their own saved design basis.</p></div>${badgeStatus(profile.support === 'not-implemented' ? 'not-implemented' : 'partial')}</div>
          <div class="standards-basis-grid">
            <div class="field"><label for="standards-profile">Column design profile</label><select id="standards-profile">${Registry.PROFILES.map((p) => `<option value="${esc(p.value)}" ${p.value === project.designCode ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></div>
            <div class="field"><label for="standards-aggregate">Nominal maximum coarse aggregate (mm)</label><input id="standards-aggregate" type="number" min="4" max="80" step="1" value="${Number(project.maxAggregateSizeMm || 20)}"></div>
            <div class="field"><label for="standards-exposure">Exposure condition</label><select id="standards-exposure">${['mild','moderate','severe','very severe','extreme'].map((x) => `<option value="${x}" ${(project.exposureClass || 'moderate') === x ? 'selected' : ''}>${x.replace(/\b\w/g, (m) => m.toUpperCase())}</option>`).join('')}</select></div>
          </div>
          <div class="standards-profile-note"><strong>${esc(profile.label)}</strong><span>${esc(profile.summary)}</span></div>
          <div class="module-inline-message" id="standards-save-message" aria-live="polite"></div>
          <button class="btn btn-primary" id="standards-save-project">Save project design inputs</button>
        </section>

        <div class="module-grid standards-grid">
          <section class="module-card standards-list-card">
            <div class="module-card-head"><div><h3>Standards catalogue</h3><p>Indian standards relevant to the current and planned workflows.</p></div><span class="muted-text">Registry v${Registry.REGISTRY_VERSION}</span></div>
            <div class="module-filters"><input id="standards-search" type="search" placeholder="Search IS number, title or subject…" value="${esc(searchTerm)}"></div>
            <div class="standards-list">
              ${filtered.map((standard) => `<button class="standard-row ${selected && selected.id === standard.id ? 'selected-row' : ''}" data-standard-id="${esc(standard.id)}">
                <span class="standard-row-main"><strong>${esc(standard.number)}</strong><span>${esc(standard.title)}</span></span>
                <span class="standard-row-meta">${standardStatus(standard.status)}<small>${esc(standard.subject)}</small></span>
              </button>`).join('') || '<div class="empty-cell">No standards match this search.</div>'}
            </div>
            <div class="module-footnote">Status metadata is a reference snapshot, not a live BIS feed. Verify applicable editions, amendments and authority requirements before using a project for construction.</div>
          </section>

          <section class="module-card standards-detail-card">
            ${selected ? `
              <div class="module-card-head"><div><div class="eyebrow">${esc(selected.subject.toUpperCase())}</div><h3>${esc(selected.number)}</h3><p>${esc(selected.title)}</p></div>${standardStatus(selected.status)}</div>
              <dl class="standard-meta-grid"><div><dt>Revision</dt><dd>${esc(selected.revision)}</dd></div><div><dt>BIS review</dt><dd>${esc(selected.reviewed || 'Not recorded')}</dd></div><div><dt>Amendments</dt><dd>${esc(selected.amendments && selected.amendments.length ? selected.amendments.join(', ') : 'None listed in this snapshot')}</dd></div><div><dt>Reference status</dt><dd>${esc(selected.status)}</dd></div></dl>
              <p class="standard-notes">${esc(selected.notes)}</p>
              <div class="coverage-heading"><h4>SteelIQ implementation coverage</h4><span class="muted-text">Clause-level map</span></div>
              <div class="coverage-list">${(selected.coverage || []).map((entry) => `<div class="coverage-row"><div class="coverage-top"><strong>${esc(entry.clause)}</strong><span>${badgeStatus(entry.status)}</span></div><div class="coverage-topic">${esc(entry.topic)}</div><p>${esc(entry.detail)}</p></div>`).join('')}</div>
              <div class="module-footnote">Source note: ${esc(selected.source || 'BIS catalogue; verify current publication details.')}</div>
              <a class="module-link" href="${esc(selected.url || 'https://standards.bis.gov.in/')}" target="_blank" rel="noopener noreferrer">Open BIS reference <span>↗</span></a>
            ` : '<div class="empty-cell">Select a standard to inspect its details.</div>'}
          </section>
        </div>

        <section class="module-card standards-guardrail-card">
          <div class="module-card-head"><div><h3>Calculation coverage guardrails</h3><p>What the current application does and does not claim.</p></div><span class="status-pill status-partial">Partial code implementation</span></div>
          <div class="standards-guardrail-grid">
            <div><h4>Available in current column workflow</h4><ul><li>IS 456 column reinforcement percentage screening.</li><li>Column bar count and nominal diameter screening.</li><li>Minimum main-bar clear spacing using project aggregate size.</li><li>IS 456 column tie diameter and maximum pitch checks.</li><li>Minimum eccentricity and existing P-M / shear calculation workflow.</li><li>Selected IS 13920:2016 (Amendments 1 and 2) hook, tie-spacing, confinement and lap-zone screening.</li></ul></div>
            <div><h4>Not a completed code-check system</h4><ul><li>Full member-by-member clause compliance, all amendments and all annexures.</li><li>Automatic wind and earthquake action generation or full building analysis.</li><li>Complete beam, slab, footing, stair and joint design.</li><li>All fire, durability, construction, inspection and material-acceptance provisions.</li><li>Validated ACI 318, Eurocode 2 or BS 8110 design engines.</li></ul></div>
          </div>
          <div class="module-warning"><strong>Engineering limitation:</strong> calculation outputs are design aids. They require independent engineering review and validation against the legally applicable standard, project specifications and authority requirements. Do not treat a green screen indicator as certification of code compliance.</div>
        </section>
      </div>`;

    bindEvents();
  }

  function bindEvents() {
    const root = document.getElementById('standards-body');
    root.querySelectorAll('[data-standard-id]').forEach((button) => button.addEventListener('click', () => { selectedStandardId = button.dataset.standardId; render(); }));
    const search = root.querySelector('#standards-search');
    search.addEventListener('change', () => { searchTerm = search.value.trim(); render(); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { searchTerm = search.value.trim(); render(); } });
    root.querySelector('#standards-save-project').addEventListener('click', () => {
      const selectedCode = root.querySelector('#standards-profile').value;
      const aggregate = Number(root.querySelector('#standards-aggregate').value);
      const exposure = root.querySelector('#standards-exposure').value;
      if (!Number.isFinite(aggregate) || aggregate < 4 || aggregate > 80) {
        root.querySelector('#standards-save-message').textContent = 'Aggregate size must be between 4 mm and 80 mm.';
        return;
      }
      state.project.designCode = selectedCode;
      state.project.maxAggregateSizeMm = aggregate;
      state.project.exposureClass = exposure;
      state._scheduleSave();
      const toolbarSelect = document.getElementById('select-design-code');
      if (toolbarSelect) toolbarSelect.value = selectedCode;
      root.querySelector('#standards-save-message').textContent = 'Project design basis and inputs saved. Existing columns retain their own design code selection.';
      global.App.Toast.show('Project design inputs saved');
    });
  }

  function init() {
    bus.on('state:loaded', render);
    bus.on('state:changed', render);
    render();
  }

  global.App = global.App || {};
  global.App.StandardsPanel = { init, render };
})(window);
