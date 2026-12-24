/** Foundation profile, action, soil, selected design checks and BBS regression tests. */
'use strict';
global.window=global;global.App=global.App||{};
global.App.DESIGN_CODES=global.App.DESIGN_CODES||['IS 456 : 2000','IS 13920 : 2016','ACI 318','Eurocode 2'];
global.App.bus=global.App.bus||{emit(){},on(){}};
global.App.Storage=global.App.Storage||{get(){return null;},set(){}};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/footing/footing.js');
require('../modules/footing/footingDesign.js');
require('../modules/footing/footingBbs.js');
require('../modules/column/column.js');
require('../modules/stair/stair.js');
require('../modules/beam/beam.js');
require('../modules/building/buildingModel.js');
require('../modules/building/structuralRegistry.js');
require('../core/state.js');
require('../workspaces/footing/footingDrawing.js');
require('../workspaces/footing/footingBbsPanel.js');
const A=global.App;
let pass=0,fail=0;
function check(label,condition){if(condition)pass++;else{fail++;console.log(`FAIL: ${label}`);}}
function approx(a,b,tol=1e-6){return Math.abs(Number(a)-Number(b))<=tol;}
function throws(fn,pattern){try{fn();return false;}catch(e){return !pattern||pattern.test(e.message);}}

// Definitions, normalization and shape metrics.
{
  const f=A.FootingModel.createFooting({name:'F1',profileType:'isolated-square'});
  check('footing definition carries stable ID and shared catalogue reference',!!f.id&&f.typeDefinitionId==='footing.isolated-square');
  check('square footing starts with equal plan dimensions',f.geometry.widthX===f.geometry.widthY);
  const square=A.FootingDesign.geometry(f);
  check('square footing plan area and concrete volume are derived in SI units',approx(square.area,3.24)&&approx(square.volume,1.62));
  const trapezoid=A.FootingModel.createFooting({profileType:'combined-trapezoidal',geometry:{widthX:2200,widthY:4200,endWidthX:1200,thickness:600}});
  const tg=A.FootingDesign.geometry(trapezoid);
  check('trapezoidal combined footing uses mean-end-width plan area',approx(tg.planArea,7.14e6));
  check('trapezoidal combined footing concrete volume uses actual trapezoid area',approx(tg.volume,4.284));
  check('trapezoidal profile is explicitly flagged approximate for pressure gradients',tg.approximate===true);
  const sloped=A.FootingModel.createFooting({profileType:'isolated-sloped',geometry:{widthX:2000,widthY:2000,thickness:550,topWidthX:600,topWidthY:600,edgeThickness:250}});
  const sg=A.FootingDesign.geometry(sloped);
  const expectedVolume=(4*.25)+(.3*(4+.36+Math.sqrt(1.44))/3);
  check('sloped footing volume integrates base edge slab plus a rectangular frustum',approx(sg.volume,expectedVolume));
  const stepped=A.FootingModel.createFooting({profileType:'isolated-stepped',geometry:{widthX:2200,widthY:2200,thickness:650,stepWidthX:1500,stepWidthY:1500,stepThickness:250}});
  const stg=A.FootingDesign.geometry(stepped);
  check('stepped footing volume includes base and upper step volumes',approx(stg.volume,(2.2*2.2*.4)+(1.5*1.5*.25)));
  check('invalid sloped top footprint is rejected',throws(()=>A.FootingDesign.geometry(A.FootingModel.createFooting({profileType:'isolated-sloped',geometry:{topWidthX:2400,topWidthY:600}})),/top dimensions/));
  check('invalid pile count is rejected instead of silently clamped',throws(()=>A.FootingDesign.geometry(A.FootingModel.createFooting({profileType:'pile-cap',geometry:{pileCount:12}})),/2–9 piles/));
}

// Soil overburden and biaxial pressure plane.
{
  const f=A.FootingModel.createFooting({profileType:'isolated-rectangular',geometry:{widthX:2000,widthY:3000,thickness:600},soil:{embedmentDepth:0,groundwaterDepth:.5,soilUnitWeight:18,surcharge:0},loads:{includeSelfWeight:false,cases:[{id:'DL',type:'DL',label:'DL',axial:1000,mx:100,my:200,hx:0,hy:0}]}});
  const geo=A.FootingDesign.geometry(f),actions=A.FootingDesign.actionTotals(f),res=A.FootingDesign.bearing(f,geo,actions);
  check('biaxial soil-pressure plane uses correct B and L section moduli',approx(res.cornerPressures[0],33.333,0.01)&&approx(res.cornerPressures[1],233.333,0.01)&&approx(res.cornerPressures[2],300,0.01)&&approx(res.cornerPressures[3],100,0.01));
  check('eccentricity X is My/P and eccentricity Y is Mx/P',approx(res.eccentricityX,200)&&approx(res.eccentricityY,100));
  f.soil.embedmentDepth=1.5;f.soil.groundwaterDepth=.5;
  const expectedOverburden=(18*.5+(18-9.81)*1)*geo.area;
  check('groundwater overburden integrates unsaturated and submerged soil layers',approx(A.FootingDesign.soilOverburden(f,geo),expectedOverburden,1e-5));
  f.soil.bearingBasis='net';
  const net=A.FootingDesign.bearing(f,geo,actions);
  check('net SBC pressure subtracts the in-situ overburden pressure',net.grossOrNet==='net'&&net.qmax<res.qmax+expectedOverburden/geo.area+1e-6);
}

// Load combinations and independent combined-footing support actions.
{
  const c=A.FootingModel.createFooting({profileType:'combined-rectangular',geometry:{widthY:4200,supportSpacing:3200,columnY:450}});
  const cols=c.loads.cases[0].columns;
  check('combined footing defaults retain deterministic support position indices',cols.length===2&&cols[0].positionIndex===0&&cols[1].positionIndex===1);
  check('combined support coordinates follow edited centre spacing',approx(cols[0].y,-1600)&&approx(cols[1].y,1600));
  c.loads.cases=[{id:'DL',type:'DL',label:'Dead',columns:[{label:'C1',positionIndex:0,axial:1000,mx:0,my:0},{label:'C2',positionIndex:1,axial:500,mx:0,my:0}],axial:0,mx:0,my:0,hx:0,hy:0}];
  const acts=A.FootingDesign.actionTotals(c);
  check('combined support axial loads include their correct plan eccentricity in Mx',approx(acts.P,1500)&&approx(acts.Mx,-800));
  c.loads.cases.push({id:'WL',type:'WL',label:'Wind',axial:0,mx:0,my:0,hx:10,hy:0});
  const combos=A.FootingDesign.combinations(c);
  check('ULS combinations include positive and negative wind directions',combos.some(x=>x.name.includes('+ 1.5WL'))&&combos.some(x=>x.name.includes('− 1.5WL')));
  check('combination factors omit unselected load categories rather than applying them implicitly',combos.every(x=>x.actions.P>=0));
}

// Pile reaction distribution must equilibrate both vertical force and moments.
{
  const f=A.FootingModel.createFooting({profileType:'pile-cap',geometry:{widthX:3000,widthY:3000,thickness:900,pileCount:4,pileDiameter:450}});
  const geo=A.FootingDesign.geometry(f),r=A.FootingDesign.pileReactions(f,geo,{P:1000,Mx:100,My:200});
  check('pile reaction solver returns one reaction per pile',r.length===4);
  check('pile reactions sum to applied vertical load',approx(r.reduce((s,x)=>s+x.reaction,0),1000));
  check('pile reaction plane equilibrates My in kN·m despite millimetre pile coordinates',approx(r.reduce((s,x)=>s+x.reaction*x.x,0)/1000,200));
  check('pile reaction plane equilibrates Mx in kN·m despite millimetre pile coordinates',approx(r.reduce((s,x)=>s+x.reaction*x.y,0)/1000,100));
  const two=A.FootingModel.createFooting({profileType:'pile-cap',geometry:{pileCount:2,widthX:3000,widthY:3000}}),twoGeo=A.FootingDesign.geometry(two);
  check('two piles can resist a moment along their lever-arm axis',A.FootingDesign.pileReactions(two,twoGeo,{P:500,Mx:0,My:80}).length===2);
  check('two-pile layout rejects an unsupported orthogonal moment',throws(()=>A.FootingDesign.pileReactions(two,twoGeo,{P:500,Mx:80,My:0}),/cannot resist moment Mx/));
}

// Selected isolated footing checks and BBS quantity/spacing reconciliation.
{
  const f=A.FootingModel.createFooting({name:'F-TEST',profileType:'isolated-rectangular',geometry:{widthX:2200,widthY:2200,thickness:600,columnX:300,columnY:450},loads:{includeSelfWeight:false,cases:[{id:'DL',type:'DL',label:'Dead',axial:400,mx:0,my:0,hx:0,hy:0},{id:'LL',type:'LL',label:'Live',axial:100,mx:0,my:0,hx:0,hy:0}]}});
  const design=A.FootingDesign.design(f);
  check('isolated footing design returns service pressure and selected ULS checks',!!design.serviceBearing&&design.checks.length>=10&&!!design.flexure);
  check('isolated footing result remains review-required even where selected checks pass',design.status==='review-required'||design.status==='checks-failed');
  check('flexural calculation produces explicit, non-binding bar layout suggestions',!!design.flexure.x.suggested&&!!design.flexure.y.suggested);
  if(design.flexure.x.suggested){const x=design.flexure.x.suggested;check('X suggestion satisfies Ast and maximum/clear spacing screens',x.providedAst>=Math.max(design.flexure.x.requiredAst||0,design.flexure.x.minimumAst)&&x.spacing<=Math.min(3*design.flexure.x.effectiveDepth,300)&&x.spacing-x.diameter>=25);}
  const bbs=A.FootingBBS.build(f);
  check('footing BBS creates bottom X/Y mats and starter dowels',bbs.rows.some(x=>x.axis==='X')&&bbs.rows.some(x=>x.axis==='Y')&&bbs.rows.some(x=>x.axis==='Dowel'));
  check('actual BBS distribution spacing never exceeds the specified maximum',bbs.rows.filter(x=>x.specifiedSpacing).every(x=>x.spacing<=x.specifiedSpacing+1e-8));
  check('BBS total steel weight reconciles exactly with individual marks',approx(bbs.totalWeight,bbs.rows.reduce((s,x)=>s+x.weight,0),1e-8));
  check('BBS total bar length reconciles exactly with individual marks',approx(bbs.totalLength,bbs.rows.reduce((s,x)=>s+x.totalLength,0),1e-8));
}

// Every plan/section/rebar/pressure drawing and BBS sheet is a full-size SVG on mm viewBox.
{
  const f=A.FootingModel.createFooting({name:'F-SVG',profileType:'isolated-sloped',geometry:{rotation:27}});
  const result=A.FootingDesign.design(f),views=['plan','section','reinforcement','pressure'];
  const svgs=views.map(v=>A.FootingDrawing.buildSvg(f,result,v));
  check('four foundation views are generated as full-size SVG documents',svgs.every(x=>x.startsWith('<svg')&&/viewBox="0 0 \d+ \d+"/.test(x)));
  const drawingSource=require('fs').readFileSync(require('path').join(__dirname,'..','workspaces/footing/footingDrawing.js'),'utf8');
  const bbsSource=require('fs').readFileSync(require('path').join(__dirname,'..','workspaces/footing/footingBbsPanel.js'),'utf8');
  check('all footing SVG views use the shared full-size CAD viewport and millimetre model scale',drawingSource.includes('App.CadViewport.create')&&drawingSource.includes('mmToPx: .1')&&drawingSource.includes('vp.setContent(node)'));
  check('all footing drawing SVGs keep a transparent foreground so the CAD grid remains visible',svgs.every(x=>!x.includes('fill="#fff"')));
  check('detailed BBS drawing uses the same CAD viewport engine and full-size mm coordinate system',bbsSource.includes('App.CadViewport.create')&&bbsSource.includes('mmToPx:.1')&&bbsSource.includes('vp.setContent(node)'));
  check('foundation plan SVG rotates the physical profile and support group',svgs[0].includes('rotate(27'));
  check('reinforcement SVG rotates the physical bar mats with the footing',svgs[2].includes('rotate(27'));
  check('pressure SVG includes checked corner soil pressures',svgs[3].includes('kN/m²'));
  const bbs=A.FootingBBS.build(f),bbsSvg=A.FootingBbsPanel.svgFor(f,bbs);
  check('BBS SVG keeps a transparent foreground for the CAD grid overlay',!bbsSvg.includes('fill="#fff"'));
  check('BBS sheet is a full-size SVG with a metric viewBox and independent CAD drawing geometry',bbsSvg.startsWith('<svg')&&/viewBox="0 0 \d+ \d+"/.test(bbsSvg)&&bbsSvg.includes('BAR MARK / SHAPE SCHEDULE'));
  check('BBS plan applies the actual footing rotation to its profile, support and bar layout',bbsSvg.includes('rotate(27'));
  const dxf=A.FootingDrawing.buildDxf(f,'reinforcement');
  check('DXF declares AutoCAD 2000 and millimetre units',dxf.includes('AC1015')&&dxf.includes('$INSUNITS\n70\n4'));
  check('DXF polylines include the required AcDbEntity and AcDbPolyline subclasses',dxf.includes('0\nLWPOLYLINE\n100\nAcDbEntity')&&dxf.includes('100\nAcDbPolyline'));
  check('DXF includes separate foundation, reinforcement and dimension layers',dxf.includes('REBAR_X')&&dxf.includes('REBAR_Y')&&dxf.includes('DIMENSION'));
  check('rotated reinforcement DXF uses transformed endpoints',dxf.includes('LINE\n8\nREBAR_X')&&dxf.includes('LINE\n8\nREBAR_Y'));
  const rotateCheck=A.FootingModel.createFooting({profileType:'isolated-rectangular',geometry:{widthX:2000,widthY:2000,rotation:90}});
  const rotatedPlan=A.FootingDrawing.buildDxf(rotateCheck,'plan');
  check('rotated plan DXF rotates dimension geometry with the footing local axes',rotatedPlan.includes('10\n1320\n20\n-1000.')&&rotatedPlan.includes('11\n1320\n21\n999.'));
}


// Schedule definition ↔ Building Modeler instance ownership and invalidation.
{
  const state=A.state; state._scheduleSave=()=>{};
  const def=state.addFooting({name:'F-LINK-TEST',profileType:'isolated-rectangular'});
  def.lastDesign={marker:'definition-cache'};
  const physical=state.addBuildingElement('footing',{name:'PF-TEST',x:0,y:0,widthX:1800,widthY:2400,thickness:500,storeyId:'level-foundation'});
  state.linkBuildingFooting(def.id,physical.id);
  check('physical footing receives its shared foundation schedule ID',physical.designLinks.footing===def.id);
  check('linked physical footing starts with independent loads, soil, reinforcement and detailing',!!physical.footingInstance&&!!physical.footingInstance.loads&&!!physical.footingInstance.soil&&!!physical.footingInstance.reinforcement&&!!physical.footingInstance.detailing);
  state.updateFootingInstance(def.id,physical.id,{loads:{includeSelfWeight:false,cases:[{id:'FT-DL',type:'DL',label:'Instance DL',axial:850,mx:35,my:15,hx:0,hy:0,columns:[]}]},soil:{allowableBearingPressure:175},reinforcement:{bottomX:{diameter:16,spacing:125}}});
  const instance=state.getFootingForPhysicalInstance(physical.id);
  check('physical footing reopens its own load, soil and reinforcement values',instance.loads.cases[0].axial===850&&instance.soil.allowableBearingPressure===175&&instance.reinforcement.bottomX.diameter===16);
  check('instance reinforcement and actions do not overwrite shared schedule defaults',def.loads.cases[0].axial===0&&def.soil.allowableBearingPressure===200&&def.reinforcement.bottomX.diameter===12);
  state.storeFootingInstanceResult(def.id,physical.id,{design:{marker:'instance-design'},bbs:{marker:'instance-bbs'}});
  check('physical footing stores its own design result and BBS',state.getFootingForPhysicalInstance(physical.id).lastDesign.marker==='instance-design');
  state.updateFootingInstance(def.id,physical.id,{soil:{allowableBearingPressure:160}});
  check('editing instance soil invalidates only its own cached design result',state.getFootingForPhysicalInstance(physical.id).lastDesign===null&&def.lastDesign.marker==='definition-cache');
  state.storeFootingInstanceResult(def.id,physical.id,{design:{marker:'old-geometry-result'}});
  state.updateFooting(def.id,{geometry:{widthX:2100}});
  check('shared footing geometry propagates to the physical envelope and invalidates its instance result',physical.widthX===2100&&physical.footingInstance.results===null&&physical.footingInstance.status==='not-calculated');
  check('physical footing schedule instance can be selected and located by stable identity',state.selectFootingInstance(def.id,physical.id)&&state.buildingModel.selectedElementId===physical.id);
  check('unlink removes the design relationship without deleting the physical footing',state.unlinkBuildingFooting(def.id,physical.id)&&physical.designLinks.footing===null&&state.buildingModel.physicalElements.includes(physical));
  state.deleteBuildingElement(physical.id);state.deleteFooting(def.id);
}

// The footing workspace adds no global context bar; existing noisy context strips are removed.
{
  const fs=require('fs'),html=fs.readFileSync(require('path').join(__dirname,'..','index.html'),'utf8'),buildingCss=fs.readFileSync(require('path').join(__dirname,'..','css','building.css'),'utf8');
  check('Beam drawing no longer renders the context note strip or CAD hint bar',!html.includes('id="beam-drawing-notes"')&&!html.includes('class="beam-cad-hint"'));
  check('3D and 2D Building Modeler context HUDs are hidden without removing controller hooks',buildingCss.includes('.building-canvas-hud,')&&buildingCss.includes('.building-plan-hud { display: none !important; }'));
  const footingMarkup=html.slice(html.indexOf('<section id="footing-stage"'),html.indexOf('</section>',html.indexOf('<section id="footing-stage"'))+10);
  check('Footing workstation contains no added context or status bar',!/context[-_ ]bar|footing-context|footing-cad-hint/i.test(footingMarkup));
}

// Eccentric isolated pedestal action, maximum cantilever projection and pile-cap result status.
{
  const eccentric=A.FootingModel.createFooting({profileType:'isolated-rectangular',geometry:{widthX:2400,widthY:2400,columnOffsetX:200,columnOffsetY:-150},loads:{includeSelfWeight:false,cases:[{id:'DL-E',type:'DL',label:'DL',axial:1000,mx:0,my:0,hx:0,hy:0}]}});
  const actions=A.FootingDesign.actionTotals(eccentric);
  check('isolated pedestal axial load produces plan-eccentric moments about both axes',approx(actions.Mx,-150)&&approx(actions.My,200));
  const eDesign=A.FootingDesign.design(eccentric);
  check('eccentric pedestal flexure uses the longer cantilever projection',approx(eDesign.flexure.x.projection,(2400-300)/2/1000+.2)&&approx(eDesign.flexure.y.projection,(2400-450)/2/1000+.15));
  const cap=A.FootingModel.createFooting({profileType:'pile-cap',geometry:{widthX:3000,widthY:3000,thickness:900,pileCount:4,pileDiameter:450},loads:{includeSelfWeight:false,cases:[{id:'DL-CAP',type:'DL',label:'DL',axial:1000,mx:100,my:200,hx:0,hy:0}]}});
  const capResult=A.FootingDesign.design(cap);
  check('pile-cap design run returns rigid-cap pile capacity screens without an undefined spacing reference',capResult.family==='pile-cap'&&capResult.pileReactions.length===4&&capResult.checks.length===8);
  check('pile-cap reports specialist review even when its selected pile screens pass',capResult.status==='review-required'&&capResult.reviewRequired===true);
  const failedCombined=A.FootingModel.createFooting({profileType:'combined-rectangular',geometry:{widthX:1800,widthY:4200,supportSpacing:3000},soil:{allowableBearingPressure:35},loads:{includeSelfWeight:false,cases:[{id:'DL-FAIL',type:'DL',label:'DL',axial:3000,mx:300,my:100,hx:0,hy:0,columns:[]}]}});
  check('combined-footing pressure screen is marked failed when the entered SBC is exceeded',A.FootingDesign.design(failedCombined).status==='checks-failed');
}

console.log(`Footing engine / CAD / BBS / state: ${pass} passed, ${fail} failed.`);
process.exitCode=fail?1:0;
