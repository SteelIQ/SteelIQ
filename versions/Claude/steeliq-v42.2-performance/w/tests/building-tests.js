/**
 * Building Modeler data-layer regression tests.
 * Run as part of node tests/run-all.js.
 */
'use strict';

global.window = global;
global.App = global.App || {};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/building/buildingModel.js');

const B = global.App.BuildingModel;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
function approx(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol; }

{
  const model = B.createDefaultModel();
  check('default building model has schema version', model.schemaVersion === B.SCHEMA_VERSION);
  check('default building model has three X grids', model.grids.x.length === 3);
  check('default building model has three Y grids', model.grids.y.length === 3);
  check('default building model has ground and first floor levels', model.storeys.length === 2);
  check('default model begins without physical elements', model.physicalElements.length === 0);
}

{
  const model = B.createDefaultModel();
  const gx = model.grids.x[0], gy = model.grids.y[0];
  const gf = model.storeys[0], ff = model.storeys[1];
  const column = B.createElement('column', {
    name: 'C1', x: gx.position, y: gy.position, gridXId: gx.id, gridYId: gy.id,
    baseStoreyId: gf.id, topStoreyId: ff.id, width: 300, depth: 450,
  });
  const beam = B.createElement('beam', {
    name: 'B1', start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 }, width: 230, depth: 450,
  });
  const slab = B.createElement('slab', {
    name: 'S1', thickness: 150, storeyId: ff.id,
    corners: [{ x: 0, y: 0, z: 3000 }, { x: 4000, y: 0, z: 3000 }, { x: 4000, y: 4000, z: 3000 }, { x: 0, y: 4000, z: 3000 }],
  });
  model.physicalElements.push(column, beam, slab);
  model.revision = 3;
  const analytical = B.generateAnalytical(model);
  check('one column creates one frame member', analytical.members.filter((m) => m.type === 'column').length === 1);
  check('one beam creates one frame member', analytical.members.filter((m) => m.type === 'beam').length === 1);
  check('one slab creates one shell element', analytical.shells.length === 1);
  check('column and beam share an analytical joint at their intersection', analytical.members[0].nodeIds[1] === analytical.members[1].nodeIds[0]);
  check('analytical nodes are deduplicated by global coordinates', analytical.nodes.length === 5);
  check('slab shell has four corner node references', analytical.shells[0].nodeIds.length === 4);
  check('analytical model records source revision', analytical.sourceRevision === 3);
  check('shared node maps back to multiple physical members', analytical.nodes.some((n) => n.physicalElementIds.length > 1));
}

{
  const model = B.createDefaultModel();
  model.physicalElements.push(B.createElement('beam', {
    name: 'B-zero', start: { x: 0, y: 0, z: 3000 }, end: { x: 0, y: 0, z: 3000 }, width: 230, depth: 450,
  }));
  check('validation catches zero-length beams', B.validate(model).some((i) => i.code === 'ZERO_LENGTH_BEAM'));
  check('normal default grid and storey template has no duplicate-coordinate errors', !B.validate(B.createDefaultModel()).some((i) => i.severity === 'error'));
}

{
  const source = B.createDefaultModel();
  source.viewMode = 'overlay';
  source.physicalElements.push(B.createElement('column', {
    name: 'C-normalized', x: 0, y: 0, baseStoreyId: source.storeys[0].id,
    topStoreyId: source.storeys[1].id, width: 300, depth: 450,
  }));
  const normalized = B.normalizeModel(JSON.parse(JSON.stringify(source)));
  check('normalization preserves model elements', normalized.physicalElements.length === 1);
  check('normalization preserves selected model view', normalized.viewMode === 'overlay');
  check('normalization supplies analytical arrays', Array.isArray(normalized.analytical.nodes) && Array.isArray(normalized.analytical.shells));
  check('normalization supplies foundation reference array', Array.isArray(normalized.analytical.foundations));
  check('legacy schema version migrates forward', normalized.schemaVersion === B.SCHEMA_VERSION);
  check('analytical schema version is normalized', normalized.analytical.schemaVersion === B.SCHEMA_VERSION);
}

{
  const source = B.createDefaultModel();
  source.schemaVersion = 1;
  source.analytical.schemaVersion = 1;
  source.analytical.status = 'current';
  source.physicalElements.push(B.createElement('column', {
    name: 'C-legacy', x: 0, y: 0, baseStoreyId: source.storeys[0].id,
    topStoreyId: source.storeys[1].id, width: 300, depth: 450,
  }));
  const migrated = B.normalizeModel(source);
  check('legacy analytical snapshot is marked stale for regeneration', migrated.analytical.status === 'stale');
}


{
  const model = B.createDefaultModel();
  const gf = model.storeys[0], ff = model.storeys[1];
  const wall = B.createElement('wall', {
    name: 'SW1', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 },
    baseStoreyId: gf.id, topStoreyId: ff.id, thickness: 200,
  });
  const footing = B.createElement('footing', {
    name: 'F1', x: 0, y: 0, widthX: 1800, widthY: 1800, thickness: 500, storeyId: gf.id,
  });
  model.physicalElements.push(wall, footing);
  model.revision = 7;
  const analytical = B.generateAnalytical(model);
  check('shear wall generates an analytical shell', analytical.shells.some((s) => s.type === 'wall' && s.physicalElementId === wall.id));
  check('isolated footing generates a foundation reference', analytical.foundations.length === 1 && analytical.foundations[0].physicalElementId === footing.id);
  check('wall shell has four vertical surface nodes', analytical.shells[0].nodeIds.length === 4);
  check('footing reference has four plan corner nodes', analytical.foundations[0].nodeIds.length === 4);
  check('new wall and footing geometries validate', B.validate(model).filter((i) => i.severity === 'error').length === 0);
  check('invalid zero-thickness footing is rejected', B.validate({ ...model, physicalElements: [{ ...footing, thickness: 0 }] }).some((i) => i.code === 'INVALID_FOOTING_GEOMETRY'));
}

console.log(`Building Modeler tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
