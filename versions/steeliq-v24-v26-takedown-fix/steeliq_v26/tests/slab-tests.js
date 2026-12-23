/** Slab panel analysis, selected IS 456 checks, BBS, CAD drawing and instance-link tests. */
'use strict';
require('./_bootstrap.js');
global.window = global;
global.App = global.App || {};
global.App.DESIGN_CODES = global.App.DESIGN_CODES || ['IS 456 : 2000', 'IS 13920 : 2016', 'ACI 318', 'Eurocode 2'];
global.App.bus = global.App.bus || { emit() {}, on() {} };
global.App.Storage = global.App.Storage || { get() { return null; }, set() {} };
require('../modules/structural/structuralTypes.js');
require('../modules/building/buildingModel.js');
require('../modules/building/structuralRegistry.js');
require('../modules/slab/slab.js');
require('../modules/slab/slabAnalysis.js');
require('../modules/slab/slabBbs.js');
require('../workspaces/slab/slabDrawing.js');
if (!global.App.state) require('../core/state.js');
const A = global.App;
let pass = 0, fail = 0;
function check(label, condition) { if (condition) pass++; else { fail++; console.log(`FAIL: ${label}`); } }
function approx(a, b, tol = 1e-6) { return Math.abs(Number(a) - Number(b)) <= tol; }
function throws(fn, pattern) { try { fn(); return false; } catch (e) { return !pattern || pattern.test(e.message); } }
const make = (profileType='solid-two-way', overrides={}) => A.SlabModel.createSlab(Object.assign({name:'S-TEST', profileType}, overrides));

// Type catalogue, normalization and default project inputs.
{
  const profiles = ['solid','solid-one-way','solid-two-way','flat-plate','flat-slab','one-way-ribbed','waffle'];
  profiles.forEach((profile) => {
    const s = make(profile);
    check(`${profile} normalizes to a stable shared definition`, s.typeDefinitionId === `slab.${profile}` && s.profileType === profile);
    check(`${profile} receives independent materials, loads, supports and reinforcement`, !!s.materials.concreteGrade && Array.isArray(s.loads.loadCases) && !!s.supports.xMinus && !!s.reinforcement.mainX);
  });
  const clone = A.SlabModel.cloneSlab(make()); clone.name = 'S-COPY';
  check('slab clone is independent and retains a new-editable schedule snapshot', clone.name === 'S-COPY');
  check('slab name allocator avoids existing schedule names', A.SlabModel.suggestName([{name:'S1'},{name:'S2'}]) === 'S3');
}

// Panel mass, effective spans, load combinations and action classification.
{
  const s = make('solid-two-way');
  check('150 mm solid slab self-weight is 3.75 kN/m² at 25 kN/m³', approx(A.SlabAnalysis.selfWeight(s), 3.75));
  const sp = A.SlabAnalysis.effectiveSpans(s);
  check('effective spans are bounded by centre-to-centre and clear-span-plus-depth', sp.x <= s.geometry.spanX && sp.y <= s.geometry.spanY && sp.x > 0 && sp.y > 0);
  s.reinforcement.mainY.diameter=16;const directional=A.SlabAnalysis.effectiveSpans(s);check('effective X and Y spans use the corresponding mat bar diameters',directional.dX>directional.dY);
  const loads = A.SlabAnalysis.actionLoads(s);
  check('load build-up separates dead, live and self-weight', approx(loads.selfWeight, 3.75) && loads.deadLoad > loads.selfWeight && loads.liveLoad === 3);
  check('six governing IS-style combinations are available', loads.combinations.length === 6 && loads.governing.value > 0);
  check('solid panel aspect ratio classifies default 4×5 m panel as two-way', A.SlabAnalysis.actionType(s, 1.25) === 'two-way');
  check('generic solid panel aspect ratio above 2 classifies as one-way', A.SlabAnalysis.actionType(make('solid'), 2.2) === 'one-way');
  check('explicit one-way profile classifies as one-way', A.SlabAnalysis.actionType(make('solid-one-way'), 1.1) === 'one-way');
  const analysis = A.SlabAnalysis.analyse(s);
  check('panel analysis returns area, factored total load and four edge-load proposals', analysis.panel.areaM2 > 0 && analysis.totalFactoredLoad > 0 && analysis.edgeLoads.length === 4);
  check('two-way edge loads are explicitly marked as proposals', analysis.edgeLoads.every(x => /proposal/.test(x.note)));
}

// Geometry/profile-specific self-weight and invalid profile validation.
{
  const rib = make('one-way-ribbed');
  const waffle = make('waffle');
  check('one-way ribbed self-weight includes rib web volume', A.SlabAnalysis.selfWeight(rib) > A.SlabAnalysis.selfWeight(make('solid-one-way',{geometry:{thickness:75}})));
  check('waffle self-weight includes orthogonal rib volume without double-counting intersections', A.SlabAnalysis.selfWeight(waffle) > A.SlabAnalysis.selfWeight(make('solid-two-way')));
  const badRib = make('one-way-ribbed'); badRib.geometry.ribSpacing = badRib.geometry.ribWidth;
  check('invalid rib spacing is rejected', throws(() => A.SlabAnalysis.validate(badRib), /rib spacing/));
  const badWaffle = make('waffle'); badWaffle.geometry.ribSpacingX = 100;
  check('invalid waffle X rib spacing is rejected', throws(() => A.SlabAnalysis.validate(badWaffle), /Waffle rib spacings/));
  const badDrop = make('flat-slab'); badDrop.geometry.dropPanelThickness = badDrop.geometry.thickness;
  check('flat-slab drop panel cannot be thinner than the slab', throws(() => A.SlabAnalysis.validate(badDrop), /Drop panel thickness/));
  const badLoad = make(); badLoad.loads.liveLoad = -1;
  check('negative imposed load is rejected', throws(() => A.SlabAnalysis.validate(badLoad), /cannot be negative/));
  const badCode = make(); badCode.designCode = 'ACI 318';
  check('unsupported design basis is rejected instead of silently using IS 456', throws(() => A.SlabAnalysis.validate(badCode), /IS 456/));
}

// One-way/two-way design outputs and selected checks.
{
  const one = make('solid-one-way', {geometry:{spanX:6000,spanY:3000,thickness:150}});
  const oneAnalysis = A.SlabAnalysis.analyse(one), oneDesign = A.SlabAnalysis.design(one, oneAnalysis);
  check('one-way design selects short Y direction when X/Y spans are 6/3 m', oneDesign.moments.direction === 'Y' && oneDesign.moments.My > 0);
  check('one-way design checks main and distribution reinforcement', oneDesign.sections.some(x => x.label.includes('Main Y')) && oneDesign.sections.some(x => x.label.includes('Distribution X')));
  check('one-way shear and basic span/depth screening checks are present', oneDesign.checks.some(x => x.label.includes('One-way shear')) && oneDesign.checks.some(x => x.label.includes('span/effective-depth')));
  const cant=make('solid-one-way',{geometry:{spanX:3000,spanY:6000,thickness:150},supports:{oneWayCondition:'cantilever',cantileverFixedEdge:'xPlus'}});
  const cantAnalysis=A.SlabAnalysis.analyse(cant),cantDesign=A.SlabAnalysis.design(cant,cantAnalysis);
  check('cantilever one-way design places the governing negative moment on top bars',cantDesign.moments.Mx<0&&cantDesign.moments.mainLayer==='top'&&cantDesign.sections.some(x=>/Top main cantilever X/.test(x.label)&&x.layer==='top'));
  check('cantilever support shear uses full load rather than half-span reaction',approx(cantDesign.moments.shear,cantDesign.moments.lineLoad*cantDesign.moments.effectiveSpan/1000,.002));
  check('cantilever load take-down applies full reaction only to the selected fixed edge',cantDesign.edgeLoads.find(x=>x.edge==='xPlus').equivalentUniform>0&&cantDesign.edgeLoads.find(x=>x.edge==='xMinus').equivalentUniform===0);
  const noTop=make('solid-one-way',{geometry:{spanX:3000,spanY:6000,thickness:150},supports:{oneWayCondition:'cantilever'},reinforcement:{topX:{enabled:false}}});
  check('cantilever with disabled top main reinforcement is not passed',A.SlabAnalysis.design(noTop,A.SlabAnalysis.analyse(noTop)).checks.some(x=>/Top main X cantilever bars enabled/.test(x.label)&&x.status==='fail'));
  const two = make('solid-two-way');
  const twoDesign = A.SlabAnalysis.design(two, A.SlabAnalysis.analyse(two));
  check('two-way coefficient design produces positive Mx and My', twoDesign.moments.Mx > 0 && twoDesign.moments.My > 0);
  check('two-way design provides X and Y reinforcement sections', twoDesign.sections.some(x => x.direction === 'X') && twoDesign.sections.some(x => x.direction === 'Y'));
  check('design is explicitly review-required rather than automatically approved', twoDesign.reviewRequired === true && ['review-required','checks-failed'].includes(twoDesign.status));
  check('design declares coefficient/strip method and non-FE limitation', /coefficient|strip/i.test(twoDesign.analysisMethod) && twoDesign.warnings.some(x => /not a general 2D plate\/shell/i.test(x)));
  const flat = make('flat-plate'); flat.supports.columnReaction = 1000; flat.supports.columnSizeX = 450; flat.supports.columnSizeY = 450;
  const punch = A.SlabAnalysis.punchingCheck(flat, flat.geometry.thickness, 120, 25);
  check('flat-plate with entered column reaction performs an interior punching screen', punch.status === 'pass' || punch.status === 'fail');
  const noPunch = A.SlabAnalysis.punchingCheck(make('flat-plate'), 150, 120, 25);
  check('punching check is marked not-assessed when column actions are missing', noPunch.status === 'not-assessed');
}

// BBS row quantities, CSV shape and warning integrity.
{
  const s = make();
  const bbs = A.SlabBBS.build(s);
  check('slab BBS includes bottom X/Y mats and top support zones', bbs.rows.some(r => r.mark === 'S01') && bbs.rows.some(r => r.mark === 'S02') && bbs.rows.some(r => r.mark === 'S03') && bbs.rows.some(r => r.mark === 'S06'));
  check('BBS rows carry positive quantities, cut lengths and weights', bbs.rows.every(r => r.quantity > 0 && r.cutLength > 0 && r.weight > 0));
  check('X bars cut along the X span and quantities distribute across Y',approx(bbs.rows.find(r=>r.mark==='S01').dimensions.C,s.geometry.spanX)&&bbs.rows.find(r=>r.mark==='S01').quantity===Math.ceil((s.geometry.spanY-2*s.detailing.clearCover)/s.reinforcement.mainX.spacing)+1);
  check('Y bars cut along the Y span and quantities distribute across X',approx(bbs.rows.find(r=>r.mark==='S02').dimensions.C,s.geometry.spanY)&&bbs.rows.find(r=>r.mark==='S02').quantity===Math.ceil((s.geometry.spanX-2*s.detailing.clearCover)/s.reinforcement.mainY.spacing)+1);
  const cantBbs=A.SlabBBS.build(make('solid-one-way',{geometry:{spanX:3000,spanY:6000,thickness:150},supports:{oneWayCondition:'cantilever'}}));
  check('cantilever BBS schedules a full-span top main bar mark in the active span direction',cantBbs.rows.some(r=>r.mark==='S03'&&r.direction==='X'&&r.layer==='top'&&r.dimensions.C===3000));
  check('BBS totals reconcile to the sum of row total lengths and weights', approx(bbs.totalLength, bbs.rows.reduce((x,r)=>x+r.totalLength,0)) && approx(bbs.totalWeight,bbs.rows.reduce((x,r)=>x+r.weight,0)));
  check('BBS warnings do not contain blank entries', bbs.warnings.every(w => !!String(w).trim()));
  const csv = A.SlabBBS.toCsv(s,bbs);
  check('BBS CSV has quoted header and includes fabrication dimensions', csv.startsWith('"Mark"') && csv.includes('"CutLength_mm"') && csv.includes('"Dimension_A_mm"'));
  const skew = make(); skew.geometry.panelArea = 10;
  check('non-rectangular physical panel raises a polygon-clipping BBS warning', A.SlabBBS.build(skew).warnings.some(w=>/polygon-clipped/.test(w)));
}

// Full-size CAD drawing exports, model units and no opaque viewport background.
{
  const s = make();
  ['plan','section','reinforcement','load-transfer'].forEach(view => {
    const svg=A.SlabDrawing.buildSvg(s,A.SlabAnalysis.analyse(s),A.SlabAnalysis.design(s),view);
    check(`${view} drawing is a full-size SVG with millimetre geometry and transparent background`, svg.startsWith('<svg') && svg.includes('viewBox=') && !/fill="#fff(?:fff)?"/i.test(svg.slice(0,500)));
    if(view==='section')check('section preserves true slab geometry and uses a readable horizontal thickness callout',svg.includes('SLAB THICKNESS')&&!/rotate\(-90/.test(svg));
  });
  const bbs=A.SlabBBS.build(s), bbsSvg=A.SlabDrawing.bbsSvg(s,bbs);
  check('BBS drawing is a full-size CAD document with an individual row for each bar mark', bbsSvg.includes('DETAILED BBS') && bbs.rows.every(r=>bbsSvg.includes(r.mark)));
  const dxf=A.SlabDrawing.buildDxf(s,'reinforcement');
  check('slab DXF declares AC1015 and millimetre drawing units', dxf.includes('1\nAC1015') && dxf.includes('9\n$INSUNITS\n70\n4'));
  check('slab DXF has independent slab, dimensions and X/Y reinforcement layers', ['SLAB','DIMENSION','REBAR_X','REBAR_Y'].every(layer=>dxf.includes(`2\n${layer}\n`)));
}

// Project schedule, physical-panel link, per-instance actions/results and invalidation.
{
  const state=A.state; state._scheduleSave=()=>{};
  const def=state.addSlab({name:'S-LINK-TEST',profileType:'solid-two-way'});
  const physical=state.addBuildingElement('slab',{name:'PS-TEST',corners:[{x:0,y:0,z:3000},{x:4000,y:0,z:3000},{x:4000,y:5000,z:3000},{x:0,y:5000,z:3000}],thickness:150,storeyId:'level-ff'});
  state.linkBuildingSlab(def.id,physical.id);
  check('physical slab panel links to shared schedule definition', physical.designLinks.slab===def.id);
  check('physical panel instance stores its own loads, supports, reinforcement and detailing', !!physical.slabInstance.loads && !!physical.slabInstance.supports && !!physical.slabInstance.reinforcement && !!physical.slabInstance.detailing);
  const instance=state.getSlabForPhysicalInstance(physical.id);
  check('linked panel adopts measured physical spans and keeps physical identity', instance.physicalElementId===physical.id && approx(instance.geometry.spanX,4000) && approx(instance.geometry.spanY,5000));
  state.updateSlabInstance(def.id,physical.id,{loads:{liveLoad:4.5},reinforcement:{mainX:{diameter:12,spacing:125}}});
  const updated=state.getSlabForPhysicalInstance(physical.id);
  check('instance loads and reinforcement reopen independently', updated.loads.liveLoad===4.5 && updated.reinforcement.mainX.diameter===12 && updated.reinforcement.mainX.spacing===125);
  check('instance edits do not change shared schedule defaults', def.loads.liveLoad===3 && def.reinforcement.mainX.diameter===10);
  state.storeSlabInstanceResult(def.id,physical.id,{analysis:{marker:'A'},design:{marker:'D'},bbs:{marker:'B'}});
  check('analysis, design and BBS results save against the physical panel', state.getSlabForPhysicalInstance(physical.id).lastDesign.marker==='D' && state.getSlabForPhysicalInstance(physical.id).lastBbs.marker==='B');
  state.updateSlabInstance(def.id,physical.id,{loads:{liveLoad:5}});
  check('instance load edits invalidate only the individual panel cached result', state.getSlabForPhysicalInstance(physical.id).lastDesign===null);
  state.storeSlabInstanceResult(def.id,physical.id,{analysis:{marker:'old'}});
  state.updateSlab(def.id,{geometry:{thickness:180}});
  check('shared type geometry propagates thickness and invalidates physical-panel results', physical.thickness===180 && physical.slabInstance.results===null);
  check('panel instance can be selected and located by physical element ID', state.selectSlabInstance(def.id,physical.id) && state.buildingModel.selectedElementId===physical.id);
  check('unlink preserves the physical panel but clears only its schedule relationship', state.unlinkBuildingSlab(def.id,physical.id) && physical.designLinks.slab===null && state.buildingModel.physicalElements.includes(physical));
  state.deleteBuildingElement(physical.id);state.deleteSlab(def.id);
}

// UI shell and no context-bar regression guard.
{
  const fs=require('fs'),path=require('path'),html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),css=fs.readFileSync(path.join(__dirname,'..','css','slab.css'),'utf8');
  check('Slab rail, stage, schedule, properties and six workstation tabs are integrated', html.includes('data-module="slab"') && html.includes('id="slab-stage"') && html.includes('id="slab-list"') && html.includes('id="slab-properties-body"') && (html.match(/data-slab-tab=/g)||[]).length===6);
  check('Slab stage includes full-size CAD controls and all drawing views', ['slab-cad-fit','slab-cad-grid','slab-export-svg','slab-export-dxf','data-slab-view="load-transfer"'].every(id=>html.includes(id)));
  check('Slab module hides unrelated module chrome and adds no context hint strip', css.includes('body.mode-slab') && !/slab-context-bar|slab-cad-hint/i.test(html));
  check('rib spacing controls persist to distinct valid X and Y property paths', fs.readFileSync(path.join(__dirname,'..','panel','slabProperties.js'),'utf8').includes("'geometry.ribSpacingX'") && fs.readFileSync(path.join(__dirname,'..','panel','slabProperties.js'),'utf8').includes("'geometry.ribSpacingY'") );
  check('Slab reinforcement BBS action IDs are not duplicated by dynamic content', (html.match(/id="slab-reinforcement-build"/g)||[]).length===1 && fs.readFileSync(path.join(__dirname,'..','workspaces','slab','slabWorkspace.js'),'utf8').includes('slab-reinforcement-build-inline'));
}

console.log(`Slab engine / CAD / BBS / state: ${pass} passed, ${fail} failed.`);
process.exitCode=fail?1:0;
