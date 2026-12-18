/** Full staircase modelling, preliminary design and BBS workspace. */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const Model = global.App.StaircaseModel;
  const Types = global.App.StaircaseTypes;
  const Quantity = global.App.StaircaseQuantity;
  const SectionView = global.App.StaircaseSectionView;
  let workstation = 'geometry';

  const root = () => document.getElementById('staircase-body');
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (value, dp = 2) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const val = (s, group, key) => s[group][key];

  function field(label, group, key, value, unit = '', opts = {}) {
    const id = `stair-${group}-${key}`;
    const type = opts.type || 'number';
    const step = opts.step || 'any';
    const input = type === 'select'
      ? `<select id="${id}" data-group="${group}" data-key="${key}" ${opts.disabled ? 'disabled' : ''}>${opts.options.map((o) => `<option value="${esc(o.value)}" ${String(value) === String(o.value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
      : type === 'checkbox'
        ? `<label class="stair-inline-check"><input id="${id}" type="checkbox" data-group="${group}" data-key="${key}" data-kind="boolean" ${value ? 'checked' : ''}><span>${esc(opts.checkText || 'Enabled')}</span></label>`
        : `<div class="stair-input-wrap"><input id="${id}" type="${type}" data-group="${group}" data-key="${key}" data-kind="${type === 'number' ? 'number' : 'text'}" value="${esc(value)}" ${type === 'number' ? `min="${opts.min == null ? '0' : opts.min}" ${opts.max == null ? '' : `max="${opts.max}"`} step="${step}"` : ''} ${opts.required === false ? '' : 'required'}>${unit ? `<span>${esc(unit)}</span>` : ''}</div>`;
    return `<div class="stair-field"><label for="${id}">${esc(label)}</label>${input}${opts.hint ? `<small>${esc(opts.hint)}</small>` : ''}</div>`;
  }

  function workstationTabs() {
    const tabs = [
      ['geometry', 'Geometry'], ['loads', 'Loads & supports'], ['reinforcement', 'Reinforcement'],
      ['design', 'Design checks'], ['bbs', 'BBS & quantities'], ['section', 'Cross-section'],
    ];
    return `<div class="stair-workstations" role="tablist" aria-label="Staircase workstations">${tabs.map(([key, label]) => `<button type="button" role="tab" aria-selected="${workstation === key}" class="stair-ws-tab ${workstation === key ? 'active' : ''}" data-stair-ws="${key}">${label}</button>`).join('')}</div>`;
  }

  function metric(label, value, note = '') {
    return `<div class="stair-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
  }

  function renderList(stairs, selected) {
    return `<aside class="stair-list-panel">
      <div class="stair-list-head"><div><strong>Staircase schedule</strong><small>${stairs.length} member${stairs.length === 1 ? '' : 's'}</small></div><button type="button" class="btn-add" id="stair-add" aria-label="Add staircase" title="Add staircase">+</button></div>
      <div class="stair-list-items">${stairs.length ? stairs.map((s) => `<button type="button" class="stair-list-item ${s.id === (selected && selected.id) ? 'active' : ''}" data-stair-select="${esc(s.id)}"><span class="stair-list-symbol">${s.type === 'spiral' || s.type === 'helical' || s.type === 'circular' ? '◎' : '⌁'}</span><span class="stair-list-name"><strong>${esc(s.name)}</strong><small>${esc(Types.label(s.type))} · ${esc(s.story || 'Unassigned')}</small></span><span class="stair-list-qty">×${Number(s.quantity) || 1}</span></button>`).join('') : `<div class="stair-list-empty">No staircases yet.<br>Create your first staircase.</div>`}</div>
    </aside>`;
  }

  function renderGeometryForm(s, result) {
    const g = s.geometry;
    const curved = Types.isCurved(s.type);
    const geom = result.geometry;
    return `<section class="stair-card">
      <div class="stair-card-head"><div><h3>Stair configuration & geometry</h3><p>Dimensions are stored in millimetres. Riser height is derived from floor height and riser count.</p></div></div>
      <form class="stair-form" data-stair-form="geometry">
        <div class="stair-form-grid">
          ${field('Staircase name', 'root', 'name', s.name, '', { type: 'text' })}
          ${field('Arrangement type', 'root', 'type', s.type, '', { type: 'select', options: Types.TYPES.map((t) => ({ value: t.value, label: t.label })) })}
          ${field('Story / location', 'root', 'story', s.story || '', '', { type: 'text', required: false })}
          ${field('Quantity', 'root', 'quantity', s.quantity, 'Nos', { min: 1, step: 1 })}
          ${field('Floor-to-floor height', 'geometry', 'floorToFloorHeightMm', g.floorToFloorHeightMm, 'mm')}
          ${field('Total riser count', 'geometry', 'riserCount', g.riserCount, 'Nos', { min: 2, step: 1 })}
          ${field('Tread going', 'geometry', 'treadGoingMm', g.treadGoingMm, 'mm')}
          ${field('Flight width', 'geometry', 'flightWidthMm', g.flightWidthMm, 'mm')}
          ${field('Waist thickness', 'geometry', 'waistThicknessMm', g.waistThicknessMm, 'mm')}
          ${field('Landing thickness', 'geometry', 'landingThicknessMm', g.landingThicknessMm, 'mm')}
          ${field('Intermediate landing length', 'geometry', 'landingLengthMm', g.landingLengthMm, 'mm')}
          ${field('Open-well width', 'geometry', 'wellWidthMm', g.wellWidthMm, 'mm', { hint: 'Plan arrangement dimension; used for documentation.' })}
          ${curved ? field('Inner radius', 'geometry', 'innerRadiusMm', g.innerRadiusMm, 'mm') : ''}
          ${curved ? field('Outer radius', 'geometry', 'outerRadiusMm', g.outerRadiusMm, 'mm') : ''}
          ${curved ? field('Sweep angle', 'geometry', 'sweepAngleDeg', g.sweepAngleDeg, 'deg', { min: 45, max: 360 }) : ''}
          ${s.type === 'winder' ? field('Winder step count', 'geometry', 'winderStepCount', g.winderStepCount, 'Nos', { min: 1, step: 1 }) : ''}
          ${s.type === 'cantilever' ? field('Cantilever projection', 'geometry', 'cantileverProjectionMm', g.cantileverProjectionMm, 'mm') : ''}
        </div>
        <div class="stair-derived-strip">
          ${metric('Derived riser', `${fmt(geom.riserHeightMm, 1)} mm`, `${geom.totalRisers} total`)}
          ${metric('Flights', `${geom.flightCount}`, `${geom.totalTreads} total treads`)}
          ${metric('Inclined / walkline length', `${fmt(geom.totalSlopeLengthMm / 1000, 2)} m`)}
          ${metric('Slope angle', `${fmt(geom.slopeAngleDeg, 1)}°`)}
        </div>
        <div class="stair-form-footer"><span>Arrangement note: ${esc(Types.get(s.type).note)}</span><button class="btn btn-primary" type="submit">Save geometry</button></div>
      </form>
    </section>`;
  }

  function renderLoadsForm(s, result) {
    const l = s.loads, sup = s.supports;
    return `<div class="stair-two-col">
      <section class="stair-card"><div class="stair-card-head"><div><h3>Loads & material properties</h3><p>Starter actions are editable examples. Confirm imposed loads, finishes and railing loads for the actual occupancy and project specification.</p></div></div>
        <form class="stair-form" data-stair-form="loads">
          <div class="stair-form-grid">
            ${field('Concrete unit weight', 'materials', 'concreteUnitWeightKNm3', s.materials.concreteUnitWeightKNm3, 'kN/m³')}
            ${field('Concrete grade', 'materials', 'concreteGrade', s.materials.concreteGrade, '', { type: 'select', options: ['M20','M25','M30','M35','M40','M45','M50'].map((x) => ({ value: x, label: x })) })}
            ${field('Reinforcement grade', 'materials', 'steelGrade', s.materials.steelGrade, '', { type: 'select', options: ['Fe250','Fe415','Fe500','Fe500D','Fe550','Fe550D','Fe600'].map((x) => ({ value: x, label: x })) })}
            ${field('Floor finish / screed', 'loads', 'finishLoadKNm2', l.finishLoadKNm2, 'kN/m²')}
            ${field('Additional dead load', 'loads', 'additionalDeadLoadKNm2', l.additionalDeadLoadKNm2, 'kN/m²')}
            ${field('Imposed (live) load', 'loads', 'liveLoadKNm2', l.liveLoadKNm2, 'kN/m²')}
            ${field('Landing finish load', 'loads', 'landingFinishLoadKNm2', l.landingFinishLoadKNm2, 'kN/m²')}
            ${field('Landing imposed load', 'loads', 'landingLiveLoadKNm2', l.landingLiveLoadKNm2, 'kN/m²')}
            ${field('Railing / parapet line load', 'loads', 'railingLineLoadKNm', l.railingLineLoadKNm, 'kN/m')}
            ${field('Number of railed edges', 'loads', 'railedEdges', l.railedEdges, 'Nos', { min: 0, step: 1 })}
          </div>
          <div class="stair-form-footer"><span>Area loads are entered per horizontal plan area. Confirm the 3.0 kN/m² starter live load and railing line load against applicable IS 875 provisions and project use.</span><button class="btn btn-primary" type="submit">Save loads</button></div>
        </form>
      </section>
      <section class="stair-card"><div class="stair-card-head"><div><h3>Support & load path idealisation</h3><p>Used by the current indicative one-way flight-strip action calculation.</p></div></div>
        <form class="stair-form" data-stair-form="supports">
          <div class="stair-form-grid">
            ${field('Flight end condition', 'supports', 'condition', sup.condition, '', { type: 'select', options: [{value:'simply-supported',label:'Simply supported'},{value:'cantilever',label:'Cantilever'},{value:'continuous',label:'Continuous (not analysed)'}] })}
            ${field('Start support', 'supports', 'startSupport', sup.startSupport, '', { type: 'select', options: ['beam / wall','landing beam','RC wall','stringer beam','central core'].map((x) => ({value:x,label:x})) })}
            ${field('End support', 'supports', 'endSupport', sup.endSupport, '', { type: 'select', options: ['beam / landing','landing beam','RC wall','stringer beam','central core'].map((x) => ({value:x,label:x})) })}
            ${field('Landing support', 'supports', 'landingSupport', sup.landingSupport, '', { type: 'select', options: ['supported on beams / walls','supported on walls','supported on beams','cantilever landing'].map((x) => ({value:x,label:x})) })}
            ${field('Start anchorage', 'supports', 'anchorageStartMm', sup.anchorageStartMm, 'mm')}
            ${field('End anchorage', 'supports', 'anchorageEndMm', sup.anchorageEndMm, 'mm')}
            ${field('Support width', 'supports', 'supportWidthMm', sup.supportWidthMm, 'mm')}
          </div>
          <div class="stair-form-footer"><span>Beam/wall stiffness and joint frame analysis are not modelled here.</span><button class="btn btn-primary" type="submit">Save support model</button></div>
        </form>
      </section>
      <section class="stair-card stair-load-results"><div class="stair-card-head"><div><h3>Derived flight actions</h3><p>${esc(result.loads.method)}</p></div></div>
        <div class="module-table-wrap"><table class="module-table"><thead><tr><th>Flight</th><th>Dead</th><th>Live</th><th>Factored</th><th>Mu</th><th>Vu</th></tr></thead><tbody>${result.loads.flights.map((x) => `<tr><td>${x.flight}</td><td>${fmt(x.deadLoadKNm2,2)}</td><td>${fmt(x.liveLoadKNm2,2)}</td><td>${fmt(x.factoredLoadKNm2,2)} kN/m²</td><td>${fmt(x.ultimateMomentKNmPerM,2)} kNm/m</td><td>${fmt(x.ultimateShearKNPerM,2)} kN/m</td></tr>`).join('')}</tbody></table></div>
        <div class="module-footnote">Flight self-weight includes inclined waist slab and triangular step concrete. Actions use the horizontal projected span and the selected idealised support condition.</div>
      </section>
    </div>`;
  }

  function renderReinforcementForm(s, result) {
    const r = s.reinforcement;
    return `<section class="stair-card"><div class="stair-card-head"><div><h3>Reinforcement layout & detailing inputs</h3><p>These values drive the reinforcement quantities, BBS and the SVG section annotation.</p></div></div>
      <form class="stair-form" data-stair-form="reinforcement">
        <div class="stair-form-grid">
          ${field('Clear cover', 'reinforcement', 'coverMm', r.coverMm, 'mm')}
          ${field('Main flight bar diameter', 'reinforcement', 'mainDiameterMm', r.mainDiameterMm, 'mm', { min: 6 })}
          ${field('Main flight bar spacing', 'reinforcement', 'mainSpacingMm', r.mainSpacingMm, 'mm')}
          ${field('Distribution bar diameter', 'reinforcement', 'distributionDiameterMm', r.distributionDiameterMm, 'mm', { min: 6 })}
          ${field('Distribution bar spacing', 'reinforcement', 'distributionSpacingMm', r.distributionSpacingMm, 'mm')}
          ${field('Top support reinforcement', 'reinforcement', 'topSupportEnabled', r.topSupportEnabled, '', { type: 'checkbox', checkText: 'Provide top support bars' })}
          ${field('Top support bar diameter', 'reinforcement', 'topSupportDiameterMm', r.topSupportDiameterMm, 'mm')}
          ${field('Top support bar spacing', 'reinforcement', 'topSupportSpacingMm', r.topSupportSpacingMm, 'mm')}
          ${field('Top support bar length', 'reinforcement', 'topSupportLengthMm', r.topSupportLengthMm, 'mm')}
          ${field('Landing main bar diameter', 'reinforcement', 'landingMainDiameterMm', r.landingMainDiameterMm, 'mm')}
          ${field('Landing main bar spacing', 'reinforcement', 'landingMainSpacingMm', r.landingMainSpacingMm, 'mm')}
          ${field('Landing distribution dia', 'reinforcement', 'landingDistributionDiameterMm', r.landingDistributionDiameterMm, 'mm')}
          ${field('Landing distribution spacing', 'reinforcement', 'landingDistributionSpacingMm', r.landingDistributionSpacingMm, 'mm')}
          ${field('Main bar end hook allowance', 'reinforcement', 'mainEndHookMm', r.mainEndHookMm, 'mm')}
          ${field('Distribution end hook allowance', 'reinforcement', 'distributionEndHookMm', r.distributionEndHookMm, 'mm')}
          ${field('Lap length (when required)', 'reinforcement', 'lapLengthMm', r.lapLengthMm, 'mm')}
        </div>
        <div class="stair-form-footer"><span>Bend radii, anchorage development, bar curtailment and support-specific embedment must be approved by the engineer.</span><button class="btn btn-primary" type="submit">Save reinforcement</button></div>
      </form>
      <div class="stair-derived-strip">${metric('Estimated steel / stair', `${fmt(result.bbs.totalWeightKg, 1)} kg`)}${metric('Steel / all stairs', `${fmt(result.bbs.totalWeightTotalKg, 1)} kg`)}${metric('Bar marks', `${result.bbs.rows.length}`)}${metric('Total bar pieces', `${result.bbs.totalBarsWithQuantity}`)}</div>
    </section>`;
  }

  function statusPill(status) {
    const labels = { pass: 'Pass', fail: 'Fail', 'indicative-only': 'Indicative', partial: 'Partially checked', attention: 'Attention', 'not-checked': 'Not checked' };
    const tone = status === 'pass' ? 'good' : (status === 'fail' || status === 'attention') ? 'bad' : 'partial';
    return `<span class="stair-status ${tone}">${labels[status] || 'Not checked'}</span>`;
  }

  function renderDesign(s, result) {
    const d = result.design;
    return `<div class="stair-two-col">
      <section class="stair-card"><div class="stair-card-head"><div><h3>Design screening</h3><p>${esc(d.basis)}</p></div>${statusPill(d.status)}</div>
        <div class="stair-derived-strip">${metric('Effective depth', `${fmt(d.effectiveDepthMm,1)} mm`)}${metric('Factored moment', `${fmt(d.ultimateMomentKNmPerM,2)} kNm/m`)}${metric('Main steel provided', `${fmt(d.mainProvidedMm2PerM,0)} mm²/m`)}${metric('Main steel required', d.mainRequiredMm2PerM == null ? '—' : `${fmt(d.mainRequiredMm2PerM,0)} mm²/m`)}</div>
        <div class="module-table-wrap"><table class="module-table"><thead><tr><th>Check</th><th>Status</th><th>Demand / limit</th><th>Provided</th><th>Details</th></tr></thead><tbody>${d.checks.map((c) => `<tr><td>${esc(c.label)}</td><td>${statusPill(c.status)}</td><td class="mono">${c.demand == null ? '—' : fmt(c.demand,1)} ${esc(c.unit || '')}</td><td class="mono">${c.provided == null ? '—' : fmt(c.provided,1)} ${esc(c.unit || '')}</td><td>${esc(c.detail || '')}</td></tr>`).join('')}</tbody></table></div>
        <div class="module-footnote">Nominal shear stress: ${d.nominalShearStressMPa == null ? '—' : `${fmt(d.nominalShearStressMPa,3)} MPa`}. This value is reported as a demand only; no shear-capacity pass is asserted.</div>
      </section>
      <section class="stair-card"><div class="stair-card-head"><div><h3>Engineering limitations & review items</h3><p>Items not covered by this implementation must be checked in the project design.</p></div></div>
        <div class="stair-warning-list">${d.warnings.map((w) => `<div class="stair-warning">${esc(w)}</div>`).join('')}</div>
        <div class="stair-warning-list">${result.validation.errors.map((w) => `<div class="stair-error">${esc(w)}</div>`).join('')}</div>
      </section>
    </div>`;
  }

  function renderBbs(s, result) {
    const b = result.bbs, q = result.quantities;
    return `<section class="stair-card"><div class="stair-card-head"><div><h3>Staircase Bar Bending Schedule</h3><p>Marks are generated for each flight and intermediate landing. Cutting lengths are per staircase.</p></div><div class="stair-actions"><button type="button" class="btn" id="stair-export-bbs">Export CSV</button></div></div>
      <div class="stair-derived-strip">${metric('Total reinforcement', `${fmt(q.reinforcementTotalKg,2)} kg`, `× ${q.quantity} stairs`)}${metric('Concrete', `${fmt(q.concreteVolumeTotalM3,3)} m³`, `× ${q.quantity} stairs`)}${metric('Steel / concrete', `${fmt(q.steelConcreteRatioKgM3,1)} kg/m³`)}${metric('Cut bar pieces', `${b.totalBarsWithQuantity}`)}</div>
      <div class="module-table-wrap"><table class="module-table stair-bbs-table"><thead><tr><th>Mark</th><th>Flight</th><th>Item / shape</th><th>Dia</th><th>Nos / stair</th><th>Total nos</th><th>Cut length</th><th>Unit wt</th><th>Wt / stair</th><th>Total wt</th></tr></thead><tbody>${b.rows.map((x) => `<tr><td class="mono">${x.mark}</td><td>${esc(x.flight)}</td><td>${esc(x.item)}<small>${esc(x.shape)}</small></td><td>T${x.diameterMm}</td><td>${x.nos}</td><td>${x.totalNos}</td><td class="mono">${x.cuttingLengthMm} mm</td><td class="mono">${fmt(x.unitWeightKgPerM,3)} kg/m</td><td class="mono">${fmt(x.weightPerBarKg * x.nos,2)} kg</td><td class="mono">${fmt(x.totalWeightKg * b.quantity,2)} kg</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="8">Total reinforcement</td><td>${fmt(b.totalWeightKg,2)} kg</td><td>${fmt(b.totalWeightTotalKg,2)} kg</td></tr></tfoot></table></div>
      <div class="stair-quantity-grid">${metric('Waist concrete', `${fmt(q.waistVolumePerStairM3 * q.quantity,3)} m³`)}${metric('Step concrete', `${fmt(q.stepsVolumePerStairM3 * q.quantity,3)} m³`)}${metric('Landing concrete', `${fmt(q.landingsVolumePerStairM3 * q.quantity,3)} m³`)}${metric('Total concrete', `${fmt(q.concreteVolumeTotalM3,3)} m³`)}</div>
      <div class="module-footnote">${esc(b.note)}</div>
      <div class="stair-warning-list">${b.assumptions.map((x) => `<div class="stair-warning">${esc(x)}</div>`).join('')}</div>
    </section>`;
  }

  function renderSection(s, result) {
    const svg = SectionView.render(s, result.geometry);
    return `<section class="stair-card stair-drawing-card"><div class="stair-card-head"><div><h3>2D staircase cross-section</h3><p>Developed longitudinal side section with RCC waist, step profile, landings and reinforcement indications.</p></div><button type="button" class="btn" id="stair-export-svg">Export SVG</button></div>
      <div class="stair-svg-legend"><span><i class="legend-main"></i>Main flight bars</span><span><i class="legend-dist"></i>Distribution bar section</span><span><i class="legend-concrete"></i>RCC concrete</span></div>
      <div id="stair-section-host" class="stair-section-host">${svg}</div>
      <div class="module-footnote">This is a longitudinal side-section/elevation, not a plan drawing. Return flights are shown in alternating directions; quarter-turn, open-well and winder turn geometry still requires a separate plan view. Curved flights are developed along the walkline. Bifurcated quantities include both upper branches, while this side projection shows one branch.</div>
    </section>`;
  }

  function renderActive(s, result) {
    if (workstation === 'geometry') return renderGeometryForm(s, result);
    if (workstation === 'loads') return renderLoadsForm(s, result);
    if (workstation === 'reinforcement') return renderReinforcementForm(s, result);
    if (workstation === 'design') return renderDesign(s, result);
    if (workstation === 'bbs') return renderBbs(s, result);
    return renderSection(s, result);
  }

  function render() {
    const el = root();
    if (!el) return;
    const stairs = state.staircases || [];
    const selected = state.getSelectedStaircase();
    if (!selected) {
      el.innerHTML = `<div class="stair-module-page"><header class="stair-module-heading"><div><div class="eyebrow">STRUCTURAL MEMBER WORKSPACE</div><h2>Staircase Design</h2><p>Create and detail RCC staircase arrangements, calculate preliminary gravity actions, generate reinforcement quantities and a staircase BBS.</p></div><button type="button" class="btn btn-primary" id="stair-add-empty">+ New staircase</button></header><div class="stair-empty-state"><div class="stair-empty-illustration">⌁</div><h3>No staircase selected</h3><p>Create a staircase member to begin. Existing column data and workflows are not affected.</p><button type="button" class="btn btn-primary" id="stair-add-empty-2">Create staircase</button></div></div>`;
      bindCommon();
      return;
    }

    const result = Quantity.calculate(selected);
    el.innerHTML = `<div class="stair-module-page">
      <header class="stair-module-heading"><div><div class="eyebrow">STRUCTURAL MEMBER WORKSPACE / STAIRCASE</div><h2>${esc(selected.name)} <span class="stair-heading-type">${esc(Types.label(selected.type))}</span></h2><p>Geometry, gravity actions, reinforcement detailing, BBS and developed longitudinal section.</p></div>
        <div class="stair-actions"><button type="button" class="btn" id="stair-duplicate">Duplicate</button><button type="button" class="btn" id="stair-export-svg-head">Export drawing</button><button type="button" class="btn btn-danger" id="stair-delete">Delete</button><button type="button" class="btn btn-primary" id="stair-add-head">+ New staircase</button></div>
      </header>
      <div class="stair-module-layout">${renderList(stairs, selected)}
        <main class="stair-detail-panel">
          ${workstationTabs()}
          <div class="stair-global-summary">${metric('Risers', `${result.geometry.totalRisers}`, `${fmt(result.geometry.riserHeightMm,1)} mm each`)}${metric('Flights', `${result.geometry.flightCount}`, `${result.geometry.totalTreads} treads`)}${metric('Concrete', `${fmt(result.quantities.concreteVolumePerStairM3,3)} m³`, 'per staircase')}${metric('Reinforcement', `${fmt(result.bbs.totalWeightKg,1)} kg`, 'per staircase')}</div>
          ${result.validation.errors.length ? `<div class="stair-error-banner">${result.validation.errors.map(esc).join(' ')}</div>` : ''}
          ${renderActive(selected, result)}
        </main>
      </div>
    </div>`;
    bindCommon();
    bindForms(selected);
  }

  function bindCommon() {
    const el = root();
    if (!el) return;
    ['#stair-add', '#stair-add-empty', '#stair-add-empty-2', '#stair-add-head'].forEach((selector) => {
      const button = el.querySelector(selector);
      if (button) button.addEventListener('click', () => { workstation = 'geometry'; state.addStaircase(); render(); });
    });
    el.querySelectorAll('[data-stair-select]').forEach((button) => button.addEventListener('click', () => { state.selectStaircase(button.dataset.stairSelect); render(); }));
    el.querySelectorAll('[data-stair-ws]').forEach((button) => button.addEventListener('click', () => { workstation = button.dataset.stairWs; render(); }));
    const duplicate = el.querySelector('#stair-duplicate');
    if (duplicate) duplicate.addEventListener('click', () => {
      const source = state.getSelectedStaircase();
      if (!source) return;
      const copy = Model.clone(source); copy.id = undefined; copy.name = `${source.name}-COPY`; copy.status = 'draft';
      state.addStaircase(copy); render();
      global.App.Toast.show('Staircase duplicated');
    });
    const del = el.querySelector('#stair-delete');
    if (del) del.addEventListener('click', () => {
      const source = state.getSelectedStaircase();
      if (source && confirm(`Delete staircase "${source.name}"?`)) { state.deleteStaircase(source.id); render(); }
    });
    const exportSvg = el.querySelector('#stair-export-svg') || el.querySelector('#stair-export-svg-head');
    if (exportSvg) exportSvg.addEventListener('click', downloadSvg);
    const exportBbs = el.querySelector('#stair-export-bbs');
    if (exportBbs) exportBbs.addEventListener('click', downloadCsv);
  }

  function bindForms(selected) {
    const el = root();
    el.querySelectorAll('[data-stair-form]').forEach((form) => form.addEventListener('submit', (event) => {
      event.preventDefault();
      const patch = {};
      form.querySelectorAll('[data-group][data-key]').forEach((input) => {
        const group = input.dataset.group;
        const key = input.dataset.key;
        let value;
        if (input.dataset.kind === 'boolean') value = input.checked;
        else if (input.dataset.kind === 'number') value = Number(input.value);
        else value = input.value;
        if (group === 'root') patch[key] = value;
        else { patch[group] = patch[group] || {}; patch[group][key] = value; }
      });
      if (patch.type === 'cantilever' && !(patch.supports && patch.supports.condition)) patch.supports = Object.assign({}, patch.supports, { condition: 'cantilever' });
      if (patch.type && patch.type !== 'cantilever' && selected.supports.condition === 'cantilever' && !(patch.supports && patch.supports.condition)) patch.supports = Object.assign({}, patch.supports, { condition: 'simply-supported' });
      state.updateStaircase(selected.id, patch);
      render();
      global.App.Toast.show('Staircase data saved');
    }));
  }

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }
  function downloadSvg() {
    const s = state.getSelectedStaircase(); if (!s) return;
    const result = Quantity.calculate(s);
    const svg = SectionView.render(s, result.geometry).replace(/var\(--[^,]+,\s*([^)]+)\)/g, '$1');
    download(`${s.name.replace(/[^a-z0-9_-]/gi, '_')}_section.svg`, svg, 'image/svg+xml;charset=utf-8');
  }
  function downloadCsv() {
    const s = state.getSelectedStaircase(); if (!s) return;
    const b = Quantity.calculate(s).bbs;
    const rows = [['Mark','Item','Flight','Role','Shape','Diameter (mm)','Nos per stair','Total nos','Cutting length (mm)','Unit weight (kg/m)','Weight per stair (kg)','Total weight (kg)']];
    b.rows.forEach((x) => rows.push([x.mark,x.item,x.flight,x.role,x.shape,x.diameterMm,x.nos,x.totalNos,x.cuttingLengthMm,x.unitWeightKgPerM,(x.weightPerBarKg*x.nos),(x.totalWeightKg*b.quantity)]));
    rows.push(['','','','','','','','','','','Total',b.totalWeightTotalKg]);
    const csv = rows.map((row) => row.map((x) => `"${String(x == null ? '' : x).replace(/"/g,'""')}"`).join(',')).join('\r\n');
    download(`${s.name.replace(/[^a-z0-9_-]/gi, '_')}_BBS.csv`, csv, 'text/csv;charset=utf-8');
  }

  function init() {
    bus.on('state:loaded', render);
    bus.on('state:changed', render);
    bus.on('staircase:selected', render);
    render();
  }

  global.App = global.App || {};
  global.App.StaircasePanel = { init, render, getWorkstation: () => workstation };
})(window);
