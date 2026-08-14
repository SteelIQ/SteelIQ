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
   * Tie data model — ONE FLAT ARRAY, exactly like column.bars.
   * -----------------------------------------------------------------------
   * column.ties is a flat array of standalone tie OBJECTS. Each tie is its
   * own addable/removable entity in the Properties Panel ("+ Add Tie"),
   * the same way a bar GROUP is — there is no more config/leg nesting.
   *
   * Every tie:
   *   id
   *   role            'main' (the closed perimeter hoop restraining every
   *                    corner bar — every column needs at least one) or
   *                    'cross' (a straight leg between specific internal
   *                    bars — IS 456 Cl. 26.5.3.2(c))
   *   shape           'rectangular' | 'circular' — only meaningful for a
   *                    'main' tie; ignored for 'cross'
   *   diameter, spacingMiddle, spacingEnd, endZoneLength
   *                    own placement schedule per tie — a cross-tie is no
   *                    longer forced to share its main hoop's spacing
   *   path            ordered list of bar anchors {groupId, indexInGroup}
   *                    this tie's leg passes through — resolved against
   *                    Geometry.resolveBars() at render/calc time, NOT
   *                    baked coordinates, so a tie stays attached to
   *                    "that bar" even if the column is later resized.
   *                    Empty ([]) for 'main' — its path is implicitly the
   *                    whole perimeter, nothing to pick. At least 2
   *                    anchors for 'cross' (open leg through/around those
   *                    bars in order; >2 supported for a custom multi-bar
   *                    wrap, e.g. a diamond tie).
   *   hooks[]          one entry per open end of the leg. A closed 'main'
   *                    hoop has exactly one loose tail end -> length 1.
   *                    A 'cross' leg is open at both ends -> length 2
   *                    ('A' = path[0], 'B' = path[last]). Each hook:
   *                      end            'A' | 'B'
   *                      angle          90 | 135 | 180 (deg)
   *                      side           main: 'inward' | 'outward'
   *                                       (relative to the section centroid)
   *                                     cross: 'left' | 'right'
   *                                       (relative to the leg's own A->B
   *                                       direction of travel)
   *                      length         explicit override in mm, or null
   *                                     to keep DevLap.hookLength(dia,angle)
   *                      zOrientation   'top' | 'bottom' — which face of
   *                                     the column this hook end points
   *                                     toward; used only by the 3D view.
   */
  function defaultHook(end, angle, side, zOrientation) {
    return { end, angle, side, length: null, zOrientation };
  }

  function defaultMainTie(type) {
    return {
      id: nextId(),
      role: 'main',
      shape: type === 'circular' ? 'circular' : 'rectangular',
      diameter: 8,
      spacingMiddle: 150,
      spacingEnd: 100,
      endZoneLength: 750,
      path: [],
      hooks: [defaultHook('A', 135, 'outward', 'top')],
    };
  }

  function defaultCrossTie(anchorA, anchorB) {
    return {
      id: nextId(),
      role: 'cross',
      shape: 'rectangular',
      diameter: 8,
      spacingMiddle: 150,
      spacingEnd: 100,
      endZoneLength: 750,
      path: [anchorA, anchorB].filter(Boolean),
      hooks: [
        defaultHook('A', 135, 'left', 'top'),
        defaultHook('B', 90, 'right', 'bottom'),
      ],
    };
  }

  function defaultTies(type) {
    return [defaultMainTie(type)];
  }

  /** Migrates OLDER column.ties shapes into the current flat-array shape,
   *  in place. Handles both generations:
   *    - oldest: a single scalar object ({diameter, spacingMiddle, ...})
   *    - previous: an array of CONFIGS, each holding a `legs[]` array
   *  Safe to call on an already-migrated column (no-op). Every module
   *  that reads column.ties should call this defensively first, the same
   *  way loadAnalysisPanel.js's ensureLoadAnalysisFields() back-fills
   *  member/loads on old saves. */
  function normalizeTies(column) {
    const current = column.ties;

    // Already flat + current-shape (has `role` on every entry) — no-op.
    if (Array.isArray(current) && current.every((t) => t && (t.role === 'main' || t.role === 'cross'))) {
      return column;
    }

    // Previous generation: array of configs, each with legs[].
    if (Array.isArray(current) && current.some((c) => Array.isArray(c.legs))) {
      const flat = [];
      current.forEach((config) => {
        const dia = config.diameter || 8;
        const hookDeg = config.hook || 135;
        (config.legs || []).forEach((leg) => {
          if (leg.role === 'main') {
            flat.push({
              id: leg.id || nextId(),
              role: 'main',
              shape: leg.shape === 'polygon-cross' ? 'rectangular' : (leg.shape || 'rectangular'),
              diameter: dia,
              spacingMiddle: config.spacingMiddle || 150,
              spacingEnd: config.spacingEnd || 100,
              endZoneLength: config.endZoneLength || 750,
              path: [],
              hooks: [defaultHook('A', hookDeg, 'outward', 'top')],
            });
          } else if (leg.role === 'cross') {
            flat.push({
              id: leg.id || nextId(),
              role: 'cross',
              shape: 'rectangular',
              diameter: dia,
              spacingMiddle: config.spacingMiddle || 150,
              spacingEnd: config.spacingEnd || 100,
              endZoneLength: config.endZoneLength || 750,
              path: [leg.anchorA, leg.anchorB].filter(Boolean),
              hooks: [
                defaultHook('A', hookDeg, 'left', 'top'),
                defaultHook('B', hookDeg === 135 ? 90 : 135, 'right', 'bottom'),
              ],
            });
          }
        });
      });
      column.ties = flat.length ? flat : defaultTies();
      return column;
    }

    // Oldest generation: a single scalar tie object (or missing entirely).
    const old = current || {};
    column.ties = [{
      id: nextId(),
      role: 'main',
      shape: old.shape === 'polygon-cross' ? 'rectangular' : (old.shape || 'rectangular'),
      diameter: old.diameter || 8,
      spacingMiddle: old.spacingMiddle || 150,
      spacingEnd: old.spacingEnd || 100,
      endZoneLength: old.endZoneLength || 750,
      path: [],
      hooks: [defaultHook('A', old.hook || 135, 'outward', 'top')],
    }];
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
      bars: [
        { id: nextId(), diameter: 16, count: 4, placement: 'corner', manualPositions: null },
      ],
      ties: defaultTies(type),
      notes: '',
      status: 'draft', // draft | checked | warning
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
    };
    const built = deepMerge(base, overrides);
    if (overrides.ties) built.ties = overrides.ties; // array replaces wholesale — deepMerge doesn't merge arrays element-wise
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
    defaultHook, defaultMainTie, defaultCrossTie, defaultTies, normalizeTies,
  };
})(window);