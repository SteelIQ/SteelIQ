/** Beam analysis, design, type mapping and BBS regression tests. */
'use strict';
global.window=global;global.App=global.App||{};
require('../modules/column/columnTypes.js');
require('../modules/structural/structuralTypes.js');
require('../modules/column/devlap.js');
require('../modules/column/loads.js');
require('../modules/beam/beam.js');
require('../modules/beam/beamAnalysis.js');
require('../modules/beam/beamDesign.js');
require('../modules/beam/beamBbs.js');
const A=global.App;
let pass=0,fail=0;
function check(label,condition){if(condition)pass++;else{fail++;console.log(`FAIL: ${label}`);}}
function approx(a,b,tol){return Math.abs(a-b)<=tol;}
const base=()=>A.BeamModel.createBeam({name:'B1',profileType:'rectangular',geometry:{spanLength:6000,sectionParameters:{width:300,depth:600}},materials:{concreteGrade:'M25',steelGrade:'Fe500',unitWeight:25,clearCover:30,aggregateSize:20},loads:{includeSelfWeight:false,cases:[{id:'dl',type:'DL',label:'Dead load',udl:10,partialLoads:[],pointLoads:[]},{id:'ll',type:'LL',label:'Live load',udl:0,partialLoads:[],pointLoads:[]}]},analysis:{supportCondition:'simply-supported',supportPositions:[0,6000],meshSegmentsPerSpan:24,includeSelfWeight:false}});
{
  const b=base();
  check('beam definition has stable identity and shared profile id',!!b.id&&b.typeDefinitionId==='beam.rectangular');
  check('beam defaults support data and reinforcement',b.analysis.supportPositions.length===2&&b.reinforcement.stirrups.diameter>0);
  const sp=A.BeamAnalysis.sectionProperties(b);
  check('rectangular section area is width times depth',sp.area===180000);
  check('rectangular inertia is bD^3/12',approx(sp.I,300*600**3/12,1e-6));
  const result=A.BeamAnalysis.analyze(b);
  check('service-load maximum sagging moment matches  wL²/8 within mesh tolerance',approx(result.service.positiveMoment.moment,45,0.2));
  check('factored IS456 combination envelope includes 1.5(DL+LL)',result.envelope.maxPositiveMoment.combo==='1.5(DL+LL)'&&approx(result.envelope.maxPositiveMoment.value,67.5,0.3));
  check('shear envelope is approximately wL/2 for factored UDL',approx(Math.abs(result.envelope.maxShear.value),45,0.4));
  check('support vertical reactions balance factored loading',approx(result.combinations[0].result.reactions.filter(r=>r.dof%2===0).reduce((s,r)=>s+r.value/1000,0),90,0.2));
  check('analysis returns discretised result samples',result.service.samples.length>40);
}
{
  const b=base();b.loads.cases=[{id:'dl',type:'DL',label:'Point',udl:0,partialLoads:[],pointLoads:[{position:3000,magnitude:60}]}];
  const r=A.BeamAnalysis.analyze(b);
  check('central point load yields M≈PL/4',approx(r.service.positiveMoment.moment,90,0.3));
  check('central point load gives equal end reactions',approx(r.service.reactions.filter(x=>x.dof%2===0)[0].value/1000,30,0.2)&&approx(r.service.reactions.filter(x=>x.dof%2===0)[1].value/1000,30,0.2));
}
{
  const b=base();b.analysis.supportCondition='cantilever-left';b.analysis.supportPositions=[0,6000];
  const r=A.BeamAnalysis.analyze(b);
  check('cantilever UDL produces negative root moment',r.service.negativeMoment.moment<0);
  check('cantilever has one vertical support reaction and one fixed-end moment',r.service.reactions.length===2&&r.service.reactions.some(x=>x.dof%2===1));
}
{
  const b=base();b.analysis.supportCondition='continuous';b.analysis.supportPositions=[0,3000,6000];
  const r=A.BeamAnalysis.analyze(b);
  check('continuous beam mesh includes internal support',r.service.supports.includes(3000));
  check('continuous beam develops non-zero internal support response',r.service.reactions.length>=3);
  check('mesh subdivisions are created per span',r.service.nodes.filter(x=>x<3000).length>10&&r.service.nodes.filter(x=>x>3000).length>10);
}
{
  const b=base();b.loads.cases[0].partialLoads=[{id:'p',start:1000,end:4000,intensity:5}];
  const r=A.BeamAnalysis.analyze(b);
  check('partial UDL start and end are included in the FE mesh',r.service.nodes.includes(1000)&&r.service.nodes.includes(4000));
  b.loads.cases[0].pointLoads=[{position:7000,magnitude:10}];
  let threw=false;try{A.BeamAnalysis.analyze(b);}catch(e){threw=/within 0–6000/.test(e.message);}
  check('loads outside beam length are rejected explicitly',threw);
}
{
  const b=base();
  // Use a deliberately higher demand so the default 2T16 bottom bars are
  // genuinely insufficient; the 6 m baseline only needed the minimum steel.
  b.geometry.spanLength=8000;b.analysis.supportPositions=[0,8000];
  const r=A.BeamAnalysis.analyze(b),design=A.BeamDesign.design(b,r);
  check('IS456 design returns flexure and shear checks',!!design.flexure.bottom&&!!design.flexure.top&&!!design.shear);
  check('insufficient actually provided longitudinal steel is flagged even when an auto candidate exists',design.flexure.bottom.status==='fail'&&design.checks.some(c=>c.label==='Required longitudinal tension steel'&&c.status==='fail'));
  const candidate=design;A.BeamDesign.applyRecommendations(b,candidate);const applied=A.BeamDesign.design(b,r);
  check('applying candidate longitudinal bars rechecks provided steel',applied.flexure.bottom.providedAst>=applied.flexure.bottom.requiredAst&&applied.flexure.bottom.status==='pass');
  check('candidate application also resolves minimum top-face steel',applied.flexure.top.providedAst>=applied.flexure.top.requiredAst&&applied.flexure.top.status==='pass');
  check('IS456 design includes minimum/maximum steel checks',design.flexure.bottom.checks.some(c=>/Minimum longitudinal/.test(c.label))&&design.flexure.bottom.checks.some(c=>/Maximum longitudinal/.test(c.label)));
  check('minimum tensile steel uses effective depth d (0.85*bw*d/fy)',approx(design.flexure.bottom.minAst,0.85*design.flexure.bottom.webWidth*design.flexure.bottom.d/500,1e-9));
  check('IS456 design returns a bounded positive stirrup spacing',design.shear.maximumSpacing>0&&design.shear.maximumSpacing<=300);
  check('deflection result explicitly identifies a preliminary screen',design.deflection.note.includes('not the full IS 456'));
  const t=A.BeamModel.createBeam({profileType:'t-beam'});const tsp=A.BeamAnalysis.sectionProperties(t);
  check('T-beam section properties include flange area',tsp.area>tsp.webWidth*tsp.depth);
  const l=A.BeamModel.createBeam({profileType:'l-beam'});const lsp=A.BeamAnalysis.sectionProperties(l);
  check('L-beam profile returns positive section properties',lsp.area>0&&lsp.I>0);
  const i=A.BeamModel.createBeam({profileType:'inverted-t'});const isp=A.BeamAnalysis.sectionProperties(i);
  check('inverted T section returns positive section properties',isp.area>0&&isp.I>0);
  const unsupported=A.BeamModel.cloneBeam(b);unsupported.designCode='ACI 318';
  let rejected=false;try{A.BeamDesign.design(unsupported,r);}catch(e){rejected=/only for IS 456/.test(e.message);}
  check('unimplemented design codes cannot silently run IS456 formulas',rejected);
}
{
  const b=base(),d=A.BeamBBS.build(b,null);
  check('BBS generates bottom/top bars and closed links',d.rows.length>=3&&d.rows.some(r=>r.item.includes('Closed links')));
  check('BBS total weight equals sum of marks',approx(d.totals.weight,d.rows.reduce((s,r)=>s+r.totalWeight,0),1e-6));
  check('BBS total steel length is positive',d.totals.length>0);
}

{
  const b=base();b.loads.includeSelfWeight=true;b.analysis.includeSelfWeight=true;
  const r=A.BeamAnalysis.analyze(b);
  check('automatic self-weight is derived from the selected gross section (300×600×25 = 4.5 kN/m)',approx(r.selfWeight,4.5,1e-9));
  check('self-weight is included once in service analysis',approx(r.service.positiveMoment.moment,65.25,0.3));
  const noSw=base();noSw.loads.includeSelfWeight=false;
  const nr=A.BeamAnalysis.analyze(noSw);
  check('self-weight can be disabled without changing the entered dead load',nr.selfWeight===0&&approx(nr.service.positiveMoment.moment,45,0.2));
}
{
  const bad=base();bad.profileType='t-beam';bad.type='t-beam';bad.geometry.sectionParameters={webWidth:300,flangeWidth:250,flangeThickness:125,depth:600};
  let rejected=false;try{A.BeamAnalysis.analyze(bad);}catch(e){rejected=/Flange width must be greater/.test(e.message);}
  check('invalid T-beam flange geometry is rejected before analysis',rejected);
  const m45=base();m45.materials.concreteGrade='M45';
  let gradeRejected=false;try{A.BeamDesign.design(m45,A.BeamAnalysis.analyze(m45));}catch(e){gradeRejected=/M15 to M40/.test(e.message);}
  check('unsupported M45 shear-table range is not silently clamped to M40',gradeRejected);
  const continuous=base();continuous.analysis.supportCondition='continuous';continuous.analysis.supportPositions=[0,6000];
  let supportRejected=false;try{A.BeamAnalysis.analyze(continuous);}catch(e){supportRejected=/internal support/.test(e.message);}
  check('continuous beam requires an actual intermediate support',supportRejected);
  const unknown=base();unknown.loads.cases[0].type='OTHER';
  let caseRejected=false;try{A.BeamAnalysis.analyze(unknown);}catch(e){caseRejected=/Unsupported load case type/.test(e.message);}
  check('unknown load case types cannot silently disappear from combinations',caseRejected);
}

console.log(`Beam engine: ${pass} passed, ${fail} failed.`);
process.exitCode=fail>0?1:0;
