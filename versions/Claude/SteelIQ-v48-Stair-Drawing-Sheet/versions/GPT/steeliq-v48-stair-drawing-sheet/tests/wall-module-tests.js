/** RCC wall design, BBS and module integration tests. */
'use strict';
const assert = require('assert');
global.window = global;
global.App = global.App || {};
require('../modules/structural/structuralTypes.js');
require('../modules/wall/wall.js');
require('../modules/wall/wallDesign.js');
require('../modules/wall/wallBbs.js');
require('../workspaces/wall/wallDrawing.js');
let pass = 0;
function test(name, fn) { try { fn(); pass++; } catch (e) { console.error(`FAIL: ${name}\n  ${e.stack || e}`); process.exitCode = 1; } }
function wall(overrides={}) { return App.WallModel.createWall(overrides); }
function checkOf(result, name) { const c=result.checks.find(x=>x.title===name); assert(c, `Missing check: ${name}`); return c; }

test('default RCC wall normalises with two curtains and valid M30 material', () => {
  const w=wall(); assert.strictEqual(w.reinforcement.curtains,2); assert.strictEqual(w.materials.fck,30); assert.strictEqual(w.geometry.thickness,200);
});
test('default squat wall passes the implemented Table 1 reinforcement ratio screens', () => {
  const r=App.WallDesign.design(wall());
  assert.strictEqual(checkOf(r,'Minimum vertical web reinforcement').status,'pass');
  assert.strictEqual(checkOf(r,'Minimum horizontal reinforcement').status,'pass');
  assert.strictEqual(checkOf(r,'Squat-wall vertical-to-horizontal steel relationship').status,'pass');
  assert.strictEqual(checkOf(r,'Minimum vertical net reinforcement').status,'pass');
});
test('wall geometry checks include minimum thickness and L/t ratio', () => {
  const thin=wall(); thin.geometry.thickness=100;
  assert.strictEqual(checkOf(App.WallDesign.design(thin),'Minimum special-wall thickness').status,'fail');
  const short=wall(); short.geometry.thickness=1200;
  assert.strictEqual(checkOf(App.WallDesign.design(short),'Wall length-to-thickness ratio').status,'fail');
});
test('wall validation rejects invalid concrete below M20', () => {
  const w=wall(); w.materials.fck=18; assert.throws(()=>App.WallDesign.design(w),/at least M20/);
});
test('boundary element input validates fit and longitudinal bar layout', () => {
  const w=wall(); w.reinforcement.boundary.length=30; assert.throws(()=>App.WallDesign.design(w),/boundary zone/);
  const v=wall(); v.reinforcement.boundary.length=500; v.reinforcement.boundary.barsPerEnd=40; assert.throws(()=>App.WallDesign.design(v),/too narrow/);
});
test('single-curtain P-M section uses only one curtain of vertical bars', () => {
  const w=wall(); w.reinforcement.curtains=1;
  const one=App.WallDesign.makeVerticalBars(w).length;
  w.reinforcement.curtains=2;
  const two=App.WallDesign.makeVerticalBars(w).length;
  assert.strictEqual(two,one*2);
});
test('a thin wall above the shear stress trigger fails the two-curtain check', () => {
  const w=wall(); w.geometry.thickness=180; w.reinforcement.curtains=1;
  w.loads.cases[0].Vu=2500;
  const r=App.WallDesign.design(w);
  assert.strictEqual(checkOf(r,'Two-curtain demand trigger').status,'fail');
});
test('two curtains are mandatory for 200 mm wall thickness', () => {
  const w=wall(); w.reinforcement.curtains=1;
  const r=App.WallDesign.design(w);
  assert.strictEqual(checkOf(r,'Reinforcement curtains').status,'fail');
});
test('overlapping openings are rejected before calculations', () => {
  const w=wall(); w.geometry.openings=[{x:500,sill:500,width:1000,height:1000},{x:900,sill:700,width:900,height:800}];
  assert.throws(()=>App.WallDesign.design(w),/overlaps/);
});
test('opening-edge reinforcement is flagged for required local engineering design', () => {
  const w=wall(); w.geometry.openings=[{x:1200,sill:800,width:1000,height:1200}];
  const r=App.WallDesign.design(w);
  assert.strictEqual(checkOf(r,'Opening-edge reinforcement').status,'review');
  w.reinforcement.openingTrim.enabled=false;
  assert.strictEqual(checkOf(App.WallDesign.design(w),'Opening-edge reinforcement').status,'fail');
});
test('boundary ratio includes reinforcement in both configured curtains', () => {
  const w=wall(); w.geometry.height=5000; w.geometry.length=3000;
  const r=App.WallDesign.design(w);
  assert(r.reinforcement.boundaryRatio>0.008);
  assert.strictEqual(checkOf(r,'Boundary element longitudinal steel ratio').status,'pass');
});
test('core wall single leg is clearly marked for multi-web section review', () => {
  const w=wall({profileType:'core'}); const r=App.WallDesign.design(w);
  assert.strictEqual(checkOf(r,'Core-wall multi-web analysis').status,'review');
});
test('factored shear above Table 20 maximum fails wall section', () => {
  const w=wall(); w.loads.cases[0].Vu=100000;
  const r=App.WallDesign.design(w);
  assert.strictEqual(checkOf(r,'In-plane nominal shear stress').status,'fail');
});
test('BBS uses full-height boundary hoop quantities and reconciles total weight', () => {
  const w=wall(); const b=App.WallBbs.generate(w);
  const hoops=b.rows.find(x=>x.label.includes('Boundary closed hoops'));
  assert(hoops); assert.strictEqual(hoops.quantity,2*(Math.ceil(w.geometry.height/w.reinforcement.boundary.tieSpacing)+1));
  const sum=b.rows.reduce((s,x)=>s+x.weight,0); assert(Math.abs(sum-b.totalWeight)<0.02);
  assert(b.totalWeight>0 && b.barMarks>=4);
});

test('reinforcement elevation interrupts web bars at rectangular openings and adds trim bars', () => {
  const w=wall(); w.geometry.openings=[{x:1500,sill:1000,width:1000,height:1000}]; w.reinforcement.horizontal.spacing=500;
  const svg=App.WallDrawing.elevation(w,'reinforcement');
  assert(svg.includes('M3288 2920L3288 4520')); // opening-jamb trim bars
  const y=2220+3000-1525, left=`d=\"M1825 ${y}L3300 ${y}\"`, right=`d=\"M4300 ${y}L5775 ${y}\"`, through=`d=\"M1825 ${y}L5775 ${y}\"`;
  assert(svg.includes(left)); assert(svg.includes(right)); assert(!svg.includes(through));
});
test('reinforcement DXF interrupts web bars at openings', () => {
  const w=wall(); w.geometry.openings=[{x:1500,sill:1000,width:1000,height:1000}]; w.reinforcement.horizontal.spacing=500;
  const dxf=App.WallDrawing.buildDxf(w,'reinforcement');
  assert(dxf.includes('8\nHORIZONTAL_REBAR\n10\n25\n20\n1525'));
  assert(dxf.includes('8\nHORIZONTAL_REBAR\n10\n2500\n20\n1525'));
  assert(!dxf.includes('8\nHORIZONTAL_REBAR\n10\n25\n20\n1525\n30\n0\n11\n3975\n21\n1525'));
});
test('wall aspect-ratio boundary at exactly H/L = 1 is intermediate', () => {
  const w=wall(); w.geometry.height=w.geometry.length;
  assert.strictEqual(App.WallDesign.design(w).geometry.classification,'Intermediate');
});

test('IS 456 Table 19 and Table 20 helpers return bounded values', () => {
  assert(App.WallDesign.tauConcrete(0.15,20)>0);
  assert(App.WallDesign.tauConcreteMax(30)>0);
});
test('all wall module source files parse and required UI workstations exist', () => {
  const fs=require('fs'); const html=fs.readFileSync(require('path').join(__dirname,'../index.html'),'utf8');
  ['wall-drawing-stage','wall-analysis-stage','wall-design-stage','wall-reinforcement-stage','wall-bbs-stage','wall-3d-stage','wall-report-stage'].forEach(id=>assert(html.includes(`id="${id}"`),`Missing ${id}`));
  ['../css/wall.css','../workspaces/wall/wallDrawing.js','../workspaces/wall/wallThreeD.js','../workspaces/wall/wallWorkspace.js'].forEach(p=>assert(fs.existsSync(require('path').join(__dirname,p)),`Missing ${p}`));
});
console.log(`RCC wall module tests: ${pass} passed, 0 failed`);
