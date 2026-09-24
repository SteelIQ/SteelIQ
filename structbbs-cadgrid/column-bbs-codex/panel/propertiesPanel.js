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
  const DevLap = global.App.DevLap;
  const { ColumnTypes, CONCRETE_GRADES, STEEL_GRADES, DESIGN_CODES, BAR_DIAMETERS } = global.App;

  const root = () => document.getElementById('properties-body');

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

  /** First bar pair in the column that isn't already connected by an
   *  existing cross-tie — used to seed a sensible default when adding a
   *  new cross-tie from the panel (mirrors canvas.js's own duplicate-pair
   *  guard, so a panel-created tie can never silently duplicate one a
   *  canvas pick already made). Returns null once every pair in the
   *  column is already connected. `ties` is the column's whole flat
   *  ties array — main ties are simply skipped by the role check below. */
  function pickDefaultCrossPair(resolvedBars, ties) {
    for (let i = 0; i < resolvedBars.length; i++) {
      for (let j = i + 1; j < resolvedBars.length; j++) {
        const a = resolvedBars[i], b = resolvedBars[j];
        const dup = ties.some((t) => t.role === 'cross'
          && ((sameAnchor(t.anchorA, a) && sameAnchor(t.anchorB, b)) || (sameAnchor(t.anchorA, b) && sameAnchor(t.anchorB, a))));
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
    // Resolved once per render — the same effective bar list (auto layout
    // merged with any Phase 5 manual drag) the drawing and calc engine
    // use, so the tie/bar-path editor below always shows real, current
    // bar identities, never stale ones.
    const resolvedBars = Geometry.resolveBars(col).bars;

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
        <div class="field-hint" style="margin-bottom:8px;">Every tie — the main hoop or a cross-tie — has its own diameter, hook angle, and spacing. Cross-ties restrain specific longitudinal bars: pick two bars on the drawing (canvas → Placement Tools → "+ Cross-Tie"), or add/edit them directly below.</div>
        <div id="tie-list">${col.ties.map((tie, i) => tieRow(tie, i, col, resolvedBars)).join('')}</div>
        <div class="field-row" style="margin-top:6px;">
          <button class="btn btn-block" id="btn-add-main-tie">+ Add Main Hoop</button>
          <button class="btn btn-block" id="btn-add-cross-tie-flat" ${resolvedBars.length >= 2 ? '' : 'disabled'}>+ Add Cross-Tie</button>
        </div>
        ${resolvedBars.length < 2 ? `<div class="field-hint">A cross-tie needs at least 2 longitudinal bars in the column first.</div>` : ''}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Notes</h4></div>
        <textarea id="col-notes" rows="3" placeholder="Engineer's remarks for the PDF report...">${col.notes || ''}</textarea>
      </div>

      <div class="panel-section">
        <button class="btn btn-danger-outline btn-block" id="btn-delete-column">Delete This Column</button>
      </div>
    `;

    bindInputs(col, resolvedBars);
  }

  function infoIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 8v.01M12 11v5"/></svg>';
  }

  function barGroupRow(bar, index) {
    const diamOptions = BAR_DIAMETERS.map((d) => `<option value="${d}" ${d === bar.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const placements = ['corner', 'middle', 'top', 'bottom', 'left-face', 'right-face', 'custom'];
    const placeOptions = placements.map((p) => `<option value="${p}" ${p === bar.placement ? 'selected' : ''}>${p}</option>`).join('');
    const roleOptions = ['corner', 'face', 'inner'].map((r) => `<option value="${r}" ${r === bar.role ? 'selected' : ''}>${r}</option>`).join('');
    const zoneOptions = ['outer-perimeter', 'inner-ring-1', 'inner-ring-2'].map((z) => `<option value="${z}" ${z === bar.layoutZone ? 'selected' : ''}>${z}</option>`).join('');
    const modeOptions = [
      { value: 'corners', label: 'corners' },
      { value: 'face-distributed', label: 'face-distributed' },
      { value: 'ring-distributed', label: 'ring-distributed' },
    ].map((m) => `<option value="${m.value}" ${m.value === bar.placementMode ? 'selected' : ''}>${m.label}</option>`).join('');
    const overridden = bar.manualPositions && bar.manualPositions.length === bar.count;
    return `
      <div data-bar-id="${bar.id}" style="margin-bottom:6px;">
        <div class="field-row" style="align-items:flex-end;">
          <div class="field" style="flex:0 0 64px;"><label>Dia</label><select data-bar-field="diameter">${diamOptions}</select></div>
          <div class="field" style="flex:0 0 56px;"><label>Count</label><input type="number" min="1" step="1" value="${bar.count}" data-bar-field="count" /></div>
          <div class="field" style="flex:1;"><label>Placement</label><select data-bar-field="placement">${placeOptions}</select></div>
          <button class="ci-action-btn danger" data-remove-bar="${bar.id}" style="margin-bottom:10px;">✕</button>
        </div>
        <div class="field-row">
          <div class="field" style="flex:1;"><label>Role</label><select data-bar-field="role">${roleOptions}</select></div>
          <div class="field" style="flex:1;"><label>Layout Zone</label><select data-bar-field="layoutZone">${zoneOptions}</select></div>
          <div class="field" style="flex:1;"><label>Placement Mode</label><select data-bar-field="placementMode">${modeOptions}</select></div>
        </div>
        ${overridden ? `<div class="field-hint" style="display:flex;align-items:center;justify-content:space-between;">
          <span><span class="badge badge-neutral">hand-placed</span> positions overridden on the drawing</span>
          <button class="ci-action-btn" data-reset-group="${bar.id}" title="Reset this group to auto layout">↺</button>
        </div>` : ''}
      </div>`;
  }

  /** One row per flat tie (column.ties[i]) — a main hoop or a cross-tie,
   *  each fully self-contained with its own diameter/hook/spacing, no
   *  shared "configuration" wrapper (see column.js's tie schema notes:
   *  a cross-tie can genuinely be a different diameter from the main
   *  hoop now, which the old shared-config model couldn't represent). */
  function tieRow(tie, index, col, resolvedBars) {
    const diamOptions = BAR_DIAMETERS.filter((d) => d <= 12).map((d) => `<option value="${d}" ${d === tie.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const hookOptionsA = [135, 90, 180].map((a) => `<option value="${a}" ${a === tie.hookA ? 'selected' : ''}>${a}°</option>`).join('');
    const hookOptionsB = [135, 90, 180].map((a) => `<option value="${a}" ${a === tie.hookB ? 'selected' : ''}>${a}°</option>`).join('');
    const mainTieCount = col.ties.filter((t) => t.role === 'main').length;
    const canRemove = tie.role === 'cross' || mainTieCount > 1; // always keep at least one main hoop
    const familyOptions = (tie.role === 'main'
      ? ['perimeter-hoop', 'inner-hoop', 'circular-hoop']
      : ['cross-tie']).map((f) => `<option value="${f}" ${f === tie.family ? 'selected' : ''}>${f}</option>`).join('');
    const ringLevelOptions = (tie.role === 'main'
      ? ['outer', 'inner-1', 'inner-2']
      : ['cross']).map((r) => `<option value="${r}" ${r === tie.ringLevel ? 'selected' : ''}>${r}</option>`).join('');
    const levelPatternOptions = ['primary-hoop', 'secondary-hoop', 'lap-zone'].map((p) => `<option value="${p}" ${p === tie.levelPattern ? 'selected' : ''}>${p}</option>`).join('');

    // Live hook extension — recomputed from THIS tie's own diameter/angle
    // on every render, so it visibly changes the moment either input
    // changes (DevLap.hookLength already scales with both; this just
    // makes that fact visible instead of only affecting numbers buried
    // in the BBS tab). Read-only: it's a derived engineering result, not
    // an independent input — editing it directly would let it silently
    // disagree with the BBS row computed from the same formula.
    const hookExtensionHtml = DevLap ? `
      <div class="field-hint" style="margin-top:2px;">Hook extension: <strong>${Math.round(DevLap.hookLength(tie.diameter, tie.hook))}mm</strong> per end (${tie.hook}° × ${tie.diameter}mm dia — updates with either field).</div>` : '';

    const spacingFields = `
      <div class="field-row">
        <div class="field"><label>Spacing (End Zone)</label><input type="number" min="25" step="5" value="${tie.spacingEnd}" data-tie-field="spacingEnd" /></div>
        <div class="field"><label>Spacing (Middle)</label><input type="number" min="25" step="5" value="${tie.spacingMiddle}" data-tie-field="spacingMiddle" /></div>
      </div>
      <div class="field"><label>End Zone Length</label><input type="number" min="100" step="10" value="${tie.endZoneLength}" data-tie-field="endZoneLength" /></div>`;

    if (tie.role === 'main') {
      const shapeOptions = ['rectangular', 'circular'].map((s) => `<option value="${s}" ${s === tie.shape ? 'selected' : ''}>${s}</option>`).join('');
      // Main hoop's "path" is every longitudinal bar in the column — every
      // bar group is placed on some inset ring of the same outline
      // (there's no interior/core bar placement mode in this app), so the
      // main perimeter tie geometrically restrains all of them, always.
      // Shown for visibility (this IS the tie's real path), not as a
      // picklist — there's nothing to choose, it encloses the section by
      // definition.
      return `
        <div data-tie-id="${tie.id}" style="border:1px solid var(--border); border-radius:var(--radius-md); padding:10px; margin-bottom:8px;">
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
            <span class="badge badge-neutral">Main Hoop</span>
            ${canRemove ? `<button class="ci-action-btn danger" data-remove-tie="${tie.id}" title="Remove this tie">✕</button>` : ''}
          </div>
          <div class="field-row">
            <div class="field"><label>Diameter</label><select data-tie-field="diameter">${diamOptions}</select></div>
            <div class="field"><label>Hook A</label><select data-tie-field="hookA">${hookOptionsA}</select></div>
            <div class="field"><label>Hook B</label><select data-tie-field="hookB">${hookOptionsB}</select></div>
          </div>
          ${hookExtensionHtml}
          ${spacingFields}
          <div class="field-row">
            <div class="field"><label>Family</label><select data-tie-field="family">${familyOptions}</select></div>
            <div class="field"><label>Ring Level</label><select data-tie-field="ringLevel">${ringLevelOptions}</select></div>
            <div class="field"><label>Level Pattern</label><select data-tie-field="levelPattern">${levelPatternOptions}</select></div>
          </div>
          <div class="field"><label>Shape</label><select data-tie-field="shape">${shapeOptions}</select></div>
          <div class="field-hint" style="margin-top:2px;">
            Path: encloses all ${resolvedBars.length} longitudinal bar(s) — marks ${Array.from(new Set(resolvedBars.map((b) => b.markNumber))).sort((a, b) => a - b).join(', ') || '—'}.
          </div>
        </div>`;
    }

    // role === 'cross'
    const stale = (!tie.anchorA || !resolvedBars.some((b) => sameAnchor(b, tie.anchorA)))
      || (!tie.anchorB || !resolvedBars.some((b) => sameAnchor(b, tie.anchorB)));
    return `
      <div data-tie-id="${tie.id}" style="border:1px solid var(--border); border-radius:var(--radius-md); padding:10px; margin-bottom:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px;">
          <span class="badge badge-neutral">Cross-Tie</span>
          <button class="ci-action-btn danger" data-remove-tie="${tie.id}" title="Remove this tie">✕</button>
        </div>
        <div class="field-row">
          <div class="field"><label>Diameter</label><select data-tie-field="diameter">${diamOptions}</select></div>
          <div class="field"><label>Hook A</label><select data-tie-field="hookA">${hookOptionsA}</select></div>
          <div class="field"><label>Hook B</label><select data-tie-field="hookB">${hookOptionsB}</select></div>
        </div>
        ${hookExtensionHtml}
        ${spacingFields}
        <div class="field-row">
          <div class="field"><label>Family</label><select data-tie-field="family">${familyOptions}</select></div>
          <div class="field"><label>Ring Level</label><select data-tie-field="ringLevel">${ringLevelOptions}</select></div>
          <div class="field"><label>Level Pattern</label><select data-tie-field="levelPattern">${levelPatternOptions}</select></div>
        </div>
        <div class="field-row" style="align-items:flex-end;">
          <div class="field" style="flex:1;">
            <label>Bar A</label>
            <select data-cross-anchor="A" data-tie-id="${tie.id}">${anchorOptionsHtml(resolvedBars, tie.anchorA, tie.anchorB)}</select>
          </div>
          <div class="field" style="flex:1;">
            <label>Bar B</label>
            <select data-cross-anchor="B" data-tie-id="${tie.id}">${anchorOptionsHtml(resolvedBars, tie.anchorB, tie.anchorA)}</select>
          </div>
        </div>
        ${stale ? `<div class="notice" style="margin-top:4px; border-color:var(--warning);">${infoIcon()}<span>This cross-tie's bar no longer exists (group deleted or shrunk) — pick a replacement above or remove it.</span></div>` : ''}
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
          if (field === 'diameter') bar[field] = Number(input.value);
          else bar[field] = input.value;
          if (field === 'placement') {
            if (bar.placement === 'corner') {
              bar.role = 'corner';
              bar.placementMode = 'corners';
              bar.layoutZone = bar.layoutZone || 'outer-perimeter';
            } else if (['top', 'bottom', 'left-face', 'right-face'].includes(bar.placement)) {
              bar.role = 'face';
              bar.placementMode = 'face-distributed';
              bar.faces = [bar.placement === 'left-face' ? 'left' : bar.placement === 'right-face' ? 'right' : bar.placement];
            } else {
              bar.role = 'inner';
              bar.placementMode = 'ring-distributed';
            }
          }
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
      col.bars.push(global.App.ColumnModel.defaultBar({ diameter: 12, count: 2, placement: 'middle', role: 'inner', placementMode: 'ring-distributed' }));
      state.updateColumn(col.id, { bars: col.bars });
      render();
    });

    // ------------------------------------------------------------ ties

    global.App.ColumnModel.normalizeTies(col);

    root().querySelectorAll('[data-tie-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const row = input.closest('[data-tie-id]');
        const tie = col.ties.find((t) => t.id === row.dataset.tieId);
        if (!tie) return;
        const field = input.dataset.tieField;
        if (field === 'diameter' || field === 'hookA' || field === 'hookB') {
          tie[field] = Number(input.value);
          if (field === 'hookA') tie.hook = tie.hookA;
        } else if (field === 'shape') {
          tie.shape = input.value;
        } else if (field === 'family' || field === 'ringLevel' || field === 'levelPattern') {
          tie[field] = input.value;
        } else {
          let v = Number(input.value);
          if (Number.isNaN(v) || v < 25) v = 25;
          input.value = v;
          tie[field] = v;
        }
        state.updateColumn(col.id, { ties: col.ties });
      });
    });

    root().querySelectorAll('[data-remove-tie]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const removing = col.ties.find((t) => t.id === btn.dataset.removeTie);
        if (!removing) return;
        if (removing.role === 'main' && col.ties.filter((t) => t.role === 'main').length <= 1) {
          global.App.Toast.show('A column needs at least one main perimeter hoop — add another before removing this one.', { danger: true });
          return;
        }
        col.ties = col.ties.filter((t) => t.id !== btn.dataset.removeTie);
        state.updateColumn(col.id, { ties: col.ties });
        render();
        global.App.Toast.show(removing.role === 'main' ? 'Main hoop removed' : 'Cross-tie removed');
      });
    });

    // Editable cross-tie bar paths: changing either dropdown re-anchors
    // that end directly on the tie — no config lookup needed anymore,
    // each tie owns its anchors outright. Same duplicate-pair guard
    // canvas.js's pick-mode uses ("this pair is already connected"),
    // scoped across every cross-tie in the column, not just one config's
    // — under the flat model there's no grouping left to scope it to.
    root().querySelectorAll('[data-cross-anchor]').forEach((select) => {
      select.addEventListener('change', () => {
        const tie = col.ties.find((t) => t.id === select.dataset.tieId);
        if (!tie) return;
        const newAnchor = parseAnchorKey(select.value);
        const otherAnchor = select.dataset.crossAnchor === 'A' ? tie.anchorB : tie.anchorA;
        if (sameAnchor(newAnchor, otherAnchor)) {
          global.App.Toast.show('A cross-tie needs two DIFFERENT bars.', { danger: true });
          render();
          return;
        }
        const proposedA = select.dataset.crossAnchor === 'A' ? newAnchor : tie.anchorA;
        const proposedB = select.dataset.crossAnchor === 'B' ? newAnchor : tie.anchorB;
        const duplicate = col.ties.some((other) => other.id !== tie.id && other.role === 'cross'
          && ((sameAnchor(other.anchorA, proposedA) && sameAnchor(other.anchorB, proposedB))
            || (sameAnchor(other.anchorA, proposedB) && sameAnchor(other.anchorB, proposedA))));
        if (duplicate) {
          global.App.Toast.show('Another cross-tie already connects these two bars.', { danger: true });
          render();
          return;
        }
        if (select.dataset.crossAnchor === 'A') tie.anchorA = newAnchor; else tie.anchorB = newAnchor;
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    const addMainTieBtn = document.getElementById('btn-add-main-tie');
    if (addMainTieBtn) addMainTieBtn.addEventListener('click', () => {
      // A second main hoop is a genuine (if rare) real-world case — a
      // column occasionally needs two nested closed hoops at different
      // diameters. Seeded from the column's shape default, independent
      // of any existing tie's settings.
      col.ties.push(global.App.ColumnModel.defaultTie(col.type, { role: 'main', family: 'perimeter-hoop', ringLevel: 'outer' }));
      state.updateColumn(col.id, { ties: col.ties });
      render();
      global.App.Toast.show('Main hoop added');
    });

    const addCrossTieBtn = document.getElementById('btn-add-cross-tie-flat');
    if (addCrossTieBtn) addCrossTieBtn.addEventListener('click', () => {
      const pair = pickDefaultCrossPair(resolvedBars, col.ties);
      if (!pair) {
        global.App.Toast.show('Every bar pair in this column already has a cross-tie.', { danger: true });
        return;
      }
      // Seeded from the main hoop's diameter/hook/spacing by default (so
      // it repeats at the same elevations as the hoop, matching what a
      // canvas pick has always done) — but it's now a genuinely separate
      // tie the user can immediately re-diameter/re-space independently,
      // which the old shared-configuration model couldn't offer.
      const mainTie = col.ties.find((t) => t.role === 'main');
      const seed = mainTie
        ? { diameter: mainTie.diameter, hook: mainTie.hook, spacingMiddle: mainTie.spacingMiddle, spacingEnd: mainTie.spacingEnd, endZoneLength: mainTie.endZoneLength }
        : {};
      col.ties.push(global.App.ColumnModel.defaultTie(col.type, Object.assign({ role: 'cross', anchorA: pair.anchorA, anchorB: pair.anchorB }, seed)));
      state.updateColumn(col.id, { ties: col.ties });
      render();
      global.App.Toast.show('Cross-tie added — adjust its bars or spacing above if needed.');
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
