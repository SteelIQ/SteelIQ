'use strict';
require('./_bootstrap.js');
// The base v37 snap engine is supplied by the parent project at integration
// time. These focused tests mock its prepared segment context so this overlay's
// pure inference behaviour can be verified independently.
const mockSnap = {
  prepare(model, elevation) {
    const segments = [];
    (model.physicalElements || []).forEach((element) => {
      if (element.type === 'beam' && element.start && element.end && Number(element.start.z) === Number(elevation)) {
        segments.push({ a: element.start, b: element.end, sourceId: element.id });
      }
    });
    return { segments };
  },
  buildCandidates() { return []; },
};
global.App.BuildingSnap = mockSnap;
require('../modules/building/inferenceGuides.js');

const Inference = global.App.BuildingInference;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log('FAIL: ' + label); }
}
function near(a, b, tolerance = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tolerance; }

const model = {
  grids: { x: [], y: [] },
  storeys: [{ id: 'gf', elevation: 0 }, { id: 'l1', elevation: 3000 }],
  physicalElements: [
    { id: 'B-H', type: 'beam', start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 } },
    { id: 'B-V', type: 'beam', start: { x: 6000, y: -2000, z: 3000 }, end: { x: 6000, y: 2000, z: 3000 } },
  ],
};

const anchor = { x: 1000, y: 1000, z: 3000 };
const cursor = { x: 3000, y: 1250, z: 3000 };
const base = []; 
const all = Inference.enrichCandidates(model, cursor, [anchor], base, { snapNodes: true, snapGrid: false });

const xAxis = all.find((item) => item.guide && item.guide.type === 'axis-x');
const yAxis = all.find((item) => item.guide && item.guide.type === 'axis-y');
check('X-axis lock preserves the picked Y coordinate and has red guide metadata', !!xAxis && near(xAxis.point.y, anchor.y) && xAxis.guide.color === 0xe05252);
check('Y-axis lock preserves the picked X coordinate and has green guide metadata', !!yAxis && near(yAxis.point.x, anchor.x) && yAxis.guide.color === 0x32a875);

const parallel = all.find((item) => item.guide && item.guide.type === 'parallel' && item.sourceId === 'B-H');
check('parallel inference projects onto a line through the anchor parallel to a horizontal member', !!parallel && near(parallel.point.y, anchor.y) && parallel.guide.label === 'PARALLEL');

const perpendicular = all.find((item) => item.guide && item.guide.type === 'perpendicular' && item.sourceId === 'B-H');
check('perpendicular inference projects onto the normal through the anchor', !!perpendicular && near(perpendicular.point.x, anchor.x) && perpendicular.guide.label.includes('90°'));

const extensionModel = {
  grids: { x: [], y: [] },
  storeys: model.storeys,
  physicalElements: [{ id: 'B1', type: 'beam', start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 } }],
};
const extensionCursor = { x: 4800, y: 30, z: 3000 };
const extensionBase = []; 
const extensionAll = Inference.enrichCandidates(extensionModel, extensionCursor, [anchor], extensionBase, { snapNodes: true, snapGrid: false });
const extension = extensionAll.find((item) => item.guide && item.guide.type === 'extension' && item.sourceId === 'B1');
check('member endpoint extension creates a finite candidate beyond the original edge', !!extension && near(extension.point.x, 4800) && extension.guide.lines.length === 2);

const baseline = [{ x: 1000, y: 1000, z: 3000 }, { x: 5000, y: 1000, z: 3000 }];
const thirdPoint = { x: 5000, y: 2500, z: 3000 };
const baselineBase = []; 
const baselineAll = Inference.enrichCandidates({ grids: { x: [], y: [] }, storeys: [], physicalElements: [] }, thirdPoint, baseline, baselineBase, { snapNodes: false, snapGrid: false });
const thirdPerp = baselineAll.find((item) => item.guide && item.guide.type === 'perpendicular' && item.sourceId === '__placement-baseline__');
check('third-point selection infers perpendicularity to the first two picked points', !!thirdPerp && near(thirdPerp.point.x, 5000) && near(thirdPerp.point.y, 2500));

const untouched = Inference.enrichCandidates(model, cursor, [], base, { snapNodes: true, snapGrid: false });
check('inference layer is inert before the first point is picked', untouched === base);

console.log(`Building inference guide tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
