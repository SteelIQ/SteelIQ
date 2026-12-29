/**
 * Stair model
 * -----------------------------------------------------------------------
 * Plain-data factory for one staircase entry (mirrors modules/column/column.js).
 * Holds data + identity only — geometry, loads, design, BBS and drawing all
 * read this shape from their own modules.
 *
 * Shape:
 *   geometry      floor height, riser/tread, widths, thicknesses, landings
 *   materials     grades, cover, unit weight, span condition
 *   loads         live / finish / extra dead (kN/m² on plan)
 *   reinforcement main / distribution / top bar diameter + spacing (auto|manual)
 *   detailing     bend pin factor, anchorage type, top-bar end detail
 */
(function (global) {
  'use strict';

  let _counter = 0;
  function nextId() {
    _counter += 1;
    return `stair_${Date.now().toString(36)}_${_counter}`;
  }

  const SWATCH_COLORS = ['#FF6A3D', '#34D6C4', '#E4D34F', '#3ECF8E', '#7CA8FF', '#C77DFF', '#FF8FA3'];

  function defaultGeometry(type) {
    const isStraight = type === 'straight';
    return {
      floorHeight: isStraight ? 1800 : 3000, // finished floor to finished floor (a single flight is limited to ~12 risers)
      riserTarget: 150,         // target riser; actual = floorHeight / round(floorHeight / riserTarget)
      tread: 250,               // going
      stairWidth: 1200,         // flight width (clear)
      waistThickness: 200,      // waist slab thickness, perpendicular to slope
      landingThickness: 200,    // landing slab thickness
      bottomLandingLength: 0,   // support c/c → first riser (horizontal, along span)
      topLandingLength: isStraight ? 1000 : 0, // last riser → top support c/c
      midLandingLength: 1200,   // dogleg: landing depth along flight (c/c to far support). Quarter: forced = stairWidth
      wellGap: 100,             // dogleg: gap between the two flights in plan
      bearing: 230,             // support width (beam / wall) at every support
      splitMode: 'auto',        // auto | manual (how risers split between flights)
      risersFlight1: 10,        // used when splitMode = manual
      turn: 'left',             // left | right (plan mirror for 2-flight layouts)
    };
  }

  function defaultMaterials() {
    return {
      concreteGrade: 'M25',
      steelGrade: 'Fe500',
      clearCover: 20,
      sideCover: 25,
      unitWeight: 25,           // kN/m³ reinforced concrete
      spanCondition: 'simply',  // simply | continuous
    };
  }

  function defaultLoads() {
    return { liveLoad: 3.0, finishLoad: 1.0, extraDead: 0 };
  }

  function defaultReinforcement() {
    return {
      mainDia: 12, mainAuto: true, mainSpacing: 150,
      distDia: 8, distAuto: true, distSpacing: 200,
      topDia: 10, topAuto: true, topSpacing: 200,
      topExtentAuto: true, topExtentFactor: 0.15,
    };
  }

  function defaultDetailing() {
    return {
      endAnchorage: 'straight',   // straight | bend90 (bottom bars at supports)
      topBarEnd: 'bend90',        // bend90 | straight (top bars into supports)
      includeTopDistribution: true,
      bendPinFactor: 3,           // internal pin dia = factor × bar dia (IS 2502: 3φ HYSD)
    };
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

  /** Back-fills any field an older save (or a hand-edited import) is
   *  missing, without touching a value the engineer already set. Safe to
   *  call on every render, same contract as normalizeReinforcement() for
   *  columns. */
  function normalizeStair(stair) {
    const type = global.App.StairTypes[stair.type] ? stair.type : 'dogleg';
    stair.type = type;
    stair.geometry = deepMerge(defaultGeometry(type), stair.geometry || {});
    stair.materials = deepMerge(defaultMaterials(), stair.materials || {});
    stair.loads = deepMerge(defaultLoads(), stair.loads || {});
    stair.reinforcement = deepMerge(defaultReinforcement(), stair.reinforcement || {});
    stair.detailing = deepMerge(defaultDetailing(), stair.detailing || {});
    if (!stair.usage) stair.usage = 'residential';
    if (!stair.designCode) stair.designCode = global.App.DESIGN_CODES[0];
    if (!stair.quantity || stair.quantity < 1) stair.quantity = 1;
    if (stair.story == null) stair.story = '';
    if (stair.notes == null) stair.notes = '';
    if (!stair.status) stair.status = 'draft';
    return stair;
  }

  function createStair(overrides = {}) {
    const type = overrides.type || 'dogleg';
    const base = {
      id: nextId(),
      name: overrides.name || 'S1',
      quantity: 1,
      type,
      usage: 'residential',
      designCode: global.App.DESIGN_CODES[0],
      story: '',
      geometry: defaultGeometry(type),
      materials: defaultMaterials(),
      loads: defaultLoads(),
      reinforcement: defaultReinforcement(),
      detailing: defaultDetailing(),
      notes: '',
      status: 'draft',
      createdAt: Date.now(),
      swatch: SWATCH_COLORS[Math.floor(Math.random() * SWATCH_COLORS.length)],
    };
    const built = deepMerge(base, overrides);
    return normalizeStair(built);
  }

  function cloneStair(stair) {
    return JSON.parse(JSON.stringify(stair));
  }

  /** Next unused name in an S1, S2, S3... sequence. */
  function suggestName(existing) {
    const used = new Set(existing.map((s) => s.name.toUpperCase()));
    let n = 1;
    while (used.has(`S${n}`)) n += 1;
    return `S${n}`;
  }

  global.App = global.App || {};
  global.App.StairModel = {
    createStair, cloneStair, normalizeStair, suggestName, nextId,
    defaultGeometry, defaultMaterials, defaultLoads, defaultReinforcement, defaultDetailing,
  };
})(window);
