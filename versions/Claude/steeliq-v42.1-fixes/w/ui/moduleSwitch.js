/**
 * ModuleSwitch — nav-rail switcher for Column, Staircase, Building Modeler
 * Beam Design and Footing Design. Toggles the active module shell, retargets the shared
 * toolbar controls, and re-renders the visible workspace.
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;

  function apply() {
    const stair = state.activeModule === 'stair';
    const building = state.activeModule === 'building';
    const beam = state.activeModule === 'beam';
    const footing = state.activeModule === 'footing';
    const slab = state.activeModule === 'slab';
    const wall = state.activeModule === 'wall';
    const toolbox = document.getElementById('building-toolbox');
    if (toolbox) toolbox.hidden = !building;
    document.body.classList.toggle('mode-stair', stair);
    document.body.classList.toggle('mode-building', building);
    document.body.classList.toggle('mode-beam', beam);
    document.body.classList.toggle('mode-footing', footing);
    document.body.classList.toggle('mode-slab', slab);
    document.body.classList.toggle('mode-wall', wall);
    document.querySelectorAll('.rail-btn[data-module]').forEach((b) => b.classList.toggle('active', b.dataset.module === state.activeModule));
    const label = document.getElementById('btn-new-label');
    if (label) label.textContent = building ? 'Add Column' : stair ? 'New Staircase' : beam ? 'New Beam' : footing ? 'New Footing' : slab ? 'New Slab' : wall ? 'New RCC Wall' : 'New Column';
    const nc = document.getElementById('btn-new-column');
    if (nc) nc.title = building ? 'Add a physical column to the building model' : stair ? 'New staircase (Ctrl+N)' : beam ? 'New beam schedule type (Ctrl+N)' : footing ? 'New footing schedule type (Ctrl+N)' : slab ? 'New slab schedule type (Ctrl+N)' : wall ? 'New RCC wall schedule type (Ctrl+N)' : 'New column (Ctrl+N)';
    const dup = document.getElementById('btn-duplicate'), del = document.getElementById('btn-delete');
    if (dup) dup.title = building ? 'Duplicate selected building element (Ctrl+D)' : stair ? 'Duplicate selected staircase (Ctrl+D)' : beam ? 'Duplicate selected beam type (Ctrl+D)' : footing ? 'Duplicate selected footing type (Ctrl+D)' : slab ? 'Duplicate selected slab type (Ctrl+D)' : wall ? 'Duplicate selected RCC wall type (Ctrl+D)' : 'Duplicate selected (Ctrl+D)';
    if (del) del.title = building ? 'Delete selected building element' : stair ? 'Delete selected staircase' : beam ? 'Delete selected beam type' : footing ? 'Delete selected footing type' : slab ? 'Delete selected slab type' : wall ? 'Delete selected RCC wall type' : 'Delete selected';
    if (global.App.StairWorkspace && stair) global.App.StairWorkspace.show(global.App.StairWorkspace.current());
    if (global.App.BuildingWorkspace && building) global.App.BuildingWorkspace.render();
    if (global.App.BeamWorkspace && beam) global.App.BeamWorkspace.activate();
    if (global.App.FootingWorkspace && footing) global.App.FootingWorkspace.activate();
    if (global.App.SlabWorkspace && slab) global.App.SlabWorkspace.activate();
    if (global.App.WallWorkspace && wall) global.App.WallWorkspace.activate();
    if (building && global.App.BuildingViewport) {
      // The viewport is initialized while its parent may be hidden. Resize
      // and refit it after the mode-building class has made the stage visible.
      global.requestAnimationFrame(() => global.App.BuildingViewport.activate());
    }
    if (global.App.StatusBar) global.App.StatusBar.render();
  }

  function init() {
    document.querySelectorAll('.rail-btn').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.module) { state.setModule(b.dataset.module); return; }
        if (b.hasAttribute('data-locked')) global.App.Toast.show(`${b.getAttribute('aria-label')}`);
      });
    });
    bus.on('module:changed', apply);
    bus.on('state:loaded', apply);
    apply();
  }

  global.App = global.App || {};
  global.App.ModuleSwitch = { init, apply };
})(window);
