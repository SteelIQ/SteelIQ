/** Project lifecycle and data-rich structural template checks. */
'use strict';
global.window = global;
global.App = { DESIGN_CODES: ['IS 456 : 2000', 'IS 800 : 2007'] };
const memoryStore = new Map();
global.localStorage = {
  getItem: (key) => memoryStore.has(key) ? memoryStore.get(key) : null,
  setItem: (key, value) => memoryStore.set(key, value),
  removeItem: (key) => memoryStore.delete(key),
};
require('./_bootstrap.js');
require('../core/state.js');
require('../modules/building/loadTakedown.js');
require('../modules/building/placementCommands.js');

const state = global.App.state;
state._scheduleSave = function () {};
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}

const catalogue = App.ProjectTemplates.list();
const ids = catalogue.map((item) => item.id);
check('template catalogue contains exactly three new project models', ids.length === 3 && ['residential-apartment-g5','commercial-office-g10','institutional-campus-g4'].every((id) => ids.includes(id)));
check('all previous template IDs have been removed', !['empty-building','residential-g1','residential-g3','rcc-core-tower-g8','institutional-block-g4'].some((id) => ids.includes(id)));

function verifyTemplate(id, expected) {
  const data = App.ProjectTemplates.create(id);
  const model = data.buildingModel;
  const physical = model.physicalElements;
  const count = (type) => physical.filter((element) => element.type === type).length;
  const quantities = (items) => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const typeIds = {
    column: new Set(data.columns.map((item) => item.id)),
    beam: new Set(data.beams.map((item) => item.id)),
    footing: new Set(data.footings.map((item) => item.id)),
    slab: new Set(data.slabs.map((item) => item.id)),
    wall: new Set(data.walls.map((item) => item.id)),
    stair: new Set(data.stairs.map((item) => item.id)),
  };
  check(`${id}: all six module schedules are populated`, data.columns.length > 0 && data.stairs.length > 0 && data.beams.length > 0 && data.footings.length > 0 && data.slabs.length > 0 && data.walls.length > 0);
  check(`${id}: structural grid and level count match the model definition`, model.grids.x.length === 5 && model.grids.y.length === 4 && model.storeys.length === expected.levels && data.templateSummary.bays === '4 × 3');
  check(`${id}: physical element counts match expected complex model`, count('column') === expected.columns && count('beam') === expected.beams && count('footing') === expected.footings && count('slab') === expected.slabs && count('wall') === expected.walls && count('stair') === expected.stairs && physical.length === expected.total);
  check(`${id}: schedule quantities exactly match physical model instances`, quantities(data.columns) === count('column') && quantities(data.beams) === count('beam') && quantities(data.footings) === count('footing') && quantities(data.slabs) === count('slab') && quantities(data.walls) === count('wall') && quantities(data.stairs) === count('stair'));
  check(`${id}: every physical design element links to a live module schedule`, ['column', 'beam', 'footing', 'slab', 'wall', 'stair'].every((type) => physical.filter((element) => element.type === type).every((element) => element.designLinks && typeIds[type].has(element.designLinks[type]))));
  check(`${id}: template IDs are unique across physical elements`, new Set(physical.map((element) => element.id)).size === physical.length);
  check(`${id}: physical grid references point to actual grids`, physical.filter((element) => element.gridXId).every((element) => model.grids.x.some((grid) => grid.id === element.gridXId)) && physical.filter((element) => element.gridYId).every((element) => model.grids.y.some((grid) => grid.id === element.gridYId)));
  check(`${id}: physical materials resolve to the model material catalogue`, physical.every((element) => !element.materialId || model.materials.concrete.some((material) => material.id === element.materialId)) && physical.every((element) => !element.reinforcementMaterialId || model.materials.reinforcement.some((material) => material.id === element.reinforcementMaterialId)));
  check(`${id}: staircase schedules include dog-leg and quarter-turn configurations`, data.stairs.some((stair) => stair.type === 'dogleg') && data.stairs.some((stair) => stair.type === 'quarter'));
  check(`${id}: design code and template metadata are recorded`, data.project.designCode === 'IS 456 : 2000' && data.templateSummary.physicalElements === physical.length && data.templateSummary.modules.length === 6);
  return data;
}

const residential = verifyTemplate('residential-apartment-g5', { levels: 8, columns: 140, beams: 186, footings: 20, slabs: 72, walls: 20, stairs: 11, total: 449 });
const commercial = verifyTemplate('commercial-office-g10', { levels: 12, columns: 220, beams: 310, footings: 20, slabs: 120, walls: 32, stairs: 19, total: 721 });
const institutional = verifyTemplate('institutional-campus-g4', { levels: 7, columns: 120, beams: 155, footings: 20, slabs: 60, walls: 17, stairs: 9, total: 381 });
check('template creation returns fresh physical IDs on every call', residential.buildingModel.physicalElements[0].id !== App.ProjectTemplates.create('residential-apartment-g5').buildingModel.physicalElements[0].id);

state.createNewProject(residential);
check('loading the residential model populates every design schedule in project state', state.project.name === residential.project.name && state.columns.length === 3 && state.stairs.length === 3 && state.beams.length === 2 && state.footings.length === 2 && state.slabs.length === 2 && state.walls.length === 3);
check('loading the residential model rebuilds the physical registry for every modeled element', state.buildingModel.elementRegistry.length === 449);
check('loading the residential model generates current structural connectivity', state.buildingModel.connectivity && state.buildingModel.connectivity.status === 'current' && state.buildingModel.connectivity.sourceRevision === state.buildingModel.revision);
const openedPhysicalSlab = state.buildingModel.physicalElements.find((element) => element.type === 'slab' && (element.openings || []).length);
const openedSlabMetrics = openedPhysicalSlab && App.StructuralRegistry.measure(openedPhysicalSlab, state.buildingModel);
check('physical slab quantity metrics subtract stair/core opening areas', !!openedSlabMetrics && openedSlabMetrics.openingArea > 0 && openedSlabMetrics.area < openedSlabMetrics.grossArea && openedSlabMetrics.volume > 0);
check('physical stair opening relationships are explicit non-support connections', state.buildingModel.elementConnections.filter((connection) => connection.type === 'stair-slab-opening').length > 0);
const openingShell = App.BuildingModel.generateAnalytical(state.buildingModel).shells.find((shell) => shell.openings && shell.openings.length);
check('analytical reference shells preserve slab opening node rings and gross/net areas', !!openingShell && openingShell.grossArea > openingShell.netArea && openingShell.openings[0].nodeIds.length >= 3);
const firstPhysicalSlab = state.buildingModel.physicalElements.find((element) => element.type === 'slab');
const resolvedPhysicalSlab = firstPhysicalSlab && state.getSlabForPhysicalInstance(firstPhysicalSlab.id);
const edgeBeamIds = resolvedPhysicalSlab && resolvedPhysicalSlab.supports && resolvedPhysicalSlab.supports.edgeBeamIds;
check('physical slab resolves all four edge supports to connected physical beams', !!edgeBeamIds && ['xMinus', 'xPlus', 'yMinus', 'yPlus'].every((edge) => Array.isArray(edgeBeamIds[edge]) && edgeBeamIds[edge].length > 0 && edgeBeamIds[edge].every((id) => state.buildingModel.physicalElements.some((element) => element.id === id && element.type === 'beam'))));
check('column, beam, footing, slab and wall instance data are initialised from schedules', state.buildingModel.physicalElements.filter((item) => item.type === 'column').every((item) => item.instanceLoads && Array.isArray(item.instanceLoads.cases)) && state.buildingModel.physicalElements.filter((item) => item.type === 'beam').every((item) => item.instanceLoads) && state.buildingModel.physicalElements.filter((item) => item.type === 'footing').every((item) => item.footingInstance) && state.buildingModel.physicalElements.filter((item) => item.type === 'slab').every((item) => item.slabInstance) && state.buildingModel.physicalElements.filter((item) => item.type === 'wall').every((item) => item.wallInstance));
const baseColumns = state.buildingModel.physicalElements.filter((item) => item.type === 'column' && state.buildingModel.storeys.find((level) => level.id === item.baseStoreyId)?.shortName === 'FL');
const foundationLinks = state.buildingModel.elementConnections.filter((connection) => connection.type === 'column-footing');
check('each footing has a physical foundation-to-ground-floor column segment', baseColumns.length === 20 && foundationLinks.length === 20);
const foundationLoadResult = App.LoadTakedown.compute(state.buildingModel);
const foundationElements = state.buildingModel.physicalElements.filter((item) => item.type === 'footing');
check('gravity take-down delivers positive column-stack loads to every footing', foundationElements.every((footing) => foundationLoadResult.byElement[footing.id] && foundationLoadResult.byElement[footing.id].factoredKN > 0));
check('the residential template does not report disconnected foundation supports', !foundationLoadResult.warnings.some((warning) => warning.code === 'FOOTING_NO_COLUMN'));


function physicalBounds(element, model) {
  const minX = model.grids.x[0].position, maxX = model.grids.x[model.grids.x.length - 1].position;
  const minY = model.grids.y[0].position, maxY = model.grids.y[model.grids.y.length - 1].position;
  return minX <= element.x && element.x <= maxX && minY <= element.y && element.y <= maxY;
}
[residential, commercial, institutional].forEach((template) => {
  const model = template.buildingModel;
  const xMin = model.grids.x[0].position, xMax = model.grids.x[model.grids.x.length - 1].position;
  const yMin = model.grids.y[0].position, yMax = model.grids.y[model.grids.y.length - 1].position;
  const wallsInBounds = model.physicalElements.filter((e) => e.type === 'wall').every((wall) => {
    const footprint = App.BuildingPlacement.wallElementFootprint(wall);
    return footprint.length >= 4 && footprint.every((point) => point.x >= xMin - 1 && point.x <= xMax + 1 && point.y >= yMin - 1 && point.y <= yMax + 1);
  });
  check(`${template.project.name}: every wall remains inside the building grid envelope`, wallsInBounds);
  const placedWalls = model.physicalElements.filter((wall) => wall.type === 'wall' && ['shear','retaining'].includes(wall.profileType));
  check(`${template.project.name}: shear and retaining walls clear columns, beams and the plan envelope`, placedWalls.every((wall) => {
    const withoutSelf = Object.assign({}, model, { physicalElements: model.physicalElements.filter((element) => element.id !== wall.id) });
    return App.BuildingPlacement.validateWallPlacement(withoutSelf, wall, wall.baseStoreyId, wall.topStoreyId).valid;
  }));
  const openingSlabs = model.physicalElements.filter((element) => element.type === 'slab' && (element.openings || []).length);
  check(`${template.project.name}: staircase shaft and core openings are actual slab geometry`, openingSlabs.length > 0 && openingSlabs.every((slab) => slab.openings.every((opening) => opening.corners && opening.corners.length >= 3 && opening.corners.every((point) => point.x >= xMin && point.x <= xMax && point.y >= yMin && point.y <= yMax))));
  const stairOpeningLinks = model.physicalElements.filter((element) => element.type === 'stair').every((stair) => {
    const floorIds = [stair.baseStoreyId, stair.topStoreyId];
    return floorIds.every((storeyId) => !model.physicalElements.some((slab) => slab.type === 'slab' && slab.storeyId === storeyId) || model.physicalElements.some((slab) => slab.type === 'slab' && slab.storeyId === storeyId && (slab.openings || []).some((opening) => (opening.stairIds || []).includes(stair.id))));
  });
  check(`${template.project.name}: each staircase is linked to its opening at every slab storey it passes`, stairOpeningLinks);
  const shearWalls = model.physicalElements.filter((e) => e.type === 'wall' && e.profileType === 'shear');
  check(`${template.project.name}: shear-wall picked faces align to beam faces and terminate at column faces`, shearWalls.length === template.walls[1].quantity && shearWalls.every((wall) => {
    const gridAxis = wall.gridLine && wall.gridLine.axis;
    const grid = gridAxis === 'y' ? model.grids.y.find((item) => item.id === wall.gridLine.gridId) : gridAxis === 'x' ? model.grids.x.find((item) => item.id === wall.gridLine.gridId) : null;
    const placement = wall.wallPlacement;
    if (!grid || !placement || placement.method !== 'three-point-reference-face' || !Array.isArray(wall.boundaryColumnIds) || wall.boundaryColumnIds.length !== 2) return false;
    const c0 = model.physicalElements.find((item) => item.id === wall.boundaryColumnIds[0]);
    const c1 = model.physicalElements.find((item) => item.id === wall.boundaryColumnIds[1]);
    if (!c0 || !c1) return false;
    const a = placement.referenceStart, b = placement.referenceEnd, n = placement.normal;
    const halfThickness = Number(wall.thickness) / 2;
    const centrelineOnOffsetFace = Math.abs(Number(wall.start.x) - (Number(a.x) + Number(n.x) * halfThickness)) < 0.001
      && Math.abs(Number(wall.start.y) - (Number(a.y) + Number(n.y) * halfThickness)) < 0.001
      && Math.abs(Number(wall.end.x) - (Number(b.x) + Number(n.x) * halfThickness)) < 0.001
      && Math.abs(Number(wall.end.y) - (Number(b.y) + Number(n.y) * halfThickness)) < 0.001;
    if (!centrelineOnOffsetFace) return false;
    if (gridAxis === 'y') return Math.abs(Number(a.y) - (Number(grid.position) + Number(wall.gridLine.offsetMm))) < 0.001
      && Math.abs(Number(b.y) - Number(a.y)) < 0.001 && Math.abs(Number(n.x)) < 1e-6 && n.y > 0.99
      && Math.abs(Number(a.x) - (Number(c0.x) + Number(c0.width) / 2)) < 0.001
      && Math.abs(Number(b.x) - (Number(c1.x) - Number(c1.width) / 2)) < 0.001;
    return Math.abs(Number(a.x) - (Number(grid.position) + Number(wall.gridLine.offsetMm))) < 0.001
      && Math.abs(Number(b.x) - Number(a.x)) < 0.001 && n.x < -0.99 && Math.abs(Number(n.y)) < 1e-6
      && Math.abs(Number(a.y) - (Number(c0.y) + Number(c0.depth) / 2)) < 0.001
      && Math.abs(Number(b.y) - (Number(c1.y) - Number(c1.depth) / 2)) < 0.001;
  }));
  check(`${template.project.name}: shear-wall footprint meets its grid beam face without plan overlap`, shearWalls.every((wall) => {
    const placement = wall.wallPlacement, grid = wall.gridLine && (wall.gridLine.axis === 'y' ? model.grids.y : model.grids.x).find((item) => item.id === wall.gridLine.gridId);
    if (!placement || !grid) return false;
    const wallPlan = App.BuildingPlacement.wallElementFootprint(wall);
    const a = placement.referenceStart, b = placement.referenceEnd;
    const beam = model.physicalElements.find((element) => {
      if (element.type !== 'beam' || element.levelStoreyId !== wall.topStoreyId) return false;
      if (wall.gridLine.axis === 'y') return Math.abs(Number(element.start.y) - Number(grid.position)) < 1 && Math.abs(Number(element.end.y) - Number(grid.position)) < 1
        && Math.min(element.start.x, element.end.x) <= Math.min(a.x, b.x) && Math.max(element.start.x, element.end.x) >= Math.max(a.x, b.x);
      return Math.abs(Number(element.start.x) - Number(grid.position)) < 1 && Math.abs(Number(element.end.x) - Number(grid.position)) < 1
        && Math.min(element.start.y, element.end.y) <= Math.min(a.y, b.y) && Math.max(element.start.y, element.end.y) >= Math.max(a.y, b.y);
    });
    if (!beam) return false;
    const dx = beam.end.x - beam.start.x, dy = beam.end.y - beam.start.y, len = Math.hypot(dx, dy), half = Number(beam.width) / 2;
    const beamPlan = [{x:beam.start.x-dy/len*half,y:beam.start.y+dx/len*half},{x:beam.end.x-dy/len*half,y:beam.end.y+dx/len*half},{x:beam.end.x+dy/len*half,y:beam.end.y-dx/len*half},{x:beam.start.x+dy/len*half,y:beam.start.y-dx/len*half}];
    return !App.BuildingPlacement.polygonsOverlap(wallPlan, beamPlan, 2);
  }));
  App.StructuralRegistry.rebuild(model, { columns: template.columns, beams: template.beams, footings: template.footings, slabs: template.slabs, walls: template.walls, stairs: template.stairs });
  const wallColumnConnections = model.elementConnections.filter((connection) => connection.type === 'wall-column-boundary');
  check(`${template.project.name}: shear wall boundary ends appear as explicit physical model connections`, wallColumnConnections.length >= shearWalls.length * 2);
  check(`${template.project.name}: wall-to-column connection locations use exact picked P1/P2 faces`, shearWalls.every((wall) => {
    const startConnection = wallColumnConnections.find((connection) => connection.fromElementId === wall.id && model.physicalElements.find((element) => element.id === connection.toElementId)?.id === wall.boundaryColumnIds[0]);
    const endConnection = wallColumnConnections.find((connection) => connection.fromElementId === wall.id && model.physicalElements.find((element) => element.id === connection.toElementId)?.id === wall.boundaryColumnIds[1]);
    const start = wall.wallPlacement.referenceStart, end = wall.wallPlacement.referenceEnd;
    return !!startConnection && !!endConnection && Math.hypot(startConnection.location.x - start.x, startConnection.location.y - start.y) < 0.001 && Math.hypot(endConnection.location.x - end.x, endConnection.location.y - end.y) < 0.001;
  }));
  const wallBeamConnections = model.elementConnections.filter((connection) => connection.type === 'wall-beam' && connection.confidence === 'explicit');
  check(`${template.project.name}: each shear wall is explicitly connected to its adjacent beam face`, shearWalls.every((wall) => wallBeamConnections.some((connection) => connection.fromElementId === wall.id || connection.toElementId === wall.id)));
  const podiumSlab = model.physicalElements.find((element) => element.type === 'slab' && element.profileType === 'solid-two-way' && element.name.startsWith('S2-'));
  const floorSlabs = model.physicalElements.filter((element) => element.type === 'slab');
  check(`${template.project.name}: podium and typical slabs share one flush thickness and no drop panel`, !!podiumSlab && podiumSlab.thickness === 170 && floorSlabs.every((slab) => slab.thickness === 170 && !Object.prototype.hasOwnProperty.call(slab.sectionParameters || {}, 'dropPanelThickness')));
  check(`${template.project.name}: all slab top faces coincide exactly with their assigned storey datums`, floorSlabs.every((slab) => { const level = model.storeys.find((item) => item.id === slab.storeyId); return !!level && slab.corners.length >= 3 && slab.corners.every((point) => Math.abs(Number(point.z) - Number(level.elevation)) < 0.001); }));
  check(`${template.project.name}: actual core and shear wall footprints avoid columns, beams and other walls`, model.physicalElements.filter((wall) => wall.type === 'wall').every((wall) => {
    const withoutSelf = Object.assign({}, model, { physicalElements: model.physicalElements.filter((item) => item.id !== wall.id) });
    const checkResult = App.BuildingPlacement.validateWallPlacement(withoutSelf, wall, wall.baseStoreyId, wall.topStoreyId);
    return checkResult.valid;
  }));
  const stairs = model.physicalElements.filter((e) => e.type === 'stair');
  check(`${template.project.name}: staircase instances stay within the model plan envelope`, stairs.every((element) => {
    const definition = template.stairs.find((item) => item.id === element.designLinks.stair);
    if (!definition) return false;
    const resolved = JSON.parse(JSON.stringify(definition));
    const base = model.storeys.find((level) => level.id === element.baseStoreyId);
    const top = model.storeys.find((level) => level.id === element.topStoreyId);
    if (!base || !top) return false;
    resolved.geometry.floorHeight = top.elevation - base.elevation;
    const bounds = App.StairGeometry.compute(resolved).planBounds;
    const angle = Number(element.rotation || 0) * Math.PI / 180, c = Math.cos(angle), sn = Math.sin(angle);
    const pts = [{x:bounds.minX,y:bounds.minY},{x:bounds.maxX,y:bounds.minY},{x:bounds.maxX,y:bounds.maxY},{x:bounds.minX,y:bounds.maxY}].map((p)=>({x:Number(element.x)+p.x*c-p.y*sn,y:Number(element.y)+p.x*sn+p.y*c}));
    return pts.every((p)=>p.x>=xMin-1&&p.x<=xMax+1&&p.y>=yMin-1&&p.y<=yMax+1) && resolved.geometry.floorHeight === top.elevation - base.elevation;
  }));
  check(`${template.project.name}: stair schedules contain flights with at most 12 risers`, template.stairs.every((stair) => App.StairGeometry.compute(stair).flights.every((flight) => flight.n <= 12)));
});

const exported = state.exportJSON();
state.importJSON(exported);
check('project export/import preserves all six module schedules and residential physical geometry', state.columns.length === 3 && state.stairs.length === 3 && state.beams.length === 2 && state.footings.length === 2 && state.slabs.length === 2 && state.walls.length === 3 && state.buildingModel.physicalElements.length === 449);
check('project export/import rebuilds all physical element registry records', state.buildingModel.elementRegistry.length === 449);

state.createNewProject(commercial);
check('commercial G+10 template can replace the residential model without stale data', state.project.name === commercial.project.name && state.buildingModel.physicalElements.length === 721 && state.beams.length === 2 && state.stairs.length === 3);
state.createNewProject({ project: { name: 'New Empty' }, buildingModel: App.BuildingModel.createDefaultModel() });
check('blank New Project still clears module schedules and physical elements', state.project.name === 'New Empty' && state.columns.length === 0 && state.stairs.length === 0 && state.beams.length === 0 && state.footings.length === 0 && state.slabs.length === 0 && state.walls.length === 0 && state.buildingModel.physicalElements.length === 0);
check('New Project clears selections and undo history', state.selectedId === null && state.selectedStairId === null && !state.canUndo() && !state.canRedo());

console.log(`Project lifecycle and template tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
