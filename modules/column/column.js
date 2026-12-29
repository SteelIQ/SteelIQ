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
   * Tie data model (nested/cross-tie support).
   * -----------------------------------------------------------------------
   * column.ties is an ARRAY of tie CONFIGURATIONS (almost always just one,
   * but supports rare cases of two genuinely different diameter/spacing
   * groups on the same column). Each configuration shares one diameter,
   * spacing, and hook angle across all of its LEGS — matching how a real
   * tie schedule reads (e.g. "3-#3 @ 5" (6 sets), @10" middle" means one
   * #3 configuration with 3 legs, repeated as a "set" at every level).
   *
   * legs[]: exactly one `role:'main'` leg (the closed perimeter hoop —
   * every column has this) plus zero or more `role:'cross'` legs (a
   * straight tie between two specific longitudinal bars, restraining an
   * internal bar the main hoop's corners don't reach — IS 456
   * Cl. 26.5.3.2(c)). A cross leg's anchors reference bars by
   * {groupId, indexInGroup}, resolved against Geometry.resolveBars() at
   * render/calc time — NOT baked coordinates, so a cross-tie stays
   * attached to "that bar" even if the column is later resized.
   */
  function defaultBarEnds() {
    // A story bar is straight through the floor height, cranked 1:6 at
    // the top (so it can sit beside the bar of the lift above) and then
    // lapped. The bottom is plain unless this is a footing dowel.
    return { bottom: 'straight', top: 'lap-crank', crankSlope: 6, crankOffset: null };
  }

  function defaultTieLeg(type) {
    return {
      id: nextId(), role: 'main', shape: type === 'circular' ? 'circular' : 'rectangular',
      // Both hooks close at this vertex of the tie centerline and turn
      // into the core. 0 is a real corner, not "whichever edge is longest".
      hookCorner: 0, hookIntoCore: true,
    };
  }

  function defaultTieConfig(type) {
    return {
      id: nextId(),
      diameter: 8,
      spacingMiddle: 150,
      spacingEnd: 100,
      endZoneLength: 750,
      hook: 135,
      legs: [defaultTieLeg(type)],
    };
  }

  function defaultTieConfigs(type) {
    return [defaultTieConfig(type)];
  }

  /** Migrates an OLD single-object column.ties (pre-nested-tie-support
   *  projects) into the new array-of-configs shape, in place. Safe to call
   *  on an already-migrated column (no-op). Every module that reads
   *  column.ties should call this defensively first, the same way
   *  loadAnalysisPanel.js's ensureLoadAnalysisFields() back-fills
   *  member/loads on old saves. */
  function normalizeTies(column) {
    if (Array.isArray(column.ties)) return column;
    const old = column.ties || {};
    column.ties = [{
      id: nextId(),
      diameter: old.diameter || 8,
      spacingMiddle: old.spacingMiddle || 150,
      spacingEnd: old.spacingEnd || 100,
      endZoneLength: old.endZoneLength || 750,
      hook: old.hook || 135,
      bend: old.bend || { internalRadiusFactor: null },
      legs: [{
        id: nextId(), role: 'main',
        shape: old.shape === 'polygon-cross' ? 'rectangular' : (old.shape || 'rectangular'),
        hookCorner: 0, hookIntoCore: true,
      }],
    }];
    return column;
  }

  /** Fills in the fabrication fields older saves don't have, without
   *  touching a value the engineer already set. Safe to call often.
   *  The 3D path (column.rebar3d) is NOT filled here — RebarPath.ensure()
   *  rebuilds it from this schedule whenever the schedule changes. */
  function normalizeReinforcement(column) {
    normalizeTies(column);
    (column.bars || []).forEach((g) => {
      if (!g.ends) g.ends = defaultBarEnds();
      else {
        if (!g.ends.bottom) g.ends.bottom = 'straight';
        if (!g.ends.top) g.ends.top = 'lap-crank';
        if (!g.ends.crankSlope) g.ends.crankSlope = 6;
        if (g.ends.crankOffset === undefined) g.ends.crankOffset = null;
      }
    });
    column.ties.forEach((cfg) => {
      if (!cfg.bend) cfg.bend = { internalRadiusFactor: null };
      (cfg.legs || []).forEach((leg) => {
        if (leg.hookCorner == null) leg.hookCorner = 0;
        if (leg.hookIntoCore == null) leg.hookIntoCore = true;
      });
    });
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
      typeDefinitionId: `column.${type}`,
      profileType: type,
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
      ties: defaultTieConfigs(type),
      notes: '',
      status: 'draft', // draft | checked | warning
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
    };
    const built = deepMerge(base, overrides);
    if (overrides.ties) built.ties = overrides.ties; // array replaces wholesale — deepMerge doesn't merge arrays element-wise
    normalizeReinforcement(built);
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
    defaultTieLeg, defaultTieConfig, defaultTieConfigs, normalizeTies, normalizeReinforcement, defaultBarEnds,
  };
})(window);
