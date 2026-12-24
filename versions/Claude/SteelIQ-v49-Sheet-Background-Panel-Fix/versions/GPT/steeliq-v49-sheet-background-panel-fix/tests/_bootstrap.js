/** Shared setup so any suite can run on its own: `node tests/<name>-tests.js`.
 *  Idempotent — safe to require from run-all.js and from individual suites. */
'use strict';
global.window = global.window || global;
global.App = global.App || {};
global.App.DESIGN_CODES = global.App.DESIGN_CODES || ['IS 456 : 2000', 'IS 13920 : 2016', 'ACI 318', 'Eurocode 2'];
if (!global.localStorage) {
  const store = new Map();
  global.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
}
const load = (p) => require('../' + p);
[
  'core/eventbus.js', 'core/storage.js',
  'modules/column/columnTypes.js', 'modules/structural/structuralTypes.js', 'modules/column/loads.js', 'modules/column/column.js',
  'modules/stair/stairTypes.js', 'modules/stair/stair.js', 'modules/stair/stairGeometry.js',
  'modules/beam/beam.js', 'modules/footing/footing.js', 'modules/slab/slab.js', 'modules/wall/wall.js',
  'modules/building/buildingModel.js', 'modules/building/structuralRegistry.js', 'modules/building/projectTemplates.js',
].forEach(load);
