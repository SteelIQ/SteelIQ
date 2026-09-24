/**
 * Column model — Phase 1 of the new schema (see phase0-schema.md)
 * -----------------------------------------------------------------------
 * Implements exactly the schema locked in Phase 0: geometry + section +
 * longitudinalBars are FULLY modeled and resolved this phase (see
 * geometry.js's resolveLongitudinalBars). ties[] / reinforcementZones[] /
 * design.computed are present as real, correctly-shaped stub data so a
 * whole `column` object is always valid end-to-end, but their FULL
 * behaviour (auto-generated confinement zones, real code-driven splice
 * lengths, etc.) lands in Phases 2/3/5 — this file does not get replaced
 * again for those, it just gets those stubs filled in with real logic.
 *
 * barGeometry{} and validation{} from the original proposal do NOT exist
 * anywhere in this file — per Phase 0 decision 5, they're computed fresh
 * by geometry.js / the future validation engine on every read, never
 * stored. There is nothing to keep "in sync" because there's only one
 * copy of the truth.
 */
(function (global) {
  'use strict';

  let _counter = 0;
  function nextId(prefix) {
    _counter += 1;
    return `${prefix || 'id'}_${Date.now().toString(36)}_${_counter}`;
  }

  const SWATCH_COLORS = ['#FF6A3D', '#34D6C4', '#E4D34F', '#3ECF8E', '#7CA8FF', '#C77DFF', '#FF8FA3'];

  // ---------------------------------------------------------------- geometry


  const SHAPE_KEY_MAP = {
    rectangle: 'rectangular', rectangular: 'rectangular',
    square: 'square', circular: 'circular', circle: 'circular',
    polygon: 'polygon', lshape: 'lshape', tshape: 'tshape', custom: 'custom',
  };

  function normalizeShapeKey(shape) {
    if (!shape) return 'rectangular';
    const s = String(shape).toLowerCase().replace(/\s+/g, '');
    return SHAPE_KEY_MAP[s] || SHAPE_KEY_MAP[shape] || (global.App.ColumnTypes && global.App.ColumnTypes[shape] ? shape : 'rectangular');
  }

  function shapeLabel(column) {
    const key = columnShapeKey(column);
    const types = global.App.ColumnTypes || {};
    return (types[key] && types[key].label) || key;
  }

  function columnShapeKey(column) {
    if (!column) return 'rectangular';
    if (column.geometry && column.geometry.section && column.geometry.section.shape) {
      return normalizeShapeKey(column.geometry.section.shape);
    }
    if (column.type) return normalizeShapeKey(column.type);
    return 'rectangular';
  }

  function sectionFieldValue(column, key) {
    if (!column || !column.geometry) return undefined;
    if (column.geometry.section && column.geometry.section[key] != null) return column.geometry.section[key];
    // legacy flat geometry
    if (column.geometry[key] != null) return column.geometry[key];
    if (key === 'depth' && column.geometry.length != null) return column.geometry.length;
    if (key === 'width' && column.geometry.side != null) return column.geometry.side;
    return undefined;
  }

  function defaultSection(shape) {
    shape = normalizeShapeKey(shape);
    const schema = global.App.ColumnTypes[shape] || global.App.ColumnTypes.rectangular;
    const section = { shape, orientationDeg: 0 };
    schema.fields.forEach((f) => { section[f.key] = f.default; });
    return section;
  }

  function defaultGeometry(shape) {
    shape = normalizeShapeKey(shape);
    const heightField = global.App.COMMON_FIELDS.find((f) => f.key === 'height');
    const floorField = global.App.COMMON_FIELDS.find((f) => f.key === 'floorHeight');
    const coverField = global.App.COMMON_FIELDS.find((f) => f.key === 'cover');
    const height = heightField.default;
    return {
      mode: 'straight', // tapered|stepped|segmented|inclined|curved|custom reserved for Phase 7
      height,
      floorHeight: floorField.default,
      section: defaultSection(shape),
      cover: {
        nominal: coverField.default,
        top: coverField.default, bottom: coverField.default, left: coverField.default, right: coverField.default,
        type: 'nominal', // 'nominal' | 'fireRating'
      },
      axis: { start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: height } },
      orientation: { rotation: 0, inclinationX: 0, inclinationY: 0 },
    };
  }

  // ------------------------------------------------------- longitudinal bars

  function defaultLongitudinalBarGroup(overrides) {
    const base = {
      id: nextId('LB'),
      role: 'main',
      diameter: 16,
      count: 4,
      placement: 'corner',       // corner | face | middle | distributed | custom
      placementMode: 'automatic', // automatic | manual
      layer: 1,
      face: 'all',
      position: { cover: null, manualPositions: null }, // cover:null = inherit geometry.cover
      start: { position: 0, extension: 0 },
      end: { position: null, extension: 0 }, // null = column height, resolved at read time
      continuous: true,
      splice: {
        enabled: false,
        type: 'lap',            // lap | coupler | endBearing | welded | none
        position: null,         // null = auto (middle-half rule, Phase 3)
        length: null,           // null = auto-computed, Phase 3
        couplerClass: 'type1',  // type1 | type2 — only used when type==='coupler'
        staggered: true,
      },
      shape: 'straight',        // straight | cranked | custom
      bend: { enabled: false, angle: 0, radius: 0 },
    };
    return deepMerge(base, overrides || {});
  }

  // ------------------------------------------------------------------- ties
  // Phase 2: real factories for all three tie families. A tie's diameter
  // still defaults to a plain 8mm here — the CODE-DRIVEN minimum (from
  // TieRules.ordinaryTieDiameter, based on the actual longitudinal bar
  // size) is applied by generateReinforcementZones()/applyCodeDefaults()
  // once real bars exist, not hardcoded into the bare factory.
  function defaultHook(end, angle, side, zOrientation) {
    return { end, angle, side, length: null, zOrientation: zOrientation || 'all' };
  }

  function defaultHoopTie(shape, zoneIds) {
    return {
      id: nextId('TIE'),
      type: 'hoop',
      diameter: 8,
      shape: shape === 'circular' ? 'circular' : 'rectangular',
      zoneIds: zoneIds || [], // empty = applies across ALL zones (the common case — one
                              // continuous hoop schedule, spacing varies BY zone, not
                              // multiple separate hoop ties)
      path: [],
      closed: false,
      spiral: null,
      hooks: [defaultHook('A', 135, 'outward', 'all')],
      color: null,
    };
  }

  /** `path` is an ordered list of {barId, index} anchors (2+ points).
   *  `closed` loops the leg back onto path[0] instead of leaving two open
   *  hooked ends — carried forward exactly from the validated tie system. */
  function defaultCrossTie(path, closed, zoneIds) {
    return {
      id: nextId('TIE'),
      type: 'crosstie',
      diameter: 8,
      shape: 'rectangular',
      zoneIds: zoneIds || [],
      path: (path || []).filter(Boolean),
      closed: !!closed,
      spiral: null,
      hooks: closed
        ? [defaultHook('A', 135, 'outward', 'all')]
        : [defaultHook('A', 135, 'left', 'all'), defaultHook('B', 90, 'right', 'all')],
      color: null,
    };
  }

  /** Circular columns only — a continuous helix instead of discrete rings.
   *  `pitch` is the DEFAULT when a zone doesn't specify its own; real
   *  seismic detailing still wants a tighter pitch near joints even for a
   *  spiral column, which is exactly what per-zone tieSpacing already
   *  gives us for free (see resolveTies() in geometry.js — a spiral's
   *  effective pitch within a zone IS that zone's tieSpacing). */
  function defaultSpiralTie(pitch, zoneIds) {
    return {
      id: nextId('TIE'),
      type: 'spiral',
      diameter: 8,
      shape: 'circular',
      zoneIds: zoneIds || [],
      path: [],
      closed: false,
      spiral: { pitch: pitch || 75 },
      hooks: [defaultHook('A', 135, 'outward', 'all')],
      color: null,
    };
  }

  // ---------------------------------------------------- reinforcement zones
  // Phase 2: real generator, from the reinforcement-engineering-study
  // formulas (via TieRules). Produces THREE zones (confinement / middle /
  // confinement) when seismic detailing applies, or a SINGLE ordinary zone
  // when it doesn't — there is no code mandate for a tighter end zone
  // without seismic detailing, so this deliberately does not invent one.
  //
  /** `barDiameters` is a flat array of longitudinal bar diameters (mm) —
   *  deliberately NOT resolved {x,y} bar positions, so this function has
   *  zero dependency on geometry.js (only min/max diameter matter to
   *  these formulas, and column.js must never depend on geometry.js —
   *  geometry.js already depends on column.js's schema; the reverse
   *  would be a real circular dependency, not just a loading-order
   *  inconvenience). Callers typically pass
   *  `column.longitudinalBars.flatMap(g => Array(g.count).fill(g.diameter))`. */
  function generateReinforcementZones(column, barDiameters) {
    const TieRules = global.App.TieRules;
    const height = column.geometry.height;
    const s = column.geometry.section;
    const leastLateralDim = leastLateralDimension(s);
    const largerColumnDim = Math.max(leastLateralDim, largerLateralDimension(s));
    const diameters = barDiameters && barDiameters.length ? barDiameters : [16];
    const smallestBarDia = Math.min(...diameters);

    const seismicCheck = TieRules.seismicDetailingApplies(leastLateralDim);
    const warnings = [];

    if (column.design.seismicDetailingRequired && !seismicCheck.applies) {
      warnings.push(seismicCheck.reason);
    }

    if (column.design.seismicDetailingRequired && seismicCheck.applies) {
      const lo = Math.min(height / 2, TieRules.confinementLength(largerColumnDim, height));
      const confinementSpacing = TieRules.confinementTieSpacing(leastLateralDim, smallestBarDia);
      const ordinarySpacing = TieRules.ordinaryTieSpacing(leastLateralDim, smallestBarDia);
      const zones = [
        { id: nextId('ZONE'), type: 'confinement', start: 0, end: lo, tieSpacing: confinementSpacing, confinement: true, lapZone: false },
        { id: nextId('ZONE'), type: 'middle', start: lo, end: height - lo, tieSpacing: ordinarySpacing, confinement: false, lapZone: false },
        { id: nextId('ZONE'), type: 'confinement', start: height - lo, end: height, tieSpacing: confinementSpacing, confinement: true, lapZone: false },
      ];
      return { zones, warnings };
    }

    const ordinarySpacing = TieRules.ordinaryTieSpacing(leastLateralDim, smallestBarDia);
    return {
      zones: [{ id: nextId('ZONE'), type: 'middle', start: 0, end: height, tieSpacing: ordinarySpacing, confinement: false, lapZone: false }],
      warnings,
    };
  }

  /** Least lateral dimension of the section — what the ordinary-spacing
   *  and confinement-spacing formulas both call "least lateral dimension".
   *  Circular: the diameter itself (no second dimension). Everything else:
   *  the smaller of width/depth (a reasonable, code-consistent proxy for
   *  L/T shapes too — the true governing dimension for an asymmetric
   *  section is a Phase 3+ refinement once the interaction-check work
   *  needs the real principal-axis geometry anyway). */
  function leastLateralDimension(section) {
    if (section.shape === 'circular') return section.diameter;
    if (section.shape === 'square') return section.width;
    if (section.shape === 'polygon') return section.circumDiameter;
    return Math.min(section.width || 300, section.depth || 300);
  }

  function largerLateralDimension(section) {
    if (section.shape === 'circular') return section.diameter;
    if (section.shape === 'square') return section.width;
    if (section.shape === 'polygon') return section.circumDiameter;
    return Math.max(section.width || 300, section.depth || 300);
  }

  /** Applies the code-driven minimum tie diameter (TieRules.ordinaryTieDiameter)
   *  onto every hoop/spiral tie that hasn't been explicitly hand-set above
   *  that minimum — called once real bars exist (createColumn, and after
   *  migration). Never LOWERS a diameter the person already set higher.
   *  Same `barDiameters` flat-array contract as generateReinforcementZones(). */
  function applyCodeMinimumTieDiameter(ties, barDiameters) {
    const TieRules = global.App.TieRules;
    if (!barDiameters.length) return ties;
    const largestBarDia = Math.max(...barDiameters);
    const minDia = TieRules.ordinaryTieDiameter(largestBarDia);
    ties.forEach((t) => { if ((t.type === 'hoop' || t.type === 'spiral') && t.diameter < minDia) t.diameter = minDia; });
    return ties;
  }

  function barDiametersOf(longitudinalBars) {
    const out = [];
    (longitudinalBars || []).forEach((g) => { for (let i = 0; i < (g.count || 0); i++) out.push(g.diameter); });
    return out;
  }

  // ----------------------------------------------------------------- design

  function defaultDesign() {
    return {
      concreteGrade: 'M25',
      steelGrade: 'Fe500',
      designCode: global.App.DESIGN_CODES[0],
      seismicDetailingRequired: false,
      computed: {
        minimumLongitudinalSteelPercent: null,
        maximumLongitudinalSteelPercent: null,
        minimumTieDiameter: null,
        developmentLength: { tension: null, compression: null },
        lapLength: { tension: null, compression: null, directTension: null },
      },
    };
  }

  // --------------------------------------------------------------- splices

  function defaultSplices() {
    return {
      crank: { enabled: false, angle: 45, offset: 0 },
      footingDowel: { enabled: false, embedment: 600, developmentLength: null, lapWithColumnBars: null, hook: null },
    };
  }

  function defaultPlacement() {
    return {
      reference: 'concreteFace',
      barCenterOffset: { automatic: true, manual: null },
      minimumClearSpacing: 25,
      maximumLayers: 4,
      distribution: { type: 'equal', edgeOffset: 40 },
    };
  }

  // ------------------------------------------------------------------ core

  function createColumn(overrides = {}) {
    if (overrides && !isCurrentSchema(overrides) && (overrides.type || overrides.bars || overrides.concreteGrade || (overrides.geometry && !overrides.geometry.section))) {
      const migrated = migrateLegacyColumn(Object.assign({ type: 'rectangle', bars: [], geometry: {} }, overrides));
      overrides = Object.assign({}, migrated, {
        name: overrides.name || migrated.name,
        quantity: overrides.quantity != null ? overrides.quantity : migrated.quantity,
        notes: overrides.notes != null ? overrides.notes : migrated.notes,
        swatch: overrides.swatch || migrated.swatch,
      });
    }
    const shape = (overrides.geometry && overrides.geometry.section && overrides.geometry.section.shape) || 'rectangular';
    const geometry = deepMerge(defaultGeometry(shape), overrides.geometry || {});
    const longitudinalBars = (overrides.longitudinalBars && overrides.longitudinalBars.length)
      ? overrides.longitudinalBars.map((b) => defaultLongitudinalBarGroup(b))
      : [defaultLongitudinalBarGroup()];
    const design = deepMerge(defaultDesign(), overrides.design || {});
    const barDiameters = barDiametersOf(longitudinalBars);

    const columnForZones = { geometry, design };
    const { zones, warnings: zoneWarnings } = generateReinforcementZones(columnForZones, barDiameters);

    const ties = (overrides.ties && overrides.ties.length)
      ? overrides.ties
      : [defaultHoopTie(shape, [])]; // empty zoneIds = applies to every zone, including
                                     // any added later — see defaultHoopTie's own doc
    applyCodeMinimumTieDiameter(ties, barDiameters);

    const base = {
      id: nextId('col'),
      schemaVersion: 3,
      name: overrides.name || 'C1',
      quantity: overrides.quantity != null ? overrides.quantity : 1,
      geometry,
      longitudinalBars,
      ties,
      reinforcementZones: zones,
      splices: defaultSplices(),
      placement: defaultPlacement(),
      design,
      notes: '',
      status: 'draft',
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
      warnings: zoneWarnings, // e.g. "column too small for seismic detailing" — surfaced, not swallowed
    };
    const built = deepMerge(base, overrides);
    if (overrides.longitudinalBars) built.longitudinalBars = longitudinalBars;
    if (overrides.ties) built.ties = overrides.ties;
    if (overrides.reinforcementZones) built.reinforcementZones = overrides.reinforcementZones;
    installCompatAccessors(built);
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

  function cloneColumn(column) {
    return JSON.parse(JSON.stringify(column));
  }

  function suggestName(existingColumns) {
    const used = new Set(existingColumns.map((c) => c.name.toUpperCase()));
    let n = 1;
    while (used.has(`C${n}`)) n += 1;
    return `C${n}`;
  }

  // -------------------------------------------------------------- migration
  // Old app shape (pre-Phase-0): column.type ('rectangle'/'square'/...),
  // column.geometry = flat field bag (length/width/side/diameter/height/
  // clearCover...), column.bars = flat [{diameter,count,placement,
  // manualPositions}], column.ties = flat tie objects (role/shape/diameter/
  // path/hooks). This maps every one of those onto the new nested schema.

  const LEGACY_SHAPE_MAP = { square: 'square', rectangle: 'rectangular', circular: 'circular', polygon: 'polygon', lshape: 'lshape', tshape: 'tshape', custom: 'custom' };

  function migrateLegacySection(oldType, oldGeo) {
    const shape = LEGACY_SHAPE_MAP[oldType] || 'rectangular';
    const section = { shape, orientationDeg: 0 };
    switch (shape) {
      case 'square': section.width = oldGeo.side || 450; break;
      case 'rectangular': section.width = oldGeo.width || 300; section.depth = oldGeo.length || 600; break;
      case 'circular': section.diameter = oldGeo.diameter || 450; break;
      case 'polygon': section.sides = oldGeo.sides || 6; section.circumDiameter = oldGeo.circumDiameter || 500; break;
      case 'lshape':
        section.width = oldGeo.width || 600; section.depth = oldGeo.length || 600;
        section.flangeThickness1 = oldGeo.flangeThk1 || 250; section.flangeThickness2 = oldGeo.flangeThk2 || 250;
        break;
      case 'tshape':
        section.width = oldGeo.length || 600; section.depth = oldGeo.width || 600;
        section.flangeThickness = oldGeo.flangeThk || 200; section.webWidth = oldGeo.webThk || 250;
        break;
      case 'custom':
        section.width = oldGeo.boundingLength || 600; section.depth = oldGeo.boundingWidth || 600;
        if (Array.isArray(oldGeo.vertices)) section.customVertices = oldGeo.vertices;
        break;
      default: section.width = 300; section.depth = 600;
    }
    return section;
  }

  function migrateLegacyBars(oldBars, height) {
    return (oldBars || []).map((b) => defaultLongitudinalBarGroup({
      id: b.id || nextId('LB'),
      diameter: b.diameter || 16,
      count: b.count || 4,
      placement: b.placement === 'middle' ? 'distributed' : (b.placement || 'corner'),
      placementMode: b.manualPositions ? 'manual' : 'automatic',
      position: { manualPositions: b.manualPositions || null },
      end: { position: height, extension: 0 },
    }));
  }

  /** Old ties were a flat array, each carrying its OWN spacingEnd/
   *  spacingMiddle/endZoneLength — but real detailing practice has ONE
   *  governing tie schedule per column (every tie sits at the same
   *  levels), which is exactly why Phase 0 unified spacing into a single
   *  shared `reinforcementZones[]`. This uses the MAIN hoop's numbers as
   *  authoritative (it's the one that was always present and load-bearing
   *  for this decision in the old schema) and flags — not silently
   *  drops — any cross-tie whose own numbers actually differed, so a
   *  column that genuinely had two different schedules doesn't migrate
   *  with a silent, undiscoverable change to its BBS quantities. */
  function migrateLegacyTies(oldTies, height, designCode) {
    if (oldTies && !Array.isArray(oldTies)) {
      oldTies = [Object.assign({ role: 'main' }, oldTies)];
    }

    const warnings = [];
    const mainOld = (oldTies || []).find((t) => t.role === 'main');
    const isSeismic = typeof designCode === 'string' && designCode.includes('13920');

    let zones;
    if (mainOld && (mainOld.endZoneLength || mainOld.spacingEnd || mainOld.spacingMiddle)) {
      const endLen = Math.min(height / 2, mainOld.endZoneLength || 750);
      const endSpacing = mainOld.spacingEnd || 100;
      const midSpacing = mainOld.spacingMiddle || 150;
      zones = [
        { id: nextId('ZONE'), type: isSeismic ? 'confinement' : 'end', start: 0, end: endLen, tieSpacing: endSpacing, confinement: isSeismic, lapZone: false },
        { id: nextId('ZONE'), type: 'middle', start: endLen, end: height - endLen, tieSpacing: midSpacing, confinement: false, lapZone: false },
        { id: nextId('ZONE'), type: isSeismic ? 'confinement' : 'end', start: height - endLen, end: height, tieSpacing: endSpacing, confinement: isSeismic, lapZone: false },
      ];
    } else {
      zones = [{ id: nextId('ZONE'), type: 'middle', start: 0, end: height, tieSpacing: 150, confinement: false, lapZone: false }];
    }
    const zoneIds = []; // empty = applies to every zone — same "all zones" convention
                        // as defaultHoopTie/createColumn, so a migrated column behaves
                        // identically to a freshly-created one, and stays correct if
                        // zones are edited later.

    (oldTies || []).forEach((t) => {
      if (t.role !== 'main' && mainOld && (t.spacingEnd !== undefined || t.spacingMiddle !== undefined)) {
        const differs = t.spacingEnd !== mainOld.spacingEnd || t.spacingMiddle !== mainOld.spacingMiddle || t.endZoneLength !== mainOld.endZoneLength;
        if (differs) warnings.push(`Tie ${t.id} had its own spacing schedule, different from the main hoop's — migrated onto the main hoop's shared schedule; re-check its spacing if it needs to stay different.`);
      }
    });

    const ties = (oldTies || []).map((t) => ({
      id: t.id || nextId('TIE'),
      type: t.role === 'cross' ? 'crosstie' : 'hoop',
      diameter: t.diameter || 8,
      shape: t.shape || 'rectangular',
      zoneIds,
      path: (t.path || []).map((a) => ({ barId: a.groupId, index: a.indexInGroup })),
      closed: !!t.closed,
      spiral: null,
      hooks: (t.hooks || [{ end: 'A', angle: 135, side: 'outward', length: null, zOrientation: 'all' }])
        .map((h) => ({ end: h.end || 'A', angle: h.angle || 135, side: h.side || 'outward', length: h.length ?? null, zOrientation: h.zOrientation || 'all' })),
      color: t.color || null,
    }));
    return { ties: ties.length ? ties : [defaultHoopTie('rectangular', zoneIds)], zones, warnings };
  }

  function migrateLegacyColumn(old) {
    const oldGeo = old.geometry || {};
    const height = oldGeo.height || 3000;
    const section = migrateLegacySection(old.type, oldGeo);
    const { ties, zones, warnings } = migrateLegacyTies(old.ties, height, old.designCode);

    return {
      id: old.id || nextId('col'),
      name: old.name || 'C1',
      quantity: old.quantity || 1,
      geometry: {
        mode: 'straight',
        height,
        floorHeight: oldGeo.floorHeight || 3200,
        section,
        cover: { nominal: oldGeo.clearCover || 40, top: oldGeo.clearCover || 40, bottom: oldGeo.clearCover || 40, left: oldGeo.clearCover || 40, right: oldGeo.clearCover || 40, type: 'nominal' },
        axis: { start: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: height } },
        orientation: { rotation: 0, inclinationX: 0, inclinationY: 0 },
      },
      longitudinalBars: migrateLegacyBars(old.bars, height),
      ties,
      reinforcementZones: zones,
      splices: defaultSplices(),
      placement: defaultPlacement(),
      design: {
        concreteGrade: old.concreteGrade || 'M25',
        steelGrade: old.steelGrade || 'Fe500',
        designCode: old.designCode || global.App.DESIGN_CODES[0],
        seismicDetailingRequired: typeof old.designCode === 'string' && old.designCode.includes('13920'),
        computed: defaultDesign().computed,
      },
      notes: old.notes || '',
      status: old.status || 'draft',
      createdAt: old.createdAt || Date.now(),
      swatch: old.swatch || SWATCH_COLORS[0],
      warnings,
    };
  }

  /** True if `column` is already the new (Phase 0) shape — checked by the
   *  presence of `geometry.section` and `longitudinalBars`, which no
   *  legacy column ever had. */
  function isCurrentSchema(column) {
    return !!(column && column.geometry && column.geometry.section && Array.isArray(column.longitudinalBars));
  }

  /** Defensive entry point every consumer should call first, exactly like
   *  the old app's normalizeTies() convention — safe to call on an
   *  already-migrated column (no-op). */
  function normalizeColumn(column) {
    if (!column || typeof column !== 'object') return column;
    if (!isCurrentSchema(column)) {
      const migrated = migrateLegacyColumn(column);
      Object.keys(column).forEach((k) => delete column[k]);
      Object.assign(column, migrated);
    }
    if (!column.schemaVersion) column.schemaVersion = 3;
    installCompatAccessors(column);
    return column;
  }

  function installCompatAccessors(column) {
    if (!column || column.__compatInstalled) return column;
    try {
      Object.defineProperty(column, '__compatInstalled', { value: true, enumerable: false, configurable: true });
      // If a plain bars[] data property was assigned (e.g. test fixtures / patches),
      // sync it into longitudinalBars BEFORE installing the getter, or the data would be lost.
      const barsDesc = Object.getOwnPropertyDescriptor(column, 'bars');
      if (barsDesc && !barsDesc.get && Array.isArray(column.bars)) {
        column.longitudinalBars = column.bars.map((b) => defaultLongitudinalBarGroup({
          id: b.id, diameter: b.diameter, count: b.count,
          placement: b.placement === 'middle' ? 'face' : (b.placement || 'corner'),
          position: { cover: null, manualPositions: b.manualPositions || (b.position && b.position.manualPositions) || null },
          layer: b.layer || 1,
        }));
        try { delete column.bars; } catch (e) { /* ignore */ }
      }
      if (!Object.getOwnPropertyDescriptor(column, 'bars') || !Object.getOwnPropertyDescriptor(column, 'bars').get) {
        Object.defineProperty(column, 'bars', {
          enumerable: false, configurable: true,
          get() {
            return (this.longitudinalBars || []).map((g) => ({
              id: g.id, diameter: g.diameter, count: g.count,
              placement: g.placement === 'face' ? 'middle' : (g.placement || 'corner'),
              manualPositions: g.position && g.position.manualPositions ? g.position.manualPositions : null,
              layer: g.layer || 1,
            }));
          },
          set(v) {
            if (!Array.isArray(v)) return;
            this.longitudinalBars = v.map((b) => defaultLongitudinalBarGroup({
              id: b.id, diameter: b.diameter, count: b.count,
              placement: b.placement === 'middle' ? 'face' : (b.placement || 'corner'),
              position: { cover: null, manualPositions: b.manualPositions || null },
              layer: b.layer || 1,
            }));
          },
        });
      }
      const designGet = (key, fallback) => ({
        enumerable: false, configurable: true,
        get() { return (this.design && this.design[key] != null) ? this.design[key] : fallback; },
        set(v) { if (!this.design) this.design = defaultDesign(); this.design[key] = v; },
      });
      [['concreteGrade','M25'],['steelGrade','Fe500'],['designCode', (global.App.DESIGN_CODES && global.App.DESIGN_CODES[0]) || 'IS 456 : 2000']].forEach(([k,f]) => {
        if (!Object.getOwnPropertyDescriptor(column, k) || !Object.getOwnPropertyDescriptor(column, k).get) {
          Object.defineProperty(column, k, designGet(k, f));
        }
      });
      if (!Object.getOwnPropertyDescriptor(column, 'type') || !Object.getOwnPropertyDescriptor(column, 'type').get) {
        Object.defineProperty(column, 'type', {
          enumerable: false, configurable: true,
          get() {
            // Return ColumnTypes key (rectangular, square, …) — not legacy 'rectangle'
            const s = this.geometry && this.geometry.section && this.geometry.section.shape;
            return normalizeShapeKey(s || 'rectangular');
          },
          set(v) {
            const key = normalizeShapeKey(v);
            if (!this.geometry) this.geometry = defaultGeometry(key);
            if (!this.geometry.section) this.geometry.section = defaultSection(key);
            this.geometry.section.shape = key;
            // Replace section defaults for new shape fields while preserving shared dims when possible
            const schema = global.App.ColumnTypes[key];
            if (schema) {
              schema.fields.forEach((f) => {
                if (this.geometry.section[f.key] == null) this.geometry.section[f.key] = f.default;
              });
            }
          },
        });
      }
    } catch (e) { /* frozen */ }
    return column;
  }

  global.App = global.App || {};

  function normalizeTies(column) {
    if (!column) return column;
    if (column.ties && !Array.isArray(column.ties)) {
      const t0 = column.ties;
      column.ties = [{
        id: nextId('TIE'), type: 'hoop', diameter: t0.diameter || 8,
        shape: t0.shape || 'rectangular', zoneIds: [], path: [], closed: false, spiral: null,
        hooks: [{ end: 'A', angle: t0.hook || 135, side: 'outward', length: null, zOrientation: 'all' }],
        color: null,
      }];
    }
    normalizeColumn(column);
    if (!Array.isArray(column.ties)) column.ties = [defaultHoopTie('rectangular', [])];
    return column.ties;
  }
  global.App.ColumnModel = {
    createColumn, cloneColumn, suggestName, nextId,
    defaultSection, defaultGeometry, defaultLongitudinalBarGroup,
    defaultHook, defaultHoopTie, defaultCrossTie, defaultSpiralTie,
    generateReinforcementZones, applyCodeMinimumTieDiameter, barDiametersOf,
    leastLateralDimension, largerLateralDimension,
    defaultDesign, defaultSplices, defaultPlacement,
    migrateLegacyColumn, normalizeColumn, isCurrentSchema, installCompatAccessors, normalizeTies,
    normalizeShapeKey, shapeLabel, columnShapeKey, sectionFieldValue,
  };
  global.App.ColumnModel.defaultMainTie = defaultHoopTie;
})(window);