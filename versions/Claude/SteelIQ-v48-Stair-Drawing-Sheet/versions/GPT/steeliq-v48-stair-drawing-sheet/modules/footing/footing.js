/**
 * FootingModel — shared foundation schedule definitions and per-instance data.
 * Geometry/material/detailing are shared by schedule type; axial actions,
 * geotechnical inputs and calculation results remain independent per footing.
 */
(function (global) {
  'use strict';
  let sequence = 0;
  const id = (prefix='foot') => `${prefix}_${Date.now().toString(36)}_${(++sequence).toString(36)}`;
  const clone = value => JSON.parse(JSON.stringify(value));
  const merge = (target, source) => {
    Object.keys(source || {}).forEach(key => {
      const value = source[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && target[key] && typeof target[key] === 'object') merge(target[key], value);
      else if (value !== undefined) target[key] = value;
    });
    return target;
  };
  const swatches = ['#2f9d91','#d18a3b','#788fd8','#bb75a5','#74a65c','#c56e58'];

  function defaults(profileType) {
    const definition = global.App.StructuralTypes && global.App.StructuralTypes.get(`footing.${profileType || 'isolated-rectangular'}`);
    const p = definition ? global.App.StructuralTypes.defaults(definition) : { widthX:1800,widthY:2400,thickness:500 };
    return {
      widthX:Number(p.widthX)||1800, widthY:Number(p.widthY)||2400, thickness:Number(p.thickness)||500,
      topWidthX:Number(p.topWidthX)||600, topWidthY:Number(p.topWidthY)||600, edgeThickness:Number(p.edgeThickness)||250,
      stepWidthX:Number(p.stepWidthX)||1500, stepWidthY:Number(p.stepWidthY)||1500, stepThickness:Number(p.stepThickness)||250,
      endWidthX:Number(p.endWidthX)||Number(p.widthX)||1800,
      pileCount:Number(p.pileCount)||4, pileDiameter:Number(p.pileDiameter)||450,
      pedestalX:450, pedestalY:300, pedestalHeight:300,
      columnX:300, columnY:450, columnOffsetX:0, columnOffsetY:0,
      embedmentDepth:1500, rotation:0, supportSpacing:2600, wallThickness:250, raftColumnsX:3, raftColumnsY:3, raftEdgeOffset:1200,
    };
  }
  function defaultSoil() {
    return { allowableBearingPressure:200, bearingBasis:'gross', soilUnitWeight:18, embedmentDepth:1.5, surcharge:0, groundwaterDepth:10, frictionCoefficient:0.45, allowablePileCompression:600, allowablePileTension:0, settlementLimit:25 };
  }
  function defaultLoads(profileType) {
    const isCombined = String(profileType || '').startsWith('combined-');
    const spacing = 2600;
    const columnLoads = isCombined ? [
      { id:id('fc'), label:'C1', x:0, y:-spacing/2, positionIndex:0, axial:0, mx:0, my:0 },
      { id:id('fc'), label:'C2', x:0, y: spacing/2, positionIndex:1, axial:0, mx:0, my:0 },
    ] : [];
    return {
      includeSelfWeight:true,
      cases:[
        { id:id('fl'), type:'DL', label:'Dead load', axial:0, mx:0, my:0, hx:0, hy:0, columns:clone(columnLoads) },
        { id:id('fl'), type:'LL', label:'Live load', axial:0, mx:0, my:0, hx:0, hy:0, columns:clone(columnLoads) },
      ],
    };
  }
  function defaultReinforcement() {
    return {
      bottomX:{diameter:12,spacing:150,auto:true}, bottomY:{diameter:12,spacing:150,auto:true},
      topX:{enabled:false,diameter:12,spacing:200}, topY:{enabled:false,diameter:12,spacing:200},
      columnDowels:{enabled:true,diameter:16,count:4,developmentLength:600},
      pileTies:{diameter:20,countX:2,countY:2},
    };
  }
  function defaultDetailing() {
    return { clearCover:50, barBendDiameterFactor:4, hookExtensionFactor:12, bottomBarHook:'90', dowelProjection:600, lapLength:800, edgeDistance:75 };
  }
  function normalizeLoadCase(loadCase) {
    const c = Object.assign({ id:id('fl'), type:'DL', label:'Dead load', axial:0, mx:0, my:0, hx:0, hy:0, columns:[] }, loadCase || {});
    ['axial','mx','my','hx','hy'].forEach(k => { c[k] = Number.isFinite(Number(c[k])) ? Number(c[k]) : 0; });
    c.columns = Array.isArray(c.columns) ? c.columns.map((item, i) => ({
      id:item.id || id('fc'), label:item.label || `Column ${i+1}`, x:Number(item.x)||0, y:Number(item.y)||0,
      axial:Number(item.axial)||0, mx:Number(item.mx)||0, my:Number(item.my)||0,
      positionIndex:item.positionIndex==null?null:Number(item.positionIndex),
    })) : [];
    return c;
  }
  function normalizeFooting(footing) {
    if (!footing || typeof footing !== 'object') throw new TypeError('Footing record must be an object.');
    const profile = footing.profileType || footing.type || 'isolated-rectangular';
    const def = global.App.StructuralTypes && global.App.StructuralTypes.get(`footing.${profile}`);
    footing.profileType = def ? def.key : 'isolated-rectangular';
    footing.typeDefinitionId = def ? def.id : 'footing.isolated-rectangular';
    footing.type = footing.profileType;
    footing.geometry = merge(defaults(footing.profileType), footing.geometry || footing.sectionParameters || {});
    footing.materials = merge({ concreteGrade:'M25', steelGrade:'Fe500', unitWeight:25, clearCover:50, aggregateSize:20 }, footing.materials || {});
    footing.soil = merge(defaultSoil(), footing.soil || {});
    footing.loads = merge(defaultLoads(footing.profileType), footing.loads || {});
    footing.loads.cases = Array.isArray(footing.loads.cases) ? footing.loads.cases.map(normalizeLoadCase) : defaultLoads(footing.profileType).cases;
    if (String(footing.profileType).startsWith('combined-')) {
      const spacing = Number(footing.geometry.supportSpacing) || 2600;
      footing.loads.cases.forEach(c => {
        if (!c.columns.length) c.columns = [
          { id:id('fc'), label:'C1', x:0, y:-spacing/2, positionIndex:0, axial:0, mx:0, my:0 },
          { id:id('fc'), label:'C2', x:0, y: spacing/2, positionIndex:1, axial:0, mx:0, my:0 },
        ];
        c.columns.forEach((col,i) => { if (col.positionIndex != null) col.y = (Number(col.positionIndex)===0 ? -1 : 1) * spacing/2; });
      });
    }
    footing.reinforcement = merge(defaultReinforcement(), footing.reinforcement || {});
    footing.detailing = merge(defaultDetailing(), footing.detailing || {});
    footing.designCode = footing.designCode || (global.App.DESIGN_CODES && global.App.DESIGN_CODES[0]) || 'IS 456 : 2000';
    footing.story = footing.story || 'Foundation'; footing.notes = footing.notes || '';
    footing.quantity = Math.max(1, Number(footing.quantity) || 1);
    footing.status = footing.status || 'draft';
    footing.geometry.embedmentDepth = Number(footing.geometry.embedmentDepth) || Number(footing.soil.embedmentDepth)*1000 || 1500;
    if (!footing.createdAt) footing.createdAt = Date.now();
    if (!footing.swatch) footing.swatch = swatches[Math.floor(Math.random()*swatches.length)];
    return footing;
  }
  function createFooting(overrides={}) {
    const profileType = overrides.profileType || overrides.type || 'isolated-rectangular';
    const base = {
      id:id('footing'), name:overrides.name || 'F1', quantity:1, profileType, type:profileType,
      typeDefinitionId:`footing.${profileType}`, geometry:defaults(profileType),
      materials:{concreteGrade:'M25',steelGrade:'Fe500',unitWeight:25,clearCover:50,aggregateSize:20},
      soil:defaultSoil(), loads:defaultLoads(profileType), reinforcement:defaultReinforcement(), detailing:defaultDetailing(),
      designCode:(global.App.DESIGN_CODES&&global.App.DESIGN_CODES[0])||'IS 456 : 2000', story:'Foundation', notes:'', status:'draft', createdAt:Date.now(),
      swatch:swatches[Math.floor(Math.random()*swatches.length)],
    };
    const built = merge(base, overrides);
    built.profileType=profileType; built.type=profileType; built.typeDefinitionId=`footing.${profileType}`;
    return normalizeFooting(built);
  }
  function cloneFooting(footing) { return clone(footing); }
  function suggestName(footings) {
    const used = new Set((footings||[]).map(f=>String(f.name||'').toUpperCase()));
    let i=1; while(used.has(`F${i}`))i++; return `F${i}`;
  }
  function instanceData(definition) {
    return { loads:clone(definition.loads), soil:clone(definition.soil), reinforcement:clone(definition.reinforcement), detailing:clone(definition.detailing), results:null, status:'not-calculated', sourceRevision:0 };
  }
  global.App=global.App||{};
  global.App.FootingModel={createFooting,normalizeFooting,cloneFooting,suggestName,defaults,defaultSoil,defaultLoads,defaultReinforcement,defaultDetailing,normalizeLoadCase,instanceData,nextId:id};
})(window);
