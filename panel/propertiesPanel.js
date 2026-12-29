/**
 * PropertiesPanel
 * -----------------------------------------------------------------------
 * Renders a data-entry form for the selected column. Geometry fields are
 * generated from App.ColumnTypes (see models/columnTypes.js) so adding a
 * new shape never requires touching this file. Bar-group and tie inputs
 * here are data entry only — the drag/drop visual placement editor and
 * the SVG redraw are Phase 4/5 work; this phase guarantees the data they
 * will consume already exists and is fully editable.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const Geometry = global.App.Geometry;
  const { ColumnTypes, CONCRETE_GRADES, STEEL_GRADES, DESIGN_CODES, BAR_DIAMETERS } = global.App;

  const root = () => document.getElementById('properties-body');
  const panelTitle = () => document.getElementById('column-property-group');

  /** Active Cross-Section sub-workstation. Controls which property group
   *  is shown in the right panel. Dummy sections (member, detailing) still
   *  switch the panel so the chrome feels complete. */
  let activeWs = 'geometry';
  let pendingPanelRefresh = false;

  const WS_TITLES = {
    geometry: 'Geometry',
    materials: 'Materials',
    longitudinal: 'Longitudinal Bars',
    ties: 'Ties / Stirrups',
    identity: 'Identity',
    member: 'Member Data',
    detailing: 'Detailing Rules',
  };


  function htmlEscape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function renderInstanceContext(definition) {
    const model = state.buildingModel;
    const linked = state.getColumnInstances(definition.id);
    const selected = linked.find((element) => element.id === state.selectedColumnInstanceId) || null;
    const registry = global.App.StructuralRegistry;
    const positions = linked.map((element) => registry ? registry.gridPositionName(model, element) : '—');
    if (!selected) {
      return `
        <div class="column-instance-context">
          <div class="column-instance-context-head"><span>Schedule type</span><strong>${htmlEscape(definition.name)}</strong></div>
          <div class="column-instance-context-meta">${linked.length} linked 3D instance${linked.length === 1 ? '' : 's'}${linked.length ? ` · Positions: ${htmlEscape(positions.join(', '))}` : ' · No model columns linked yet'}</div>
          <div class="column-instance-context-hint">Select an instance under ${htmlEscape(definition.name)} in the Column Schedule to inspect its grid position and model link.</div>
        </div>`;
    }
    const position = registry ? registry.gridPositionName(model, selected) : '—';
    const base = (model.storeys || []).find((level) => level.id === selected.baseStoreyId);
    const top = (model.storeys || []).find((level) => level.id === selected.topStoreyId);
    const displayName = registry ? registry.instanceName(model, definition.name, selected) : `${definition.name} - ${position}`;
    return `
      <div class="column-instance-context is-selected">
        <div class="column-instance-context-head"><span>Selected model instance</span><strong>${htmlEscape(displayName)}</strong></div>
        <div class="column-instance-context-grid">
          <div><span>Type</span><strong>${htmlEscape(definition.name)}</strong></div>
          <div><span>Grid position</span><strong>${htmlEscape(position)}</strong></div>
          <div><span>Storey span</span><strong>${htmlEscape((base ? base.shortName : '?') + ' → ' + (top ? top.shortName : '?'))}</strong></div>
          <div><span>3D element</span><strong>${htmlEscape(selected.id)}</strong></div>
          <div><span>Instance loads</span><strong>${htmlEscape((selected.instanceLoads || {}).status || 'not-calculated')}</strong></div>
        </div>
        <div class="column-instance-context-actions">
          <button class="btn btn-primary" type="button" id="column-instance-show-model">Show in 3D</button>
          <button class="btn btn-danger-outline" type="button" id="column-instance-unlink">Unlink instance</button>
        </div>
        <div class="column-instance-context-hint">Section and reinforcement properties are shared by this schedule type. Load data/results are stored separately on each physical instance.</div>
      </div>`;
  }

  // ---- cross-tie anchor helpers -----------------------------------------
  // A resolved bar (from Geometry.resolveBars) is identified by
  // {groupId, indexInGroup} — the same shape a cross-tie leg's anchorA/
  // anchorB already use (see column.js's tie schema notes). These turn
  // that identity into a stable <select> option value/back again, so the
  // "path of bars" a cross-tie connects is directly editable here instead
  // of only pickable on the canvas.

  function anchorKey(anchor) {
    return `${anchor.groupId}::${anchor.indexInGroup}`;
  }

  function parseAnchorKey(key) {
    const i = key.lastIndexOf('::');
    return { groupId: key.slice(0, i), indexInGroup: Number(key.slice(i + 2)) };
  }

  function sameAnchor(a, b) {
    return !!a && !!b && a.groupId === b.groupId && a.indexInGroup === b.indexInGroup;
  }

  /** Human-readable bar identity — mark number (per bar GROUP, matching
   *  the mark badges already drawn on the cross-section) + position
   *  within that group + diameter, e.g. "Mark 1 · bar 2/4 — T20". */
  function barLabel(b) {
    return `Mark ${b.markNumber} · bar ${b.indexInGroup + 1}/${b.countInGroup} — T${b.diameter}`;
  }

  /** First bar pair in a config that isn't already connected by an
   *  existing cross-tie leg — used to seed a sensible default when adding
   *  a new cross-tie from the panel (mirrors canvas.js's own duplicate-
   *  pair guard, so a panel-created tie can never silently duplicate one
   *  a canvas pick already made). Returns null once every pair in the
   *  column is already connected. */
  function pickDefaultCrossPair(resolvedBars, existingLegs) {
    for (let i = 0; i < resolvedBars.length; i++) {
      for (let j = i + 1; j < resolvedBars.length; j++) {
        const a = resolvedBars[i], b = resolvedBars[j];
        const dup = existingLegs.some((leg) => leg.role === 'cross'
          && ((sameAnchor(leg.anchorA, a) && sameAnchor(leg.anchorB, b)) || (sameAnchor(leg.anchorA, b) && sameAnchor(leg.anchorB, a))));
        if (!dup) {
          return {
            anchorA: { groupId: a.groupId, indexInGroup: a.indexInGroup },
            anchorB: { groupId: b.groupId, indexInGroup: b.indexInGroup },
          };
        }
      }
    }
    return null;
  }

  /** <option> list for one anchor dropdown: every resolved bar except the
   *  one currently occupying the OTHER end of the same leg (a cross-tie
   *  can't connect a bar to itself). If the currently-selected anchor no
   *  longer resolves to a real bar (stale — its group was deleted or
   *  shrunk, same case calc.js's tieWeight() already reports as a
   *  warning), it's kept as a visible disabled placeholder instead of
   *  silently jumping to a different bar out from under the user. */
  function anchorOptionsHtml(resolvedBars, selectedAnchor, excludeAnchor) {
    const stale = selectedAnchor && !resolvedBars.some((b) => sameAnchor(b, selectedAnchor));
    const staleOption = stale ? `<option value="${anchorKey(selectedAnchor)}" selected disabled>⚠ missing bar — re-pick</option>` : '';
    const opts = resolvedBars
      .filter((b) => !(excludeAnchor && sameAnchor(b, excludeAnchor)))
      .map((b) => {
        const sel = selectedAnchor && sameAnchor(b, selectedAnchor);
        return `<option value="${anchorKey(b)}" ${sel ? 'selected' : ''}>${barLabel(b)}</option>`;
      }).join('');
    return staleOption + opts;
  }

  function fieldNumber(label, value, unit, onChange, extra = {}) {
    const id = 'f_' + Math.random().toString(36).slice(2, 8);
    const minAttr = extra.min !== undefined ? `min="${extra.min}" data-min="${extra.min}"` : '';
    return `
      <div class="field">
        <label for="${id}">${label}</label>
        <div class="field-suffix-wrap">
          <input id="${id}" type="number" value="${value}" ${minAttr} step="${extra.step || 1}" data-bind="${extra.bindKey}" />
          ${unit ? `<span class="field-suffix">${unit}</span>` : ''}
        </div>
      </div>`;
  }

  function fieldSelect(label, value, options, bindKey) {
    const id = 'f_' + Math.random().toString(36).slice(2, 8);
    const opts = options.map((o) => {
      const val = typeof o === 'object' ? o.value : o;
      const text = typeof o === 'object' ? o.text : o;
      return `<option value="${val}" ${String(val) === String(value) ? 'selected' : ''}>${text}</option>`;
    }).join('');
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}" data-bind="${bindKey}">${opts}</select></div>`;
  }

  function setPanelTitle(ws) {
    const shared = global.App.SharedPropertiesPanel;
    if (shared) shared.setGroup(panelTitle(), Object.entries(WS_TITLES).map(([value, label]) => ({ value, label })), ws, setWorkstation, { ariaLabel: 'Column property group' });
    else { const title = panelTitle(); if (title) title.textContent = WS_TITLES[ws] || 'Properties'; }
  }

  function dummySection(title, lines) {
    return `
      <div class="panel-section">
        <div class="section-collapse"><h4>${title}</h4></div>
        <div class="notice">${infoIcon()}<span>Placeholder — fields below are not wired yet.</span></div>
        ${lines.map((line) => `<div class="field-hint" style="margin-top:8px;">• ${line}</div>`).join('')}
      </div>`;
  }

  function renderSection(col, resolvedBars, ws) {
    const sharedColumnProfiles = global.App.StructuralTypes ? global.App.StructuralTypes.list('column') : Object.keys(ColumnTypes).map((key) => ({ key, label: ColumnTypes[key].label }));
    const typeOptions = sharedColumnProfiles.map((profile) => ({ value: profile.key, text: profile.label }));
    const geoSchema = ColumnTypes[col.type];

    if (ws === 'geometry') {
      return `
        <div class="panel-section">
          <div class="section-collapse"><h4>Geometry</h4></div>
          ${fieldSelect('Column Type', col.type, typeOptions, 'type')}
          ${geoSchema.fields.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
          ${global.App.COMMON_FIELDS.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
          <div class="field-hint" style="margin-top:8px;">Shared section definition: <strong>column.${htmlEscape(col.type)}</strong>. The same cross-section type is used by the Building Modeler for linked physical columns.</div>
          ${geoSchema.note ? `<div class="notice">${infoIcon()}<span>${geoSchema.note}</span></div>` : ''}
        </div>`;
    }

    if (ws === 'materials') {
      return `
        <div class="panel-section">
          <div class="section-collapse"><h4>Materials</h4></div>
          ${fieldSelect('Concrete Grade', col.concreteGrade, CONCRETE_GRADES, 'concreteGrade')}
          ${fieldSelect('Steel Grade', col.steelGrade, STEEL_GRADES, 'steelGrade')}
        </div>`;
    }

    if (ws === 'longitudinal') {
      return `
        <div class="panel-section">
          <div class="section-collapse"><h4>Longitudinal Bars</h4></div>
          <div id="bar-groups">${col.bars.map((b, i) => barGroupRow(b, i)).join('')}</div>
          <button class="btn btn-block" id="btn-add-bar" style="margin-top:6px;">+ Add Bar Group</button>
          <div class="field-hint" style="margin-top:6px;">Drag bars directly on the drawing to override these positions — see the Placement Tools dock on the canvas.</div>
        </div>`;
    }

    if (ws === 'ties') {
      return `
        <div class="panel-section">
          <div class="section-collapse"><h4>Ties / Stirrups</h4></div>
          <div class="field-hint" style="margin-bottom:8px;">Cross-ties restrain specific longitudinal bars — pick two bars on the drawing (canvas → Placement Tools → "+ Cross-Tie", always adds to Configuration 1), or add/edit them directly per configuration below.</div>
          <div id="tie-configs">${col.ties.map((cfg, i) => tieConfigRow(cfg, i, col, resolvedBars)).join('')}</div>
          <button class="btn btn-block" id="btn-add-tie-config" style="margin-top:6px;">+ Add Tie Configuration</button>
        </div>`;
    }

    if (ws === 'identity') {
      return `
        <div class="panel-section">
          <div class="section-collapse"><h4>Identity</h4></div>
          ${fieldNumber('Quantity in Building', col.quantity, 'nos', null, { min: 1, step: 1, bindKey: 'quantity' })}
          ${fieldSelect('Story / Location', col.story, [{ value: '', text: '—' }, 'Foundation', 'GF', '1F', '2F', '3F', '4F', 'Roof', 'Lift/Stair'].map(v => typeof v === 'string' ? v : v), 'story')}
          ${fieldSelect('Design Code', col.designCode, DESIGN_CODES, 'designCode')}
        </div>
        <div class="panel-section">
          <div class="section-collapse"><h4>Notes</h4></div>
          <textarea id="col-notes" rows="3" placeholder="Engineer's remarks for the PDF report...">${col.notes || ''}</textarea>
        </div>
        <div class="panel-section">
          <button class="btn btn-danger-outline btn-block" id="btn-delete-column">Delete This Column</button>
        </div>`;
    }

    if (ws === 'member') {
      return dummySection('Member Data', [
        'Unsupported length (Lx / Ly)',
        'Effective length factors (k)',
        'End fixity / braced vs unbraced',
        'Storey shear contribution',
        'These will feed Load Analysis once wired.',
      ]);
    }

    if (ws === 'detailing') {
      return dummySection('Detailing Rules', [
        'Max / min bar spacing overrides',
        'Preferred lap zone policy',
        'Hook angle defaults by code',
        'Bundle bar rules',
        'Congestion checks (auto later).',
      ]);
    }

    return `<div class="panel-empty">Unknown section.</div>`;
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

  function render() {
    const col = state.getSelected();
    const el = root();
    setPanelTitle(activeWs);
    const shared = global.App.SharedPropertiesPanel;
    if (shared) shared.setActiveButtons('.cs-ws-btn[data-ws]', 'ws', activeWs);

    if (!col) {
      if (shared) shared.setGroup(panelTitle(), Object.entries(WS_TITLES).map(([value, label]) => ({ value, label })), activeWs, null, { ariaLabel: 'Column property group', disabled: true });
      el.innerHTML = `<div class="panel-empty">No column selected.<br>Choose one from the list, or create a new one.</div>`;
      return;
    }

    global.App.ColumnModel.normalizeTies(col); // old saved projects may still have the single-object tie shape
    // Resolved once per render — the same effective bar list (auto layout
    // merged with any Phase 5 manual drag) the drawing and calc engine
    // use, so the tie/bar-path editor below always shows real, current
    // bar identities, never stale ones.
    const resolvedBars = Geometry.resolveBars(col).bars;

    el.innerHTML = renderInstanceContext(col) + renderSection(col, resolvedBars, activeWs);
    bindInputs(col, resolvedBars);

    const showInstance = document.getElementById('column-instance-show-model');
    if (showInstance) showInstance.addEventListener('click', () => {
      const elementId = state.selectedColumnInstanceId;
      if (!elementId) return;
      state.selectBuildingElement(elementId);
      state.setModule('building');
      if (global.App.BuildingWorkspace) global.App.BuildingWorkspace.render();
      if (global.App.BuildingViewport) global.requestAnimationFrame(() => global.App.BuildingViewport.activate());
    });
    const unlinkInstance = document.getElementById('column-instance-unlink');
    if (unlinkInstance) unlinkInstance.addEventListener('click', () => {
      const elementId = state.selectedColumnInstanceId;
      if (!elementId) return;
      const instance = (state.buildingModel.physicalElements || []).find((item) => item.id === elementId);
      const position = global.App.StructuralRegistry ? global.App.StructuralRegistry.gridPositionName(state.buildingModel, instance) : '';
      if (confirm(`Unlink ${col.name} - ${position} from this schedule type? The physical 3D column will remain in the model.`)) {
        state.unlinkBuildingColumn(col.id, elementId);
        global.App.Toast.show('3D column unlinked; physical geometry was retained.');
      }
    });
  }

  function setWorkstation(ws) {
    if (!WS_TITLES[ws]) return;
    activeWs = ws;
    const shared = global.App.SharedPropertiesPanel;
    if (shared) shared.setActiveButtons('.cs-ws-btn[data-ws]', 'ws', ws);
    else document.querySelectorAll('.cs-ws-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.ws === ws));
    render();
  }

  function infoIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v.01M12 11v5"/></svg>';
  }

  function barGroupRow(bar, index) {
    const diamOptions = BAR_DIAMETERS.map((d) => `<option value="${d}" ${d === bar.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const placements = ['corner', 'middle', 'top', 'bottom', 'left-face', 'right-face', 'custom'];
    const placeOptions = placements.map((p) => `<option value="${p}" ${p === bar.placement ? 'selected' : ''}>${p}</option>`).join('');
    const overridden = bar.manualPositions && bar.manualPositions.length === bar.count;
    return `
      <div data-bar-id="${bar.id}" style="margin-bottom:6px;">
        <div class="field-row" style="align-items:flex-end;">
          <div class="field" style="flex:0 0 64px;"><label>Dia</label><select data-bar-field="diameter">${diamOptions}</select></div>
          <div class="field" style="flex:0 0 56px;"><label>Count</label><input type="number" min="1" step="1" value="${bar.count}" data-bar-field="count" /></div>
          <div class="field" style="flex:1;"><label>Placement</label><select data-bar-field="placement">${placeOptions}</select></div>
          <button class="ci-action-btn danger" data-remove-bar="${bar.id}" style="margin-bottom:10px;">✕</button>
        </div>
        ${overridden ? `<div class="field-hint" style="display:flex;align-items:center;justify-content:space-between;">
          <span><span class="badge badge-neutral">hand-placed</span> positions overridden on the drawing</span>
          <button class="ci-action-btn" data-reset-group="${bar.id}" title="Reset this group to auto layout">↺</button>
        </div>` : ''}
      </div>`;
  }

  function tieConfigRow(config, index, col, resolvedBars) {
    const mainLeg = (config.legs || []).find((l) => l.role === 'main');
    const crossLegs = (config.legs || []).filter((l) => l.role === 'cross');
    const diamOptions = BAR_DIAMETERS.filter((d) => d <= 12).map((d) => `<option value="${d}" ${d === config.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const hookOptions = [135, 90].map((a) => `<option value="${a}" ${a === config.hook ? 'selected' : ''}>${a}°</option>`).join('');
    const shapeOptions = mainLeg ? ['rectangular', 'circular'].map((s) => `<option value="${s}" ${s === mainLeg.shape ? 'selected' : ''}>${s}</option>`).join('') : '';

    // Main hoop's "path" is every longitudinal bar in the column — every
    // bar group is placed on some inset ring of the same outline (there's
    // no interior/core bar placement mode in this app), so the main
    // perimeter tie geometrically restrains all of them, always. That's
    // shown here for visibility (this IS the tie's real path), but isn't
    // a per-bar picklist the way cross-ties are — there's nothing to
    // choose, the main hoop encloses the whole section by definition.
    const mainPathHtml = mainLeg ? `
      <div class="field-hint" style="margin-top:2px;">
        Path: encloses all ${resolvedBars.length} longitudinal bar(s) — marks ${Array.from(new Set(resolvedBars.map((b) => b.markNumber))).sort((a, b) => a - b).join(', ') || '—'}.
      </div>` : '';

    const crossLegRows = crossLegs.map((leg) => {
      const stale = (!leg.anchorA || !resolvedBars.some((b) => sameAnchor(b, leg.anchorA)))
        || (!leg.anchorB || !resolvedBars.some((b) => sameAnchor(b, leg.anchorB)));
      return `
        <div data-cross-leg-id="${leg.id}" style="border:1px dashed var(--border); border-radius:var(--radius-sm, 4px); padding:6px 8px; margin-bottom:6px;">
          <div class="field-row" style="align-items:flex-end;">
            <div class="field" style="flex:1;">
              <label>Bar A</label>
              <select data-cross-anchor="A" data-tie-leg="${leg.id}" data-tie-config="${config.id}">${anchorOptionsHtml(resolvedBars, leg.anchorA, leg.anchorB)}</select>
            </div>
            <div class="field" style="flex:1;">
              <label>Bar B</label>
              <select data-cross-anchor="B" data-tie-leg="${leg.id}" data-tie-config="${config.id}">${anchorOptionsHtml(resolvedBars, leg.anchorB, leg.anchorA)}</select>
            </div>
            <button class="ci-action-btn danger" data-remove-tie-leg="${leg.id}" data-tie-config="${config.id}" title="Remove this cross-tie" style="margin-bottom:10px;">✕</button>
          </div>
          ${stale ? `<div class="notice" style="margin-top:4px; border-color:var(--warning);">${infoIcon()}<span>This cross-tie's bar no longer exists (group deleted or shrunk) — pick a replacement above or remove it.</span></div>` : ''}
        </div>`;
    }).join('');

    const canAddCross = resolvedBars.length >= 2;

    return `
      <div data-tie-config-id="${config.id}" style="border:1px solid var(--border); border-radius:var(--radius-md); padding:10px; margin-bottom:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
          <span class="field-hint" style="font-weight:600; color:var(--text-secondary); margin:0;">Configuration ${index + 1}</span>
          ${col.ties.length > 1 ? `<button class="ci-action-btn danger" data-remove-tie-config="${config.id}" title="Remove this configuration">✕</button>` : ''}
        </div>
        <div class="field-row">
          <div class="field"><label>Diameter</label><select data-tie-config-field="diameter">${diamOptions}</select></div>
          <div class="field"><label>Hook Angle</label><select data-tie-config-field="hook">${hookOptions}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Spacing (End Zone)</label><input type="number" min="25" step="5" value="${config.spacingEnd}" data-tie-config-field="spacingEnd" /></div>
          <div class="field"><label>Spacing (Middle)</label><input type="number" min="25" step="5" value="${config.spacingMiddle}" data-tie-config-field="spacingMiddle" /></div>
        </div>
        <div class="field"><label>End Zone Length</label><input type="number" min="100" step="10" value="${config.endZoneLength}" data-tie-config-field="endZoneLength" /></div>
        ${mainLeg
          ? `<div class="field"><label>Main Hoop Shape</label><select data-tie-leg-shape="${mainLeg.id}">${shapeOptions}</select></div>${mainPathHtml}`
          : `<div class="notice">${infoIcon()}<span>No main perimeter hoop in this configuration — cross-tie legs only.</span></div>`}
        <div class="field-hint" style="margin-top:8px; margin-bottom:4px;">Cross-ties (${crossLegs.length}) — the bars each one restrains:</div>
        ${crossLegRows}
        <button class="btn btn-block" data-add-cross-tie="${config.id}" ${canAddCross ? '' : 'disabled'} style="margin-top:2px;">+ Add Cross-Tie to this Configuration</button>
        ${!canAddCross ? `<div class="field-hint">Needs at least 2 longitudinal bars in the column first.</div>` : ''}
      </div>`;
  }

  function bindInputs(col, resolvedBars) {
    root().querySelectorAll('[data-bind]').forEach((input) => {
      input.addEventListener('change', () => {
        const path = input.dataset.bind;
        let value = input.type === 'number' ? Number(input.value) : input.value;
        if (input.type === 'number') {
          // The HTML `min` attribute only nudges the browser's spinner —
          // it doesn't stop someone from typing 0 or a negative number
          // directly, which then flows straight into geometry/calc math
          // (negative side lengths, zero-area sections, etc). Clamp here
          // so an invalid value never reaches state at all.
          if (Number.isNaN(value)) value = Number(input.dataset.min) || 0;
          if (input.dataset.min !== undefined) value = Math.max(Number(input.dataset.min), value);
          if (value !== Number(input.value)) input.value = value;
        }
        if (path === 'type') {
          // Shape change: rebuild geometry from the new type's own defaults
          // rather than patching mismatched keys onto the old shape's geometry.
          state.updateColumn(col.id, { type: value, geometry: global.App.ColumnModel.defaultGeometry(value) });
          render();
          return;
        }
        state.updateColumn(col.id, buildPatch(path, value));
      });
    });

    root().querySelectorAll('[data-bar-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const row = input.closest('[data-bar-id]');
        const barId = row.dataset.barId;
        const bar = col.bars.find((b) => b.id === barId);
        if (!bar) return;
        const field = input.dataset.barField;
        if (field === 'count') {
          // Same reasoning as the geometry fields above: don't let a
          // stray 0 or negative bar count reach the placement engine.
          let count = Math.round(Number(input.value));
          if (Number.isNaN(count) || count < 1) count = 1;
          input.value = count;
          bar.count = count;
        } else {
          bar[field] = field === 'diameter' ? Number(input.value) : input.value;
        }
        // Count/diameter/placement changes invalidate any hand-placed
        // positions from Phase 5's drag editor — fall back to auto layout
        // rather than risk stale coordinates (wrong count, wrong depth).
        bar.manualPositions = null;
        state.updateColumn(col.id, { bars: col.bars });
      });
    });

    root().querySelectorAll('[data-remove-bar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const barId = btn.dataset.removeBar;
        if (col.bars.length <= 1) { global.App.Toast.show('A column needs at least one bar group.', { danger: true }); return; }
        const updated = col.bars.filter((b) => b.id !== barId);
        state.updateColumn(col.id, { bars: updated });
        render();
      });
    });

    root().querySelectorAll('[data-reset-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bar = col.bars.find((b) => b.id === btn.dataset.resetGroup);
        if (!bar) return;
        bar.manualPositions = null;
        state.updateColumn(col.id, { bars: col.bars });
        render();
        global.App.Toast.show('Group reset to auto layout');
      });
    });

    const addBarBtn = document.getElementById('btn-add-bar');
    if (addBarBtn) addBarBtn.addEventListener('click', () => {
      col.bars.push({ id: global.App.ColumnModel.nextId(), diameter: 12, count: 2, placement: 'middle', manualPositions: null });
      state.updateColumn(col.id, { bars: col.bars });
      render();
    });

    // ------------------------------------------------------------ ties

    global.App.ColumnModel.normalizeTies(col);

    root().querySelectorAll('[data-tie-config-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const row = input.closest('[data-tie-config-id]');
        const config = col.ties.find((c) => c.id === row.dataset.tieConfigId);
        if (!config) return;
        const field = input.dataset.tieConfigField;
        if (field === 'diameter' || field === 'hook') {
          config[field] = Number(input.value);
        } else {
          let v = Number(input.value);
          if (Number.isNaN(v) || v < 25) v = 25;
          input.value = v;
          config[field] = v;
        }
        state.updateColumn(col.id, { ties: col.ties });
      });
    });

    root().querySelectorAll('[data-tie-leg-shape]').forEach((select) => {
      select.addEventListener('change', () => {
        const legId = select.dataset.tieLegShape;
        col.ties.forEach((c) => (c.legs || []).forEach((l) => { if (l.id === legId) l.shape = select.value; }));
        state.updateColumn(col.id, { ties: col.ties });
      });
    });

    root().querySelectorAll('[data-remove-tie-leg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const config = col.ties.find((c) => c.id === btn.dataset.tieConfig);
        if (!config) return;
        config.legs = config.legs.filter((l) => l.id !== btn.dataset.removeTieLeg);
        state.updateColumn(col.id, { ties: col.ties });
        render();
        global.App.Toast.show('Cross-tie removed');
      });
    });

    // Editable cross-tie bar paths: changing either dropdown re-anchors
    // that end of the leg to a different resolved bar. Same duplicate-
    // pair guard as canvas.js's pick-mode ("A config already connects
    // these two bars") — scoped to the leg's own configuration, since
    // that's the unit a tie-diameter/spacing group actually shares.
    root().querySelectorAll('[data-cross-anchor]').forEach((select) => {
      select.addEventListener('change', () => {
        const config = col.ties.find((c) => c.id === select.dataset.tieConfig);
        const leg = config && (config.legs || []).find((l) => l.id === select.dataset.tieLeg);
        if (!config || !leg) return;
        const newAnchor = parseAnchorKey(select.value);
        const otherAnchor = select.dataset.crossAnchor === 'A' ? leg.anchorB : leg.anchorA;
        if (sameAnchor(newAnchor, otherAnchor)) {
          global.App.Toast.show('A cross-tie needs two DIFFERENT bars.', { danger: true });
          render();
          return;
        }
        const proposedA = select.dataset.crossAnchor === 'A' ? newAnchor : leg.anchorA;
        const proposedB = select.dataset.crossAnchor === 'B' ? newAnchor : leg.anchorB;
        const duplicate = config.legs.some((other) => other.id !== leg.id && other.role === 'cross'
          && ((sameAnchor(other.anchorA, proposedA) && sameAnchor(other.anchorB, proposedB))
            || (sameAnchor(other.anchorA, proposedB) && sameAnchor(other.anchorB, proposedA))));
        if (duplicate) {
          global.App.Toast.show('This configuration already has a cross-tie connecting these two bars.', { danger: true });
          render();
          return;
        }
        if (select.dataset.crossAnchor === 'A') leg.anchorA = newAnchor; else leg.anchorB = newAnchor;
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    root().querySelectorAll('[data-add-cross-tie]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const config = col.ties.find((c) => c.id === btn.dataset.addCrossTie);
        if (!config) return;
        const pair = pickDefaultCrossPair(resolvedBars, config.legs || []);
        if (!pair) {
          global.App.Toast.show('Every bar pair in this configuration already has a cross-tie.', { danger: true });
          return;
        }
        config.legs = config.legs || [];
        config.legs.push({ id: global.App.ColumnModel.nextId(), role: 'cross', anchorA: pair.anchorA, anchorB: pair.anchorB });
        state.updateColumn(col.id, { ties: col.ties });
        render();
        global.App.Toast.show('Cross-tie added — adjust its bars above if needed.');
      });
    });

    root().querySelectorAll('[data-remove-tie-config]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (col.ties.length <= 1) { global.App.Toast.show('A column needs at least one tie configuration.', { danger: true }); return; }
        const hasMainElsewhere = col.ties.some((c) => c.id !== btn.dataset.removeTieConfig && (c.legs || []).some((l) => l.role === 'main'));
        const removing = col.ties.find((c) => c.id === btn.dataset.removeTieConfig);
        const removingMain = removing && (removing.legs || []).some((l) => l.role === 'main');
        if (removingMain && !hasMainElsewhere) {
          global.App.Toast.show('This configuration holds the only main perimeter hoop — add a main hoop elsewhere first.', { danger: true });
          return;
        }
        col.ties = col.ties.filter((c) => c.id !== btn.dataset.removeTieConfig);
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    const addTieConfigBtn = document.getElementById('btn-add-tie-config');
    if (addTieConfigBtn) addTieConfigBtn.addEventListener('click', () => {
      // A new configuration starts with NO main leg (a column should only
      // have one closed perimeter hoop) — it's for a separate cross-tie
      // diameter/spacing group; add cross-ties to it by first moving them
      // there, or use it for a rare genuinely-separate hoop if needed.
      col.ties.push({
        id: global.App.ColumnModel.nextId(), diameter: 8, spacingMiddle: 150, spacingEnd: 100, endZoneLength: 750, hook: 135, legs: [],
      });
      state.updateColumn(col.id, { ties: col.ties });
      render();
    });

    const notes = document.getElementById('col-notes');
    if (notes) notes.addEventListener('change', () => state.updateColumn(col.id, { notes: notes.value }));

    const delBtn = document.getElementById('btn-delete-column');
    if (delBtn) delBtn.addEventListener('click', () => {
      if (confirm(`Delete column "${col.name}"?`)) state.deleteColumn(col.id);
    });
  }

  /** Builds a nested patch object from a dotted path, e.g. "geometry.side" -> { geometry: { side: v } } */
  function buildPatch(path, value) {
    const keys = path.split('.');
    const root = {};
    let cur = root;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) cur[key] = value;
      else { cur[key] = {}; cur = cur[key]; }
    });
    return root;
  }

  function init() {
    // A property edit can originate in the inspector, undo/redo, a linked
    // Building Modeler element, or a schedule operation. Keep the inspector
    // current, but never replace a control while the user is typing in it.
    ['state:selected', 'state:loaded', 'column:added', 'column:instance-selected',
      'column:updated', 'building:changed', 'state:changed'].forEach((eventName) => {
      bus.on(eventName, refreshWhenSafe);
    });
    const el = root();
    if (el) el.addEventListener('focusout', flushPendingPanelRefresh);

    document.querySelectorAll('.cs-ws-btn[data-ws]').forEach((btn) => {
      btn.addEventListener('click', () => setWorkstation(btn.dataset.ws));
    });

    // Keep bar in sync if main.js toggles Cross-Section visibility later
    setPanelTitle(activeWs);
    render();
  }

  global.App = global.App || {};
  global.App.PropertiesPanel = { init, render, setWorkstation };
})(window);