/**
 * StairProperties — right panel in Staircase mode. One form per
 * workstation (Geometry, Materials, Loads, Main Steel, Dist. & Top,
 * Detailing, Identity). Every control is bound to the model through a
 * dotted path (data-bind="geometry.tread"); each workstation also has a
 * live "readout" block computed from StairCalc so the engineer sees the
 * consequence of an edit immediately without the form losing focus.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const { escapeHtml, fmt } = global.App.StairUI;
  const { StairTypes, STAIR_USAGE, STAIR_SPAN_CONDITIONS, CONCRETE_GRADES, STEEL_GRADES, DESIGN_CODES, BAR_DIAMETERS, STAIR_STATUSES } = global.App;

  const root = () => document.getElementById('stair-properties-body');
  const titleEl = () => document.getElementById('stair-panel-title');
  let activeWs = 'geometry';
  let pendingPanelRefresh = false;

  const WS_TITLES = {
    geometry: 'Geometry', materials: 'Materials', loads: 'Loads', main: 'Main Steel',
    secondary: 'Distribution & Top Steel', detailing: 'Detailing', identity: 'Identity',
  };

  // ---- field builders --------------------------------------------------
  function num(label, path, value, unit, o = {}) {
    const id = 'sf_' + Math.random().toString(36).slice(2, 8);
    const min = o.min !== undefined ? `min="${o.min}" data-min="${o.min}"` : '';
    const max = o.max !== undefined ? `max="${o.max}" data-max="${o.max}"` : '';
    return `<div class="field"><label for="${id}">${label}</label><div class="field-suffix-wrap">
      <input id="${id}" type="number" value="${value}" ${min} ${max} step="${o.step || 1}" data-bind="${path}" data-type="number" ${o.rerender ? 'data-rerender="1"' : ''} ${o.disabled ? 'disabled' : ''} />
      ${unit ? `<span class="field-suffix">${unit}</span>` : ''}</div>${o.hint ? `<div class="field-hint">${o.hint}</div>` : ''}</div>`;
  }
  function sel(label, path, value, options, o = {}) {
    const id = 'sf_' + Math.random().toString(36).slice(2, 8);
    const opts = options.map((x) => {
      const v = typeof x === 'object' ? x.value : x, t = typeof x === 'object' ? x.text : x;
      return `<option value="${v}" ${String(v) === String(value) ? 'selected' : ''}>${t}</option>`;
    }).join('');
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}" data-bind="${path}" data-type="${o.numeric ? 'number' : 'text'}" ${o.rerender ? 'data-rerender="1"' : ''}>${opts}</select>${o.hint ? `<div class="field-hint">${o.hint}</div>` : ''}</div>`;
  }
  function chk(label, path, value, o = {}) {
    return `<label class="pt-check" style="padding:4px 0;"><input type="checkbox" data-bind="${path}" data-type="bool" ${value ? 'checked' : ''} ${o.rerender ? 'data-rerender="1"' : ''}/> ${label}</label>`;
  }
  function txt(label, path, value, o = {}) {
    const id = 'sf_' + Math.random().toString(36).slice(2, 8);
    return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="text" value="${escapeHtml(value)}" data-bind="${path}" data-type="text" ${o.rerender ? 'data-rerender="1"' : ''} /></div>`;
  }
  const section = (title, body) => `<div class="panel-section"><div class="section-collapse"><h4>${title}</h4></div>${body}</div>`;
  const readout = (name) => `<div class="stair-readout" data-readout="${name}"></div>`;

  // ---- per-workstation forms -------------------------------------------
  function formGeometry(st, sum) {
    const g = st.geometry;
    const two = st.type !== 'straight';
    return section('Layout',
      sel('Staircase type', 'type', st.type, Object.keys(StairTypes).map((k) => ({ value: k, text: StairTypes[k].label })), { rerender: true, hint: StairTypes[st.type].note })
      + (two ? sel('Turn direction (plan)', 'geometry.turn', g.turn, [{ value: 'left', text: 'Left turn' }, { value: 'right', text: 'Right turn' }]) : ''))
    + section('Heights & steps',
      num('Floor-to-floor height', 'geometry.floorHeight', g.floorHeight, 'mm', { min: 600, step: 10, rerender: true })
      + num('Target riser', 'geometry.riserTarget', g.riserTarget, 'mm', { min: 100, max: 220, step: 1, hint: 'Actual riser = height ÷ whole number of risers.' })
      + num('Tread (going)', 'geometry.tread', g.tread, 'mm', { min: 150, step: 5 })
      + (two ? sel('Riser split between flights', 'geometry.splitMode', g.splitMode, [{ value: 'auto', text: 'Automatic (equal)' }, { value: 'manual', text: 'Manual' }], { rerender: true }) : '')
      + (two && g.splitMode === 'manual' ? num('Risers in flight 1', 'geometry.risersFlight1', g.risersFlight1, '', { min: 1, step: 1 }) : ''))
    + section('Widths & landings',
      num('Stair width', 'geometry.stairWidth', g.stairWidth, 'mm', { min: 600, step: 25 })
      + num('Bottom landing / slab strip', 'geometry.bottomLandingLength', g.bottomLandingLength, 'mm', { min: 0, step: 25, hint: 'Support c/c → first riser, along the span.' })
      + num('Top landing / slab strip', 'geometry.topLandingLength', g.topLandingLength, 'mm', { min: 0, step: 25, hint: 'Last riser → top support c/c.' })
      + (st.type === 'dogleg' ? num('Mid-landing length', 'geometry.midLandingLength', g.midLandingLength, 'mm', { min: 600, step: 25, hint: 'Landing depth along the flight, to the far support.' }) : '')
      + (st.type === 'dogleg' ? num('Well gap between flights', 'geometry.wellGap', g.wellGap, 'mm', { min: 0, step: 10 }) : '')
      + (st.type === 'quarter' ? '<div class="field-hint">Quarter-turn landing is square: landing = stair width × stair width.</div>' : '')
      + num('Support width (beam / wall)', 'geometry.bearing', g.bearing, 'mm', { min: 100, step: 5 }))
    + section('Thickness',
      num('Waist slab thickness', 'geometry.waistThickness', g.waistThickness, 'mm', { min: 100, step: 5 })
      + num('Landing thickness', 'geometry.landingThickness', g.landingThickness, 'mm', { min: 100, step: 5 })
      + '<button class="btn btn-block" id="btn-stair-autosize" title="Smallest thickness that satisfies flexure, shear and deflection">Auto-size thickness</button>')
    + section('Result', readout('geometry'));
  }

  function formMaterials(st) {
    const m = st.materials;
    return section('Concrete & steel',
      sel('Concrete grade', 'materials.concreteGrade', m.concreteGrade, CONCRETE_GRADES)
      + sel('Steel grade', 'materials.steelGrade', m.steelGrade, STEEL_GRADES)
      + num('Unit weight of concrete', 'materials.unitWeight', m.unitWeight, 'kN/m³', { min: 20, step: 0.5 }))
    + section('Cover',
      num('Clear cover (top & bottom)', 'materials.clearCover', m.clearCover, 'mm', { min: 15, step: 1 })
      + num('Side cover (bar ends)', 'materials.sideCover', m.sideCover, 'mm', { min: 15, step: 1 }))
    + section('Code & supports',
      sel('Design code', 'designCode', st.designCode, DESIGN_CODES, { hint: global.App.StairDesign.disclosureFor(st.designCode) })
      + sel('Span condition', 'materials.spanCondition', m.spanCondition, Object.keys(STAIR_SPAN_CONDITIONS).map((k) => ({ value: k, text: STAIR_SPAN_CONDITIONS[k].label })), { rerender: true,
        hint: m.spanCondition === 'continuous' ? 'M = wL²/10 equivalent (0.8 × simple), hogging steel designed at supports.' : 'Simply supported: nominal top steel at the supports.' }));
  }

  function formLoads(st) {
    const l = st.loads;
    return section('Live load',
      sel('Occupancy preset', 'usage', st.usage, Object.keys(STAIR_USAGE).map((k) => ({ value: k, text: `${STAIR_USAGE[k].label}${k === 'custom' ? '' : ` (${STAIR_USAGE[k].liveLoad} kN/m²)`}` })), { rerender: true })
      + num('Live load', 'loads.liveLoad', l.liveLoad, 'kN/m²', { min: 0, step: 0.25 }))
    + section('Dead load (besides self-weight)',
      num('Floor finish', 'loads.finishLoad', l.finishLoad, 'kN/m²', { min: 0, step: 0.1 })
      + num('Extra dead (railing, plaster…)', 'loads.extraDead', l.extraDead, 'kN/m²', { min: 0, step: 0.1 }))
    + section('Load take-down', readout('loads'));
  }

  function formMain(st) {
    const r = st.reinforcement;
    return section('Bottom main bars',
      sel('Bar diameter', 'reinforcement.mainDia', r.mainDia, BAR_DIAMETERS.filter((d) => d >= 8 && d <= 25).map((d) => ({ value: d, text: `T${d}` })), { numeric: true })
      + chk('Automatic spacing', 'reinforcement.mainAuto', r.mainAuto, { rerender: true })
      + num('Spacing c/c', 'reinforcement.mainSpacing', r.mainSpacing, 'mm', { min: 50, step: 5, disabled: r.mainAuto }))
    + section('Result per flight', readout('main'));
  }

  function formSecondary(st) {
    const r = st.reinforcement;
    return section('Distribution bars (transverse)',
      sel('Bar diameter', 'reinforcement.distDia', r.distDia, BAR_DIAMETERS.filter((d) => d <= 12).map((d) => ({ value: d, text: `T${d}` })), { numeric: true })
      + chk('Automatic spacing', 'reinforcement.distAuto', r.distAuto, { rerender: true })
      + num('Spacing c/c', 'reinforcement.distSpacing', r.distSpacing, 'mm', { min: 50, step: 5, disabled: r.distAuto })
      + chk('Provide top distribution bars', 'detailing.includeTopDistribution', st.detailing.includeTopDistribution))
    + section('Top bars at supports',
      sel('Bar diameter', 'reinforcement.topDia', r.topDia, BAR_DIAMETERS.filter((d) => d >= 8 && d <= 20).map((d) => ({ value: d, text: `T${d}` })), { numeric: true })
      + chk('Automatic spacing', 'reinforcement.topAuto', r.topAuto, { rerender: true })
      + num('Spacing c/c', 'reinforcement.topSpacing', r.topSpacing, 'mm', { min: 50, step: 5, disabled: r.topAuto })
      + chk('Automatic extent into span', 'reinforcement.topExtentAuto', r.topExtentAuto, { rerender: true })
      + num('Extent (× effective span)', 'reinforcement.topExtentFactor', r.topExtentFactor, '×L', { min: 0.05, max: 0.5, step: 0.01, disabled: r.topExtentAuto }))
    + section('Result per flight', readout('secondary'));
  }

  function formDetailing(st) {
    const d = st.detailing;
    return section('Support anchorage',
      sel('Bottom bar ends at supports', 'detailing.endAnchorage', d.endAnchorage, [{ value: 'straight', text: 'Straight embedment' }, { value: 'bend90', text: '90° bend (adds tail)' }])
      + sel('Top bar ends at supports', 'detailing.topBarEnd', d.topBarEnd, [{ value: 'bend90', text: '90° down-leg' }, { value: 'straight', text: 'Straight' }]))
    + section('Bending',
      sel('Bend pin diameter', 'detailing.bendPinFactor', d.bendPinFactor, [2, 3, 4, 5, 6].map((f) => ({ value: f, text: `${f}φ` })), { numeric: true, hint: 'Reference only: cutting lengths use IS 2502 pin (3φ for HYSD).' }))
    + section('Development / lap reference', readout('detailing'));
  }

  function formIdentity(st) {
    return section('Identity',
      txt('Name / mark', 'name', st.name)
      + num('Quantity in building', 'quantity', st.quantity, 'nos', { min: 1, step: 1 })
      + txt('Story / location', 'story', st.story)
      + sel('Status', 'status', st.status, STAIR_STATUSES))
    + section('Notes', `<textarea id="stair-notes" rows="5" style="width:100%;" placeholder="Engineer's notes…">${escapeHtml(st.notes)}</textarea>`)
    + section('Danger zone', '<button class="btn btn-danger-outline btn-block" id="btn-stair-delete">Delete this staircase</button>');
  }

  // ---- readouts --------------------------------------------------------
  const lvl = (ok) => `<span class="${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span>`;

  const READOUTS = {
    geometry(st, s) {
      const g = s.geo;
      return `Risers: <strong>${g.N} × ${fmt(g.R, 1)} mm</strong> · tread <strong>${g.T} mm</strong><br>
        Slope <strong>${fmt(g.thetaDeg, 1)}°</strong> · 2R+T <strong>${fmt(g.twoRplusT, 0)}</strong><br>
        <table><tr><th>Flight</th><th>Risers</th><th>Run</th><th>Span c/c</th><th>Rise</th></tr>
        ${g.flights.map((f) => `<tr><td>${f.label}</td><td>${f.n}</td><td>${fmt(f.run, 0)}</td><td>${fmt(f.L, 0)}</td><td>${fmt(f.rise, 0)}</td></tr>`).join('')}</table>`;
    },
    loads(st, s) {
      const f = s.flights[0];
      return `Factors: <strong>${escapeHtml(s.factors.label)}</strong><br>
        <table><tr><th>Flight</th><th>Zone</th><th>Dead</th><th>Live</th><th>wu</th></tr>
        ${s.flights.map((fl) => fl.loads.zones.map((z) => `<tr><td>${fl.f.label}</td><td>${z.kind === 'flight' ? 'Flight' : 'Landing'}</td><td>${fmt(z.dead)}</td><td>${fmt(z.live)}</td><td>${fmt(z.factored)}</td></tr>`).join('')).join('')}</table>
        <div class="field-hint">kN/m² on plan. Waist ${fmt(f.loads.waistSelf)} + steps ${fmt(f.loads.stepSelf)} kN/m² on the flight.</div>`;
    },
    main(st, s) {
      return `<table><tr><th>Flight</th><th>Mu</th><th>Req</th><th>Prov</th><th>Bar</th></tr>
        ${s.flights.map(({ f, design: d }) => `<tr><td>${f.label}</td><td>${fmt(d.Mu_sag)}</td><td>${fmt(d.main.astReq, 0)}</td><td>${fmt(d.main.astProv, 0)} ${lvl(d.main.astProv >= d.main.astReq - 1e-6 && d.flexure.sectionOk)}</td><td>T${d.main.dia}@${d.main.spacing}</td></tr>`).join('')}</table>
        <div class="field-hint">Mu in kN·m/m · steel in mm²/m · d = ${fmt(s.flights[0].design.d, 0)} mm.</div>`;
    },
    secondary(st, s) {
      return `<table><tr><th>Flight</th><th>Dist.</th><th>Top</th><th>Extent</th></tr>
        ${s.flights.map(({ design: d, f }) => `<tr><td>${f.label}</td><td>T${d.dist.dia}@${d.dist.spacing}</td><td>T${d.top.dia}@${d.top.spacing}</td><td>${fmt(d.top.extent, 0)} mm</td></tr>`).join('')}</table>
        <div class="field-hint">Top steel req. ${fmt(s.flights[0].design.top.astReq, 0)} mm²/m · prov. ${fmt(s.flights[0].design.top.astProv, 0)} mm²/m.</div>`;
    },
    detailing(st, s) {
      const dias = Array.from(new Set(s.bbsRows.map((r) => r.diameter))).sort((a, b) => a - b);
      const DL = global.App.DevLap, m = st.materials;
      return `<table><tr><th>Dia</th><th>Ld</th><th>Lap</th><th>Pin</th><th>90° tail</th></tr>
        ${dias.map((d) => `<tr><td>T${d}</td><td>${fmt(DL.developmentLength(d, m.steelGrade, m.concreteGrade, 'tension'), 0)}</td><td>${fmt(DL.lapLength(d, m.steelGrade, m.concreteGrade, 'tension'), 0)}</td><td>${DL.bendRadii(d, m.steelGrade).internalMm}</td><td>${DL.hookExtension(d, 90, st.designCode)}</td></tr>`).join('')}</table>
        <div class="field-hint">mm, tension. ${escapeHtml(DL.disclosureFor(st.designCode))}</div>`;
    },
  };

  const FORMS = { geometry: formGeometry, materials: formMaterials, loads: formLoads, main: formMain, secondary: formSecondary, detailing: formDetailing, identity: formIdentity };

  function refreshReadouts() {
    const st = state.getSelectedStair();
    const el = root();
    if (!st || !el) return;
    const blocks = el.querySelectorAll('[data-readout]');
    if (!blocks.length) return;
    let s;
    try { s = global.App.StairCalc.summary(st); } catch (e) { console.error(e); return; }
    blocks.forEach((b) => { const fn = READOUTS[b.dataset.readout]; if (fn) b.innerHTML = fn(st, s); });
  }

  function panelHasFocusedField() {
    const el = root();
    const active = document.activeElement;
    return !!(el && active && el.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName));
  }

  function refreshWhenSafe() {
    if (panelHasFocusedField()) {
      pendingPanelRefresh = true;
      return;
    }
    pendingPanelRefresh = false;
    render();
  }

  function flushPendingPanelRefresh() {
    if (!pendingPanelRefresh) return;
    global.setTimeout(() => {
      if (!panelHasFocusedField() && pendingPanelRefresh) {
        pendingPanelRefresh = false;
        render();
      }
    }, 0);
  }

  function renderInstanceContext(st) {
    if (!st || !st.physicalElementId) return '';
    const model = state.buildingModel || {};
    const element = (model.physicalElements || []).find((item) => item.id === st.physicalElementId && item.type === 'stair');
    if (!element) return '';
    const levels = model.storeys || [];
    const base = levels.find((level) => level.id === element.baseStoreyId);
    const top = levels.find((level) => level.id === element.topStoreyId);
    const span = `${base ? base.shortName : '—'} → ${top ? top.shortName : '—'}`;
    const height = base && top ? Math.max(0, Number(top.elevation) - Number(base.elevation)) : Number(st.geometry.floorHeight) || 0;
    return `
      <div class="column-instance-context stair-instance-context is-selected">
        <div class="column-instance-context-head"><span>Selected model instance</span><strong>${escapeHtml(st.physicalName || st.name)}</strong></div>
        <div class="column-instance-context-grid">
          <div><span>Schedule type</span><strong>${escapeHtml(state.getStair(st.id)?.name || st.name)}</strong></div>
          <div><span>Storey span</span><strong>${escapeHtml(span)}</strong></div>
          <div><span>Floor height</span><strong>${fmt(height, 0)} mm</strong></div>
          <div><span>3D element</span><strong>${escapeHtml(element.id)}</strong></div>
          <div><span>Instance design</span><strong>${escapeHtml((element.stairInstance || {}).status || 'not-calculated')}</strong></div>
        </div>
        <div class="column-instance-context-actions">
          <button class="btn btn-primary" type="button" id="stair-instance-show-model">Show in 3D</button>
          <button class="btn btn-danger-outline" type="button" id="stair-instance-unlink">Unlink instance</button>
        </div>
        <div class="column-instance-context-hint">Geometry, loading and reinforcement edits apply to this physical staircase. Schedule quantity and story remain shared with its schedule type.</div>
      </div>`;
  }

  function render() {
    const el = root();
    if (!el) return;
    const st = state.getSelectedStair();
    const sharedPanel = global.App.SharedPropertiesPanel;
    if (sharedPanel) {
      sharedPanel.setGroup(titleEl(), Object.entries(WS_TITLES).map(([value, label]) => ({ value, label })), activeWs, st ? setWorkstation : null, { ariaLabel: 'Staircase property group', disabled: !st });
      sharedPanel.setActiveButtons('[data-stair-ws]', 'stairWs', activeWs);
    } else if (titleEl()) titleEl().textContent = WS_TITLES[activeWs];
    if (!st) { el.innerHTML = '<div class="panel-empty">Select or add a staircase to edit its properties.</div>'; return; }
    global.App.StairModel.normalizeStair(st);
    let s = null;
    try { s = global.App.StairCalc.summary(st); } catch (e) { console.error(e); }
    el.innerHTML = renderInstanceContext(st) + FORMS[activeWs](st, s);
    if (st.physicalElementId) {
      const floorHeight = el.querySelector('[data-bind="geometry.floorHeight"]');
      if (floorHeight) {
        floorHeight.disabled = true;
        floorHeight.title = 'Floor-to-floor height is controlled by the physical staircase base and top storeys in Building Modeler.';
        const hint = document.createElement('div');
        hint.className = 'field-hint stair-instance-height-hint';
        hint.textContent = `Linked physical instance · ${st.physicalName || st.name}. Change its base/top storeys in Building Modeler to modify this height.`;
        floorHeight.closest('.field')?.appendChild(hint);
      }
    }
    refreshReadouts();
    bind(st);
  }

  function setByPath(path, value) {
    const keys = path.split('.');
    const patch = {}; let cur = patch;
    keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = value; else { cur[k] = {}; cur = cur[k]; } });
    return patch;
  }

  function onType(st, path, value) {
    // Changing layout type re-seeds type-dependent defaults only when still at the old default
    if (path === 'type') {
      const prevDefault = global.App.StairModel.defaultGeometry(st.type);
      const nextDefault = global.App.StairModel.defaultGeometry(value);
      const patch = { type: value, geometry: {} };
      ['floorHeight', 'topLandingLength'].forEach((k) => { if (st.geometry[k] === prevDefault[k]) patch.geometry[k] = nextDefault[k]; });
      return patch;
    }
    if (path === 'usage') {
      const p = setByPath(path, value);
      if (value !== 'custom') p.loads = { liveLoad: STAIR_USAGE[value].liveLoad };
      return p;
    }
    return setByPath(path, value);
  }

  function bind(st) {
    const showModel = document.getElementById('stair-instance-show-model');
    if (showModel) showModel.addEventListener('click', () => {
      const elementId = st.physicalElementId;
      if (!elementId) return;
      state.selectBuildingElement(elementId);
      state.setModule('building');
      if (global.App.BuildingWorkspace) global.App.BuildingWorkspace.render();
      if (global.App.BuildingViewport) global.requestAnimationFrame(() => global.App.BuildingViewport.activate());
    });
    const unlink = document.getElementById('stair-instance-unlink');
    if (unlink) unlink.addEventListener('click', () => {
      if (!st.physicalElementId) return;
      if (confirm(`Unlink ${st.physicalName || st.name} from this staircase schedule? The physical staircase will remain in the model.`)) {
        state.unlinkBuildingStair(st.id, st.physicalElementId);
        global.App.Toast.show('Physical staircase unlinked; its model geometry was retained.');
      }
    });

    root().querySelectorAll('[data-bind]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const path = inp.dataset.bind;
        let v;
        if (inp.dataset.type === 'bool') v = inp.checked;
        else if (inp.dataset.type === 'number') {
          v = parseFloat(inp.value);
          if (!isFinite(v)) { render(); return; }
          if (inp.dataset.min !== undefined) v = Math.max(Number(inp.dataset.min), v);
          if (inp.dataset.max !== undefined) v = Math.min(Number(inp.dataset.max), v);
          inp.value = v;
        } else v = inp.value;
        const patch = onType(st, path, v);
        // thickness / geometry edits that must keep landing thickness sensible
        state.updateSelectedStair(st.id, patch);
        if (inp.dataset.rerender) render(); else refreshReadouts();
      });
    });
    const auto = document.getElementById('btn-stair-autosize');
    if (auto) auto.addEventListener('click', () => {
      const D = global.App.StairDesign.suggestWaist(st);
      if (!D) { global.App.Toast.show('No thickness up to 500 mm satisfies the checks — revise spans or bar sizes.', { danger: true }); return; }
      state.updateSelectedStair(st.id, { geometry: { waistThickness: D, landingThickness: D } });
      global.App.Toast.show(`Thickness set to ${D} mm`);
      render();
    });
    const notes = document.getElementById('stair-notes');
    if (notes) notes.addEventListener('change', () => state.updateSelectedStair(st.id, { notes: notes.value }));
    const del = document.getElementById('btn-stair-delete');
    if (del) del.addEventListener('click', () => { if (confirm(`Delete staircase "${st.name}"?`)) state.deleteStair(st.id); });
  }

  function setWorkstation(ws) {
    if (!WS_TITLES[ws]) return;
    activeWs = ws;
    const shared = global.App.SharedPropertiesPanel;
    if (shared) shared.setActiveButtons('[data-stair-ws]', 'stairWs', ws);
    else document.querySelectorAll('[data-stair-ws]').forEach((b) => b.classList.toggle('active', b.dataset.stairWs === ws));
    render();
  }

  function init() {
    document.querySelectorAll('[data-stair-ws]').forEach((b) => b.addEventListener('click', () => setWorkstation(b.dataset.stairWs)));
    ['stair:selected', 'stair:added', 'stair:instance-selected', 'stair:instance-updated',
      'stair:updated', 'stair:unlinked', 'state:loaded', 'module:changed', 'building:changed'].forEach((ev) => {
      bus.on(ev, refreshWhenSafe);
    });
    bus.on('state:changed', () => {
      if (global.App.StairUI.isStairMode()) refreshWhenSafe();
    });
    const el = root();
    if (el) el.addEventListener('focusout', flushPendingPanelRefresh);
    render();
  }

  global.App = global.App || {};
  global.App.StairProperties = { init, render, setWorkstation };
})(window);
