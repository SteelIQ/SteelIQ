/**
 * SlabModel — shared slab schedule definitions and per-panel instance data.
 * Geometry/material defaults are shared by a schedule; panel loads, supports,
 * reinforcement and results belong to each linked physical slab instance.
 */
(function (global) {
  'use strict';
  let sequence = 0;
  const id = (prefix = 'slab') => `${prefix}_${Date.now().toString(36)}_${(++sequence).toString(36)}`;
  const clone = value => JSON.parse(JSON.stringify(value == null ? {} : value));
  const merge = (target, source) => {
    Object.keys(source || {}).forEach(key => {
      const value = source[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') merge(target[key], value);
      else if (value !== undefined) target[key] = value;
    });
    return target;
  };
  const swatches = ['#3a9d91', '#d38a42', '#728ad7', '#b779a7', '#77a65e', '#c76d5c'];

  function defaults(profileType) {
    const key = profileType || 'solid-two-way';
    const def = global.App.StructuralTypes && global.App.StructuralTypes.get(`slab.${key}`);
    const p = def ? global.App.StructuralTypes.defaults(def) : { thickness: 150 };
    return Object.assign({
      spanX: 4000, spanY: 5000, clearSpanX: 3770, clearSpanY: 4770,
      supportWidthX: 230, supportWidthY: 230, thickness: 150,
      dropPanelThickness: 450, dropPanelRatio: 0.35,
      ribDepth: 250, ribWidth: 125, ribSpacing: 600,
      ribSpacingX: 600, ribSpacingY: 600,
      openingArea: 0, edgeCantileverX: 0, edgeCantileverY: 0,
      panelRotation: 0, columnSizeX: 450, columnSizeY: 450,
      columnReaction: 0, columnReactionMx: 0, columnReactionMy: 0,
      effectiveFlangeWidth: 1000,
    }, p);
  }
  function defaultMaterials() {
    return { concreteGrade: 'M25', steelGrade: 'Fe500', concreteUnitWeight: 25, aggregateSize: 20, exposure: 'moderate', nominalCover: 20 };
  }
  function defaultLoads() {
    return {
      includeSelfWeight: true,
      floorFinish: 1.0,
      ceilingServices: 0.25,
      partitionLoad: 1.0,
      superimposedDead: 0,
      liveLoad: 3.0,
      roofWaterproofing: 0,
      windPressure: 0,
      seismicPressure: 0,
      loadCases: [
        { id: id('slc'), type: 'DL', label: 'Dead load', factor: 1, intensity: 2.25 },
        { id: id('slc'), type: 'LL', label: 'Live load', factor: 1, intensity: 3.0 },
      ],
    };
  }
  function defaultSupports() {
    return {
      action: 'auto', cantileverFixedEdge: 'auto',
      xMinus: 'simply-supported', xPlus: 'simply-supported',
      yMinus: 'simply-supported', yPlus: 'simply-supported',
      edgeBeamIds: { xMinus: null, xPlus: null, yMinus: null, yPlus: null },
      columnSizeX: 450, columnSizeY: 450, columnReaction: 0,
      interiorColumn: true, dropPanelProvided: false,
    };
  }
  function defaultReinforcement() {
    return {
      mainX: { diameter: 10, spacing: 150, auto: true },
      mainY: { diameter: 10, spacing: 200, auto: true },
      topX: { enabled: true, diameter: 10, spacing: 150, supportBandRatio: 0.25 },
      topY: { enabled: true, diameter: 10, spacing: 150, supportBandRatio: 0.25 },
      distribution: { diameter: 8, spacing: 200, auto: true },
      temperature: { enabled: false, diameter: 8, spacing: 200 },
      extraColumnStrip: { enabled: false, diameter: 12, spacing: 150, bandWidthRatio: 0.25 },
      extraMidStrip: { enabled: false, diameter: 10, spacing: 200 },
    };
  }
  function defaultDetailing() {
    return {
      clearCover: 20, barBendDiameterFactor: 4, hookExtensionFactor: 12,
      endAnchorage: 'straight', hookAngle: 90, lapLengthFactor: 50,
      alternateBarCurtailment: false, topBarsContinuous: true,
      edgeBarCount: 2, constructionJoint: 'none', notes: '',
    };
  }
  function normalizeSlab(slab) {
    if (!slab || typeof slab !== 'object') throw new TypeError('Slab record must be an object.');
    const profile = slab.profileType || slab.type || 'solid-two-way';
    const def = global.App.StructuralTypes && global.App.StructuralTypes.get(`slab.${profile}`);
    slab.profileType = def ? def.key : 'solid-two-way';
    slab.typeDefinitionId = def ? def.id : 'slab.solid-two-way';
    slab.type = slab.profileType;
    slab.geometry = merge(defaults(slab.profileType), slab.geometry || slab.sectionParameters || {});
    slab.materials = merge(defaultMaterials(), slab.materials || {});
    slab.loads = merge(defaultLoads(), slab.loads || {});
    slab.supports = merge(defaultSupports(), slab.supports || {});
    slab.supports.edgeBeamIds = merge(defaultSupports().edgeBeamIds, slab.supports.edgeBeamIds || {});
    slab.reinforcement = merge(defaultReinforcement(), slab.reinforcement || {});
    slab.detailing = merge(defaultDetailing(), slab.detailing || {});
    slab.designCode = slab.designCode || 'IS 456 : 2000';
    slab.story = slab.story || 'First Floor';
    slab.quantity = Math.max(1, Number(slab.quantity) || 1);
    slab.status = slab.status || 'draft';
    slab.notes = slab.notes || '';
    slab.lastAnalysis = slab.lastAnalysis || null;
    slab.lastDesign = slab.lastDesign || null;
    slab.lastBbs = slab.lastBbs || null;
    slab.lastCalculatedAt = slab.lastCalculatedAt || null;
    slab.instanceResults = slab.instanceResults && typeof slab.instanceResults === 'object' ? slab.instanceResults : {};
    slab.createdAt = slab.createdAt || Date.now();
    slab.swatch = slab.swatch || swatches[Math.floor(Math.random() * swatches.length)];
    return slab;
  }
  function createSlab(overrides = {}) {
    const profileType = overrides.profileType || overrides.type || 'solid-two-way';
    return normalizeSlab(merge({
      id: id(), name: overrides.name || 'S1', quantity: 1,
      profileType, type: profileType, typeDefinitionId: `slab.${profileType}`,
      geometry: defaults(profileType), materials: defaultMaterials(), loads: defaultLoads(),
      supports: defaultSupports(), reinforcement: defaultReinforcement(), detailing: defaultDetailing(),
      designCode: 'IS 456 : 2000', story: 'First Floor', notes: '', status: 'draft',
      lastAnalysis: null, lastDesign: null, lastBbs: null, lastCalculatedAt: null,
      instanceResults: {}, createdAt: Date.now(), swatch: swatches[Math.floor(Math.random() * swatches.length)],
    }, overrides));
  }
  function suggestName(slabs) {
    const used = new Set((slabs || []).map(s => String(s.name || '').toUpperCase()));
    let i = 1; while (used.has(`S${i}`)) i++;
    return `S${i}`;
  }
  function instanceData(definition) {
    return {
      loads: clone(definition.loads), supports: clone(definition.supports),
      reinforcement: clone(definition.reinforcement), detailing: clone(definition.detailing),
      results: null, status: 'not-calculated', sourceRevision: 0,
    };
  }
  function cloneSlab(slab) { return clone(slab); }
  global.App = global.App || {};
  global.App.SlabModel = { createSlab, normalizeSlab, cloneSlab, defaults, defaultMaterials, defaultLoads, defaultSupports, defaultReinforcement, defaultDetailing, instanceData, suggestName, nextId: id, clone };
})(window);
