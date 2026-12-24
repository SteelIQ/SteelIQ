'use strict';
require('./_bootstrap.js');
const B = global.App.BuildingModel;
let pass = 0;
function check(label, ok) { if (!ok) throw new Error(`FAIL: ${label}`); pass += 1; }
function approx(a, b, tolerance = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tolerance; }

const model = B.createDefaultModel();
const [gf, ff] = model.storeys;
const tf = B.createStorey('Third Floor', 6000, 'TF', 3000);
model.storeys.push(tf);
check('default and added levels expose floor-to-floor height', gf.floorToFloorHeight === 3000 && tf.floorToFloorHeight === 3000);
check('normalize sorts levels and derives intermediate floor heights', B.normalizeModel({ ...model, storeys: [tf, gf, ff] }).storeys[0].id === gf.id && B.normalizeModel({ ...model, storeys: [tf, gf, ff] }).storeys[0].floorToFloorHeight === 3000);

const column = B.createElement('column', { name: 'C1', x: 0, y: 0, baseStoreyId: gf.id, topStoreyId: ff.id, width: 300, depth: 300 });
const beam = B.createElement('beam', { name: 'B1', levelStoreyId: ff.id, start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 }, width: 230, depth: 450 });
const slab = B.createElement('slab', { name: 'S1', storeyId: ff.id, corners: [{x:0,y:0,z:3000},{x:4000,y:0,z:3000},{x:4000,y:4000,z:3000},{x:0,y:4000,z:3000}], thickness: 150 });
const footing = B.createElement('footing', { name: 'F1', storeyId: gf.id, x: 0, y: 0, widthX: 1800, widthY: 1800, thickness: 500 });
model.physicalElements.push(column, beam, slab, footing);
check('storey occupancy follows vertical member base/top references', B.elementOccupiesStorey(column, model, gf.id) && !B.elementOccupiesStorey(column, model, ff.id));
check('storey occupancy follows beam and slab level references', B.elementOccupiesStorey(beam, model, ff.id) && B.elementOccupiesStorey(slab, model, ff.id));
check('footings are assigned to their referenced level', B.elementOccupiesStorey(footing, model, gf.id) && !B.elementOccupiesStorey(footing, model, ff.id));
const metrics = B.getStoreyMetrics(model, ff.id);
check('level quantity schedule counts physical elements on the selected level', metrics.total === 2 && metrics.counts.column === 0 && metrics.counts.beam === 1 && metrics.counts.slab === 1);
check('level quantity schedule includes geometry-derived area and volume totals', Number.isFinite(metrics.planAreaM2) && metrics.planAreaM2 > 0 && Number.isFinite(metrics.volumeM3) && metrics.volumeM3 > 0);

model.analytical.status = 'current';
const updated = B.updateStorey(model, ff.id, { name: 'First Floor', shortName: 'FF', elevation: 3200, floorToFloorHeight: 3600 });
check('editing a level elevation updates the level datum', approx(ff.elevation, 3200));
check('editing floor height shifts all higher levels while preserving order', approx(tf.elevation, 6800) && approx(ff.floorToFloorHeight, 3600));
check('beams and slabs stay attached to an edited level elevation', approx(beam.start.z, 3200) && approx(beam.end.z, 3200) && slab.corners.every((corner) => approx(corner.z, 3200)));
check('level editing marks generated analytical results stale', model.analytical.status === 'stale');
check('level update reports shifted upper storeys', updated.shiftedStoreyIds.includes(tf.id));

let deleteBlocked = false;
try { B.deleteStorey(model, ff.id); } catch (error) { deleteBlocked = /physical element/.test(error.message); }
check('storey deletion is blocked while physical elements still reference it', deleteBlocked);
const empty = B.createDefaultModel();
const extra = B.createStorey('Unused Floor', 6000, 'UF', 3000);
empty.storeys.push(extra);
check('empty storeys can be deleted safely', B.deleteStorey(empty, extra.id).id === extra.id && empty.storeys.length === 2);
let lastBlocked = false;
try { B.deleteStorey({ storeys: [{ id: 'only', elevation: 0 }], physicalElements: [] }, 'only'); } catch (error) { lastBlocked = /At least one storey/.test(error.message); }
check('the model cannot delete its final remaining storey', lastBlocked);
let invalidHeightBlocked = false;
try { B.createStorey('Bad', 9000, 'BAD', 0); } catch (error) { invalidHeightBlocked = /greater than zero/.test(error.message); }
check('floor-to-floor height must be positive', invalidHeightBlocked);

const legacy = B.createDefaultModel();
const legacyLevel = legacy.storeys[1];
const legacyBeam = B.createElement('beam', { name: 'Legacy beam', start: { x: 0, y: 0, z: 3000 }, end: { x: 3000, y: 0, z: 3000 }, width: 230, depth: 450 });
const legacySlab = B.createElement('slab', { name: 'Legacy slab', corners: [{x:0,y:0,z:3000},{x:3000,y:0,z:3000},{x:3000,y:3000,z:3000},{x:0,y:3000,z:3000}], thickness: 150 });
legacy.physicalElements.push(legacyBeam, legacySlab);
B.updateStorey(legacy, legacyLevel.id, { elevation: 3300, floorToFloorHeight: 3000 });
check('legacy beams without level IDs follow a matching level Z datum', approx(legacyBeam.start.z, 3300) && approx(legacyBeam.end.z, 3300));
check('legacy slabs without level IDs follow a matching level Z datum', legacySlab.corners.every((corner) => approx(corner.z, 3300)));
const legacyDelete = B.createDefaultModel();
const legacyLevelForDelete = legacyDelete.storeys[1];
legacyDelete.physicalElements.push(B.createElement('beam', { name: 'Unlinked legacy beam', start: { x: 0, y: 0, z: 3000 }, end: { x: 2500, y: 0, z: 3000 } }));
let legacyDeleteBlocked = false;
try { B.deleteStorey(legacyDelete, legacyLevelForDelete.id); } catch (error) { legacyDeleteBlocked = /occupy this level/.test(error.message); }
check('deleting a level is blocked when a legacy unlinked member occupies its elevation', legacyDeleteBlocked);

// Multi-storey quantities are allocated by floor segment instead of repeating
// the full vertical member volume on every storey it crosses.
const quantityModel = B.createDefaultModel();
const qGF = quantityModel.storeys[0], qFF = quantityModel.storeys[1];
const qTF = B.createStorey('Third Floor', 6000, 'TF', 3000);
quantityModel.storeys.push(qTF);
const qColumn = B.createElement('column', { name: 'C-Q', x: 0, y: 0, width: 300, depth: 300, baseStoreyId: qGF.id, topStoreyId: qTF.id });
const qWall = B.createElement('wall', { name: 'W-Q', start: { x: 0, y: 0, z: 0 }, end: { x: 4000, y: 0, z: 0 }, thickness: 200, baseStoreyId: qGF.id, topStoreyId: qTF.id });
const qStair = B.createElement('stair', { name: 'ST-Q', x: 0, y: 0, baseStoreyId: qGF.id, topStoreyId: qFF.id });
quantityModel.physicalElements.push(qColumn, qWall, qStair);
const qMetricsGF = B.getStoreyMetrics(quantityModel, qGF.id);
const qMetricsFF = B.getStoreyMetrics(quantityModel, qFF.id);
const qFullColumnVolume = global.App.StructuralRegistry.measure(qColumn, quantityModel).volume;
const qFullWallVolume = global.App.StructuralRegistry.measure(qWall, quantityModel).volume;
check('multi-storey column volume is divided into floor-height segments', approx(qMetricsGF.volumeM3, qMetricsFF.volumeM3) && approx(qMetricsGF.volumeM3, 0.27 + 2.4));
check('sum of per-level column and wall volumes equals the unique physical model volume', approx(qMetricsGF.volumeM3 + qMetricsFF.volumeM3, qFullColumnVolume + qFullWallVolume));
check('stair quantity is scheduled once at its base level, not duplicated at the top level', qMetricsGF.counts.stair === 1 && qMetricsFF.counts.stair === 0);
console.log(`level-aware-model-tests: ${pass} passed`);
