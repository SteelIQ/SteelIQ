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

function outlineArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(area) / 2;
}
const squareOutline = T.columnOutline(B.createElement('column', { profileType:'square', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id }));
const circularOutline = T.columnOutline(B.createElement('column', { profileType:'circular', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id }));
const polygonColumn = B.createElement('column', { profileType:'polygon', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id, sectionParameters:{ sides:8, circumDiameter:700 } });
const polygonOutline = T.columnOutline(polygonColumn);
const lColumn = B.createElement('column', { profileType:'lshape', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id });
const tColumn = B.createElement('column', { profileType:'tshape', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id });
const lOutline = T.columnOutline(lColumn), tOutline = T.columnOutline(tColumn);
check('square column geometry resolves to a four-vertex square profile', squareOutline.length === 4 && Math.abs(outlineArea(squareOutline) - 450*450) < 1);
check('circular column geometry is a smooth 48-vertex circle approximation', circularOutline.length === 64 && Math.abs(outlineArea(circularOutline) - Math.PI*450*450/4) / (Math.PI*450*450/4) < 0.01);
check('polygon column geometry follows the configured side count', polygonOutline.length === 8);
check('L-column geometry is concave and not a bounding rectangle', lOutline.length === 6 && outlineArea(lOutline) < lColumn.width*lColumn.depth);
check('T-column geometry contains its actual flange and web outline', tOutline.length === 8 && outlineArea(tOutline) < tColumn.width*tColumn.depth);
const customColumn = B.createElement('column', { profileType:'custom', x:0, y:0, baseStoreyId:model.storeys[0].id, topStoreyId:model.storeys[1].id, sectionParameters:{ outlineVerticesText:'0,0; 800,0; 800,200; 300,200; 300,650; 0,650' } });
T.applyToElement(customColumn, 'column', 'column.custom', true);
const customOutline = T.columnOutline(customColumn);
check('custom column outline text becomes a stored non-rectangular polygon', customOutline.length === 6 && Math.abs(customColumn.width-800) < 1 && Math.abs(customColumn.depth-650) < 1 && outlineArea(customOutline) < customColumn.width*customColumn.depth);
const tBeamOutline = T.beamOutline(beam), lBeamOutline = T.beamOutline(B.createElement('beam', { profileType:'l-beam', start:{x:0,y:0,z:0}, end:{x:4000,y:0,z:0} }));
const invertedTOutline = T.beamOutline(B.createElement('beam', { profileType:'inverted-t', start:{x:0,y:0,z:0}, end:{x:4000,y:0,z:0} }));
check('T, L and inverted-T beams resolve to non-rectangular section outlines', tBeamOutline.length === 8 && lBeamOutline.length === 6 && invertedTOutline.length === 8);
check('beam outline area matches the design-section area calculation', Math.abs(outlineArea(tBeamOutline) - T.sectionAreaMm2(beam).area) < 1);
check('core wall catalogue defines a U-return length', T.get('wall','core').defaults.returnLength >= 300);
check('retaining wall catalogue exposes an actual base width parameter', T.get('wall','retaining').defaults.baseWidth >= 600);
const invalidCustom = Object.assign({}, customColumn, { sectionParameters: { outlineVerticesText:'0,0; 400,400; 0,400; 400,0' } });
check('self-intersecting custom column outline is not replaced by a rectangle', T.columnOutline(invalidCustom).length === 0);
check('invalid custom column profile does not report a fabricated rectangular area', T.sectionAreaMm2(invalidCustom).area === 0 && T.sectionAreaMm2(invalidCustom).approximate);
const invalidBeam = Object.assign({}, beam, { sectionParameters: Object.assign({}, beam.sectionParameters, { flangeWidth:900, webWidth:900 }) });
check('invalid T-beam web/flange proportions do not fall back to rectangular geometry', T.beamOutline(invalidBeam).length === 0);
check('malformed custom outline coordinates are retained for validation', T.parseOutlineText('0,0; 400,nope; 0,400').some((point) => point.some((value) => !Number.isFinite(value))));
const validationModel = B.createDefaultModel();
validationModel.physicalElements.push(B.createElement('column', { name:'C-invalid', x:0, y:0, baseStoreyId:validationModel.storeys[0].id, topStoreyId:validationModel.storeys[1].id, profileType:'custom', sectionParameters:{ outlineVerticesText:'0,0; 400,400; 0,400; 400,0' } }));
validationModel.physicalElements.push(B.createElement('beam', { name:'B-invalid', start:{x:0,y:0,z:0}, end:{x:4000,y:0,z:0}, profileType:'t-beam', sectionParameters:{ flangeWidth:900, webWidth:900, depth:600, flangeThickness:125 } }));
const validationCodes = B.validate(validationModel).map((issue) => issue.code);
check('Building Model validation reports invalid custom column and non-rectangular beam profiles', validationCodes.includes('INVALID_CUSTOM_COLUMN_OUTLINE') && validationCodes.includes('INVALID_NON_RECTANGULAR_BEAM_PROFILE'));
const invalidSlab = B.createElement('slab', { name:'S-invalid', corners:[{x:0,y:0,z:0},{x:4000,y:0,z:0},{x:4000,y:4000,z:0},{x:0,y:4000,z:0}], storeyId:validationModel.storeys[0].id, profileType:'flat-slab', sectionParameters:{ thickness:200, dropPanelThickness:150, dropPanelRatio:0.35 } });
const invalidWall = B.createElement('wall', { name:'W-invalid', start:{x:0,y:0,z:0}, end:{x:400,y:0,z:0}, baseStoreyId:validationModel.storeys[0].id, topStoreyId:validationModel.storeys[1].id, profileType:'core', sectionParameters:{ thickness:250, returnLength:1500 } });
const invalidFooting = B.createElement('footing', { name:'F-invalid', x:0, y:0, widthX:2200, widthY:2200, thickness:650, storeyId:validationModel.storeys[0].id, profileType:'isolated-stepped', sectionParameters:{ widthX:2200, widthY:2200, thickness:650, stepWidthX:2300, stepWidthY:1500, stepThickness:250 } });
validationModel.physicalElements.push(invalidSlab, invalidWall, invalidFooting);
const extendedValidationCodes = B.validate(validationModel).map((issue) => issue.code);
check('Building Model validation reports invalid slab, core-wall and stepped-footing profiles', extendedValidationCodes.includes('INVALID_FLAT_SLAB_DROP') && extendedValidationCodes.includes('INVALID_CORE_WALL_PROFILE') && extendedValidationCodes.includes('INVALID_STEPPED_FOOTING_PROFILE'));

console.log(`Structural type catalogue tests: ${pass} passed, ${fail} failed`);
if (fail) process.exitCode = 1;
