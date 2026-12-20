/** Shared physical/design structural-type catalogue tests. */
'use strict';
global.window = global;
global.App = global.App || {};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/building/buildingModel.js');
const T = global.App.StructuralTypes;
const B = global.App.BuildingModel;
let pass = 0, fail = 0;
function check(label, condition) {
  if (condition) pass += 1;
  else { fail += 1; console.log(`FAIL: ${label}`); }
}
check('column catalogue reuses Column Design shape definitions', T.get('column', 'rectangle').fields === App.ColumnTypes.rectangle.fields);
check('column catalogue includes square, rectangle, circular, polygon, L and T profiles', ['square','rectangle','circular','polygon','lshape','tshape'].every((key) => !!T.get('column', key)));
check('beam catalogue includes rectangular, T, L and inverted-T types', ['rectangular','t-beam','l-beam','inverted-t'].every((key) => !!T.get('beam', key)));
check('slab catalogue includes solid, flat plate, flat slab, ribbed and waffle types', ['solid','solid-one-way','solid-two-way','flat-plate','flat-slab','one-way-ribbed','waffle'].every((key) => !!T.get('slab', key)));
check('wall catalogue includes shear, core, retaining and basement types', ['shear','core','retaining','basement'].every((key) => !!T.get('wall', key)));
check('footing catalogue includes isolated, combined, strip, raft and pile-cap types', ['isolated-square','isolated-rectangular','isolated-sloped','isolated-stepped','combined-rectangular','combined-trapezoidal','strip','raft','pile-cap'].every((key) => !!T.get('footing', key)));
const model = B.createDefaultModel();
const column = B.createElement('column', { name:'C-T', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id, profileType:'circular' });
check('modeler column records shared circular profile id', column.typeDefinitionId === 'column.circular' && column.profileType === 'circular');
check('circular profile supplies correct model envelope dimensions', column.width === 450 && column.depth === 450);
const resizedColumn = Object.assign({}, column, { sectionParameters: Object.assign({}, column.sectionParameters, { diameter: 620 }) });
T.applyToElement(resizedColumn, 'column', 'column.circular', true);
check('profile parameter edits update the column physical envelope', resizedColumn.width === 620 && resizedColumn.depth === 620);
const beam = B.createElement('beam', { name:'B-T', start:{x:0,y:0,z:3000}, end:{x:4000,y:0,z:3000}, profileType:'t-beam' });
check('modeler T-beam stores shared type identity', beam.typeDefinitionId === 'beam.t-beam' && beam.profileType === 't-beam');
check('T-beam stores flange, web and flange-thickness parameters', beam.sectionParameters.flangeWidth === 900 && beam.sectionParameters.webWidth === 300 && beam.sectionParameters.flangeThickness === 125);
const resizedBeam = Object.assign({}, beam, { sectionParameters: Object.assign({}, beam.sectionParameters, { flangeWidth: 1050, webWidth: 350 }) });
T.applyToElement(resizedBeam, 'beam', 'beam.t-beam', true);
check('T-beam profile edits update physical width and retain web geometry', resizedBeam.width === 1050 && resizedBeam.sectionParameters.webWidth === 350);
const footing = B.createElement('footing', { name:'F-T', x:0, y:0, storeyId:model.storeys[0].id, profileType:'isolated-stepped' });
check('stepped footing stores type and step dimensions', footing.typeDefinitionId === 'footing.isolated-stepped' && footing.sectionParameters.stepThickness === 250);
const placedFooting = B.createElement('footing', { name:'F-placed', x:0, y:0, widthX:2400, widthY:1800, thickness:600, storeyId:model.storeys[0].id, profileType:'isolated-rectangular' });
check('placement footprint dimensions are mirrored into shared footing parameters', placedFooting.sectionParameters.widthX === 2400 && placedFooting.sectionParameters.widthY === 1800 && placedFooting.sectionParameters.thickness === 600);
const legacy = B.normalizeModel({ physicalElements:[{id:'legacy-column',type:'column',name:'C-old',x:0,y:0,width:300,depth:450,baseStoreyId:model.storeys[0].id,topStoreyId:model.storeys[1].id}] });
check('legacy physical elements are upgraded with default shared type refs', legacy.physicalElements[0].typeDefinitionId === 'column.rectangle');
check('legacy column envelope dimensions survive type-catalogue migration', legacy.physicalElements[0].width === 300 && legacy.physicalElements[0].depth === 450);
const analysisModel = B.normalizeModel({ storeys:model.storeys, physicalElements:[beam] });
const analytical = B.generateAnalytical(analysisModel);
check('analytical frame member preserves shared profile identity and parameters', analytical.members[0].section.typeDefinitionId === 'beam.t-beam' && analytical.members[0].section.parameters.webWidth === 300);
const legacyBeamModel = B.normalizeModel({ physicalElements:[{ id:'legacy-beam', type:'beam', name:'B-old', start:{x:0,y:0,z:0}, end:{x:4000,y:0,z:0}, width:250, depth:500 }] });
check('legacy beam dimensions survive profile migration', legacyBeamModel.physicalElements[0].width === 250 && legacyBeamModel.physicalElements[0].depth === 500 && legacyBeamModel.physicalElements[0].sectionParameters.width === 250);

check('dimensionless drop-panel ratio is not labelled in millimetres', T.get('slab', 'flat-slab').fields.find((item) => item.key === 'dropPanelRatio').unit === 'ratio');
check('pile count is represented as a count rather than a length', T.get('footing', 'pile-cap').fields.find((item) => item.key === 'pileCount').unit === 'nos');
const circularSection = T.sectionAreaMm2(resizedColumn);
check('circular column area uses the shared diameter parameter', Math.abs(circularSection.area - Math.PI * 620 * 620 / 4) < 0.001 && !circularSection.approximate);
const tBeamArea = T.sectionAreaMm2(resizedBeam);
check('T-beam area includes flange and web without double-counting overlap', Math.abs(tBeamArea.area - (1050 * 125 + 350 * (600 - 125))) < 0.001);
const steppedMetrics = T.footingMetrics(footing);
check('stepped footing volume uses base and upper-step geometry', Math.abs(steppedMetrics.volume - (2200 * 2200 * (650 - 250) + 1500 * 1500 * 250)) < 0.001);
const legacyWall = B.normalizeModel({ physicalElements:[{id:'legacy-wall',type:'wall',name:'W-old',start:{x:0,y:0,z:0},end:{x:4000,y:0,z:0}}] });
check('legacy wall receives wall-specific default thickness', legacyWall.physicalElements[0].thickness === 200);

console.log(`Structural type catalogue tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
