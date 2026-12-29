/** Beam schedule / Building Modeler shared-instance persistence tests. */
'use strict';
global.window=global;
global.App=global.App||{};
const A=global.App;
A.DESIGN_CODES=A.DESIGN_CODES||['IS 456 : 2000','IS 13920 : 2016','ACI 318','Eurocode 2','BS 8110'];
A.bus=A.bus||{emit(){},on(){}};
A.Storage=A.Storage||{get(){return null;},set(){}};
require('../modules/column/columnTypes.js');
require('../modules/column/column.js');
require('../modules/structural/structuralTypes.js');
require('../modules/stair/stair.js');
require('../modules/building/buildingModel.js');
require('../modules/building/structuralRegistry.js');
require('../modules/beam/beam.js');
require('../core/state.js');
const state=A.state;
state._scheduleSave=()=>{};
let pass=0,fail=0;
function check(label,condition){if(condition)pass++;else{fail++;console.log(`FAIL: ${label}`);}}
{
  const def=state.addBeam({name:'B1'});
  const physical=state.addBuildingElement('beam',{name:'BM-01',start:{x:0,y:0,z:3000},end:{x:6000,y:0,z:3000},levelStoreyId:'level-gf'});
  state.linkBuildingBeam(def.id,physical.id);
  check('physical beam receives a stable design-definition link',physical.designLinks.beam===def.id);
  check('linked beam has an instance-specific load/analysis snapshot',!!physical.instanceLoads&&Array.isArray(physical.instanceLoads.loads.cases));
  const linked=state.getBeamForPhysicalInstance(physical.id);
  check('physical beam span is derived from its 3D endpoints',linked&&linked.geometry.spanLength===6000);
  const customLoads={includeSelfWeight:false,cases:[{id:'inst-dl',type:'DL',label:'Instance DL',udl:12,partialLoads:[],pointLoads:[]}]};
  state.updateBeamInstance(def.id,physical.id,{loads:customLoads});
  check('instance load cases remain independent from the shared schedule type',state.getBeamForPhysicalInstance(physical.id).loads.cases[0].udl===12&&def.loads.cases[0].udl===0);
  state.storeBeamInstanceResult(def.id,physical.id,{analysis:{marker:'cached'},design:{marker:'cached'}});
  check('analysis/design results are stored against the physical instance',physical.instanceLoads.results.analysis.marker==='cached');
  state.updateBeam(def.id,{geometry:{sectionParameters:{width:300,depth:600}}});
  check('shared section change invalidates linked instance results',physical.instanceLoads.results===null&&physical.instanceLoads.status==='not-calculated');
  check('shared section changes synchronize the physical member envelope',physical.width===300&&physical.depth===600);
  state.storeBeamInstanceResult(def.id,physical.id,{analysis:{marker:'cached-again'}});
  state.updateBuildingModel(model=>{const item=model.physicalElements.find(x=>x.id===physical.id);item.end.x=7000;});
  check('physical endpoint edit invalidates instance analysis results',physical.instanceLoads.results===null);
  check('physical endpoint edit updates stored instance span length',physical.instanceLoads.geometry.spanLength===7000);
  check('default end support follows a moved physical beam endpoint',JSON.stringify(physical.instanceLoads.analysis.supportPositions)==='[0,7000]');
  const afterMove=state.getBeamForPhysicalInstance(physical.id);
  check('reopened instance uses updated physical span',afterMove.geometry.spanLength===7000&&afterMove.loads.cases[0].udl===12);
  def.lastBbs={rows:[1]};def.lastAnalysis={cached:true};
  const duplicate=state.duplicateBeam(def.id);
  check('duplicated beam schedule starts without cached analysis or BBS',duplicate.lastAnalysis===null&&duplicate.lastDesign===null&&duplicate.lastBbs===null);
  check('duplicated schedule does not inherit physical instances',state.getBeamInstances(duplicate.id).length===0);
  state.unlinkBuildingBeam(def.id,physical.id);
  check('unlink preserves the physical beam while removing the design link',physical.designLinks.beam===null&&state.buildingModel.physicalElements.includes(physical));
}
{
  const profile=state.addBeam({name:'ProfileSwitch'});
  state.updateBeam(profile.id,{profileType:'t-beam'});
  check('switching to T-beam maps the rectangular web and a valid flange profile',profile.profileType==='t-beam'&&profile.geometry.sectionParameters.webWidth===230&&profile.geometry.sectionParameters.flangeWidth>230);
  state.updateBeam(profile.id,{profileType:'rectangular'});
  check('switching back to rectangular uses the former web width, not the flange envelope',profile.profileType==='rectangular'&&profile.geometry.sectionParameters.width===230&&profile.geometry.sectionParameters.depth===450);
  state.updateBeam(profile.id,{profileType:'t-beam'});
  check('switching back to a flanged profile retains the usable flange width',profile.profileType==='t-beam'&&profile.geometry.sectionParameters.flangeWidth>profile.geometry.sectionParameters.webWidth);
}
console.log(`Beam state integration: ${pass} passed, ${fail} failed.`);
process.exitCode=fail>0?1:0;
