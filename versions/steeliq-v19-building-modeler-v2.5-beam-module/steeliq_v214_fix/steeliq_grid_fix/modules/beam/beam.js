/**
 * BeamModel — plain-data model for a reinforced-concrete beam design definition.
 *
 * A beam definition (B1, B2...) is shared by any number of physical beam
 * instances in the Building Modeler. Per-instance loads and analysis settings
 * live on the physical element; section/material/reinforcement defaults live
 * on the design definition.
 */
(function (global) {
  'use strict';

  let counter = 0;
  function nextId() {
    counter += 1;
    return `beam_${Date.now().toString(36)}_${counter.toString(36)}`;
  }
  function loadId() { return `bl_${Date.now().toString(36)}_${(++counter).toString(36)}`; }

  const BAR_DIAMETERS = [8, 10, 12, 16, 20, 25, 28, 32, 36, 40];
  const SWATCHES = ['#FF6A3D', '#34D6C4', '#E4D34F', '#3ECF8E', '#7CA8FF', '#C77DFF', '#FF8FA3'];

  function deepMerge(target, source) {
    Object.keys(source || {}).forEach((key) => {
      const value = source[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') deepMerge(target[key], value);
      else if (value !== undefined) target[key] = value;
    });
    return target;
  }

  function defaultSection(profileType) {
    const types = global.App.StructuralTypes;
    const id = `beam.${profileType || 'rectangular'}`;
    return types ? types.defaults(id) : { width: 230, depth: 450 };
  }

  function defaultGeometry(profileType) {
    const p = defaultSection(profileType);
    return {
      spanLength: 6000,
      supportWidthLeft: 230,
      supportWidthRight: 230,
      clearCover: 30,
      effectiveFlangeWidth: Number(p.flangeWidth) || 900,
      sectionParameters: p,
    };
  }

  function defaultLoads() {
    return {
      includeSelfWeight: true,
      cases: [
        { id: loadId(), type: 'DL', label: 'Dead Load', udl: 0, partialLoads: [], pointLoads: [] },
        { id: loadId(), type: 'LL', label: 'Live Load', udl: 0, partialLoads: [], pointLoads: [] },
      ],
    };
  }

  function defaultAnalysis() {
    return {
      supportCondition: 'simply-supported',
      supportPositions: [0, 6000],
      meshSegmentsPerSpan: 24,
      includeSelfWeight: true,
      deflectionLimit: 250,
    };
  }

  function defaultReinforcement() {
    return {
      bottom: { auto: true, diameter: 16, count: 2 },
      top: { auto: true, diameter: 12, count: 2 },
      stirrups: { auto: true, diameter: 8, legs: 2, supportSpacing: 100, midSpacing: 150, supportZoneLength: 1000 },
      sideFace: { enabled: false, diameter: 10, spacing: 200 },
    };
  }

  function defaultDetailing() {
    return {
      clearCover: 30,
      endAnchorage: 'straight',
      hookAngle: 135,
      bendPinFactor: 4,
      topSupportExtensionFactor: 0.25,
      bottomBarContinuous: true,
      stirrupEndZoneFactor: 2,
      seismicDuctileDetailing: false,
    };
  }

  function normalizeLoadCase(item) {
    const c = Object.assign({ id: loadId(), type: 'DL', label: 'Dead Load', udl: 0, partialLoads: [], pointLoads: [] }, item || {});
    c.udl = Number(c.udl) || 0;
    c.partialLoads = Array.isArray(c.partialLoads) ? c.partialLoads.map((p) => ({ id: p.id || loadId(), start: Number(p.start) || 0, end: Number(p.end) || 0, intensity: Number(p.intensity) || 0 })) : [];
    c.pointLoads = Array.isArray(c.pointLoads) ? c.pointLoads.map((p) => ({ id: p.id || loadId(), position: Number(p.position) || 0, magnitude: Number(p.magnitude) || 0 })) : [];
    return c;
  }

  function normalizeBeam(beam) {
    if (!beam || typeof beam !== 'object') throw new TypeError('Beam record must be an object.');
    const profile = beam.profileType || beam.type || 'rectangular';
    const definition = global.App.StructuralTypes && global.App.StructuralTypes.get(`beam.${profile}`);
    beam.profileType = definition ? definition.key : 'rectangular';
    beam.typeDefinitionId = definition ? definition.id : 'beam.rectangular';
    beam.type = beam.profileType;
    beam.geometry = deepMerge(defaultGeometry(beam.profileType), beam.geometry || {});
    beam.geometry.sectionParameters = deepMerge(defaultSection(beam.profileType), beam.geometry.sectionParameters || beam.sectionParameters || {});
    beam.materials = deepMerge({ concreteGrade: 'M25', steelGrade: 'Fe500', unitWeight: 25, clearCover: 30, aggregateSize: 20 }, beam.materials || {});
    beam.loads = deepMerge(defaultLoads(), beam.loads || {});
    beam.loads.cases = Array.isArray(beam.loads.cases) ? beam.loads.cases.map(normalizeLoadCase) : defaultLoads().cases;
    beam.analysis = deepMerge(defaultAnalysis(), beam.analysis || {});
    beam.analysis.supportCondition = ['simply-supported', 'fixed-fixed', 'cantilever-left', 'propped-cantilever', 'continuous'].includes(beam.analysis.supportCondition) ? beam.analysis.supportCondition : 'simply-supported';
    beam.analysis.supportPositions = (Array.isArray(beam.analysis.supportPositions) ? beam.analysis.supportPositions : [0, Number(beam.geometry.spanLength) || 6000])
      .map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const span=Number(beam.geometry.spanLength)||6000;
    if (beam.analysis.supportPositions.length < 2 || (beam.analysis.supportCondition!=='continuous' && beam.analysis.supportPositions.length===2 && Math.abs(beam.analysis.supportPositions[0])<1e-6 && Math.abs(beam.analysis.supportPositions[1]-6000)<1e-6 && Math.abs(span-6000)>1e-6)) beam.analysis.supportPositions = [0, span];
    beam.reinforcement = deepMerge(defaultReinforcement(), beam.reinforcement || {});
    beam.detailing = deepMerge(defaultDetailing(), beam.detailing || {});
    beam.designCode = beam.designCode || (global.App.DESIGN_CODES && global.App.DESIGN_CODES[0]) || 'IS 456 : 2000';
    beam.story = beam.story || '';
    beam.notes = beam.notes || '';
    beam.status = beam.status || 'draft';
    beam.quantity = Math.max(1, Number(beam.quantity) || 1);
    if (!beam.createdAt) beam.createdAt = Date.now();
    if (!beam.swatch) beam.swatch = SWATCHES[Math.floor(Math.random() * SWATCHES.length)];
    return beam;
  }

  function createBeam(overrides = {}) {
    const profileType = overrides.profileType || overrides.type || 'rectangular';
    const section = defaultSection(profileType);
    const base = {
      id: nextId(), name: overrides.name || 'B1', quantity: 1,
      type: profileType, profileType, typeDefinitionId: `beam.${profileType}`,
      geometry: defaultGeometry(profileType),
      materials: { concreteGrade: 'M25', steelGrade: 'Fe500', unitWeight: 25, clearCover: 30, aggregateSize: 20 },
      loads: defaultLoads(), analysis: defaultAnalysis(), reinforcement: defaultReinforcement(),
      detailing: defaultDetailing(), designCode: (global.App.DESIGN_CODES && global.App.DESIGN_CODES[0]) || 'IS 456 : 2000',
      story: '', notes: '', status: 'draft', createdAt: Date.now(),
      swatch: SWATCHES[Math.floor(Math.random() * SWATCHES.length)],
    };
    base.geometry.sectionParameters = section;
    const built = deepMerge(base, overrides);
    built.profileType = profileType;
    built.type = profileType;
    built.typeDefinitionId = `beam.${profileType}`;
    if (overrides.loads && Array.isArray(overrides.loads.cases)) built.loads.cases = overrides.loads.cases.map(normalizeLoadCase);
    if (!overrides.analysis || !Array.isArray(overrides.analysis.supportPositions)) built.analysis.supportPositions=[0,Number(built.geometry.spanLength)||6000];
    return normalizeBeam(built);
  }

  function cloneBeam(beam) { return JSON.parse(JSON.stringify(beam)); }

  function suggestName(beams) {
    const used = new Set((beams || []).map((item) => String(item.name).toUpperCase()));
    let i = 1;
    while (used.has(`B${i}`)) i += 1;
    return `B${i}`;
  }

  function cloneLoads(loads) {
    return JSON.parse(JSON.stringify(loads || defaultLoads()));
  }

  function instanceLoads(beam) {
    return {
      loads: cloneLoads(beam.loads),
      analysis: JSON.parse(JSON.stringify(beam.analysis)),
      reinforcement: JSON.parse(JSON.stringify(beam.reinforcement)),
      detailing: JSON.parse(JSON.stringify(beam.detailing)),
      results: null,
      status: 'not-calculated',
      sourceRevision: 0,
    };
  }

  global.App = global.App || {};
  global.App.BeamModel = {
    createBeam, cloneBeam, normalizeBeam, suggestName, nextId, loadId,
    defaultGeometry, defaultLoads, defaultAnalysis, defaultReinforcement, defaultDetailing,
    normalizeLoadCase, cloneLoads, instanceLoads, BAR_DIAMETERS,
  };
})(window);
