/**
 * WallModel — RCC structural-wall schedule definitions.
 * Geometry is shared by a schedule. Factored actions, reinforcement and results
 * are copied to each linked physical wall instance and remain independently editable.
 */
(function (global) {
  'use strict';
  let sequence = 0;
  const nextId = (prefix = 'wall') => `${prefix}_${Date.now().toString(36)}_${(++sequence).toString(36)}`;
  const clone = value => JSON.parse(JSON.stringify(value == null ? {} : value));
  function merge(target, source) {
    Object.keys(source || {}).forEach(key => {
      const value = source[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') merge(target[key], value);
      else if (value !== undefined) target[key] = value;
    });
    return target;
  }
  const swatches = ['#4c91a8', '#8b7bc7', '#478f7c', '#bd8a4e', '#a56f8b', '#6488b8'];
  function defaults(profileType) {
    const key = profileType || 'shear';
    const p = global.App.StructuralTypes && global.App.StructuralTypes.defaults(global.App.StructuralTypes.get(`wall.${key}`)) || {};
    return Object.assign({ length: 4000, height: 3000, thickness: 200, clearHeight: 2800, effectiveDepthRatio: 0.8, boundaryLength: 500, openings: [] }, p);
  }
  function defaultMaterials() {
    return { concreteGrade: 'M30', fck: 30, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'moderate', nominalCover: 25 };
  }
  function defaultLoads() {
    return { cases: [{ id: nextId('wlc'), label: 'ULS envelope · enter factored actions', combination: 'User-defined ULS', Pu: 0, Vu: 0, Mu: 0, Mout: 0, Vout: 0 }], positivePu: 'compression' };
  }
  function defaultReinforcement() {
    return {
      curtains: 2,
      vertical: { diameter: 12, spacing: 150 },
      horizontal: { diameter: 10, spacing: 100 },
      boundary: { enabled: true, length: 500, barsPerEnd: 4, diameter: 16, tieDiameter: 10, tieSpacing: 100, confiningLength: 600 },
      openingTrim: { enabled: true, diameter: 12, barsEachSide: 2, extension: 300 }
    };
  }
  function defaultDetailing() {
    return { clearCover: 25, lapLengthFactor: 50, lapLocation: 'staggered-middle-third', verticalStarterEmbedment: 600, topAnchorage: 'hook-12d', horizontalEndAnchorage: '90-degree-return', tieBendFactor: 4, constructionJoint: 'roughened', notes: '' };
  }
  function normalizeWall(wall) {
    if (!wall || typeof wall !== 'object') throw new TypeError('Wall record must be an object.');
    const profile = wall.profileType || wall.type || 'shear';
    const def = global.App.StructuralTypes && global.App.StructuralTypes.get(`wall.${profile}`);
    wall.profileType = def ? def.key : 'shear';
    wall.typeDefinitionId = def ? def.id : 'wall.shear';
    wall.type = wall.profileType;
    wall.geometry = merge(defaults(wall.profileType), wall.geometry || wall.sectionParameters || {});
    wall.materials = merge(defaultMaterials(), wall.materials || {});
    wall.loads = merge(defaultLoads(), wall.loads || {});
    wall.reinforcement = merge(defaultReinforcement(), wall.reinforcement || {});
    wall.detailing = merge(defaultDetailing(), wall.detailing || {});
    wall.geometry.openings = Array.isArray(wall.geometry.openings) ? wall.geometry.openings : [];
    wall.loads.cases = Array.isArray(wall.loads.cases) && wall.loads.cases.length ? wall.loads.cases : defaultLoads().cases;
    wall.designCode = wall.designCode || 'IS 456 : 2000 + IS 13920 : 2016';
    wall.story = wall.story || 'Ground → First';
    wall.quantity = Math.max(1, Number(wall.quantity) || 1);
    wall.status = wall.status || 'draft';
    wall.notes = wall.notes || '';
    wall.lastAnalysis = wall.lastAnalysis || null;
    wall.lastDesign = wall.lastDesign || null;
    wall.lastBbs = wall.lastBbs || null;
    wall.lastCalculatedAt = wall.lastCalculatedAt || null;
    wall.createdAt = wall.createdAt || Date.now();
    wall.swatch = wall.swatch || swatches[Math.floor(Math.random() * swatches.length)];
    return wall;
  }
  function createWall(overrides = {}) {
    const profileType = overrides.profileType || overrides.type || 'shear';
    return normalizeWall(merge({
      id: nextId(), name: overrides.name || 'SW1', quantity: 1, profileType, type: profileType,
      typeDefinitionId: `wall.${profileType}`, geometry: defaults(profileType), materials: defaultMaterials(),
      loads: defaultLoads(), reinforcement: defaultReinforcement(), detailing: defaultDetailing(),
      designCode: 'IS 456 : 2000 + IS 13920 : 2016', story: 'Ground → First', notes: '', status: 'draft',
      lastAnalysis: null, lastDesign: null, lastBbs: null, lastCalculatedAt: null, createdAt: Date.now(),
      swatch: swatches[Math.floor(Math.random() * swatches.length)]
    }, overrides));
  }
  function suggestName(walls) {
    const used = new Set((walls || []).map(w => String(w.name || '').toUpperCase()));
    let i = 1; while (used.has(`SW${i}`)) i++;
    return `SW${i}`;
  }
  function instanceData(definition) {
    return { loads: clone(definition.loads), reinforcement: clone(definition.reinforcement), detailing: clone(definition.detailing), results: null, status: 'not-calculated', sourceRevision: 0 };
  }
  global.App = global.App || {};
  global.App.WallModel = { createWall, normalizeWall, cloneWall: clone, defaults, defaultMaterials, defaultLoads, defaultReinforcement, defaultDetailing, instanceData, suggestName, nextId, clone };
})(window);
