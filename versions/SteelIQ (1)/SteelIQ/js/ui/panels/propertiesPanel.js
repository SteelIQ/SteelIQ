/**
 * PropertiesPanel
 * -----------------------------------------------------------------------
 * Ultra-compact engineering panel fully integrated with CAD design tokens.
 * Features:
 * - Native application theme compliance via CSS design tokens (--bg-panel, --bg-panel-alt)
 * - JetBrains Mono typography for numerical/engineering readouts
 * - Compact layout with subtle alternating background shades
 * - Sticky metrics summary header displaying real-time Ast and Rho (%)
 * - Accordion state persistence across re-renders
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const { ColumnTypes, CONCRETE_GRADES, STEEL_GRADES, DESIGN_CODES, BAR_DIAMETERS } = global.App;

  // Persistent collapse state memory
  const collapsedSections = new Set();
  
  // Debounced input helper for live state/canvas dispatch
  let debounceTimer = null;
  function debounce(fn, delay = 80) {
    return function (...args) {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fn.apply(this, args), delay);
    };
  }

  const root = () => document.getElementById('properties-body');

  function injectStyles() {
    if (document.getElementById('properties-panel-styles')) return;
    const style = document.createElement('style');
    style.id = 'properties-panel-styles';
    style.textContent = `
      #properties-body {
        height: 100%;
        overflow-y: auto;
        background-color: var(--bg-panel);
        color: var(--text-primary);
        font-family: var(--font-ui);
        font-size: 12px;
      }

      /* Sticky Top Header & Metrics Bar */
      .panel-sticky-header {
        position: sticky;
        top: 0;
        z-index: 10;
        background: var(--bg-panel);
        border-bottom: 1px solid var(--border);
        padding: 8px 12px;
      }

      .panel-title-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 6px;
      }

      .panel-title {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-primary);
      }

      .panel-metrics-strip {
        display: flex;
        gap: 12px;
        background: var(--bg-app);
        padding: 4px 8px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
      }

      .metric-tag {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        font-family: var(--font-mono);
      }

      .metric-label { color: var(--text-muted); font-size: 9.5px; text-transform: uppercase; }
      .metric-val { font-weight: 600; color: var(--annotate); }

      /* Alternating Section Colors Matching Design Tokens */
      .panel-section {
        padding: 0;
        border-bottom: 1px solid var(--border);
        transition: background-color 0.15s ease;
      }
      .panel-section:nth-child(odd) { background-color: var(--bg-panel); }
      .panel-section:nth-child(even) { background-color: var(--bg-panel-alt); }

      .section-collapse-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
        cursor: pointer;
        user-select: none;
      }

      .section-collapse-header:hover { background: rgba(255, 255, 255, 0.02); }

      .section-title-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .section-title-wrap h4 {
        margin: 0;
        font-size: 11px;
        font-weight: 600;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }

      .chevron-icon {
        width: 12px;
        height: 12px;
        fill: none;
        stroke: var(--text-muted);
        stroke-width: 2;
        transition: transform 0.15s ease;
      }

      .panel-section.collapsed .chevron-icon { transform: rotate(-90deg); }
      .panel-section.collapsed .section-body { display: none; }

      .section-body {
        padding: 2px 12px 10px 12px;
      }

      /* Form Density Refinements */
      .field { margin-bottom: 6px; }
      .field label {
        margin-bottom: 2px;
        font-size: 10px;
        letter-spacing: 0.03em;
      }

      .field-row { display: flex; gap: 6px; }

      .field-suffix-wrap input {
        font-family: var(--font-mono);
      }

      /* Compact Sub-Rows for Rebar Groups */
      .bar-group-row {
        margin-bottom: 6px;
        padding-bottom: 6px;
        border-bottom: 1px dashed var(--border);
      }
      .bar-group-row:last-child {
        margin-bottom: 0;
        padding-bottom: 0;
        border-bottom: none;
      }

      .ci-action-btn.sm {
        width: 24px;
        height: 24px;
        margin-bottom: 0;
      }
    `;
    document.head.appendChild(style);
  }

  function calculateMetrics(col) {
    if (!col || !col.bars) return { totalAst: 0, rho: 0 };
    let totalAst = 0;
    col.bars.forEach((b) => {
      const area = (Math.PI * Math.pow(b.diameter, 2)) / 4;
      totalAst += area * b.count;
    });

    let grossArea = 0;
    const geom = col.geometry || {};
    if (col.type === 'rectangular') grossArea = (geom.width || 0) * (geom.depth || 0);
    else if (col.type === 'circular') grossArea = (Math.PI * Math.pow(geom.diameter || 0, 2)) / 4;

    const rho = grossArea > 0 ? (totalAst / grossArea) * 100 : 0;
    return { totalAst: Math.round(totalAst), rho: rho.toFixed(2) };
  }

  function fieldNumber(label, value, unit, onChange, extra = {}) {
    const id = 'f_' + Math.random().toString(36).slice(2, 8);
    return `
      <div class="field">
        <label for="${id}">${label}</label>
        <div class="field-suffix-wrap">
          <input id="${id}" type="number" value="${value}" ${extra.min !== undefined ? `min="${extra.min}"` : ''} step="${extra.step || 1}" data-bind="${extra.bindKey}" />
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

  function chevronSvg() {
    return `<svg class="chevron-icon" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
  }

  function render() {
    injectStyles();
    const col = state.getSelected();
    const el = root();
    if (!col) {
      el.innerHTML = `<div class="panel-empty">No column selected.<br>Choose one from the list, or create a new one.</div>`;
      return;
    }

    const typeOptions = Object.keys(ColumnTypes).map((key) => ({ value: key, text: ColumnTypes[key].label }));
    const geoSchema = ColumnTypes[col.type];
    const splices = col.splices || { type: 'lap', isCrankEnabled: false, isFootingDowel: false, dowelEmbedmentMm: 600 };
    const { totalAst, rho } = calculateMetrics(col);

    el.innerHTML = `
      <!-- Sticky CAD Header -->
      <div class="panel-sticky-header">
        <div class="panel-title-row">
          <span class="panel-title">${col.name || 'Column Properties'}</span>
          <span class="badge badge-neutral">${col.type}</span>
        </div>
        <div class="panel-metrics-strip">
          <div class="metric-tag">
            <span class="metric-label">Ast:</span>
            <span class="metric-val">${totalAst} mm²</span>
          </div>
          <div class="metric-tag">
            <span class="metric-label">ρ:</span>
            <span class="metric-val">${rho}%</span>
          </div>
        </div>
      </div>

      <!-- Identity Section -->
      <div class="panel-section ${collapsedSections.has('identity') ? 'collapsed' : ''}" data-section-id="identity">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Identity</h4>
            <span class="badge badge-neutral">${col.story || '—'}</span>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          ${fieldNumber('Quantity in Building', col.quantity, 'nos', null, { min: 1, step: 1, bindKey: 'quantity' })}
          ${fieldSelect('Story / Location', col.story, [{ value: '', text: '—' }, 'Foundation', 'GF', '1F', '2F', '3F', '4F', 'Roof', 'Lift/Stair'], 'story')}
          ${fieldSelect('Design Code', col.designCode, DESIGN_CODES, 'designCode')}
        </div>
      </div>

      <!-- Geometry Section -->
      <div class="panel-section ${collapsedSections.has('geometry') ? 'collapsed' : ''}" data-section-id="geometry">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Geometry</h4>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          ${fieldSelect('Column Type', col.type, typeOptions, 'type')}
          ${geoSchema.fields.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
          ${global.App.COMMON_FIELDS.map((f) => fieldNumber(f.label, col.geometry[f.key], f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key })).join('')}
          ${geoSchema.note ? `<div class="notice" style="margin-top:6px;"><span>${geoSchema.note}</span></div>` : ''}
        </div>
      </div>

      <!-- Materials Section -->
      <div class="panel-section ${collapsedSections.has('materials') ? 'collapsed' : ''}" data-section-id="materials">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Materials</h4>
            <span class="badge badge-neutral">${col.concreteGrade}/${col.steelGrade}</span>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          ${fieldSelect('Concrete Grade', col.concreteGrade, CONCRETE_GRADES, 'concreteGrade')}
          ${fieldSelect('Steel Grade', col.steelGrade, STEEL_GRADES, 'steelGrade')}
        </div>
      </div>

      <!-- Longitudinal Bars Section -->
      <div class="panel-section ${collapsedSections.has('bars') ? 'collapsed' : ''}" data-section-id="bars">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Longitudinal Bars</h4>
            <span class="badge badge-neutral">${col.bars.reduce((sum, b) => sum + b.count, 0)} Bars</span>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          <div id="bar-groups">${col.bars.map((b, i) => barGroupRow(b, i)).join('')}</div>
          <button class="btn btn-block" id="btn-add-bar" style="margin-top:6px;">+ Add Bar Group</button>
        </div>
      </div>

      <!-- Ties / Stirrups Section -->
      <div class="panel-section ${collapsedSections.has('ties') ? 'collapsed' : ''}" data-section-id="ties">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Ties / Stirrups</h4>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          ${fieldSelect('Diameter', col.ties.diameter, BAR_DIAMETERS.filter(d => d <= 12), 'ties.diameter')}
          ${fieldSelect('Shape', col.ties.shape, ['rectangular', 'circular', 'polygon-cross'], 'ties.shape')}
          <div class="field-row">
            ${fieldNumber('Spacing (End)', col.ties.spacingEnd, 'mm', null, { min: 25, step: 5, bindKey: 'ties.spacingEnd' })}
            ${fieldNumber('Spacing (Mid)', col.ties.spacingMiddle, 'mm', null, { min: 25, step: 5, bindKey: 'ties.spacingMiddle' })}
          </div>
        </div>
      </div>

      <!-- Splices Section -->
      <div class="panel-section ${collapsedSections.has('splices') ? 'collapsed' : ''}" data-section-id="splices">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Splices & Dowels</h4>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          ${fieldSelect('Splice Type', splices.type || 'lap', [
            { value: 'lap', text: 'Lap Splice' },
            { value: 'coupler', text: 'Mechanical Coupler' },
            { value: 'welded', text: 'Welded Splice' }
          ], 'splices.type')}
          <div class="field" style="margin-top: 6px;">
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer; text-transform:none;">
              <input type="checkbox" data-bind-bool="splices.isCrankEnabled" ${splices.isCrankEnabled ? 'checked' : ''} style="width:auto;" />
              Enable 1:6 Crank Offset
            </label>
          </div>
        </div>
      </div>

      <!-- Notes -->
      <div class="panel-section ${collapsedSections.has('notes') ? 'collapsed' : ''}" data-section-id="notes">
        <div class="section-collapse-header" data-action="toggle-section">
          <div class="section-title-wrap">
            <h4>Notes</h4>
          </div>
          ${chevronSvg()}
        </div>
        <div class="section-body">
          <textarea id="col-notes" rows="2" placeholder="Engineer's remarks...">${col.notes || ''}</textarea>
        </div>
      </div>

      <!-- Actions -->
      <div class="panel-section" style="padding: 10px 12px;">
        <button class="btn btn-danger-outline btn-block" id="btn-delete-column">Delete Column</button>
      </div>
    `;
  }

  function barGroupRow(bar, index) {
    const diamOptions = BAR_DIAMETERS.map((d) => `<option value="${d}" ${d === bar.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const placements = ['corner', 'middle', 'top', 'bottom', 'left-face', 'right-face', 'custom'];
    const placeOptions = placements.map((p) => `<option value="${p}" ${p === bar.placement ? 'selected' : ''}>${p}</option>`).join('');
    return `
      <div class="bar-group-row" data-bar-id="${bar.id}">
        <div class="field-row" style="align-items:flex-end;">
          <div class="field" style="flex:0 0 64px;"><label>Dia</label><select data-bar-field="diameter">${diamOptions}</select></div>
          <div class="field" style="flex:0 0 54px;"><label>Count</label><input type="number" min="1" step="1" value="${bar.count}" data-bar-field="count" /></div>
          <div class="field" style="flex:1;"><label>Placement</label><select data-bar-field="placement">${placeOptions}</select></div>
          <button class="ci-action-btn danger sm" data-remove-bar="${bar.id}" title="Remove group">✕</button>
        </div>
      </div>`;
  }

  function setupDelegatedEvents() {
    const container = root();

    container.addEventListener('click', (e) => {
      const col = state.getSelected();
      if (!col) return;

      // Accordion toggle
      const header = e.target.closest('[data-action="toggle-section"]');
      if (header) {
        const section = header.closest('.panel-section');
        const sectionId = section.dataset.sectionId;
        if (collapsedSections.has(sectionId)) {
          collapsedSections.delete(sectionId);
          section.classList.remove('collapsed');
        } else {
          collapsedSections.add(sectionId);
          section.classList.add('collapsed');
        }
        return;
      }

      // Add Bar Group
      if (e.target.closest('#btn-add-bar')) {
        col.bars.push({ id: global.App.ColumnModel.nextId(), diameter: 12, count: 2, placement: 'middle', manualPositions: null });
        state.updateColumn(col.id, { bars: col.bars });
        render();
        return;
      }

      // Remove Bar Group
      const removeBtn = e.target.closest('[data-remove-bar]');
      if (removeBtn) {
        const barId = removeBtn.dataset.removeBar;
        if (col.bars.length <= 1) { global.App.Toast.show('Minimum 1 bar group required.', { danger: true }); return; }
        const updated = col.bars.filter((b) => b.id !== barId);
        state.updateColumn(col.id, { bars: updated });
        render();
        return;
      }

      // Delete Column
      if (e.target.closest('#btn-delete-column')) {
        if (confirm(`Delete column "${col.name}"?`)) state.deleteColumn(col.id);
      }
    });

    const handleInputOrChange = debounce((e) => {
      const col = state.getSelected();
      if (!col) return;

      const target = e.target;

      if (target.id === 'col-notes') {
        state.updateColumn(col.id, { notes: target.value });
        return;
      }

      if (target.dataset.bind) {
        const path = target.dataset.bind;
        const value = target.type === 'number' ? Number(target.value) : target.value;
        if (path === 'type') {
          state.updateColumn(col.id, { type: value, geometry: global.App.ColumnModel.defaultGeometry(value) });
          render();
          return;
        }
        state.updateColumn(col.id, buildPatch(path, value));
        render();
      }

      if (target.dataset.bindBool) {
        const path = target.dataset.bindBool;
        state.updateColumn(col.id, buildPatch(path, target.checked));
        render();
      }

      if (target.dataset.barField) {
        const row = target.closest('[data-bar-id]');
        const barId = row.dataset.barId;
        const bar = col.bars.find((b) => b.id === barId);
        if (bar) {
          const field = target.dataset.barField;
          bar[field] = (field === 'count' || field === 'diameter') ? Number(target.value) : target.value;
          bar.manualPositions = null;
          state.updateColumn(col.id, { bars: col.bars });
          render();
        }
      }
    }, 80);

    container.addEventListener('input', handleInputOrChange);
    container.addEventListener('change', handleInputOrChange);
  }

  function buildPatch(path, value) {
    const keys = path.split('.');
    const rootObj = {};
    let cur = rootObj;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) cur[key] = value;
      else { cur[key] = {}; cur = cur[key]; }
    });
    return rootObj;
  }

  function init() {
    setupDelegatedEvents();
    bus.on('state:selected', render);
    bus.on('state:loaded', render);
    bus.on('column:added', render);
    render();
  }

  global.App = global.App || {};
  global.App.PropertiesPanel = { init, render };
})(window);