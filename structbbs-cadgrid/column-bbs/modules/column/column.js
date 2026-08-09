/**
 * Column model
 * -----------------------------------------------------------------------
 * Plain-data factory for a single column entry. Deliberately holds only
 * data + identity concerns (id, defaults, cloning) — reinforcement
 * calculations (Phase 6), BBS derivation (Phase 7) and drawing (Phase 4)
 * all read this shape but live in their own modules.
 */
(function (global) {
  'use strict';

  let _counter = 0;
  function nextId() {
    _counter += 1;
    return `col_${Date.now().toString(36)}_${_counter}`;
  }

  /**
   * Build the default geometry object for a given shape type by reading
   * the field defaults out of App.ColumnTypes.
   */
  function defaultGeometry(type) {
    const schema = global.App.ColumnTypes[type] || global.App.ColumnTypes.rectangle;
    const geo = {};
    schema.fields.forEach((f) => { geo[f.key] = f.default; });
    global.App.COMMON_FIELDS.forEach((f) => { geo[f.key] = f.default; });
    return geo;
  }

  const SWATCH_COLORS = ['#FF6A3D', '#34D6C4', '#E4D34F', '#3ECF8E', '#7CA8FF', '#C77DFF', '#FF8FA3'];

  /**
   * Create a new Column with sensible engineering defaults. `overrides`
   * (partial) is shallow-merged on top for duplication / import flows.
   */
  function createColumn(overrides = {}) {
    const type = overrides.type || 'rectangle';
    // Merge overrides.geometry in BEFORE computing member-conditions
    // defaults below — those defaults (unsupportedLengthX/Y) read
    // geometry.height, so they must see the caller's actual height, not
    // the shape's un-overridden default.
    const geometry = deepMerge(defaultGeometry(type), overrides.geometry || {});
    const base = {
      id: nextId(),
      name: overrides.name || 'C1',
      quantity: 1,
      type,
      geometry,
      concreteGrade: 'M25',
      steelGrade: 'Fe500',
      designCode: global.App.DESIGN_CODES[0],
      story: '',
      // Member conditions (Load Analysis Phase B) — unsupported length,
      // end restraint, sway/braced, and end-moment ratio per axis. Defaults
      // to a conservative fixed-fixed braced gravity column; see
      // MemberConditions.defaultMemberConditions() for the reasoning.
      member: global.App.MemberConditions
        ? global.App.MemberConditions.defaultMemberConditions(geometry.height)
        : {},
      // Load cases (Load Analysis Phase C) — service-level P/Mx/My/Vx/Vy/T
      // per case (DL, LL, WL, EL...), combined per design code in loads.js.
      loads: global.App.Loads ? global.App.Loads.defaultLoads() : { cases: [] },
      // Longitudinal bar groups. Placement is a free-form tag consumed by
      // Phase 4's auto-layout engine. `manualPositions` is null until the
      // engineer drags a bar in Phase 5's placement editor, at which point
      // it holds a baked [{x,y}] array (mm) the same length as `count` —
      // present means "use these exact positions instead of auto layout".
      bars: [
        { id: nextId(), diameter: 16, count: 4, placement: 'corner', manualPositions: null },
      ],
      ties: {
        diameter: 8,
        spacingMiddle: 150,
        spacingEnd: 100,
        endZoneLength: 750,
        shape: 'rectangular',
        hook: 135,
      },
      notes: '',
      status: 'draft', // draft | checked | warning
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
    };
    return deepMerge(base, overrides);
  }

  function deepMerge(target, source) {
    Object.keys(source || {}).forEach((key) => {
      const sv = source[key];
      if (sv && typeof sv === 'object' && !Array.isArray(sv) && target[key] && typeof target[key] === 'object') {
        deepMerge(target[key], sv);
      } else if (sv !== undefined) {
        target[key] = sv;
      }
    });
    return target;
  }

  /** Deep clone used for duplicate-column and for undo/redo snapshots. */
  function cloneColumn(column) {
    return JSON.parse(JSON.stringify(column));
  }

  /** Suggest the next unused name in a C1, C2, C3... sequence. */
  function suggestName(existingColumns) {
    const used = new Set(existingColumns.map((c) => c.name.toUpperCase()));
    let n = 1;
    while (used.has(`C${n}`)) n += 1;
    return `C${n}`;
  }

  global.App = global.App || {};
  global.App.ColumnModel = { createColumn, cloneColumn, defaultGeometry, suggestName, nextId };
})(window);