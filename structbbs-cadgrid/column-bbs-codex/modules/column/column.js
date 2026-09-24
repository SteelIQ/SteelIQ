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
   * Bar data model — still one entry per logical bar group, but now with
   * enough intent to describe heavier cages (outer ring vs inner ring,
   * corners vs face rows) without forcing every future layout to pretend
   * it is just "placement around one perimeter".
   */
  function defaultBar(overrides = {}) {
    return Object.assign({
      id: nextId(),
      role: 'corner',
      diameter: 16,
      count: 4,
      placement: 'corner',
      placementMode: 'corners',
      layoutZone: 'outer-perimeter',
      faces: ['top', 'bottom', 'left', 'right'],
      manualPositions: null,
    }, overrides);
  }

  function inferBarRole(bar) {
    if (bar.role) return bar.role;
    if (bar.placement === 'corner') return 'corner';
    if (['top', 'bottom', 'left-face', 'right-face'].includes(bar.placement)) return 'face';
    return 'inner';
  }

  function inferPlacementMode(bar) {
    if (bar.placementMode) return bar.placementMode;
    if (bar.placement === 'corner') return 'corners';
    if (['top', 'bottom', 'left-face', 'right-face'].includes(bar.placement)) return 'face-distributed';
    return 'ring-distributed';
  }

  function inferFaces(bar) {
    if (Array.isArray(bar.faces) && bar.faces.length) return bar.faces.slice();
    if (bar.placement === 'top') return ['top'];
    if (bar.placement === 'bottom') return ['bottom'];
    if (bar.placement === 'left-face') return ['left'];
    if (bar.placement === 'right-face') return ['right'];
    return ['top', 'bottom', 'left', 'right'];
  }

  function normalizeBars(column) {
    const bars = Array.isArray(column.bars) && column.bars.length ? column.bars : [defaultBar()];
    column.bars = bars.map((bar) => Object.assign(defaultBar(), bar, {
      role: inferBarRole(bar),
      placementMode: inferPlacementMode(bar),
      layoutZone: bar.layoutZone || 'outer-perimeter',
      faces: inferFaces(bar),
      manualPositions: Array.isArray(bar.manualPositions) ? bar.manualPositions : null,
    }));
    return column;
  }

  /**
   * Tie data model — FLAT, one entry per physical tie.
   * -----------------------------------------------------------------------
   * column.ties is a flat array of individual ties. Each tie is fully
   * self-contained: its own diameter, hook angle, and spacing/zone
   * pattern — NOT shared via a "configuration" grouping (that grouping
   * used to force every cross-tie to match its enclosing hoop's
   * diameter/spacing, which doesn't match real detailing, where a
   * cross-tie is often — but not always — a different size).
   *
   * role: 'main' — the closed perimeter hoop. Every column needs exactly
   *   one somewhere in column.ties (calc.js's runSafetyChecks() flags a
   *   column with none). `shape` only applies to a main tie.
   * role: 'cross' — a straight tie between two specific longitudinal
   *   bars, restraining an internal bar the main hoop's corners don't
   *   reach (IS 456 Cl. 26.5.3.2(c)). `anchorA`/`anchorB` reference bars
   *   by {groupId, indexInGroup}, resolved against Geometry.resolveBars()
   *   at render/calc time — NOT baked coordinates, so a cross-tie stays
   *   attached to "that bar" even if the column is later resized.
   *
   * Every tie — main or cross — carries its own spacingMiddle/spacingEnd/
   * endZoneLength, so Calc.tieZones()/tieInstances() (which only ever
   * read those three fields, never `role`) work identically on either
   * kind without special-casing. By default a new cross-tie is seeded
   * with the same spacing as the column's main tie (so it repeats at the
   * same elevations, matching today's visible behavior) — nothing stops
   * a user giving it a different pattern later, unlike the old model.
   */
  function defaultTie(type, overrides = {}) {
    const role = overrides.role || 'main';
    const hookA = overrides.hookA != null ? overrides.hookA : 135;
    const hookB = overrides.hookB != null ? overrides.hookB : (role === 'cross' ? 90 : hookA);
    return Object.assign({
      id: nextId(),
      role,
      family: role === 'cross' ? 'cross-tie' : (type === 'circular' ? 'circular-hoop' : 'perimeter-hoop'),
      diameter: 8,
      hook: hookA,
      hookA,
      hookB,
      spacingMiddle: 150,
      spacingEnd: 100,
      endZoneLength: 750,
      levelPattern: 'primary-hoop',
      ringLevel: role === 'cross' ? 'cross' : 'outer',
      shape: type === 'circular' ? 'circular' : 'rectangular',
    }, overrides);
  }

  function defaultTies(type) {
    return [defaultTie(type)];
  }

  /** True once column.ties is the flat shape (every entry has its own
   *  `role` directly, no `legs` array) — the thing every consumer below
   *  ultimately wants, and the thing normalizeTies() guarantees on exit. */
  function isFlatTieShape(ties) {
    return Array.isArray(ties) && ties.every((t) => t && !Array.isArray(t.legs) && (t.role === 'main' || t.role === 'cross'));
  }

  function normalizeFlatTie(type, tie) {
    const role = tie.role || 'main';
    const hookA = tie.hookA != null ? Number(tie.hookA) : (tie.hook != null ? Number(tie.hook) : 135);
    const hookB = tie.hookB != null ? Number(tie.hookB) : (role === 'cross' ? (hookA === 135 ? 90 : hookA) : hookA);
    const family = tie.family || (role === 'cross'
      ? 'cross-tie'
      : (type === 'circular' ? 'circular-hoop' : 'perimeter-hoop'));
    return Object.assign(defaultTie(type, { role }), tie, {
      role,
      family,
      hook: hookA,
      hookA,
      hookB,
      levelPattern: tie.levelPattern || 'primary-hoop',
      ringLevel: tie.ringLevel || (role === 'cross' ? 'cross' : 'outer'),
      shape: role === 'main' ? (tie.shape || (type === 'circular' ? 'circular' : 'rectangular')) : (tie.shape || null),
    });
  }

  /** Migrates column.ties to the current flat shape, in place, from EITHER
   *  historical generation:
   *   1. pre-array scalar object (oldest saves — a single {diameter,...})
   *   2. array-of-configurations-containing-legs (the Phase 2 tie-
   *      detailing shape — one config object per diameter/spacing group,
   *      each holding a `legs[]` of main/cross entries that shared that
   *      config's diameter/spacing/hook)
   *  ...into the current flat array-of-ties shape. Idempotent — a no-op
   *  once column.ties is already flat. Every module that reads
   *  column.ties should call this defensively first, the same way
   *  loadAnalysisPanel.js's ensureLoadAnalysisFields() back-fills
   *  member/loads on old saves — so every existing call site keeps
   *  working unchanged across BOTH schema migrations without needing to
   *  know which generation a loaded project happens to be. */
  function normalizeTies(column) {
    if (isFlatTieShape(column.ties)) {
      column.ties = column.ties.map((tie) => normalizeFlatTie(column.type || 'rectangle', tie));
      return column;
    }

    // Generation 1 -> 2: pre-array scalar object -> one config-with-legs.
    if (!Array.isArray(column.ties)) {
      const old = column.ties || {};
      column.ties = [{
        id: nextId(),
        diameter: old.diameter || 8,
        spacingMiddle: old.spacingMiddle || 150,
        spacingEnd: old.spacingEnd || 100,
        endZoneLength: old.endZoneLength || 750,
        hook: old.hook || 135,
        legs: [{ id: nextId(), role: 'main', shape: old.shape === 'polygon-cross' ? 'rectangular' : (old.shape || 'rectangular') }],
      }];
    }

    // Generation 2 -> 3: configs-with-legs -> flat. Every leg in a config
    // becomes its own tie, inheriting that config's diameter/hook/spacing
    // — a lossless, purely mechanical unbundling (nothing here changes
    // any actual value, only where it's stored).
    const flat = [];
    column.ties.forEach((config) => {
      (config.legs || []).forEach((leg) => {
        flat.push({
          id: leg.id,
          role: leg.role,
          family: leg.role === 'cross' ? 'cross-tie' : ((leg.shape || (column.type === 'circular' ? 'circular' : 'rectangular')) === 'circular' ? 'circular-hoop' : 'perimeter-hoop'),
          diameter: config.diameter,
          hook: config.hook,
          hookA: config.hook,
          hookB: leg.role === 'cross' ? (config.hook === 135 ? 90 : config.hook) : config.hook,
          spacingMiddle: config.spacingMiddle,
          spacingEnd: config.spacingEnd,
          endZoneLength: config.endZoneLength,
          levelPattern: 'primary-hoop',
          ringLevel: leg.role === 'cross' ? 'cross' : 'outer',
          shape: leg.shape,
          anchorA: leg.anchorA,
          anchorB: leg.anchorB,
        });
      });
    });
    column.ties = (flat.length ? flat : defaultTies(column.type || 'rectangle')).map((tie) => normalizeFlatTie(column.type || 'rectangle', tie));
    return column;
  }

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
      bars: [defaultBar()],
      ties: defaultTies(type),
      notes: '',
      status: 'draft', // draft | checked | warning
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
    };
    const built = deepMerge(base, overrides);
    if (overrides.ties) built.ties = overrides.ties; // array replaces wholesale — deepMerge doesn't merge arrays element-wise
    normalizeBars(built);
    normalizeTies(built);
    return built;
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
  global.App.ColumnModel = {
    createColumn, cloneColumn, defaultGeometry, suggestName, nextId,
    defaultBar, normalizeBars, defaultTie, defaultTies, isFlatTieShape, normalizeTies,
  };
})(window);
