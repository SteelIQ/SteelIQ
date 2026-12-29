/** BeamList — shared beam section schedule with physical model instances. */
(function(global){
  'use strict';
  const state=global.App.state,bus=global.App.bus;
  const esc=(v)=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ul=()=>document.getElementById('beam-list');
  let expanded=new Set(),linkingId=null;
  const icon=(d)=>`<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  function renderLink(def){
    if(linkingId!==def.id)return '';
    const candidates=state.getUnlinkedBuildingBeams();
    return `<div class="beam-instance-list"><div class="beam-field"><label>Unlinked physical beams</label><select data-beam-link-select="${esc(def.id)}"><option value="">Select physical beam…</option>${candidates.map(e=>`<option value="${esc(e.id)}">${esc(e.name||'Beam')} · ${esc(global.App.StructuralRegistry.beamGridPositionName(state.buildingModel,e))}</option>`).join('')}</select></div><div class="beam-property-actions"><button type="button" class="btn btn-primary" data-beam-action="confirm-link" data-id="${esc(def.id)}">Link selected</button><button type="button" class="btn" data-beam-action="cancel-link">Cancel</button></div></div>`;
  }
  function renderInstances(def){
    const items=state.getBeamInstances(def.id);
    if(!items.length)return `<div class="beam-instance-list"><div class="beam-property-note">No physical beam instances linked to ${esc(def.name)}.</div></div>`;
    return `<div class="beam-instance-list">${items.map(e=>{
      const selected=state.selectedBeamInstanceId===e.id;
      const pos=global.App.StructuralRegistry.beamGridPositionName(state.buildingModel,e);
      const len=Math.hypot(e.end.x-e.start.x,e.end.y-e.start.y,e.end.z-e.start.z);
      return `<div class="beam-instance-row ${selected?'selected':''}"><span data-beam-action="select-instance" data-def-id="${esc(def.id)}" data-element-id="${esc(e.id)}" title="Select beam instance">${esc(def.name)} · ${esc(pos)} <small>(${(len/1000).toFixed(2)} m)</small></span><button type="button" data-beam-action="locate" data-element-id="${esc(e.id)}">Locate</button><button type="button" data-beam-action="unlink" data-def-id="${esc(def.id)}" data-element-id="${esc(e.id)}">Unlink</button></div>`;
    }).join('')}</div>`;
  }
  function render(){
    const root=ul();if(!root)return;const defs=state.getFilteredBeams();root.innerHTML='';
    const count=document.getElementById('beam-list-count');if(count)count.textContent=String(state.beams.length);
    document.getElementById('beam-list-empty').style.display=defs.length?'none':'block';
    defs.forEach(def=>{
      const open=expanded.has(def.id),selected=state.selectedBeamId===def.id,instances=state.getBeamInstances(def.id);
      const li=document.createElement('li');li.className=`beam-list-item ${selected?'selected':''}`;li.dataset.id=def.id;
      li.innerHTML=`<div class="beam-list-row schedule-type-row"><button type="button" class="beam-list-expand schedule-expand ${open?'expanded':''}" data-beam-action="expand" data-id="${esc(def.id)}" aria-label="Toggle instances">${icon('<path d="m9 18 6-6-6-6"/>')}</button><span class="beam-list-swatch schedule-swatch" style="background:${esc(def.swatch)}"></span><div class="beam-list-main schedule-main" data-beam-action="select" data-id="${esc(def.id)}"><strong>${esc(def.name)}</strong><small>${esc(global.App.StructuralTypes.label('beam',def.profileType))} · ${instances.length} linked</small></div><span class="schedule-qty" title="Scheduled quantity">×${Number(def.quantity)||0}</span><div class="beam-list-actions schedule-actions"><button type="button" data-beam-action="link" data-id="${esc(def.id)}" title="Link 3D beam">${icon('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7.1 7.1l1.7-1.7"/>')}</button><button type="button" data-beam-action="duplicate" data-id="${esc(def.id)}" title="Duplicate">${icon('<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>')}</button><button type="button" data-beam-action="delete" data-id="${esc(def.id)}" title="Delete">${icon('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>')}</button></div></div>${open?renderInstances(def)+renderLink(def):''}`;
      root.appendChild(li);
    });
  }
  function onClick(e){
    const action=e.target.closest('[data-beam-action]');if(!action)return;
    const type=action.dataset.beamAction,id=action.dataset.id,defId=action.dataset.defId,elementId=action.dataset.elementId;
    try{
      if(type==='select'){state.selectBeam(id);return;}
      if(type==='expand'){expanded.has(id)?expanded.delete(id):expanded.add(id);render();return;}
      if(type==='duplicate'){const b=state.duplicateBeam(id);if(b)global.App.Toast.show(`Duplicated as ${b.name}`);return;}
      if(type==='delete'){const b=state.getBeam(id);if(b&&confirm(`Delete beam type ${b.name}? Linked physical beams will remain in the model but become unassigned.`))state.deleteBeam(id);return;}
      if(type==='link'){linkingId=linkingId===id?null:id;expanded.add(id);render();return;}
      if(type==='cancel-link'){linkingId=null;render();return;}
      if(type==='confirm-link'){const list=ul();const select=list&&list.querySelector(`[data-beam-link-select="${id}"]`);if(!select||!select.value)throw new Error('Choose a physical beam first.');state.linkBuildingBeam(id,select.value);linkingId=null;expanded.add(id);global.App.Toast.show('Physical beam linked to schedule type.');render();return;}
      if(type==='select-instance'){state.selectBeamInstance(defId,elementId);return;}
      if(type==='locate'){state.selectBuildingElement(elementId);state.setModule('building');return;}
      if(type==='unlink'){if(confirm('Unlink this physical beam from its design type? Geometry will remain in the Building Modeler.'))state.unlinkBuildingBeam(defId,elementId);return;}
    }catch(err){global.App.Toast.show(err.message,{danger:true});}
  }
  function init(){
    const root=ul();root.addEventListener('click',onClick);
    document.getElementById('beam-search').addEventListener('input',e=>state.setBeamSearch(e.target.value));
    document.getElementById('btn-add-beam').addEventListener('click',()=>{const b=state.addBeam();expanded.add(b.id);global.App.Toast.show(`Added ${b.name}`);});
    ['state:changed','state:loaded','beam:selected','beam:search','beam:updated','beam:instance-selected','beam:instance-updated','building:changed','module:changed'].forEach(ev=>bus.on(ev,render));render();
  }
  global.App.BeamList={init,render};
})(window);
