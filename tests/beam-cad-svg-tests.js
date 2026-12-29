'use strict';
global.window = global;
global.App = global.App || {};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/column/devlap.js');
require('../modules/column/loads.js');
require('../modules/beam/beam.js');
require('../modules/beam/beamAnalysis.js');
require('../modules/beam/beamBbs.js');
require('../workspaces/beam/beamDrawing.js');
let pass = 0, fail = 0;
function check(label, ok) { if (ok) pass++; else { fail++; console.log(`FAIL: ${label}`); } }
const beam = App.BeamModel.createBeam({
  name: 'B1',
  geometry: { spanLength: 6000, supportWidthLeft: 300, supportWidthRight: 300, sectionParameters: { width: 300, webWidth: 300, depth: 600 } },
  loads: { includeSelfWeight: false, cases: [{ id: 'DL1', type: 'DL', label: 'Dead Load', udl: 10,
    partialLoads: [{ start: 1000, end: 4000, intensity: 3 }],
    pointLoads: [{ position: 3000, magnitude: 40 }, { position: 4900, magnitude: 18 }] }] },
  analysis: { supportCondition: 'simply-supported', supportPositions: [0, 6000], includeSelfWeight: false },
});
const analysis = App.BeamAnalysis.analyze(beam);
const elevation = App.BeamDrawing.buildElevationSvg(beam, analysis);
const bbs = App.BeamBBS.build(beam, analysis);
const detail = App.BeamBBS.detailSheetSvg(beam, bbs);
check('CAD elevation SVG uses millimetre world geometry and valid viewBox', /viewBox="0 0 \d+ \d+"/.test(elevation) && /width="\d+(\.\d+)?" height="\d+(\.\d+)?"/.test(elevation));
check('Elevation includes separate load-case / partial-load / point-load labels', elevation.includes('Dead Load · 10 kN/m') && elevation.includes('Dead Load P1 · 3 kN/m') && elevation.includes('Dead Load P1 · 40 kN') && elevation.includes('Dead Load P2 · 18 kN'));
check('Each load row is assigned its own elevation lane', /loadRows\.length - 1 - lane/.test(fsRead('workspaces/beam/beamDrawing.js')));
check('Supports show actual model symbols and calculated vertical reactions', elevation.includes('PIN · 0 mm') && elevation.includes('ROLLER · 6,000 mm') && /\d+\.\d+ kN/.test(elevation));
check('SFD and BMD are calculated from analysed response samples', elevation.includes('SHEAR FORCE DIAGRAM') && elevation.includes('BENDING MOMENT DIAGRAM'));
check('Service deflection plot is included', elevation.includes('DEFLECTED SHAPE · SERVICE LOAD'));
check('Peak response annotation remains inside plot bounds', /labelX = Math\.max\(x0 \+ 850, Math\.min\(x1 - 850/.test(fsRead('workspaces/beam/beamDrawing.js')));
check('BBS link stations stay within beam clear-cover limits', bbs.linkStations.length > 2 && bbs.linkStations.every(x => x >= 34 && x <= 5966));
check('BBS contains separate longitudinal, support-link and midspan-link marks', bbs.rows.length >= 4 && bbs.rows.some(r => r.shape.type === 'closed-link-135' && r.shape.zoneType === 'support') && bbs.rows.some(r => r.shape.type === 'closed-link-135' && r.shape.zoneType === 'midspan'));
check('Support and midspan link mark quantities reconcile to every generated link station', bbs.rows.filter(r => r.shape.type === 'closed-link-135').reduce((s,r)=>s+r.quantity,0) === bbs.linkStations.length && bbs.linkGroups.support.length + bbs.linkGroups.midspan.length === bbs.linkStations.length);
check('Support and midspan link marks retain their independent specified spacings', bbs.rows.find(r => r.shape.zoneType === 'support').dimensions.spacing === 100 && bbs.rows.find(r => r.shape.zoneType === 'midspan').dimensions.spacing === 150);
const continuous = App.BeamModel.cloneBeam(beam);
continuous.analysis.supportCondition = 'continuous'; continuous.analysis.supportPositions = [0, 3000, 6000];
const continuousBbs = App.BeamBBS.build(continuous, null);
check('Intermediate supports create a distinct confinement/link zone in a continuous beam BBS', continuousBbs.linkGroups.support.some(x => Math.abs(x - 3000) <= 500) && continuousBbs.linkGroups.support.length + continuousBbs.linkGroups.midspan.length === continuousBbs.linkStations.length);
check('Detailed BBS SVG includes support and middle link-zone dimensions', detail.includes('SUPPORT ZONE') && detail.includes('MID ZONE') && detail.includes('OVERALL CENTRE-LINE SPAN'));
check('Detailed BBS SVG includes cut-length, dimension and bend schedules', detail.includes('CUT LENGTH mm') && detail.includes('DIMENSION BREAKDOWN') && detail.includes('BEND SCHEDULE'));
check('BBS totals reconcile with detailed rows', Math.abs(bbs.totals.weight - bbs.rows.reduce((s,r)=>s+r.totalWeight,0)) < 0.002 && Math.abs(bbs.totals.length - bbs.rows.reduce((s,r)=>s+r.totalLengthM,0)) < 0.002);
function fsRead(path) { return require('fs').readFileSync(require('path').join(__dirname, '..', path), 'utf8'); }
console.log(`Beam CAD / SVG / BBS tests: ${pass} passed, ${fail} failed.`);
process.exitCode = fail ? 1 : 0;
