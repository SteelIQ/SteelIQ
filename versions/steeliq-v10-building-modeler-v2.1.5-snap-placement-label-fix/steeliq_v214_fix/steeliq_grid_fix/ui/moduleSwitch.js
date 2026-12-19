/**
 * ModuleSwitch — nav-rail module switcher (Column ⇄ Staircase).
 * Toggles body.mode-stair (CSS hides the other module's chrome), retargets
 * the shared toolbar buttons, and re-renders whichever workspace is now
 * visible. Locked rail icons (Beam / Footing / Slab / Shear Wall) still
 * just announce that they are planned.
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;

  function apply() {
    const stair = state.activeModule === 'stair';
    const building = state.activeModule === 'building';
    document.body.classList.toggle('mode-stair', stair);
    document.body.classList.toggle('mode-building', building);
    document.querySelectorAll('.rail-btn[data-module]').forEach((b) => b.classList.toggle('active', b.dataset.module === state.activeModule));
    const label = document.getElementById('btn-new-label');
    if (label) label.textContent = building ? 'Add Column' : stair ? 'New Staircase' : 'New Column';
    const nc = document.getElementById('btn-new-column');
    if (nc) nc.title = building ? 'Add a physical column to the building model' : stair ? 'New staircase (Ctrl+N)' : 'New column (Ctrl+N)';
    const dup = document.getElementById('btn-duplicate'), del = document.getElementById('btn-delete');
    if (dup) dup.title = building ? 'Duplicate selected building element (Ctrl+D)' : stair ? 'Duplicate selected staircase (Ctrl+D)' : 'Duplicate selected (Ctrl+D)';
    if (del) del.title = building ? 'Delete selected building element' : stair ? 'Delete selected staircase' : 'Delete selected';
    if (global.App.StairWorkspace && stair) global.App.StairWorkspace.show(global.App.StairWorkspace.current());
    if (global.App.BuildingWorkspace && building) global.App.BuildingWorkspace.render();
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
