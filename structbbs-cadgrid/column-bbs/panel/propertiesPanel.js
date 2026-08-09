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
  const { ColumnTypes, CONCRETE_GRADES, STEEL_GRADES, DESIGN_CODES, BAR_DIAMETERS } = global.App;

  const root = () => document.getElementById('properties-body');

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

  function render() {
    const col = state.getSelected();
    const el = root();
    if (!col) {
      el.innerHTML = `<div class="panel-empty">No column selected.<br>Choose one from the list, or create a new one.</div>`;
      return;
    }

    const typeOptions = Object.keys(ColumnTypes).map((key) => ({ value: key, text: ColumnTypes[key].label }));
    const geoSchema = ColumnTypes[col.type];
    global.App.ColumnModel.normalizeTies(col); // old saved projects may still have the single-object tie shape

    el.innerHTML = `
      <div class="panel-section">
        <div class="section-collapse"><h4>Identity</h4></div>
        ${fieldNumber('Quantity in Building', col.quantity, 'nos', null, { min: 1, step: 1, bindKey: 'quantity' })}
        ${fieldSelect('Story / Location', col.story, [{ value: '', text: '—' }, 'Foundation', 'GF', '1F', '2F', '3F', '4F', 'Roof', 'Lift/Stair'].map(v => typeof v === 'string' ? v : v), 'story')}
        ${fieldSelect('Design Code', col.designCode, DESIGN_CODES, 'designCode')}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Geometry</h4></div>
        ${fieldSelect('Column Type', col.type, typeOptions, 'type')}
        ${geoSchema.fields.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
        ${global.App.COMMON_FIELDS.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
        ${geoSchema.note ? `<div class="notice">${infoIcon()}<span>${geoSchema.note}</span></div>` : ''}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Materials</h4></div>
        ${fieldSelect('Concrete Grade', col.concreteGrade, CONCRETE_GRADES, 'concreteGrade')}
        ${fieldSelect('Steel Grade', col.steelGrade, STEEL_GRADES, 'steelGrade')}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Longitudinal Bars</h4></div>
        <div id="bar-groups">${col.bars.map((b, i) => barGroupRow(b, i)).join('')}</div>
        <button class="btn btn-block" id="btn-add-bar" style="margin-top:6px;">+ Add Bar Group</button>
        <div class="field-hint" style="margin-top:6px;">Drag bars directly on the drawing to override these positions — see the Placement Tools dock on the canvas.</div>
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Ties / Stirrups</h4></div>
        <div class="field-hint" style="margin-bottom:8px;">Cross-ties are added by picking two bars on the drawing (canvas → Placement Tools → "+ Cross-Tie") — they always attach to Configuration 1 below.</div>
        <div id="tie-configs">${col.ties.map((cfg, i) => tieConfigRow(cfg, i, col)).join('')}</div>
        <button class="btn btn-block" id="btn-add-tie-config" style="margin-top:6px;">+ Add Tie Configuration</button>
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Notes</h4></div>
        <textarea id="col-notes" rows="3" placeholder="Engineer's remarks for the PDF report...">${col.notes || ''}</textarea>
      </div>

      <div class="panel-section">
        <button class="btn btn-danger-outline btn-block" id="btn-delete-column">Delete This Column</button>
      </div>
    `;

    bindInputs(col);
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

  function tieConfigRow(config, index, col) {
    const mainLeg = (config.legs || []).find((l) => l.role === 'main');
    const crossLegs = (config.legs || []).filter((l) => l.role === 'cross');
    const diamOptions = BAR_DIAMETERS.filter((d) => d <= 12).map((d) => `<option value="${d}" ${d === config.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const hookOptions = [135, 90].map((a) => `<option value="${a}" ${a === config.hook ? 'selected' : ''}>${a}°</option>`).join('');
    const shapeOptions = mainLeg ? ['rectangular', 'circular'].map((s) => `<option value="${s}" ${s === mainLeg.shape ? 'selected' : ''}>${s}</option>`).join('') : '';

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
          ? `<div class="field"><label>Main Hoop Shape</label><select data-tie-leg-shape="${mainLeg.id}">${shapeOptions}</select></div>`
          : `<div class="notice">${infoIcon()}<span>No main perimeter hoop in this configuration — cross-tie legs only.</span></div>`}
        ${crossLegs.length ? `
          <div class="field-hint" style="margin-top:8px; margin-bottom:4px;">Cross-ties (${crossLegs.length}):</div>
          ${crossLegs.map((leg) => `
            <div style="display:flex; align-items:center; justify-content:space-between; font-size:11px; color:var(--text-secondary); padding:3px 0;">
              <span>bar …${String(leg.anchorA.groupId || '').slice(-4)}#${leg.anchorA.indexInGroup} ↔ …${String(leg.anchorB.groupId || '').slice(-4)}#${leg.anchorB.indexInGroup}</span>
              <button class="ci-action-btn danger" data-remove-tie-leg="${leg.id}" data-tie-config="${config.id}" title="Remove this cross-tie">✕</button>
            </div>`).join('')}
        ` : ''}
      </div>`;
  }

  function bindInputs(col) {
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
    bus.on('state:selected', render);
    bus.on('state:loaded', render);
    bus.on('column:added', render);
    render();
  }

  global.App = global.App || {};
  global.App.PropertiesPanel = { init, render };
})(window);
