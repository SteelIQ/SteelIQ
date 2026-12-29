/* Beam module orchestration: one schedule definition, independent linked beam instances. */
(function(global){
  'use strict';
  const state=global.App.state,bus=global.App.bus;
  let activeTab='drawing',lastResults=null;
  const $=id=>document.getElementById(id);
  function current(){
    const def=state.getSelectedBeam();if(!def)return null;
    if(state.selectedBeamInstanceId){
      const physical=state.getBeamForPhysicalInstance(state.selectedBeamInstanceId);
      if(physical){const saved=physical.instanceLoads&&physical.instanceLoads.results; if(saved){physical.lastAnalysis=saved.analysis||null;physical.lastDesign=saved.design||null;physical.lastBbs=saved.bbs||null;}return physical;}
    }
    return def;
  }
  function show(tab){
    const valid=['drawing','analysis','design','bbs','report'];activeTab=valid.includes(tab)?tab:'drawing';
    document.querySelectorAll('[data-beam-tab]').forEach(b=>b.classList.toggle('active',b.dataset.beamTab===activeTab));
    const map={drawing:'beam-drawing-stage',analysis:'beam-analysis-stage',design:'beam-design-stage',bbs:'beam-bbs-stage',report:'beam-report-stage'};
    Object.entries(map).forEach(([key,id])=>{const el=$(id);if(el){el.hidden=key!==activeTab;el.style.display=key===activeTab?'':'none';}});
    render();
  }
  function getResults(b){
    if(!b)return {analysis:null,design:null,bbs:null};
    if(b.physicalElementId){const saved=b.instanceLoads&&b.instanceLoads.results||{};return {analysis:b.lastAnalysis||saved.analysis||null,design:b.lastDesign||saved.design||null,bbs:b.lastBbs||saved.bbs||null};}
    return {analysis:b.lastAnalysis||null,design:b.lastDesign||null,bbs:b.lastBbs||null};
  }
  function persistResults(b,results){
    if(b.physicalElementId){state.storeBeamInstanceResult(state.selectedBeamId,b.physicalElementId,results);}
    else {const def=state.getBeam(b.id);def.lastAnalysis=results.analysis;def.lastDesign=results.design;def.lastBbs=results.bbs;def.lastCalculatedAt=Date.now();state._scheduleSave();bus.emit('beam:updated',def);bus.emit('state:changed',state.snapshot());}
  }
  function validate(b){
    if(!b)throw new Error('Select a beam first.');
    const g=b.geometry||{},L=Number(g.spanLength),p=g.sectionParameters||{};
    if(!(Number.isFinite(L)&&L>0))throw new Error('Beam centre-line span must be a positive finite value.');
    global.App.BeamAnalysis.validateSection(b);
    const mat=b.materials||{};
    if(!(Number(mat.unitWeight)>0))throw new Error('Concrete unit weight must be greater than zero.');
    if(!(Number(mat.clearCover)>=0))throw new Error('Nominal cover cannot be negative.');
    const swL=Number(g.supportWidthLeft)||0,swR=Number(g.supportWidthRight)||0;
    if(swL<0||swR<0||swL+swR>=2*L)throw new Error('Support widths must be non-negative and leave a positive clear span.');
    const deflectionLimit=Number(b.analysis&&b.analysis.deflectionLimit);
    if(!(Number.isFinite(deflectionLimit)&&deflectionLimit>0))throw new Error('Deflection limit ratio must be greater than zero.');
    const loads=b.loads&&b.loads.cases||[];
    if(!loads.length)throw new Error('Add at least one load case before analysis.');
    for(const c of loads){
      if(!['DL','LL','WL','EL'].includes(c.type))throw new Error(`Unsupported load case type in ${c.label||'load case'}.`);
      if(!Number.isFinite(Number(c.udl)))throw new Error(`UDL in ${c.label||c.type} must be a valid number.`);
      for(const pt of c.pointLoads||[])if(!(Number.isFinite(Number(pt.position))&&Number.isFinite(Number(pt.magnitude))&&Number(pt.position)>=0&&Number(pt.position)<=L))throw new Error(`Point load in ${c.label||c.type} must have a valid magnitude and lie within 0–${L} mm.`);
      for(const part of c.partialLoads||[])if(!(Number.isFinite(Number(part.start))&&Number.isFinite(Number(part.end))&&Number.isFinite(Number(part.intensity))&&Number(part.start)>=0&&Number(part.end)<=L&&Number(part.end)>Number(part.start)))throw new Error(`Partial UDL in ${c.label||c.type} must have a valid intensity and lie within the beam span.`);
    }
    const supports=(b.analysis.supportPositions||[0,L]).map(Number);
    if(supports.length<2||supports.some(x=>!Number.isFinite(x)||x<0||x>L))throw new Error('Provide at least two support positions within the beam span.');
    if((b.analysis.supportCondition||'simply-supported')==='continuous'&&!supports.some(x=>x>1e-6&&x<L-1e-6))throw new Error('A continuous beam requires at least one internal support. Enter positions such as 0, 3000, 6000.');
    return true;
  }
  function runAnalysis(){
    const b=current();validate(b);
    const analysis=global.App.BeamAnalysis.analyze(b);
    const old=getResults(b);const design=null,bbs=null;
    persistResults(b,{analysis,design,bbs,generatedAt:new Date().toISOString()});
    lastResults={analysis,design,bbs};
    global.App.Toast.show('Beam analysis completed. Review the diagrams and governing actions.');
    show('analysis');return analysis;
  }
  function runDesign(){
    const b=current();validate(b);let old=getResults(b),analysis=old.analysis;
    if(!analysis)analysis=global.App.BeamAnalysis.analyze(b);
    const design=global.App.BeamDesign.design(b,analysis);
    const bbs=global.App.BeamBBS.build(b,design);
    persistResults(b,{analysis,design,bbs,generatedAt:new Date().toISOString()});
    lastResults={analysis,design,bbs};
    global.App.Toast.show('Preliminary IS 456 beam checks completed. Review all warnings and assumptions.');
    show('design');return design;
  }
  function generateBbs(){
    const b=current();if(!b)throw new Error('Select a beam first.');
    const results=getResults(b);const bbs=global.App.BeamBBS.build(b,results.design);
    persistResults(b,{analysis:results.analysis,design:results.design,bbs,generatedAt:new Date().toISOString()});
    global.App.Toast.show('Beam BBS generated from the current reinforcement arrangement.');show('bbs');return bbs;
  }
  function applyRecommendations(){
    const b=current();if(!b)throw new Error('Select a beam first.');
    const results=getResults(b);if(!results.design)throw new Error('Run design checks before applying recommendations.');
    const updated=global.App.BeamModel.cloneBeam(b);global.App.BeamDesign.applyRecommendations(updated,results.design);
    if(b.physicalElementId){state.updateBeamInstance(state.selectedBeamId,b.physicalElementId,{reinforcement:updated.reinforcement});}
    else state.updateBeam(b.id,{reinforcement:updated.reinforcement});
    global.App.Toast.show('Candidate reinforcement applied. Run design checks again to verify the provided arrangement.');
    render();
  }
  function render(){
    const b=current(),res=getResults(b);const badge=$('beam-state-badge');
    if(badge)badge.textContent=res.design?res.design.status:res.analysis?'Analysed':b?(b.status||'Draft'):'No beam selected';
    global.App.BeamDrawing.render(b,res.analysis);
    global.App.BeamAnalysisPanel.render(res.analysis);
    global.App.BeamDesignPanel.render(res.design);
    global.App.BeamBbsPanel.render(res.bbs);
    global.App.BeamReportPanel.render(b,res.analysis,res.design,res.bbs);
    if(global.App.BeamList)global.App.BeamList.render();
    if(global.App.BeamProperties)global.App.BeamProperties.render();
  }
  function activate(){
    document.body.classList.add('mode-beam');
    const stage=$('beam-stage');if(stage){stage.style.display='flex';}
    global.requestAnimationFrame(()=>{if(stage){stage.style.minHeight='0';}render();});
  }
  function init(){
    document.querySelectorAll('[data-beam-tab]').forEach(btn=>btn.addEventListener('click',()=>show(btn.dataset.beamTab)));
    $('beam-run-analysis').addEventListener('click',()=>{try{runAnalysis();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-run-design').addEventListener('click',()=>{try{runDesign();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-export-svg').addEventListener('click',()=>{try{global.App.BeamDrawing.exportSvg();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-export-dxf').addEventListener('click',()=>{try{global.App.BeamDrawing.exportDxf(current());}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-cad-fit').addEventListener('click',()=>global.App.BeamDrawing.fit());
    $('beam-cad-zoom-in').addEventListener('click',()=>global.App.BeamDrawing.zoom(1.25));
    $('beam-cad-zoom-out').addEventListener('click',()=>global.App.BeamDrawing.zoom(0.8));
    $('beam-cad-grid').addEventListener('change',(e)=>global.App.BeamDrawing.toggleGrid(e.target.checked));
    $('beam-cad-axes').addEventListener('change',(e)=>global.App.BeamDrawing.toggleAxes(e.target.checked));
    $('beam-bbs-build').addEventListener('click',()=>{try{generateBbs();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-bbs-csv').addEventListener('click',()=>{try{global.App.BeamBbsPanel.exportCsv();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-bbs-export-svg').addEventListener('click',()=>{try{global.App.BeamBbsPanel.exportSvg();}catch(e){global.App.Toast.show(e.message,{danger:true});}});
    $('beam-print-report').addEventListener('click',()=>{show('report');global.requestAnimationFrame(()=>global.print());});
    ['state:changed','state:loaded','beam:selected','beam:updated','beam:instance-selected','beam:instance-updated','module:changed','building:changed'].forEach(ev=>bus.on(ev,()=>{if(state.activeModule==='beam')render();}));
    show('drawing');
  }
  global.App=global.App||{};global.App.BeamWorkspace={init,render,activate,show,current,runAnalysis,runDesign,generateBbs,applyRecommendations,getResults,validate,activeTab:()=>activeTab};
})(window);
