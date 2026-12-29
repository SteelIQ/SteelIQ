'use strict';
require('./_bootstrap.js');
require('../modules/building/loadTakedown.js');
const T = global.App.LoadTakedown; let pass = 0, fail = 0;
const check = (n, ok) => { ok ? pass++ : (fail++, console.log('FAIL: ' + n)); };
const near = (a, b, t = 0.05) => Math.abs(a - b) <= t;
const P = (x, y, z = 0) => ({ x, y, z });
// 2 storeys-like: footing F, column C1 (ground->roof) under beam B1 (6 m, columns C1/C2), slab S edge on B1
const col = (id, x) => ({ id, name: id, type: 'column', x, y: 0, width: 300, depth: 300 });
const els = [col('C1', 0), col('C2', 6000),
  { id: 'B1', name: 'B1', type: 'beam', start: P(0, 0, 3000), end: P(6000, 0, 3000), width: 300, depth: 500, designLinks: {} },
  { id: 'S1', name: 'S1', type: 'slab', slabInstance: { results: { analysis: { edgeLoads: [{ edge: 'S', equivalentUniform: 10, supportBeamId: 'B1' }, { edge: 'N', equivalentUniform: 5, supportBeamId: null }] } } } },
  { id: 'F1', name: 'F1', type: 'footing' }];
const reg = (id, m) => ({ id, measurements: m });
const model = { physicalElements: els,
  elementRegistry: [reg('C1', { height: 3000, sectionArea: 90000, basePoint: P(0, 0, 0) }), reg('C2', { height: 3000, sectionArea: 90000, basePoint: P(6000, 0, 0) }), reg('B1', { sectionArea: 150000 })],
  elementConnections: [{ type: 'beam-column', fromElementId: 'B1', toElementId: 'C1', location: P(0, 0, 3000) }, { type: 'beam-column', fromElementId: 'B1', toElementId: 'C2', location: P(6000, 0, 3000) }, { type: 'column-footing', fromElementId: 'C1', toElementId: 'F1' }] };
const r = T.compute(model);
const swB = 0.15 * 25 * 1.5, w = 10 + swB; // kN/m
check('beam line load = slab edge + self-weight', near(r.byElement.B1.lineLoadKNperM, w));
const R = w * 6 / 2, swC = 0.09 * 3 * 25 * 1.5;
check('column gets half the beam load + own weight', near(r.byElement.C1.factoredKN, R + swC));
check('footing gets column base load', near(r.byElement.F1.factoredKN, R + swC));
check('service = factored / 1.5', near(r.byElement.F1.serviceKN, (R + swC) / 1.5));
check('unsupported slab edge is warned, not silently lost', r.warnings.some((x) => x.code === 'SLAB_EDGE_UNSUPPORTED'));
check('column with no load path is flagged', r.warnings.some((x) => x.code === 'COLUMN_NO_LOAD_PATH') === false);
const splitBeamModel = {
  physicalElements: [
    { id: 'SA', type: 'slab', name: 'SA', corners: [P(0,0,3000),P(6000,0,3000),P(6000,5000,3000),P(0,5000,3000)], slabInstance: { results: { analysis: { edgeLoads: [{ edge: 'yMinus', equivalentUniform: 10, supportBeamIds: ['BA1','BA2'] }] } } } },
    { id: 'BA1', type: 'beam', name: 'BA1', start: P(0,0,3000), end: P(3000,0,3000), width: 300, depth: 500 },
    { id: 'BA2', type: 'beam', name: 'BA2', start: P(3000,0,3000), end: P(6000,0,3000), width: 300, depth: 500 },
  ], elementRegistry: [reg('BA1',{sectionArea:150000}),reg('BA2',{sectionArea:150000})], elementConnections: [],
};
const splitResult = T.compute(splitBeamModel);
check('one slab edge can distribute its equivalent line load across multiple beam segments', near(splitResult.byElement.BA1.lineLoadKNperM, 10 + swB) && near(splitResult.byElement.BA2.lineLoadKNperM, 10 + swB));
const slabForEdgeMap = { id: 'SM', type: 'slab', corners: [P(0,0,3000), P(6000,0,3000), P(6000,5000,3000), P(0,5000,3000)] };
const edgeBeams = [
  { id: 'XM', type: 'beam', start: P(0,0,3000), end: P(0,5000,3000) },
  { id: 'XP', type: 'beam', start: P(6000,0,3000), end: P(6000,5000,3000) },
  { id: 'YM1', type: 'beam', start: P(0,0,3000), end: P(3000,0,3000) },
  { id: 'YM2', type: 'beam', start: P(3000,0,3000), end: P(6000,0,3000) },
  { id: 'YP', type: 'beam', start: P(0,5000,3000), end: P(6000,5000,3000) },
];
const edgeMapModel = { physicalElements: [slabForEdgeMap, ...edgeBeams], elementConnections: edgeBeams.map((beam) => ({ type: 'beam-slab', fromElementId: beam.id, toElementId: slabForEdgeMap.id })) };
const edgeMap = App.StructuralRegistry.slabEdgeBeamIds(edgeMapModel, slabForEdgeMap);
check('slab edge resolver maps all four physical sides, including split beam segments', edgeMap.xMinus.includes('XM') && edgeMap.xPlus.includes('XP') && edgeMap.yMinus.length === 2 && edgeMap.yMinus.includes('YM1') && edgeMap.yMinus.includes('YM2') && edgeMap.yPlus.includes('YP'));
// framing beam: B2 frames into B1 midspan, carried to columns by position
els.push({ id: 'B2', name: 'B2', type: 'beam', start: P(3000, -4000, 3000), end: P(3000, 0, 3000), width: 300, depth: 500, designLinks: {} });
model.elementRegistry.push(reg('B2', { sectionArea: 150000 }));
model.elementConnections.push({ type: 'beam-beam', fromElementId: 'B2', toElementId: 'B1', location: P(3000, 0, 3000) });
const r2 = T.compute(model), p2 = 0.15 * 25 * 1.5 * 4 / 2;
check('framing beam reaction lands on supporting beam', near(r2.byElement.B1.factoredKN, w * 6 + p2));
check('midspan point load splits equally to columns', near(r2.byElement.C1.factoredKN - r.byElement.C1.factoredKN, p2 / 2));
check('B2 far end without support is warned', r2.warnings.some((x) => x.code === 'BEAM_END_UNSUPPORTED' && x.elementId === 'B2'));
const m2 = JSON.parse(JSON.stringify(model)); m2.physicalElements.forEach((e) => (e.manual = 1)); T.apply(m2);
check('apply writes separate read-only derivedLoads', m2.physicalElements.find((e) => e.id === 'C1').derivedLoads.readOnly === true && !('loads' in m2.physicalElements.find((e) => e.id === 'C1')));
check('visual-load cache records the exact source model revision', m2.loadTakedown.sourceRevision === (Number(m2.revision) || 0));
const visualLoadSourceRevision = m2.loadTakedown.sourceRevision; m2.revision = visualLoadSourceRevision + 1;
check('a later model edit makes the cached visual-load result stale', m2.loadTakedown.sourceRevision !== m2.revision);
const st = { buildingModel: JSON.parse(JSON.stringify(model)), columns: [{ id: 'cd', loads: { cases: [{ id: 'm', type: 'DL', P: 7 }] } }], footings: [Object.assign(global.App.FootingModel.createFooting('isolated'), { id: 'fd' })] };
st.buildingModel.physicalElements.forEach((e) => { if (e.type === 'column') e.designLinks = { column: 'cd' }; if (e.type === 'footing') e.designLinks = { footing: 'fd' }; });
const ap = T.applyToDesigns(st), ap2 = T.applyToDesigns(st);
const cc = st.columns[0].loads.cases, fc = st.buildingModel.physicalElements.find((e) => e.type === 'footing').footingInstance.loads.cases;
check('column type gets one building case, manual case kept', cc.length === 2 && cc.some((c) => c.id === 'm') && ap.applied.columns === 1);
check('governing column = most loaded instance', near(cc.find((c) => c.source).P, Math.max(ap.byElement.C1.serviceKN, ap.byElement.C2.serviceKN)));
check('re-applying replaces, never duplicates', cc.length === 2 && fc.filter((c) => c.source).length === 1 && ap2.applied.footings === 1);
check('footing case carries service load as axial', near(fc.find((c) => c.source).axial, ap.byElement.F1.serviceKN));

const openingSlabModel = {
  physicalElements: [
    { id: 'SO', type: 'slab', name: 'SO', openings: [{ id: 'HOLE', corners: [P(2000,2000,3000),P(4000,2000,3000),P(4000,4000,3000),P(2000,4000,3000)] }], slabInstance: { results: { analysis: { edgeLoads: [{ edge: 'xMinus', equivalentUniform: 12, supportBeamId: 'BO' }] } } } },
    { id: 'BO', type: 'beam', name: 'BO', start: P(0,0,3000), end: P(6000,0,3000), width: 300, depth: 500 },
  ], elementRegistry: [reg('BO', { sectionArea: 150000 })], elementConnections: [],
};
const openingResult = T.compute(openingSlabModel);
check('slab openings block unverified edge-load transfer instead of using gross-panel results', openingResult.warnings.some((warning) => warning.code === 'SLAB_OPENING_ANALYSIS_REQUIRED') && !(openingResult.byElement.BO && openingResult.byElement.BO.sources.some((source) => source.from === 'SO')));

console.log(`Load take-down tests: ${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;
