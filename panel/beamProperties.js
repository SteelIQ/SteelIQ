/** BeamProperties — contextual inputs for shared beam definition or selected physical instance. */
(function(global){
  'use strict';
  const state=global.App.state,bus=global.App.bus;
  const $=id=>document.getElementById(id);
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let workstation='geometry';
  function current(){
    if(state.selectedBeamInstanceId){const instance=state.getBeamForPhysicalInstance(state.selectedBeamInstanceId);if(instance)return instance;}
    return state.getSelectedBeam();
  }
  function numberInput(label,path,value,unit='',attrs=''){
    return `<div class="beam-field"><label>${esc(label)}</label><input type="number" step="any" data-beam-field="${esc(path)}" value="${esc(value)}" ${attrs}/>${unit?`<small class="beam-unit">${esc(unit)}</small>`:''}</div>`;
  }
  function textInput(label,path,value,attrs=''){
    return `<div class="beam-field"><label>${esc(label)}</label><input type="text" data-beam-field="${esc(path)}" value="${esc(value)}" ${attrs}/></div>`;
  }
  function selectInput(label,path,value,options,attrs=''){
    return `<div class="beam-field"><label>${esc(label)}</label><select data-beam-field="${esc(path)}" ${attrs}>${options.map(o=>`<option value="${esc(o.value)}" ${String(value)===String(o.value)?'selected':''}>${esc(o.label)}</option>`).join('')}</select></div>`;
  }
  function checkInput(label,path,checked){return `<div class="beam-field full"><label style="display:flex;align-items:center;gap:7px"><input style="width:auto;height:auto" type="checkbox" data-beam-field="${esc(path)}" ${checked?'checked':''}/> ${esc(label)}</label></div>`;}
  function renderGeometry(b,instance){
    const defs=global.App.StructuralTypes.list('beam'),selected=defs.find(d=>d.key===b.profileType)||defs[0],p=b.geometry.sectionParameters||{};
    const fields=selected.fields.map(f=>numberInput(f.label,`geometry.sectionParameters.${f.key}`,p[f.key]??f.default,f.unit==='mm'?'mm':f.unit||'')).join('');
    return `<div class="beam-prop-title">Beam geometry</div><div class="beam-prop-subtitle">Section definition is shared by all beam instances linked to this schedule type. Physical span length comes from the selected Building Modeler member.</div><div class="beam-form-grid">${selectInput('Section profile','profileType',b.profileType,defs.map(d=>({value:d.key,label:`${d.code} · ${d.label}`})))}${numberInput('Design span length','geometry.spanLength',b.geometry.spanLength,'mm',instance?'disabled':'' )}${numberInput('Left support width','geometry.supportWidthLeft',b.geometry.supportWidthLeft,'mm')}${numberInput('Right support width','geometry.supportWidthRight',b.geometry.supportWidthRight,'mm')}${['t-beam','l-beam','inverted-t'].includes(b.profileType)?numberInput('Effective flange width','geometry.effectiveFlangeWidth',b.geometry.effectiveFlangeWidth,'mm'):''}${numberInput('Clear cover','geometry.clearCover',b.geometry.clearCover,'mm')}<div class="beam-field full"><label>Profile dimensions · ${esc(selected.label)}</label></div>${fields}</div><div class="beam-property-note">For flanged sections, verify the actual slab continuity, support spacing and effective flange width before design. The entered flange width does not automatically prove monolithic slab participation.</div>`;
  }
  function renderMaterials(b){
    return `<div class="beam-prop-title">Materials &amp; durability</div><div class="beam-prop-subtitle">Material grades apply to the shared schedule type. Unit weight is used for automatic self-weight.</div><div class="beam-form-grid">${selectInput('Concrete grade','materials.concreteGrade',b.materials.concreteGrade,['M15','M20','M25','M30','M35','M40','M45','M50'].map(x=>({value:x,label:x})))}${selectInput('Reinforcement grade','materials.steelGrade',b.materials.steelGrade,['Fe250','Fe415','Fe500','Fe500D','Fe550'].map(x=>({value:x,label:x})))}${numberInput('Concrete unit weight','materials.unitWeight',b.materials.unitWeight,'kN/m³')}${numberInput('Nominal cover','materials.clearCover',b.materials.clearCover,'mm')}${numberInput('Maximum aggregate size','materials.aggregateSize',b.materials.aggregateSize,'mm')}</div><div class="beam-property-note">Beam limit-state design is currently enabled only for IS 456:2000. Fe500D/Fe550 stress-strain and ductility-specific requirements require a separate code-specific review.</div>`;
  }
  function renderLoads(b){
    const cases=b.loads.cases||[];
    return `<div class="beam-prop-title">Load cases</div><div class="beam-prop-subtitle">Loads are entered per beam. Line loads use kN/m; point loads use kN; positions are measured from the beam start in mm. Self-weight is added automatically to DL when enabled.</div>${checkInput('Include self-weight in dead load','loads.includeSelfWeight',b.loads.includeSelfWeight!==false)}${cases.map((c,i)=>`<div class="beam-loadcase"><header><span>${esc(c.label||c.type)} · ${esc(c.type)}</span><button type="button" data-beam-action="remove-case" data-index="${i}">Remove</button></header><div class="beam-form-grid">${selectInput('Case type',`loads.cases.${i}.type`,c.type,['DL','LL','WL','EL'].map(x=>({value:x,label:x})))}${numberInput('Full-span UDL',`loads.cases.${i}.udl`,c.udl,'kN/m')}</div><div class="beam-property-actions"><button type="button" class="btn" data-beam-action="add-partial" data-index="${i}">＋ Partial UDL</button><button type="button" class="btn" data-beam-action="add-point" data-index="${i}">＋ Point load</button></div>${(c.partialLoads||[]).map((p,j)=>`<div class="beam-loadcase-detail"><header><strong>Partial UDL ${j+1}</strong><button type="button" data-beam-action="remove-partial" data-index="${i}" data-item-index="${j}">Remove</button></header><div class="beam-form-grid">${numberInput('Start from left',`loads.cases.${i}.partialLoads.${j}.start`,p.start,'mm')}${numberInput('End from left',`loads.cases.${i}.partialLoads.${j}.end`,p.end,'mm')}${numberInput('Intensity',`loads.cases.${i}.partialLoads.${j}.intensity`,p.intensity,'kN/m')}</div></div>`).join('')}${(c.pointLoads||[]).map((p,j)=>`<div class="beam-loadcase-detail"><header><strong>Point load ${j+1}</strong><button type="button" data-beam-action="remove-point" data-index="${i}" data-item-index="${j}">Remove</button></header><div class="beam-form-grid">${numberInput('Position from left',`loads.cases.${i}.pointLoads.${j}.position`,p.position,'mm')}${numberInput('Magnitude',`loads.cases.${i}.pointLoads.${j}.magnitude`,p.magnitude,'kN')}</div></div>`).join('')}</div>`).join('')}<div class="beam-property-actions"><button type="button" class="btn btn-primary" data-beam-action="add-case">＋ Add load case</button></div><div class="beam-property-note">Use distinct DL, LL, WL and EL actions rather than entering factored loads directly. The combination engine uses the selected design code's combination table.</div>`;
  }
  function renderSupports(b){
    const a=b.analysis||{};
    return `<div class="beam-prop-title">Support &amp; analysis model</div><div class="beam-prop-subtitle">Single-plane beam idealisation. For continuous beams, enter every vertical support coordinate measured from the left beam end.</div><div class="beam-form-grid">${selectInput('Support condition','analysis.supportCondition',a.supportCondition,[['simply-supported','Simply supported'],['fixed-fixed','Fixed both ends'],['cantilever-left','Cantilever — fixed at left'],['propped-cantilever','Propped cantilever'],['continuous','Continuous / multi-span']].map(([value,label])=>({value,label})))}${numberInput('Mesh subdivisions per span','analysis.meshSegmentsPerSpan',a.meshSegmentsPerSpan,'elements (8–120)')}${textInput('Support positions','analysis.supportPositions',(a.supportPositions||[]).join(', '), 'placeholder="0, 3000, 6000"')}${numberInput('Deflection screen limit','analysis.deflectionLimit',a.deflectionLimit,'span / n')}</div><div class="beam-property-note">Simply-supported and continuous idealisations restrain vertical translation at entered support positions while rotations remain free. Fixed-fixed restrains end rotations. Cantilever options restrain the left-end translation and rotation.</div>`;
  }
  function renderReinforcement(b){
    const r=b.reinforcement;
    const bar=(face,label)=>{const x=r[face];return `<div class="beam-form-section"><h4>${label}</h4><div class="beam-form-grid">${numberInput('Bar diameter',`reinforcement.${face}.diameter`,x.diameter,'mm')}${numberInput('Number of bars',`reinforcement.${face}.count`,x.count,'nos')}${checkInput('Auto-select bars during design',`reinforcement.${face}.auto`,x.auto!==false)}</div></div>`;};
    const st=r.stirrups;
    return `<div class="beam-prop-title">Longitudinal &amp; shear reinforcement</div><div class="beam-prop-subtitle">The design check reports required steel and checks the entered bar arrangement. Auto-selection provides a candidate layout for engineer review.</div>${bar('bottom','Bottom reinforcement · positive bending')}${bar('top','Top reinforcement · negative bending / continuity')}<div class="beam-form-section"><h4>Closed stirrups / links</h4><div class="beam-form-grid">${numberInput('Stirrup diameter','reinforcement.stirrups.diameter',st.diameter,'mm')}${numberInput('Number of legs','reinforcement.stirrups.legs',st.legs,'nos')}${numberInput('Support-zone spacing','reinforcement.stirrups.supportSpacing',st.supportSpacing,'mm c/c')}${numberInput('Mid-span spacing','reinforcement.stirrups.midSpacing',st.midSpacing,'mm c/c')}${numberInput('Support-zone length','reinforcement.stirrups.supportZoneLength',st.supportZoneLength,'mm')}${checkInput('Auto-select stirrup spacing','reinforcement.stirrups.auto',st.auto!==false)}</div></div><div class="beam-form-section"><h4>Side-face reinforcement</h4><div class="beam-form-grid">${checkInput('Provide side-face reinforcement',`reinforcement.sideFace.enabled`,r.sideFace.enabled)}${numberInput('Bar diameter','reinforcement.sideFace.diameter',r.sideFace.diameter,'mm')}${numberInput('Vertical spacing','reinforcement.sideFace.spacing',r.sideFace.spacing,'mm')}</div></div><div class="beam-property-actions"><button type="button" class="btn btn-primary" data-beam-action="apply-design">Apply auto-design recommendations</button></div>`;
  }
  function renderDetailing(b){const d=b.detailing;return `<div class="beam-prop-title">Detailing assumptions</div><div class="beam-form-grid">${selectInput('End anchorage','detailing.endAnchorage',d.endAnchorage,[{value:'straight',label:'Straight development'},{value:'hooked',label:'Hooked end'},{value:'mechanical',label:'Mechanical anchorage'}])}${numberInput('Hook angle','detailing.hookAngle',d.hookAngle,'degrees')}${numberInput('Bend pin factor','detailing.bendPinFactor',d.bendPinFactor,'× bar diameter')}${numberInput('Top support extension','detailing.topSupportExtensionFactor',d.topSupportExtensionFactor,'× span')}${checkInput('Bottom bars continuous','detailing.bottomBarContinuous',d.bottomBarContinuous)}${checkInput('Seismic / ductile detailing required','detailing.seismicDuctileDetailing',d.seismicDuctileDetailing)}</div><div class="beam-property-note">IS 13920 beam confinement, plastic-hinge regions, joint shear, capacity design and special anchorage detailing are not automated in this release. Enable the flag to mark the requirement for review; it does not produce an IS 13920-compliant design.</div>`;}
  function renderIdentity(b){
    const instances=state.getBeamInstances(b.id);
    const instance=state.selectedBeamInstanceId?state.buildingModel.physicalElements.find(e=>e.id===state.selectedBeamInstanceId):null;
    return `<div class="beam-prop-title">Identity &amp; Building Model link</div><div class="beam-form-grid">${textInput('Schedule type name','name',b.name)}${numberInput('Quantity','quantity',b.quantity,'nos')}${textInput('Storey / floor','story',b.story)}${selectInput('Design code','designCode',b.designCode,global.App.DESIGN_CODES.map(x=>({value:x,label:x})))}<div class="beam-field full"><label>Notes</label><textarea data-beam-field="notes">${esc(b.notes||'')}</textarea></div></div><div class="beam-form-section"><h4>Physical instances</h4><p class="beam-property-note">${instances.length} Building Modeler beam(s) linked to this shared section type. Each linked instance retains independent loads, support settings and results.</p>${instance?`<div class="beam-property-note"><strong>Selected:</strong> ${esc(global.App.StructuralRegistry.beamInstanceName(state.buildingModel,b.name,instance))}<br><strong>Physical ID:</strong> ${esc(instance.id)}</div>`:`<div class="beam-property-note">Select a linked instance under the schedule type to edit its loads and analysis inputs.</div>`}<button type="button" class="btn" data-beam-action="switch-building">Open Building Modeler</button></div>`;
  }
  const views={geometry:renderGeometry,materials:renderMaterials,loads:renderLoads,supports:renderSupports,reinforcement:renderReinforcement,detailing:renderDetailing,identity:renderIdentity};
  function render(){
    const body=$('beam-properties-body');if(!body)return;const b=current();const title=$('beam-panel-title');
    const shared=global.App.SharedPropertiesPanel;
    const groups=[['geometry','Geometry'],['materials','Materials'],['loads','Loads'],['supports','Supports'],['reinforcement','Reinforcement'],['detailing','Detailing'],['identity','Identity & Link']].map(([value,label])=>({value,label}));
    if(shared){shared.setGroup(title,groups,workstation,setWorkstation,{ariaLabel:'Beam property group'});shared.setActiveButtons('[data-beam-ws]','beamWs',workstation);}
    else document.querySelectorAll('[data-beam-ws]').forEach(el=>el.classList.toggle('active',el.dataset.beamWs===workstation));
    if(!b){body.innerHTML='<div class="panel-empty">Add a beam schedule type or select an existing beam in the list.</div>';if(title&&!shared)title.textContent='Beam Properties';return;}
    const instance=!!state.selectedBeamInstanceId;const heading=views[workstation]||renderGeometry;
    body.innerHTML=heading(b,instance)+`<div class="beam-property-actions"><button type="button" class="btn btn-primary" data-beam-action="run-analysis">Run analysis</button><button type="button" class="btn" data-beam-action="run-design">Design</button></div>`;
  }
  function setWorkstation(value){if(!views[value])return;workstation=value;render();}
  function clone(obj){return JSON.parse(JSON.stringify(obj));}
  function setPath(obj,path,value){const keys=path.split('.');let target=obj;for(let i=0;i<keys.length-1;i++){const k=keys[i];if(!target[k]||typeof target[k]!=='object')target[k]={};target=target[k];}target[keys[keys.length-1]]=value;}
  function parseValue(input){if(input.type==='checkbox')return input.checked;if(input.type==='number')return input.value===''?0:Number(input.value);if(input.dataset.beamField==='analysis.supportPositions')return input.value.split(',').map(x=>Number(x.trim())).filter(Number.isFinite);return input.value;}
  function onChange(e){const input=e.target.closest('[data-beam-field]');if(!input)return;const b=state.getSelectedBeam();if(!b)return;
    const path=input.dataset.beamField,value=parseValue(input);const physicalId=state.selectedBeamInstanceId;
    if(!path.includes('.')){state.updateBeam(b.id,{[path]:value});return;}
    if(physicalId&&(['loads','analysis','reinforcement','detailing'].some(root=>path.startsWith(root+'.')))){const instance=state.getBeamForPhysicalInstance(physicalId);if(!instance)return;const root=path.split('.')[0],copy=clone(instance[root]);setPath({[root]:copy},path,value);state.updateBeamInstance(b.id,physicalId,{[root]:copy});return;}
    const root=path.split('.')[0],copy=clone(b[root]||{});setPath({[root]:copy},path,value);state.updateBeam(b.id,{[root]:copy});
  }
  function onClick(e){const btn=e.target.closest('[data-beam-action]');if(!btn)return;const b=state.getSelectedBeam();if(!b)return;const i=Number(btn.dataset.index),j=Number(btn.dataset.itemIndex),physicalId=state.selectedBeamInstanceId;
    const getLoads=()=>{const working=current();return clone(working.loads);};
    const saveLoads=loads=>physicalId?state.updateBeamInstance(b.id,physicalId,{loads}):state.updateBeam(b.id,{loads});
    const saveInputGroup=(root,mutator)=>{const working=current(),copy=clone(working[root]);mutator(copy);physicalId&&['analysis','reinforcement','detailing','loads'].includes(root)?state.updateBeamInstance(b.id,physicalId,{[root]:copy}):state.updateBeam(b.id,{[root]:copy});};
    try{
      switch(btn.dataset.beamAction){
        case 'add-case':{const l=getLoads(),types=['DL','LL','WL','EL'];const type=types.find(t=>!l.cases.some(c=>c.type===t))||'LL';l.cases.push({id:global.App.BeamModel.loadId(),type,label:({DL:'Dead Load',LL:'Live Load',WL:'Wind Load',EL:'Earthquake Load'})[type],udl:0,partialLoads:[],pointLoads:[]});saveLoads(l);break;}
        case 'remove-case':{const l=getLoads();if(l.cases.length<=1)throw new Error('Keep at least one load case.');l.cases.splice(i,1);saveLoads(l);break;}
        case 'add-partial':{const bLoad=getLoads().cases[i],L=numLength(current());const start=Number(prompt('Partial UDL start position from left end (mm):','0'));if(!Number.isFinite(start))return;const end=Number(prompt(`Partial UDL end position (mm, max ${L}):`,String(L)));if(!Number.isFinite(end)||end<=start)throw new Error('End position must be greater than start.');const intensity=Number(prompt('Partial UDL intensity (kN/m, downward positive):','5'));if(!Number.isFinite(intensity))return;const l=getLoads();l.cases[i].partialLoads.push({id:global.App.BeamModel.loadId(),start,end,intensity});saveLoads(l);break;}
        case 'add-point':{const L=numLength(current());const position=Number(prompt(`Point load position from left end (mm, 0–${L}):`,String(L/2)));if(!Number.isFinite(position))return;const magnitude=Number(prompt('Point load (kN, downward positive):','25'));if(!Number.isFinite(magnitude))return;const l=getLoads();l.cases[i].pointLoads.push({id:global.App.BeamModel.loadId(),position,magnitude});saveLoads(l);break;}
        case 'remove-partial':{const l=getLoads();l.cases[i].partialLoads.splice(j,1);saveLoads(l);break;}
        case 'remove-point':{const l=getLoads();l.cases[i].pointLoads.splice(j,1);saveLoads(l);break;}
        case 'apply-design':global.App.BeamWorkspace.applyRecommendations();break;
        case 'run-analysis':global.App.BeamWorkspace.show('analysis');global.App.BeamWorkspace.runAnalysis();break;
        case 'run-design':global.App.BeamWorkspace.show('design');global.App.BeamWorkspace.runDesign();break;
        case 'switch-building':state.setModule('building');break;
      }
    }catch(err){global.App.Toast.show(err.message,{danger:true});}
  }
  function numLength(b){return Number(b.geometry&&b.geometry.spanLength)||6000;}
  function init(){
    $('beam-properties-body').addEventListener('change',onChange);$('beam-properties-body').addEventListener('click',onClick);
    document.querySelectorAll('[data-beam-ws]').forEach(btn=>btn.addEventListener('click',()=>setWorkstation(btn.dataset.beamWs))); 
    ['state:changed','state:loaded','beam:selected','beam:updated','beam:instance-selected','beam:instance-updated','module:changed'].forEach(ev=>bus.on(ev,render));render();
  }
  global.App.BeamProperties={init,render,current,workstation:()=>workstation,setWorkstation};
})(window);
