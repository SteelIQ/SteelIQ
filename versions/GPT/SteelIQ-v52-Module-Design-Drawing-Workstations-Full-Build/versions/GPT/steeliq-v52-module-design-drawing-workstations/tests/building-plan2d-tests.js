/** Geometry, level filtering, CAD export and UI wiring tests for the 2D plan workstation. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const workspace = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const planSource = fs.readFileSync(path.join(root, 'workspaces/building/buildingPlan2D.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/building.css'), 'utf8');
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }

// Pure geometry tests run in Node without DOM/WebGL.
global.window = global;
global.App = global.App || {};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/building/placementCommands.js');
require('../workspaces/building/buildingPlan2D.js');
const P = global.App.BuildingPlan2D;
const ST = global.App.StructuralTypes;

const columnBase = { id: 'c-l', type: 'column', name: 'C1', x: 4000, y: 4000, width: 600, depth: 600, rotation: 0 };
const lColumn = Object.assign({}, columnBase, { sectionParameters: { length: 600, width: 600, flangeThk1: 200, flangeThk2: 200 } });
ST.applyToElement(lColumn, 'column', 'lshape', true);
const lGeometry = P.geometryForElement(lColumn);
check('L column produces a six-vertex plan outline, not a rectangular envelope', lGeometry.some((item) => item.kind === 'polyline' && item.points.length === 6));

const circular = Object.assign({}, columnBase, { id: 'c-round', profileType: 'circular', width: 500, depth: 500, sectionParameters: { diameter: 500 } });
const circularGeometry = P.geometryForElement(circular);
check('circular column is emitted as a true circle primitive for SVG and DXF', circularGeometry.some((item) => item.kind === 'circle' && item.radius === 250));

const beam = { id: 'b1', type: 'beam', name: 'B1', start: { x: 0, y: 0, z: 3000 }, end: { x: 4000, y: 0, z: 3000 }, width: 300, depth: 600, profileType: 't-beam', sectionParameters: { flangeWidth: 900, webWidth: 300, depth: 600, flangeThickness: 125 } };
check('beam is represented by its real plan footprint between endpoints', P.geometryForElement(beam).some((item) => item.layer === 'BEAMS' && item.points.length === 4));

const slab = { id: 's1', type: 'slab', name: 'S1', storeyId: 'gf', profileType: 'waffle', thickness: 75, sectionParameters: { ribSpacing: 600 }, corners: [{x:0,y:0,z:0},{x:4000,y:0,z:0},{x:4000,y:3000,z:0},{x:0,y:3000,z:0}] };
const slabGeometry = P.geometryForElement(slab);
check('waffle slab adds plan rib lines in both orthogonal directions', slabGeometry.filter((item) => item.layer === 'SLAB_RIBS').length > 6);

const wall = { id: 'w1', type: 'wall', name: 'CW1', start: {x:0,y:0,z:0}, end: {x:3000,y:0,z:0}, thickness:250, profileType:'core', sectionParameters:{returnLength:1500} };
const coreWallPlan = P.geometryForElement(wall).filter((item) => item.layer === 'WALLS');
check('core wall plan uses one canonical eight-vertex U-shaped footprint for its back wall and both returns', coreWallPlan.length === 1 && coreWallPlan[0].points.length === 8);

const pileCap = { id:'f1', type:'footing', name:'PC1', x:1000, y:1000, widthX:2500, widthY:2500, rotation:0, profileType:'pile-cap', sectionParameters:{pileCount:6,pileDiameter:450} };
check('pile cap plan includes its outline and all six pile circles', P.geometryForElement(pileCap).filter((item) => item.kind === 'circle' && item.layer === 'PILES').length === 6);

const model = { grids:{x:[{label:'A',position:0},{label:'B',position:4000}],y:[{label:'1',position:0},{label:'2',position:3000}]}, storeys:[{id:'gf',name:'Ground Floor',shortName:'GF',elevation:0},{id:'ff',name:'First Floor',shortName:'FF',elevation:3000}], physicalElements:[
  Object.assign({},columnBase,{id:'col-gf',baseStoreyId:'gf',topStoreyId:'ff'}),
  Object.assign({},beam,{id:'beam-gf',levelStoreyId:'gf'}),
  Object.assign({},slab,{id:'slab-gf'}),
  Object.assign({},wall,{id:'wall-gf',baseStoreyId:'gf',topStoreyId:'ff'}),
  Object.assign({},pileCap,{id:'pile-gf',storeyId:'gf'})
] };
check('level filter includes physical elements that occupy the selected level', P.getLevelGeometry(model,model.storeys[0]).length > 0);
check('column is not displayed on a plan above its top storey', !P.elementVisibleAtLevel(model.physicalElements[0],model,model.storeys[1]));
const bounds={minX:-1000,maxX:5000,minY:-1000,maxY:4000};
const dxf=P.dxfFromGeometry(slabGeometry.concat(circularGeometry),model.grids,bounds);
check('DXF export declares AutoCAD 2000 format, millimetre units and named structural layers', dxf.includes('AC1015') && dxf.includes('$INSUNITS') && dxf.includes('\n70\n4\n') && dxf.includes('COLUMNS') && dxf.includes('SLAB_RIBS'));
check('DXF output uses native CIRCLE, POLYLINE and grid label TEXT entities', dxf.includes('\nCIRCLE\n') && dxf.includes('\nPOLYLINE\n') && dxf.includes('\nTEXT\n'));

check('2D Plan is a primary Building Modeler workstation tab', html.includes('data-building-tab="plan"') && html.includes('data-building-pane="plan"'));
check('2D Plan has Draw, Display and Export sub-workstations', ['draw','display','export'].every((name) => html.includes(`data-building-plan-workstation="${name}"`)));
check('2D plan uses the shared CAD viewport engine and a rendered SVG content layer', planSource.includes('App.CadViewport.create') && planSource.includes('parseFromString(built.svg'));
check('2D placement calls the shared Building Modeler placement callback', planSource.includes('config.onPlace(world)') && workspace.includes('onPlace: (point) => placeFromViewport(point)'));
check('2D selection uses the same selected physical element ID as 3D', planSource.includes('onSelect(hit&&hit.getAttribute') && workspace.includes('onSelect: (id) => selectElement(id)'));
check('2D has both SVG and DXF export controls', html.includes('data-plan-action="svg"') && html.includes('data-plan-action="dxf"'));
check('grid annotation dimensions use model-space units and scale with CAD zoom', planSource.includes('font-size="${item.height*mmpx}"') && !planSource.includes('vector-effect="non-scaling-stroke"'));
check('grid dimension pills expose clickable adjacent grid references', planSource.includes('data-grid-dimension="1"') && planSource.includes('onGridDimensionSelect'));
check('SVG grid annotations show X and Y bay dimensions', planSource.includes("getGridDimensionPairs(model,'x')") && planSource.includes("getGridDimensionPairs(model,'y')"));
check('DXF export includes a dedicated grid-dimension layer and annotation entities', planSource.includes('GRID_DIMS') && planSource.includes('dimensions:viewFlags.gridLabels'));

const renderedPlan = P.renderSvg(model, P.getLevelGeometry(model,model.storeys[0]), model.storeys[0]).svg;
check('rendered plan includes editable dimension pills between X and Y grid bubbles', (renderedPlan.match(/data-grid-dimension="1"/g)||[]).length===2 && renderedPlan.includes('4,000 mm'));
check('rendered grid labels use compact model-space text sizes rather than 120px screen text', renderedPlan.includes('font-size="18"') && !renderedPlan.includes('font-size="120"'));
check('grid dimension group carries axis and adjacent grid IDs for selection', renderedPlan.includes('data-grid-axis="x"') && renderedPlan.includes('data-grid-start-id="') && renderedPlan.includes('data-grid-end-id="'));

check('2D exposes CAD grid and structural-grid visibility controls while Grid/Object Snap are shared from the left toolbox', ['cadGrid','grids'].every((name) => html.includes(`data-plan-flag="${name}"`)) && !html.includes('data-plan-flag="objectSnap"') && !html.includes('data-plan-flag="snap"') && html.includes('id="building-plan-snap-slot"') && html.includes('id="building-snap-panel"'));
check('2D pane uses the shared workstation shell and a relative full-height CAD stage layout', css.includes('.building-plan-pane { position: relative;') && css.includes('.building-plan-stage') && css.includes('font: 600 18px var(--font-mono)') && !css.includes('vector-effect: non-scaling-stroke'));
check('2D plan rendering is refreshed when the shared building model changes', workspace.includes("if (activeBuildingTab === 'plan') renderPlanWorkspace(false)"));
check('dimension selection opens the grid-spacing properties inspector', workspace.includes('renderGridDimensionInspector') && workspace.includes('building-grid-dimension-distance'));
check('grid spacing properties offer downstream grid locking behaviour', workspace.includes('building-grid-lock-beyond') && workspace.includes('Lock grids beyond'));
check('2D object snap uses the shared level-aware universal geometry engine and current floor elevation', planSource.includes('buildUniversalCandidates(model') && planSource.includes('const elevation=level?num(level.elevation):0') && planSource.includes('snapNodes:objectSnap,snapGrid:gridSnap'));
check('2D uses the same global snap grid and object snap toggles as the 3D model', planSource.includes("if (typeof config.snapGrid === 'boolean') viewFlags.snap = config.snapGrid") && planSource.includes("if (typeof config.snapNodes === 'boolean') viewFlags.objectSnap = config.snapNodes"));
console.log(`Building 2D Plan checks: ${pass} passed, 0 failed`);
