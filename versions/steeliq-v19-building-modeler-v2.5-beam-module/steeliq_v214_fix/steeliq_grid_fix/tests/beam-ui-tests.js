/** Static regression guards for Beam module UI wiring. Browser-level interactions are smoke-tested separately. */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const list = read('panel/beamList.js');
const css = read('css/beam.css');
const html = read('index.html');
const workspace = read('workspaces/beam/beamWorkspace.js');
const properties = read('panel/beamProperties.js');
const drawing = read('workspaces/beam/beamDrawing.js');
let pass = 0, fail = 0;
function check(label, condition) { if (condition) pass++; else { fail++; console.log(`FAIL: ${label}`); } }
check('physical beam confirmation resolves its own current schedule list', /const list=ul\(\);const select=list&&list\.querySelector/.test(list));
check('Beam stage overrides the generic hidden workstation rule', /body\.mode-beam #beam-stage\{display:flex!important\}/.test(css));
check('Beam has dedicated drawing, analysis, design, BBS and report workstations', ['beam-drawing-stage','beam-analysis-stage','beam-design-stage','beam-bbs-stage','beam-report-stage'].every(id => html.includes(`id="${id}"`)));
check('Beam workspace validates and runs analysis before design', /function runAnalysis\(\)/.test(workspace) && /function runDesign\(\)/.test(workspace) && /BeamDesign\.design\(b,analysis\)/.test(workspace));
check('Beam exports SVG and DXF and supports printable report', ['beam-export-svg','beam-export-dxf','beam-print-report'].every(id => html.includes(`id="${id}"`)));
check('Beam has per-instance selection and physical element linking', /select-instance/.test(list) && /confirm-link/.test(list));
check('Partial and point load magnitudes/positions remain editable after creation', /partialLoads\.\$\{j\}\.start/.test(properties) && /pointLoads\.\$\{j\}\.magnitude/.test(properties));
check('Single-value Beam schedule fields update scalar values rather than object wrappers', /if\(!path\.includes\('\.'\)\)\{state\.updateBeam\(b\.id,\{\[path\]:value\}\)/.test(properties));
check('Cross-section detail renders reinforcement bars and closed links', /<circle cx=/.test(drawing) && /const linkPath=/.test(drawing) && /Links:/.test(drawing));
check('L-beam section detail positions the links around its offset web', /if\(type==='l-beam'\)webCentre=-bf\/2\+bw\/2/.test(drawing));
check('DXF elevation export includes partial UDL ranges as well as full UDL and point loads', /c\.partialLoads\|\|\[\]/.test(drawing) && /P\$\{index\+1\}/.test(drawing));
check('DXF partial-load linework is clipped to the beam span', /const a=Math\.max\(0,Number\(start\)\|\|0\),b=Math\.min\(L,Number\(end\)\|\|0\)/.test(drawing));
console.log(`Beam UI integration: ${pass} passed, ${fail} failed.`);
process.exitCode = fail ? 1 : 0;
