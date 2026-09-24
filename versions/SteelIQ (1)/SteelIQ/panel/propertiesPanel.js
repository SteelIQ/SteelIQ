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

  // ---- cross-tie anchor helpers -----------------------------------------
  // A resolved bar (from Geometry.resolveBars) is identified by
  // {groupId, indexInGroup} — the same shape entries in a cross-tie's
  // `path[]` already use (see column.js's tie schema notes). These turn
  // that identity into a stable <select> option value/back again, so the
  // "path of bars" a cross-tie runs through is directly editable here
  // instead of only pickable on the canvas.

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
   *  existing cross-tie's 2-anchor path — used to seed a sensible default
   *  when adding a new cross-tie from the panel (mirrors canvas.js's own
   *  duplicate-pair guard, so a panel-created tie can never silently
   *  duplicate one a canvas pick already made). Only guards against
   *  exact 2-point duplicates — a longer, custom multi-bar path is always
   *  allowed, since there's no single "the pair" to compare against.
   *  Returns null once every simple pair in the column is connected. */
  function pickDefaultPathPair(resolvedBars, existingTies) {
    for (let i = 0; i < resolvedBars.length; i++) {
      for (let j = i + 1; j < resolvedBars.length; j++) {
        const a = resolvedBars[i], b = resolvedBars[j];
        const dup = existingTies.some((t) => (t.role === 'cross' || t.type === 'crosstie') && (t.path || []).length === 2
          && ((sameAnchor(t.path[0], a) && sameAnchor(t.path[1], b)) || (sameAnchor(t.path[0], b) && sameAnchor(t.path[1], a))));
        if (!dup) {
          return [
            { groupId: a.groupId, indexInGroup: a.indexInGroup },
            { groupId: b.groupId, indexInGroup: b.indexInGroup },
          ];
        }
      }
    }
    return null;
  }

  /** <option> list for one anchor dropdown: every resolved bar except the
   *  ones already occupying OTHER points of the same tie's path (a tie
   *  can't pass through the same bar twice). `excludeAnchors` may be a
   *  single anchor (legacy 2-anchor call sites) or an array (a multi-
   *  point path). If the currently-selected anchor no longer resolves to
   *  a real bar (stale — its group was deleted or shrunk, same case
   *  calc.js's tieWeight() already reports as a warning), it's kept as a
   *  visible disabled placeholder instead of silently jumping to a
   *  different bar out from under the user. */
  function anchorOptionsHtml(resolvedBars, selectedAnchor, excludeAnchor, excludeAnchors) {
    const excludeList = Array.isArray(excludeAnchors) ? excludeAnchors : (excludeAnchor ? [excludeAnchor] : []);
    const stale = selectedAnchor && !resolvedBars.some((b) => sameAnchor(b, selectedAnchor));
    const staleOption = stale ? `<option value="${anchorKey(selectedAnchor)}" selected disabled>⚠ missing bar — re-pick</option>` : '';
    const opts = resolvedBars
      .filter((b) => !excludeList.some((ex) => sameAnchor(b, ex)))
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

    const CM = global.App.ColumnModel;
    CM.normalizeColumn(col);
    CM.normalizeTies(col);
    const shapeKey = CM.columnShapeKey(col);
    const typeOptions = Object.keys(ColumnTypes).map((key) => ({ value: key, text: ColumnTypes[key].label }));
    const geoSchema = ColumnTypes[shapeKey] || ColumnTypes.rectangular;
    const section = (col.geometry && col.geometry.section) || {};
    const coverNom = (col.geometry && col.geometry.cover && col.geometry.cover.nominal != null)
      ? col.geometry.cover.nominal
      : (col.geometry && col.geometry.clearCover) || 40;
    // Resolved once per render — same bar list as drawing/calc
    const resolvedBars = Geometry.resolveBars(col).bars;
    const barGroups = col.longitudinalBars || col.bars || [];

    el.innerHTML = `
      <div class="panel-section">
        <div class="section-collapse"><h4>Identity</h4></div>
        ${fieldNumber('Quantity in Building', col.quantity, 'nos', null, { min: 1, step: 1, bindKey: 'quantity' })}
        ${fieldSelect('Story / Location', col.story, [{ value: '', text: '—' }, 'Foundation', 'GF', '1F', '2F', '3F', '4F', 'Roof', 'Lift/Stair'].map(v => typeof v === 'string' ? v : v), 'story')}
        ${fieldSelect('Design Code', col.designCode, DESIGN_CODES, 'designCode')}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Geometry</h4></div>
        ${fieldSelect('Column Type', shapeKey, typeOptions, 'type')}
        ${(geoSchema.fields || []).map((f) => fieldNumber(f.label, section[f.key] != null ? section[f.key] : f.default, f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.section.' + f.key })).join('')}
        ${global.App.COMMON_FIELDS.map((f) => {
          if (f.key === 'cover') {
            return fieldNumber(f.label, coverNom, f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.cover' });
          }
          const v = col.geometry ? col.geometry[f.key] : f.default;
          return fieldNumber(f.label, v != null ? v : f.default, f.unit, null, { min: f.min, step: f.step, bindKey: 'geometry.' + f.key });
        }).join('')}
        ${geoSchema.note ? `<div class="notice">${infoIcon()}<span>${geoSchema.note}</span></div>` : ''}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Materials</h4></div>
        ${fieldSelect('Concrete Grade', col.concreteGrade, CONCRETE_GRADES, 'concreteGrade')}
        ${fieldSelect('Steel Grade', col.steelGrade, STEEL_GRADES, 'steelGrade')}
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Longitudinal Bars</h4></div>
        <div id="bar-groups">${barGroups.map((b, i) => barGroupRow(b, i)).join('')}</div>
        <button class="btn btn-block" id="btn-add-bar" style="margin-top:6px;">+ Add Bar Group</button>
        <div class="field-hint" style="margin-top:6px;">Drag bars directly on the drawing to override these positions — see the Placement Tools dock on the canvas.</div>
      </div>

      <div class="panel-section">
        <div class="section-collapse"><h4>Ties / Stirrups</h4></div>
        <div class="field-hint" style="margin-bottom:8px;">Each tie is its own entry, just like a bar group — its own diameter, spacing, and real hook geometry. Cross-ties restrain specific longitudinal bars along a path you pick below (or on the drawing: canvas → Placement Tools → "+ Cross-Tie").</div>
        <div id="tie-list">${col.ties.map((t, i) => tieRow(t, i, col, resolvedBars)).join('')}</div>
        <button class="btn btn-block" id="btn-add-tie" style="margin-top:6px;">+ Add Tie</button>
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

  const HOOK_ANGLES = [45, 90, 135, 180];
  const TIE_COLOR_SWATCHES = [
    { value: '', text: 'Default', swatch: null },
    { value: '#8d8f93', text: 'Gray', swatch: '#8d8f93' },
    { value: '#E4A83D', text: 'Amber', swatch: '#E4A83D' },
    { value: '#3ECF8E', text: 'Green', swatch: '#3ECF8E' },
    { value: '#7CA8FF', text: 'Blue', swatch: '#7CA8FF' },
    { value: '#FF6A3D', text: 'Orange', swatch: '#FF6A3D' },
    { value: '#C77DFF', text: 'Purple', swatch: '#C77DFF' },
    { value: '#FF6B9D', text: 'Pink', swatch: '#FF6B9D' },
  ];

  /** One hook's editable fields — angle (a few common quick-picks, plus
   *  any custom degree value via the adjoining number field — both write
   *  to the same `hook.angle`, so picking a quick value fills the number
   *  box and typing a custom one is honored even if it isn't in the
   *  list), which side of the leg it bends toward, an explicit length
   *  override (blank = auto via DevLap.effectiveHookLength), and which
   *  of this tie's repeated levels along the column height actually draw
   *  this hook's glyph in the 3D view (a rendering-presence choice only —
   *  it has no effect on the hook's bend direction, which is fully
   *  described by angle+side and always drawn flat within the tie's own
   *  plane; see column.js's tie schema notes). `sideOptions` differs by
   *  role: a main hoop's single hook is inward/outward relative to the
   *  section centroid; a cross-tie's end hooks are left/right relative to
   *  its own path direction of travel. */
  function hookFieldRow(hook, tieId, sideOptions) {
    const isQuickAngle = HOOK_ANGLES.includes(hook.angle);
    const angleOpts = HOOK_ANGLES.map((a) => `<option value="${a}" ${a === hook.angle ? 'selected' : ''}>${a}°</option>`).join('')
      + `<option value="custom" ${isQuickAngle ? '' : 'selected'}>Custom…</option>`;
    const sideOpts = sideOptions.map((s) => `<option value="${s.value}" ${s.value === hook.side ? 'selected' : ''}>${s.text}</option>`).join('');
    const endLabel = hook.end === 'A' ? 'Start' : hook.end === 'B' ? 'End' : '';
    return `
      <div data-hook-end="${hook.end}" style="margin-bottom:6px;">
        ${endLabel ? `<div class="field-hint" style="margin-bottom:2px;">Hook — ${endLabel}</div>` : ''}
        <div class="field-row">
          <div class="field"><label>Angle</label><select data-tie-id="${tieId}" data-hook-end="${hook.end}" data-hook-field="angle">${angleOpts}</select></div>
          <div class="field"><label>${isQuickAngle ? 'Custom (if selected above)' : 'Custom angle'}</label><input type="number" min="0" max="180" step="1" value="${isQuickAngle ? '' : hook.angle}" placeholder="e.g. 60" data-tie-id="${tieId}" data-hook-end="${hook.end}" data-hook-field="customAngle" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Side</label><select data-tie-id="${tieId}" data-hook-end="${hook.end}" data-hook-field="side">${sideOpts}</select></div>
          <div class="field"><label>Length (blank = auto)</label><input type="number" min="0" step="5" value="${hook.length == null ? '' : hook.length}" placeholder="auto" data-tie-id="${tieId}" data-hook-end="${hook.end}" data-hook-field="length" /></div>
        </div>
        <div class="field">
          <label>3D: show this hook at</label>
          <select data-tie-id="${tieId}" data-hook-end="${hook.end}" data-hook-field="zOrientation">
            <option value="all" ${(hook.zOrientation || 'all') === 'all' ? 'selected' : ''}>Every level</option>
            <option value="top" ${hook.zOrientation === 'top' ? 'selected' : ''}>Top of column only</option>
            <option value="bottom" ${hook.zOrientation === 'bottom' ? 'selected' : ''}>Bottom of column only</option>
          </select>
        </div>
      </div>`;
  }

  /** Predefined color swatches + a native color picker for a custom hex —
   *  `tie.color` is null (app default) or an explicit hex string. */
  function colorFieldRow(tie) {
    const isPreset = TIE_COLOR_SWATCHES.some((s) => s.value === (tie.color || ''));
    const opts = TIE_COLOR_SWATCHES.map((s) => `<option value="${s.value}" ${s.value === (tie.color || '') ? 'selected' : ''}>${s.text}</option>`).join('')
      + `<option value="custom" ${isPreset ? '' : 'selected'}>Custom…</option>`;
    return `
      <div class="field-row" style="align-items:flex-end;">
        <div class="field"><label>Color</label><select data-tie-field="colorPreset" data-tie-id="${tie.id}">${opts}</select></div>
        <div class="field"><input type="color" value="${tie.color || '#8d8f93'}" data-tie-field="colorCustom" data-tie-id="${tie.id}" style="height:34px; padding:2px;" title="Custom color" /></div>
      </div>`;
  }

  function tieRow(tie, index, col, resolvedBars) {
    const diamOptions = BAR_DIAMETERS.filter((d) => d <= 12).map((d) => `<option value="${d}" ${d === tie.diameter ? 'selected' : ''}>${d}mm</option>`).join('');
    const typeOpts = [{ value: 'main', text: 'Main Hoop' }, { value: 'cross', text: 'Cross-Tie' }]
      .map((o) => `<option value="${o.value}" ${o.value === tie.role ? 'selected' : ''}>${o.text}</option>`).join('');

    let bodyHtml;
    if ((tie.role === 'main' || tie.type === 'hoop')) {
      const shapeOptions = ['rectangular', 'circular'].map((s) => `<option value="${s}" ${s === tie.shape ? 'selected' : ''}>${s}</option>`).join('');
      // A main hoop's path is every longitudinal bar in the column — every
      // bar group sits on some inset ring of the same outline (there's no
      // interior/core bar placement mode in this app), so the perimeter
      // tie geometrically restrains all of them, always. Shown here for
      // visibility (this IS the tie's real path), not a picklist — there's
      // nothing to choose, the hoop encloses the whole section by definition.
      const pathHint = `
        <div class="field-hint" style="margin-top:2px;">
          Path: encloses all ${resolvedBars.length} longitudinal bar(s) — marks ${Array.from(new Set(resolvedBars.map((b) => b.markNumber))).sort((a, b) => a - b).join(', ') || '—'}. Hook is drawn around the nearest corner bar.
        </div>`;
      const hook = (tie.hooks && tie.hooks[0]) || global.App.ColumnModel.defaultHook('A', 135, 'outward', 'all');
      bodyHtml = `
        <div class="field"><label>Shape</label><select data-tie-field="shape" data-tie-id="${tie.id}">${shapeOptions}</select></div>
        ${pathHint}
        ${hookFieldRow(hook, tie.id, [{ value: 'outward', text: 'Outward (away from core)' }, { value: 'inward', text: 'Inward (toward core)' }])}`;
    } else {
      const path = tie.path || [];
      const stale = path.length < 2 || path.some((a) => !resolvedBars.some((b) => sameAnchor(b, a)));
      const usedElsewhere = (excludeIdx) => path.filter((_, i) => i !== excludeIdx);
      const pathRows = path.map((anchor, i) => `
        <div class="field-row" style="align-items:flex-end;">
          <div class="field" style="flex:1;">
            <label>Bar ${i + 1}${i === 0 ? ' (start)' : (i === path.length - 1 ? (tie.closed ? ' (closes to start)' : ' (end)') : '')}</label>
            <select data-tie-id="${tie.id}" data-path-index="${i}">${anchorOptionsHtml(resolvedBars, anchor, null, usedElsewhere(i))}</select>
          </div>
          <button class="ci-action-btn danger" data-tie-id="${tie.id}" data-remove-path-index="${i}" title="Remove this bar from the path" style="margin-bottom:10px;" ${path.length <= (tie.closed ? 3 : 2) ? 'disabled' : ''}>✕</button>
        </div>`).join('');
      const canExtendPath = resolvedBars.length > path.length;
      const closedDisabled = path.length < 3;
      const startBarResolved = path.length ? resolvedBars.find((b) => sameAnchor(b, path[0])) : null;
      const closeHint = tie.closed
        ? `<div class="field-hint">Loops back onto Bar 1${startBarResolved ? ` (${barLabel(startBarResolved)})` : ''} — one hook only, like a small closed hoop.</div>`
        : '';

      let hooksHtml;
      if (tie.closed) {
        const hook = (tie.hooks && tie.hooks[0]) || global.App.ColumnModel.defaultHook('A', 135, 'outward', 'all');
        hooksHtml = hookFieldRow(hook, tie.id, [{ value: 'outward', text: 'Outward (away from loop center)' }, { value: 'inward', text: 'Inward (toward loop center)' }]);
      } else {
        const hookA = (tie.hooks || []).find((h) => h.end === 'A') || global.App.ColumnModel.defaultHook('A', 135, 'left', 'all');
        const hookB = (tie.hooks || []).find((h) => h.end === 'B') || global.App.ColumnModel.defaultHook('B', 90, 'right', 'all');
        const sideOpts = [{ value: 'left', text: 'Left of path direction' }, { value: 'right', text: 'Right of path direction' }];
        hooksHtml = hookFieldRow(hookA, tie.id, sideOpts) + hookFieldRow(hookB, tie.id, sideOpts);
      }

      bodyHtml = `
        <div class="field-hint" style="margin-top:2px; margin-bottom:4px;">Path — bars this tie runs through, in order:</div>
        ${pathRows}
        <div class="field-row" style="margin-bottom:6px;">
          <button class="btn btn-block" data-tie-id="${tie.id}" data-add-path-anchor ${canExtendPath ? '' : 'disabled'}>+ Add Bar to Path</button>
          <button class="btn btn-block" data-tie-id="${tie.id}" data-pick-on-diagram title="Pick the next bar(s) by clicking them on the drawing">📍 Pick on Diagram</button>
        </div>
        <label class="pt-check" style="display:block; margin-bottom:6px;">
          <input type="checkbox" data-tie-field="closed" data-tie-id="${tie.id}" ${tie.closed ? 'checked' : ''} ${closedDisabled ? 'disabled' : ''} />
          Close tie (loop back onto its starting bar)${closedDisabled ? ' — needs 3+ bars in the path' : ''}
        </label>
        ${closeHint}
        ${stale ? `<div class="notice" style="border-color:var(--warning);">${infoIcon()}<span>This tie's path references a bar that no longer exists — re-pick above.</span></div>` : ''}
        ${hooksHtml}`;
    }

    return `
      <div data-tie-id="${tie.id}" style="border:1px solid var(--border); border-radius:var(--radius-md); padding:10px; margin-bottom:8px;">
        <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; gap:8px;">
          <span class="field-hint" style="font-weight:600; color:var(--text-secondary); margin:0;">Tie ${index + 1}</span>
          <select data-tie-field="role" data-tie-id="${tie.id}" style="flex:1;">${typeOpts}</select>
          <button class="ci-action-btn danger" data-remove-tie="${tie.id}" title="Remove this tie">✕</button>
        </div>
        <div class="field-row">
          <div class="field"><label>Diameter</label><select data-tie-field="diameter" data-tie-id="${tie.id}">${diamOptions}</select></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Spacing (End Zone)</label><input type="number" min="25" step="5" value="${tie.spacingEnd}" data-tie-field="spacingEnd" data-tie-id="${tie.id}" /></div>
          <div class="field"><label>Spacing (Middle)</label><input type="number" min="25" step="5" value="${tie.spacingMiddle}" data-tie-field="spacingMiddle" data-tie-id="${tie.id}" /></div>
        </div>
        <div class="field"><label>End Zone Length</label><input type="number" min="100" step="10" value="${tie.endZoneLength}" data-tie-field="endZoneLength" data-tie-id="${tie.id}" /></div>
        ${colorFieldRow(tie)}
        ${bodyHtml}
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
          const geo = global.App.ColumnModel.defaultGeometry(value);
          // Preserve height/floor/cover when changing shape
          if (col.geometry) {
            geo.height = col.geometry.height || geo.height;
            geo.floorHeight = col.geometry.floorHeight || geo.floorHeight;
            if (col.geometry.cover) geo.cover = Object.assign({}, col.geometry.cover);
          }
          state.updateColumn(col.id, { type: value, geometry: geo });
          render();
          return;
        }
        if (path === 'geometry.cover' || path.endsWith('.cover')) {
          const c = Number(value);
          state.updateColumn(col.id, {
            geometry: {
              cover: { nominal: c, top: c, bottom: c, left: c, right: c, type: 'nominal' },
            },
          });
          return;
        }
        state.updateColumn(col.id, buildPatch(path, value));
      });
    });

    root().querySelectorAll('[data-bar-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const row = input.closest('[data-bar-id]');
        const barId = row.dataset.barId;
        const bar = (col.longitudinalBars || col.bars || []).find((b) => b.id === barId);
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
        if (bar.position) bar.position.manualPositions = null;
        const groups = (col.longitudinalBars || col.bars || []).slice();
        state.updateColumn(col.id, { longitudinalBars: groups, bars: groups });
      });
    });

    root().querySelectorAll('[data-remove-bar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const barId = btn.dataset.removeBar;
        if ((col.longitudinalBars || col.bars || []).length <= 1) { global.App.Toast.show('A column needs at least one bar group.', { danger: true }); return; }
        const updated = (col.longitudinalBars || col.bars || []).filter((b) => b.id !== barId);
        const groups = updated.map((g) => global.App.ColumnModel.defaultLongitudinalBarGroup(g));
        state.updateColumn(col.id, { longitudinalBars: groups, bars: groups });
        render();
      });
    });

    root().querySelectorAll('[data-reset-group]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const bar = (col.longitudinalBars || col.bars || []).find((b) => b.id === btn.dataset.resetGroup);
        if (!bar) return;
        bar.manualPositions = null;
        if (bar.position) bar.position.manualPositions = null;
        const groups = (col.longitudinalBars || col.bars || []).slice();
        state.updateColumn(col.id, { longitudinalBars: groups, bars: groups });
        render();
        global.App.Toast.show('Group reset to auto layout');
      });
    });

    const addBarBtn = document.getElementById('btn-add-bar');
    if (addBarBtn) addBarBtn.addEventListener('click', () => {
      const newBar = global.App.ColumnModel.defaultLongitudinalBarGroup({
        diameter: 12, count: 2, placement: 'face',
      });
      const groups = (col.longitudinalBars || []).concat([newBar]);
      state.updateColumn(col.id, { longitudinalBars: groups, bars: groups });
      render();
    });

    // ------------------------------------------------------------ ties
    // column.ties is now a flat array of standalone tie objects — same
    // add/edit/remove pattern as bar groups above. See column.js's tie
    // schema notes for the full shape (role, shape, diameter, spacing,
    // path[], hooks[]).

    global.App.ColumnModel.normalizeTies(col);
    const ColumnModel = global.App.ColumnModel;

    // Simple per-tie scalar fields: role, shape, diameter, spacingEnd,
    // spacingMiddle, endZoneLength, closed, colorPreset, colorCustom.
    root().querySelectorAll('[data-tie-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const tie = col.ties.find((t) => t.id === input.dataset.tieId);
        if (!tie) return;
        const field = input.dataset.tieField;
        if (field === 'role') {
          if (input.value === tie.role) return;
          const newTie = input.value === 'main'
            ? (ColumnModel.defaultHoopTie || ColumnModel.defaultMainTie)(tie.shape || col.type)
            : ColumnModel.defaultCrossTie(...pickDefaultPathPair(resolvedBars, col.ties.filter((t) => t.id !== tie.id)) || [null, null]);
          newTie.id = tie.id; // keep identity stable across the type switch
          newTie.diameter = tie.diameter;
          newTie.spacingEnd = tie.spacingEnd;
          newTie.spacingMiddle = tie.spacingMiddle;
          newTie.endZoneLength = tie.endZoneLength;
          newTie.color = tie.color;
          Object.assign(tie, newTie);
        } else if (field === 'shape') {
          tie.shape = input.value;
        } else if (field === 'diameter') {
          tie.diameter = Number(input.value);
        } else if (field === 'closed') {
          // Only a 3+ bar path can meaningfully close onto its own start
          // (the checkbox is disabled below that too, this is the data-
          // side guard for the same rule). Closing collapses the tie
          // down to a single hook (hooks[0]) like a main hoop — opening
          // it back up restores a second, independent end-B hook instead
          // of silently reusing hooks[0] for both ends.
          if (input.checked && (tie.path || []).length < 3) { input.checked = false; return; }
          tie.closed = input.checked;
          if (tie.closed) {
            tie.hooks = [tie.hooks && tie.hooks[0] ? tie.hooks[0] : ColumnModel.defaultHook('A', 135, 'outward', 'all')];
          } else if (tie.hooks.length < 2) {
            tie.hooks = [tie.hooks[0] || ColumnModel.defaultHook('A', 135, 'left', 'all'), ColumnModel.defaultHook('B', 90, 'right', 'all')];
          }
        } else if (field === 'colorPreset') {
          if (input.value !== 'custom') tie.color = input.value || null;
        } else if (field === 'colorCustom') {
          tie.color = input.value;
        } else {
          let v = Number(input.value);
          const floor = field === 'endZoneLength' ? 100 : 25;
          if (Number.isNaN(v) || v < floor) v = floor;
          input.value = v;
          tie[field] = v;
        }
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    // Per-hook fields: angle (quick-pick + custom), side, explicit length
    // override, and the 3D-only zOrientation (which of this tie's levels
    // along the height actually draw this hook's glyph).
    root().querySelectorAll('[data-hook-field]').forEach((input) => {
      input.addEventListener('change', () => {
        const tie = col.ties.find((t) => t.id === input.dataset.tieId);
        if (!tie) return;
        tie.hooks = tie.hooks || [];
        let hook = tie.hooks.find((h) => h.end === input.dataset.hookEnd);
        if (!hook) { hook = ColumnModel.defaultHook(input.dataset.hookEnd, 90, 'outward', 'all'); tie.hooks.push(hook); }
        const field = input.dataset.hookField;
        let needsRerender = false;
        if (field === 'angle') {
          if (input.value !== 'custom') { hook.angle = Number(input.value); needsRerender = true; }
          // 'custom' selected: leave hook.angle as-is until the adjoining
          // number field is actually typed into — re-render anyway so
          // the custom number input becomes editable/visible immediately.
          else needsRerender = true;
        } else if (field === 'customAngle') {
          const v = Math.max(0, Math.min(180, Number(input.value)));
          if (!Number.isNaN(v) && input.value !== '') { hook.angle = v; needsRerender = true; }
        } else if (field === 'side') {
          hook.side = input.value;
        } else if (field === 'zOrientation') {
          hook.zOrientation = input.value;
        } else if (field === 'length') {
          hook.length = input.value === '' ? null : Math.max(0, Number(input.value));
        }
        state.updateColumn(col.id, { ties: col.ties });
        if (needsRerender) render();
      });
    });

    // Editable cross-tie bar paths: changing a dropdown re-anchors that
    // point of the path to a different resolved bar. Same duplicate-pair
    // guard as canvas.js's pick-mode, for a simple 2-bar path.
    root().querySelectorAll('[data-path-index]').forEach((select) => {
      select.addEventListener('change', () => {
        const tie = col.ties.find((t) => t.id === select.dataset.tieId);
        if (!tie) return;
        const i = Number(select.dataset.pathIndex);
        const newAnchor = parseAnchorKey(select.value);
        const others = (tie.path || []).filter((_, idx) => idx !== i);
        if (others.some((a) => sameAnchor(a, newAnchor))) {
          global.App.Toast.show('A tie can\'t pass through the same bar twice.', { danger: true });
          render();
          return;
        }
        if (tie.path.length === 2 && others.length === 1) {
          const duplicate = col.ties.some((t) => t.id !== tie.id && (t.role === 'cross' || t.type === 'crosstie') && (t.path || []).length === 2
            && ((sameAnchor(t.path[0], newAnchor) && sameAnchor(t.path[1], others[0])) || (sameAnchor(t.path[0], others[0]) && sameAnchor(t.path[1], newAnchor))));
          if (duplicate) {
            global.App.Toast.show('Another tie already connects these two bars.', { danger: true });
            render();
            return;
          }
        }
        tie.path[i] = newAnchor;
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    root().querySelectorAll('[data-remove-path-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tie = col.ties.find((t) => t.id === btn.dataset.tieId);
        if (!tie) return;
        const floor = tie.closed ? 3 : 2; // a closed loop needs 3+ bars to mean anything
        if (tie.path.length <= floor) {
          if (tie.closed) global.App.Toast.show('A closed tie needs at least 3 bars — uncheck "Close tie" first.', { danger: true });
          return;
        }
        tie.path.splice(Number(btn.dataset.removePathIndex), 1);
        state.updateColumn(col.id, { ties: col.ties });
        render();
        global.App.Toast.show('Bar removed from tie path');
      });
    });

    root().querySelectorAll('[data-add-path-anchor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tie = col.ties.find((t) => t.id === btn.dataset.tieId);
        if (!tie) return;
        const unused = resolvedBars.find((b) => !(tie.path || []).some((a) => sameAnchor(a, b)));
        if (!unused) { global.App.Toast.show('Every longitudinal bar is already in this tie\'s path.', { danger: true }); return; }
        tie.path.push({ groupId: unused.groupId, indexInGroup: unused.indexInGroup });
        state.updateColumn(col.id, { ties: col.ties });
        render();
        global.App.Toast.show('Bar added to tie path — adjust it above if needed.');
      });
    });

    // "📍 Pick on Diagram" — hands off to canvas.js's pick mode, targeted
    // at appending directly onto THIS tie's real path (rather than the
    // dropdown-based add above). Each bar clicked on the drawing commits
    // immediately; Enter or Esc on the canvas ends the pick.
    root().querySelectorAll('[data-pick-on-diagram]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (global.App.Canvas && global.App.Canvas.startCrossTiePathPick) {
          global.App.Canvas.startCrossTiePathPick(col.id, btn.dataset.tieId);
        }
      });
    });

    root().querySelectorAll('[data-remove-tie]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (col.ties.length <= 1) { global.App.Toast.show('A column needs at least one tie.', { danger: true }); return; }
        const removing = col.ties.find((t) => t.id === btn.dataset.removeTie);
        const hasMainElsewhere = col.ties.some((t) => t.id !== btn.dataset.removeTie && (t.role === 'main' || t.type === 'hoop'));
        if (removing && (removing.role === 'main' || removing.type === 'hoop') && !hasMainElsewhere) {
          global.App.Toast.show('This is the only main perimeter hoop — add another main hoop first.', { danger: true });
          return;
        }
        col.ties = col.ties.filter((t) => t.id !== btn.dataset.removeTie);
        state.updateColumn(col.id, { ties: col.ties });
        render();
      });
    });

    const addTieBtn = document.getElementById('btn-add-tie');
    if (addTieBtn) addTieBtn.addEventListener('click', () => {
      // Defaults to a cross-tie if a main hoop already exists (a column
      // should usually only have one closed perimeter hoop) — its type
      // can be switched right back to Main Hoop via the row's own
      // dropdown if a genuinely separate hoop is actually wanted.
      const hasMain = col.ties.some((t) => (t.role === 'main' || t.type === 'hoop'));
      if (!hasMain) {
        col.ties.push((ColumnModel.defaultHoopTie || ColumnModel.defaultMainTie)(col.type));
      } else {
        const pair = pickDefaultPathPair(resolvedBars, col.ties);
        if (!pair) { global.App.Toast.show('Every bar pair already has a cross-tie — pick a bar manually after adding.', { danger: false }); }
        col.ties.push(ColumnModel.defaultCrossTie(pair ? pair[0] : null, pair ? pair[1] : null));
      }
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