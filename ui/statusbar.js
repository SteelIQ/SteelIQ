/**
 * StatusBar
 * -----------------------------------------------------------------------
 * Bottom strip: total columns / total quantity in the building, currently
 * selected column, autosave state, and the build phase label.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;

  function render() {
    if (state.activeModule === 'building') {
      const b = state.getBuildingSummary();
      document.getElementById('status-count').textContent = `C ${b.columns} · B ${b.beams} · S ${b.slabs} · ST ${b.stairs}`;
      document.getElementById('status-qty').textContent = `W ${b.walls} · F ${b.footings} · ${state.buildingModel.storeys.length} levels · ${state.buildingModel.grids.x.length + state.buildingModel.grids.y.length} grids`;
      const selected = state.buildingModel.physicalElements.find((e) => e.id === state.buildingModel.selectedElementId);
      document.getElementById('status-selection').textContent = selected ? `${selected.name} · ${selected.type}` : 'No building element selected';
      return;
    }
    if (state.activeModule === 'beam') {
      const bs = state.getBeamSummary();
      document.getElementById('status-count').textContent = `${bs.totalBeams} beam types`;
      document.getElementById('status-qty').textContent = `${bs.linked} linked · ${bs.instances} physical members`;
      const beam = state.getSelectedBeam();
      const instance = state.selectedBeamInstanceId ? state.buildingModel.physicalElements.find(e => e.id === state.selectedBeamInstanceId) : null;
      document.getElementById('status-selection').textContent = beam ? `${beam.name}${instance ? ' · ' + global.App.StructuralRegistry.beamGridPositionName(state.buildingModel, instance) : ''} — ${beam.profileType}` : 'No beam selected';
      return;
    }
    if (state.activeModule === 'footing') {
      const fs = state.getFootingSummary();
      document.getElementById('status-count').textContent = `${fs.totalFootings} footing types`;
      document.getElementById('status-qty').textContent = `${fs.linked} linked · ${fs.instances} physical foundations`;
      const footing = state.getSelectedFooting();
      const instance = state.selectedFootingInstanceId ? state.buildingModel.physicalElements.find(e => e.id === state.selectedFootingInstanceId) : null;
      document.getElementById('status-selection').textContent = footing ? `${footing.name}${instance ? ' · ' + global.App.StructuralRegistry.footingGridPositionName(state.buildingModel, instance) : ''} — ${global.App.StructuralTypes.label('footing',footing.profileType)}` : 'No footing selected';
      return;
    }
    if (state.activeModule === 'slab') {
      const ss = state.getSlabSummary();
      document.getElementById('status-count').textContent = `${ss.totalSlabs} slab types`;
      document.getElementById('status-qty').textContent = `${ss.linked} linked · ${ss.instances} physical panels`;
      const slab = state.getSelectedSlab();
      const instance = state.selectedSlabInstanceId ? state.buildingModel.physicalElements.find(e => e.id === state.selectedSlabInstanceId) : null;
      document.getElementById('status-selection').textContent = slab ? `${slab.name}${instance ? ' · ' + global.App.StructuralRegistry.slabGridPositionName(state.buildingModel, instance) : ''} — ${global.App.StructuralTypes.label('slab', slab.profileType)}` : 'No slab selected';
      return;
    }
    if (state.activeModule === 'wall') {
      const ws = state.getWallSummary();
      document.getElementById('status-count').textContent = `${ws.totalWalls} RCC wall types`;
      document.getElementById('status-qty').textContent = `${ws.linked} linked · ${ws.instances} physical walls`;
      const wall = state.getSelectedWall();
      const instance = state.selectedWallInstanceId ? state.buildingModel.physicalElements.find((e) => e.id === state.selectedWallInstanceId) : null;
      const position = instance && global.App.StructuralRegistry.wallGridPositionName ? global.App.StructuralRegistry.wallGridPositionName(state.buildingModel, instance) : (instance && instance.name);
      document.getElementById('status-selection').textContent = wall ? `${wall.name}${position ? ` · ${position}` : ''} — ${wall.profileType}` : 'No RCC wall selected';
      return;
    }
    if (state.activeModule === 'stair') {
      const ss = state.getStairSummary();
      document.getElementById('status-count').textContent = `${ss.totalStairs} staircase types`;
      document.getElementById('status-qty').textContent = `${ss.totalQuantity} total in building`;
      const st = state.getSelectedStair();
      document.getElementById('status-selection').textContent = st
        ? `${st.name} — ${App.StairTypes[st.type].label}`
        : 'No selection';
      return;
    }
    const summary = state.getSummary();
    document.getElementById('status-count').textContent = `${summary.totalColumns} column types`;
    document.getElementById('status-qty').textContent = `${summary.totalQuantity} total in building`;

    const sel = state.getSelected();
    document.getElementById('status-selection').textContent = sel
      ? `${sel.name} — ${App.ColumnTypes[sel.type].label}`
      : 'No selection';
  }

  function renderSaveState(dirty) {
    const dot = document.getElementById('save-dot');
    const label = document.getElementById('save-label');
    if (dirty) {
      dot.classList.add('dirty');
      label.textContent = 'Saving…';
    } else {
      dot.classList.remove('dirty');
      label.textContent = 'Saved to this browser';
    }
  }

  function init() {
    bus.on('state:changed', render);
    bus.on('state:imported', render);
    bus.on('state:loaded', render);
    ['state:selected', 'column:selected', 'column:instance-selected',
      'stair:selected', 'stair:instance-selected', 'beam:selected', 'beam:instance-selected',
      'footing:selected', 'footing:instance-selected', 'slab:selected', 'slab:instance-selected',
      'wall:selected', 'wall:instance-selected'].forEach((eventName) => bus.on(eventName, render));
    bus.on('building:changed', render);
    bus.on('building:selected', render);
    bus.on('module:changed', render);
    bus.on('state:dirty', () => renderSaveState(true));
    bus.on('state:saved', () => renderSaveState(false));
    render();
    renderSaveState(false);
  }

  global.App = global.App || {};
  global.App.StatusBar = { init, render };
})(window);
