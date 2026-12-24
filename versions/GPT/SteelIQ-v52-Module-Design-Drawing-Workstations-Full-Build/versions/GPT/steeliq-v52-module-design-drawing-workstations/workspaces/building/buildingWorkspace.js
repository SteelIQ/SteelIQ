/**
 * BuildingWorkspace — physical-first building model authoring and derived
 * analytical representation, using the interactive Three.js viewport.
 */
(function (global) {
  'use strict';

  const App = global.App;
  const state = App.state;
  const Model = App.BuildingModel;
  const Placement = App.BuildingPlacement;
  let activeTool = 'select';
  let activeWorkplaneId = null;
  let levelDisplayMode = 'all';
  let placementPoints = [];
  let snapGrid = true;
  let snapNodes = true;
  let inferenceGuides = true;
  const DEFAULT_SNAP_MODES = Object.freeze({ endpoints: true, joints: true, intersections: true, corners: true, midpoints: true, centers: true, edges: true, faces: true, perpendicular: true, parallel: true, extensions: true, axis: true });
  let snapModes = Object.assign({}, DEFAULT_SNAP_MODES);
  let snapTolerancePx = 15;
  let guideReference = null;
  let selectedGuideId = null;
  let moveSourceId = null;
  let moveElementIds = [];
  let moveConnectedGroup = false;
  let showConstructionGrid = true;
  // The welcome card is a one-time entry point for an empty model. Dismissing
  // it must not be undone by ordinary workspace renders while placement starts.
  let welcomeDismissed = false;
  let activeBuildingTab = 'model';
  let activeBuildingWorkstation = 'create';
  let activeBuildingPlanWorkstation = 'draw';
  let selectedGridDimension = null;
  let activeInspectorSection = 'element';
  let inspectorElementId = null;
  let gridLockBeyond = true;
  const selectedProfileTypes = Object.assign({}, App.StructuralTypes ? App.StructuralTypes.defaultKeys : {});

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmt = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 });
  const toolboxIconPaths = {
    select: '<path d="M5 3v17l4.7-4.6 3.1 5.6 2.5-1.4-3.1-5.5H19z"/>',
    move: '<path d="M12 2v20M2 12h20M12 2l-3 3m3-3 3 3M22 12l-3-3m3 3-3 3M12 22l-3-3m3 3 3-3M2 12l3-3m-3 3 3 3"/>',
    column: '<path d="M8 3h8v18H8zM6 3h12M6 21h12M10.5 3v18M13.5 3v18"/>',
    beam: '<path d="M3 7h18v3H3zM3 14h18v3H3zM7 10v4m10-4v4"/>',
    slab: '<path d="m3 8 14-4 4 3-14 4zM7 11v5l14-4V8M3 8v5l4 3M7 16l14-4"/>',
    wall: '<path d="M4 3h16v18H4zM8 3v18M16 3v18M4 8h4m8 0h4M4 16h4m8 0h4"/>',
    footing: '<path d="M8 3h8v5l5 7v5H3v-5l5-7zM8 8h8M3 15h18"/>',
    grid: '<path d="M4 4h16v16H4zM4 9h16M9 4v16M16 4v16M12 2v4"/>',
    levels: '<path d="M4 20h16M6 20v-5h12v5M8 15v-5h8v5M10 10V5h4v5M12 5V2"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
    open: '<path d="M13 4h7v7M20 4l-9 9"/><path d="M18 13v6H5V6h6"/>',
    validate: '<path d="m4 12 5 5L20 6"/><path d="M20 12v7H4V5h11"/>',
    analytical: '<path d="M4 19V5M4 19h16M7 15l4-5 3 2 5-7"/><circle cx="7" cy="15" r="1"/><circle cx="11" cy="10" r="1"/><circle cx="14" cy="12" r="1"/><circle cx="19" cy="5" r="1"/>',
    duplicate: '<rect x="8" y="8" width="12" height="12"/><path d="M5 15H4V4h11v1"/>',
    delete: '<path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v5m4-5v5"/>',
    edit: '<path d="m4 16-.8 4.8L8 20l11.5-11.5-4-4zM13.8 6.2l4 4"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    camera: '<path d="M4 7h16v13H4zM8 7l1.5-3h5L16 7"/><circle cx="12" cy="13.5" r="3"/>',
    stair: '<path d="M3 20h4v-4h4v-4h4V8h4V4h2"/><path d="M3 20h18"/>',
  };
  function toolboxIcon(name) {
    const path = toolboxIconPaths[name] || toolboxIconPaths.layers;
    return `<svg class="toolbox-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${path}</svg>`;
  }

  function currentModel() { return state.buildingModel; }
  function gridById(axis, id) { return currentModel().grids[axis].find((g) => g.id === id); }
  function storeyById(id) { return currentModel().storeys.find((s) => s.id === id); }

  function field(label, name, value, type, options, full) {
    const control = type === 'select'
      ? `<select name="${esc(name)}" required>${(options || []).map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
      : `<input name="${esc(name)}" type="${type || 'text'}" value="${esc(value)}" ${type === 'number' ? 'step="any"' : ''} required>`;
    return `<div class="field ${full ? 'full' : ''}"><label>${esc(label)}</label>${control}</div>`;
  }

  function options(items, valueKey, labelFn) {
    return (items || []).map((item) => ({ value: item[valueKey || 'id'], label: labelFn(item) }));
  }

  function openDialog(title, fields, onSubmit) {
    $('building-dialog-title').textContent = title;
    $('building-dialog-body').innerHTML = fields;
    $('building-dialog-backdrop').hidden = false;
    const form = $('building-dialog-form');
    form.onsubmit = (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form).entries());
      try {
        onSubmit(data);
        closeDialog();
      } catch (error) {
        App.Toast.show(error.message || 'Could not update building model.', { danger: true });
      }
    };
    const first = $('building-dialog-body').querySelector('input,select');
    if (first) first.focus();
  }

  function closeDialog() {
    $('building-dialog-backdrop').hidden = true;
    $('building-dialog-form').onsubmit = null;
  }

  function openAddGrid() {
    const m = currentModel();
    openDialog('Add grid line',
      field('Axis', 'axis', 'x', 'select', [{ value: 'x', label: 'X axis' }, { value: 'y', label: 'Y axis' }]) +
      field('Grid label', 'label', '', 'text') +
      field('Position', 'position', 12000, 'number') +
      '<div class="building-prop-note full">Position is measured from the global origin in millimetres. Existing grids are retained.</div>',
      (data) => {
        const axis = data.axis;
        const position = Number(data.position);
        if (m.grids[axis].some((g) => g.label.toLowerCase() === data.label.trim().toLowerCase())) throw new Error(`Grid ${data.label} already exists on ${axis.toUpperCase()} axis.`);
        if (m.grids[axis].some((g) => Math.abs(Number(g.position) - position) < 0.001)) throw new Error('A grid already exists at this position.');
        const grid = Model.createGrid(axis, data.label, position);
        state.updateBuildingModel((model) => {
          model.grids[axis].push(grid);
          model.grids[axis].sort((a, b) => Number(a.position) - Number(b.position));
        });
        App.Toast.show(`${axis.toUpperCase()} grid ${grid.label} added`);
      });
  }

  function openAddStorey() {
    const levels = currentModel().storeys.slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const highest = levels[levels.length - 1] || { elevation: 0, floorToFloorHeight: 3000 };
    const height = Number(highest.floorToFloorHeight) > 0 ? Number(highest.floorToFloorHeight) : 3000;
    const elevation = Number(highest.elevation) + height;
    openDialog('Add storey',
      field('Storey name', 'name', `Floor ${levels.length}`, 'text') +
      field('Short label', 'shortName', `L${levels.length}`, 'text') +
      field('Elevation (mm)', 'elevation', elevation, 'number') +
      field('Floor-to-floor height (mm)', 'floorToFloorHeight', height, 'number') +
      '<div class="building-prop-note full">Storeys are ordered by global Z elevation. Existing members remain attached to their referenced levels.</div>',
      (data) => {
        const z = Number(data.elevation), floorHeight = Number(data.floorToFloorHeight);
        if (currentModel().storeys.some((level) => Math.abs(Number(level.elevation) - z) < 0.001)) throw new Error('A storey already exists at this elevation.');
        const level = Model.createStorey(data.name, z, data.shortName, floorHeight);
        state.updateBuildingModel((model) => {
          model.storeys.push(level);
          model.storeys.sort((a, b) => Number(a.elevation) - Number(b.elevation));
          model.storeys.forEach((item, index) => { if (model.storeys[index + 1]) item.floorToFloorHeight = Number(model.storeys[index + 1].elevation) - Number(item.elevation); });
        });
        activeWorkplaneId = level.id;
        renderActiveLevelSelects();
        renderCanvas();
        renderPlanWorkspace(false);
        renderDataWorkspaces();
        App.Toast.show(`${level.shortName} storey added`);
      });
  }

  function alphaGridLabel(index) {
    let value = index + 1;
    let label = '';
    while (value > 0) {
      value -= 1;
      label = String.fromCharCode(65 + (value % 26)) + label;
      value = Math.floor(value / 26);
    }
    return label;
  }

  function openBuildingSetup() {
    const model = currentModel();
    if (model.physicalElements.length) {
      App.Toast.show('Building setup is available before structural elements are placed.', { danger: true });
      return;
    }
    const xGap = model.grids.x.length > 1 ? Math.abs(Number(model.grids.x[1].position) - Number(model.grids.x[0].position)) : 4000;
    const yGap = model.grids.y.length > 1 ? Math.abs(Number(model.grids.y[1].position) - Number(model.grids.y[0].position)) : 4000;
    const levels = model.storeys.slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const floorHeight = levels.length > 1 ? Number(levels[1].elevation) - Number(levels[0].elevation) : 3000;
    openDialog('Building grid and levels',
      field('X grid lines', 'xCount', model.grids.x.length || 3, 'number') +
      field('X spacing (mm)', 'xSpacing', xGap || 4000, 'number') +
      field('Y grid lines', 'yCount', model.grids.y.length || 3, 'number') +
      field('Y spacing (mm)', 'ySpacing', yGap || 4000, 'number') +
      field('Total levels (including GF)', 'levelCount', Math.max(2, levels.length), 'number') +
      field('Typical floor height (mm)', 'floorHeight', floorHeight || 3000, 'number') +
      '<div class="building-prop-note full">This setup replaces the starter grid and storey list. Use it before placing structural elements; all dimensions are in millimetres.</div>',
      (data) => {
        const xCount = Number(data.xCount), yCount = Number(data.yCount), levelCount = Number(data.levelCount);
        const xSpacing = Number(data.xSpacing), ySpacing = Number(data.ySpacing), floor = Number(data.floorHeight);
        if (!Number.isInteger(xCount) || xCount < 2 || xCount > 20 || !Number.isInteger(yCount) || yCount < 2 || yCount > 20) {
          throw new Error('X and Y grid line counts must be whole numbers between 2 and 20.');
        }
        if (!Number.isInteger(levelCount) || levelCount < 2 || levelCount > 30) throw new Error('Total levels must be a whole number between 2 and 30.');
        if (![xSpacing, ySpacing, floor].every(Number.isFinite) || xSpacing <= 0 || ySpacing <= 0 || floor <= 0) {
          throw new Error('Grid spacing and floor height must be greater than zero.');
        }
        const gridsX = Array.from({ length: xCount }, (_, i) => Model.createGrid('x', alphaGridLabel(i), i * xSpacing));
        const gridsY = Array.from({ length: yCount }, (_, i) => Model.createGrid('y', String(i + 1), i * ySpacing));
        const storeys = Array.from({ length: levelCount }, (_, i) => Model.createStorey(
          i === 0 ? 'Ground Floor' : `Floor ${i}`,
          i * floor,
          i === 0 ? 'GF' : `L${i}`, floor
        ));
        welcomeDismissed = true;
        state.updateBuildingModel((target) => {
          target.grids.x = gridsX;
          target.grids.y = gridsY;
          target.storeys = storeys;
          target.selectedElementId = null;
        });
        activeWorkplaneId = storeys[0].id;
        setTool('column');
        renderCanvas();
        App.Toast.show('Building setup applied. Column placement is ready.');
      });
  }

  function openEditGrid(axis, id) {
    const grid = gridById(axis, id);
    if (!grid) return;
    openDialog(`Edit ${axis.toUpperCase()} grid ${grid.label}`,
      field('Grid label', 'label', grid.label, 'text') +
      field('Position (mm)', 'position', grid.position, 'number') +
      '<div class="building-prop-note full">Dependent physical elements, including stair references, will move with this grid. The analytical model will be marked out of date.</div>',
      (data) => {
        const position = Number(data.position);
        if (currentModel().grids[axis].some((g) => g.id !== id && (g.label.toLowerCase() === data.label.trim().toLowerCase() || Math.abs(Number(g.position) - position) < 0.001))) {
          throw new Error('Grid label or position is already in use on this axis.');
        }
        state.updateBuildingModel((model) => {
          const target = model.grids[axis].find((g) => g.id === id);
          if (!target) return;
          target.label = data.label.trim();
          target.position = position;
          model.grids[axis].sort((a, b) => Number(a.position) - Number(b.position));
          if (Model.synchronizeGridDependentGeometry) Model.synchronizeGridDependentGeometry(model);
        });
        App.Toast.show(`${axis.toUpperCase()} grid ${data.label.trim()} updated`);
      });
  }

  function openEditStorey(id) {
    const level = storeyById(id);
    if (!level) return;
    openDialog(`Edit storey ${level.shortName}`,
      field('Storey name', 'name', level.name, 'text') +
      field('Short label', 'shortName', level.shortName, 'text') +
      field('Elevation (mm)', 'elevation', level.elevation, 'number') +
      field('Floor-to-floor height (mm)', 'floorToFloorHeight', level.floorToFloorHeight || 3000, 'number') +
      '<div class="building-prop-note full">Changing elevation moves this storey and all higher storeys together. Changing floor height shifts higher storeys while preserving their relative spacing. Beams and slabs attached to a level follow it.</div>',
      (data) => {
        const elevation = Number(data.elevation), floorToFloorHeight = Number(data.floorToFloorHeight);
        if (currentModel().storeys.some((item) => item.id !== id && Math.abs(Number(item.elevation) - elevation) < 0.001)) throw new Error('Another storey already uses this elevation.');
        let result;
        state.updateBuildingModel((model) => { result = Model.updateStorey(model, id, { name: data.name, shortName: data.shortName, elevation, floorToFloorHeight }); });
        renderActiveLevelSelects();
        renderCanvas();
        renderPlanWorkspace(false);
        App.Toast.show(`${data.shortName.trim()} updated${result && result.shiftedStoreyIds.length ? ` · ${result.shiftedStoreyIds.length} upper level(s) repositioned` : ''}`);
      });
  }

  function openAddElement(type) {
    const m = currentModel();
    if (!m.grids.x.length || !m.grids.y.length || !m.storeys.length) {
      App.Toast.show('Add at least one X grid, one Y grid and one storey first.', { danger: true });
      return;
    }
    const xOpts = options(m.grids.x, 'id', (g) => `${g.label} · ${fmt(g.position)} mm`);
    const yOpts = options(m.grids.y, 'id', (g) => `${g.label} · ${fmt(g.position)} mm`);
    const levelOpts = options(m.storeys, 'id', (s) => `${s.shortName} · ${fmt(s.elevation)} mm`);
    const firstLevel = m.storeys[0].id;
    const upperLevel = m.storeys.find((s) => s.elevation > m.storeys[0].elevation) || m.storeys[0];

    if (type === 'stair') {
      if (!state.stairs.length) { App.Toast.show('Create a Staircase design definition first.', { danger: true }); return; }
      const stairOptions = options(state.stairs, 'id', (stair) => `${stair.name} · ${App.StairTypes[stair.type].label}`);
      openDialog('Add physical staircase',
        field('Staircase schedule', 'definitionId', state.selectedStairId && state.getStair(state.selectedStairId) ? state.selectedStairId : state.stairs[0].id, 'select', stairOptions) +
        field('Element mark', 'name', `ST${m.physicalElements.filter((e) => e.type === 'stair').length + 1}`, 'text', null, true) +
        field('X grid', 'gridXId', m.grids.x[0].id, 'select', xOpts) +
        field('Y grid', 'gridYId', m.grids.y[0].id, 'select', yOpts) +
        field('Base storey', 'baseStoreyId', firstLevel, 'select', levelOpts) +
        field('Top storey', 'topStoreyId', upperLevel.id, 'select', levelOpts) +
        field('Rotation (degrees)', 'rotation', 0, 'number') +
        '<div class="building-prop-note full">The physical staircase is created in the shared Building Model and linked to the selected Staircase design definition. Its floor-to-floor height follows the chosen storeys; loads and results remain instance-specific.</div>',
        (data) => {
          const definition = state.getStair(data.definitionId);
          const gx = gridById('x', data.gridXId), gy = gridById('y', data.gridYId);
          const base = storeyById(data.baseStoreyId), top = storeyById(data.topStoreyId);
          if (!definition || !gx || !gy || !base || !top || Number(top.elevation) <= Number(base.elevation)) throw new Error('Choose a valid staircase schedule, grid bay and higher top storey.');
          const floorHeight = Number(top.elevation) - Number(base.elevation);
          if (floorHeight < 1200 || floorHeight > 6000) throw new Error('The selected floor-to-floor height is outside the supported staircase layout range (1200–6000 mm).');
          const element = state.addBuildingElement('stair', {
            name: data.name, x: gx.position, y: gy.position, gridXId: gx.id, gridYId: gy.id,
            baseStoreyId: base.id, topStoreyId: top.id, rotation: Number(data.rotation) || 0,
            designLinks: { stair: definition.id },
            stairInstance: {
              geometry: { floorHeight }, loads: JSON.parse(JSON.stringify(definition.loads)),
              materials: JSON.parse(JSON.stringify(definition.materials)),
              reinforcement: JSON.parse(JSON.stringify(definition.reinforcement)),
              detailing: JSON.parse(JSON.stringify(definition.detailing)), results: null,
              status: 'not-calculated', sourceRevision: 0,
            },
          });
          App.Toast.show(`${element.name} added and linked to ${definition.name}`);
          render();
        });
      return;
    }

    if (type === 'column') {
      openDialog('Add physical column',
        field('Column mark', 'name', `C${m.physicalElements.filter((e) => e.type === 'column').length + 1}`, 'text', null, true) +
        field('X grid', 'gridXId', m.grids.x[0].id, 'select', xOpts) +
        field('Y grid', 'gridYId', m.grids.y[0].id, 'select', yOpts) +
        field('Base storey', 'baseStoreyId', firstLevel, 'select', levelOpts) +
        field('Top storey', 'topStoreyId', upperLevel.id, 'select', levelOpts) +
        field('Width (mm)', 'width', 300, 'number') +
        field('Depth (mm)', 'depth', 450, 'number') +
        '<div class="building-prop-note full">Column is placed at the selected grid intersection. Rotation is currently 0°; section orientation editing is available in the properties panel.</div>',
        (data) => {
          const gx = gridById('x', data.gridXId), gy = gridById('y', data.gridYId);
          const base = storeyById(data.baseStoreyId), top = storeyById(data.topStoreyId);
          if (!gx || !gy || !base || !top || top.elevation <= base.elevation) throw new Error('Choose a valid base storey and a higher top storey.');
          if (!(Number(data.width) > 0 && Number(data.depth) > 0)) throw new Error('Column dimensions must be positive.');
          const element = state.addBuildingElement('column', {
            name: data.name, x: gx.position, y: gy.position, gridXId: gx.id, gridYId: gy.id,
            baseStoreyId: base.id, topStoreyId: top.id, width: Number(data.width), depth: Number(data.depth),
          });
          App.Toast.show(`${element.name} added to physical model`);
        });
      return;
    }

    if (type === 'beam') {
      const x0 = m.grids.x[0].id, x1 = (m.grids.x[1] || m.grids.x[0]).id;
      const y0 = m.grids.y[0].id, y1 = (m.grids.y[1] || m.grids.y[0]).id;
      openDialog('Add physical beam',
        field('Beam mark', 'name', `B${m.physicalElements.filter((e) => e.type === 'beam').length + 1}`, 'text', null, true) +
        field('Start X grid', 'startXId', x0, 'select', xOpts) +
        field('Start Y grid', 'startYId', y0, 'select', yOpts) +
        field('End X grid', 'endXId', x1, 'select', xOpts) +
        field('End Y grid', 'endYId', y0, 'select', yOpts) +
        field('Storey / level', 'levelStoreyId', upperLevel.id, 'select', levelOpts) +
        field('Width (mm)', 'width', 230, 'number') +
        field('Depth (mm)', 'depth', 450, 'number') +
        '<div class="building-prop-note full">The beam is defined between two grid intersections at the selected storey elevation. Both ends become analytical nodes.</div>',
        (data) => {
          const sx = gridById('x', data.startXId), sy = gridById('y', data.startYId);
          const ex = gridById('x', data.endXId), ey = gridById('y', data.endYId);
          const level = storeyById(data.levelStoreyId);
          if (!sx || !sy || !ex || !ey || !level) throw new Error('Choose valid beam grid and storey references.');
          if (sx.id === ex.id && sy.id === ey.id) throw new Error('Beam start and end must be different grid intersections.');
          if (!(Number(data.width) > 0 && Number(data.depth) > 0)) throw new Error('Beam dimensions must be positive.');
          const element = state.addBuildingElement('beam', {
            name: data.name, start: { x: sx.position, y: sy.position, z: level.elevation },
            end: { x: ex.position, y: ey.position, z: level.elevation }, width: Number(data.width), depth: Number(data.depth),
            levelStoreyId: level.id,
            startGrid: { xId: sx.id, yId: sy.id, x: sx.label, y: sy.label }, endGrid: { xId: ex.id, yId: ey.id, x: ex.label, y: ey.label },
          });
          App.Toast.show(`${element.name} added to physical model`);
        });
      return;
    }

    const secondX = m.grids.x[1] || m.grids.x[0];
    const secondY = m.grids.y[1] || m.grids.y[0];
    openDialog('Add physical slab panel',
      field('Slab mark', 'name', `S${m.physicalElements.filter((e) => e.type === 'slab').length + 1}`, 'text', null, true) +
      field('X start', 'xStartId', m.grids.x[0].id, 'select', xOpts) +
      field('X end', 'xEndId', secondX.id, 'select', xOpts) +
      field('Y start', 'yStartId', m.grids.y[0].id, 'select', yOpts) +
      field('Y end', 'yEndId', secondY.id, 'select', yOpts) +
      field('Storey / level', 'storeyId', upperLevel.id, 'select', levelOpts) +
      field('Thickness (mm)', 'thickness', 150, 'number') +
      '<div class="building-prop-note full">This first version creates a rectangular slab panel from four selected grid intersections.</div>',
      (data) => {
        const x1 = gridById('x', data.xStartId), x2 = gridById('x', data.xEndId);
        const y1 = gridById('y', data.yStartId), y2 = gridById('y', data.yEndId);
        const level = storeyById(data.storeyId);
        if (!x1 || !x2 || !y1 || !y2 || !level || x1.id === x2.id || y1.id === y2.id) throw new Error('Choose two different X grids and two different Y grids.');
        const thickness = Number(data.thickness);
        if (!(thickness > 0)) throw new Error('Slab thickness must be positive.');
        const xa = Math.min(x1.position, x2.position), xb = Math.max(x1.position, x2.position);
        const ya = Math.min(y1.position, y2.position), yb = Math.max(y1.position, y2.position);
        const element = state.addBuildingElement('slab', {
          name: data.name, thickness, storeyId: level.id,
          gridRefs: { xStartId: x1.id, xEndId: x2.id, yStartId: y1.id, yEndId: y2.id },
          corners: [
            { x: xa, y: ya, z: level.elevation }, { x: xb, y: ya, z: level.elevation },
            { x: xb, y: yb, z: level.elevation }, { x: xa, y: yb, z: level.elevation },
          ],
        });
        App.Toast.show(`${element.name} added to physical model`);
      });
  }

  function renderExplorer() {
    const m = currentModel();
    $('building-grid-tree').innerHTML = ['x', 'y'].map((axis) => {
      const list = m.grids[axis];
      return `<div class="building-tree-axis-label">${axis.toUpperCase()} AXIS</div>` + list.map((grid) => `
        <button type="button" class="building-tree-row" data-grid-axis="${axis}" data-grid-id="${esc(grid.id)}">
          <span class="tree-symbol">${axis.toUpperCase()}</span><span class="tree-name">${esc(grid.label)}</span><span class="tree-meta">${fmt(grid.position)} mm</span>
        </button>`).join('');
    }).join('');
    $('building-storey-tree').innerHTML = m.storeys.map((level) => `
      <button type="button" class="building-tree-row" data-storey-id="${esc(level.id)}">
        <span class="tree-symbol">▤</span><span class="tree-name">${esc(level.shortName)} · ${esc(level.name)}</span><span class="tree-meta">${fmt(level.elevation)}</span>
      </button>`).join('') || '<div class="panel-empty">No storeys defined.</div>';

    const selected = m.selectedElementId;
    const search = ($('building-explorer-search') && $('building-explorer-search').value || '').trim().toLowerCase();
    const familyFilter = $('building-explorer-family-filter') && $('building-explorer-family-filter').value || 'all';
    const filteredElements = m.physicalElements.filter((element) => {
      if (familyFilter !== 'all' && element.type !== familyFilter) return false;
      const record = App.StructuralRegistry ? App.StructuralRegistry.getElement(m, element.id) : null;
      const displayName = record && record.name ? record.name : (element.name || element.type);
      const designTypeName = record && record.designTypeName;
      const profileLabel = App.StructuralTypes ? App.StructuralTypes.label(element.type, element.typeDefinitionId) : element.type;
      const baseLevel = storeyById(element.baseStoreyId || element.storeyId);
      const topLevel = storeyById(element.topStoreyId || element.storeyId);
      const searchable = [displayName, element.name, element.id, element.type, profileLabel, designTypeName,
        record && record.positionName, baseLevel && baseLevel.shortName, topLevel && topLevel.shortName].filter(Boolean).join(' ').toLowerCase();
      return !search || searchable.includes(search);
    });
    $('building-element-tree').innerHTML = filteredElements.map((element) => {
      const record = App.StructuralRegistry ? App.StructuralRegistry.getElement(m, element.id) : null;
      const displayName = record && record.name ? record.name : (element.name || element.type);
      const designTypeName = record && record.designTypeName;
      const profileLabel = App.StructuralTypes ? App.StructuralTypes.label(element.type, element.typeDefinitionId) : element.type;
      const profileName = designTypeName ? `${designTypeName} · ${profileLabel}` : `UNLINKED · ${profileLabel}`;
      return `
        <button type="button" class="building-tree-row ${selected === element.id ? 'selected' : ''}" data-element-id="${esc(element.id)}" aria-pressed="${selected === element.id ? 'true' : 'false'}">
          <span class="tree-symbol">${toolboxIcon(element.type)}</span>
          <span class="tree-name">${esc(displayName)}</span>
          <span class="tree-meta">${esc(profileName)}</span>
        </button>`;
    }).join('') || `<div class="panel-empty">${m.physicalElements.length ? 'No physical elements match this search or family filter.' : 'No members yet. Choose a placement tool and click in the 3D viewport.'}</div>`;
    $('building-element-count').textContent = search || familyFilter !== 'all' ? `${filteredElements.length} / ${m.physicalElements.length}` : String(m.physicalElements.length);
  }

  function displayElementName(element, model) {
    const record = App.StructuralRegistry ? App.StructuralRegistry.getElement(model, element.id) : null;
    return record && record.name ? record.name : (element.name || element.type);
  }

  function renderGridManager() {
    const m = currentModel();
    const axisCard = (axis, title) => {
      const grids = (m.grids[axis] || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
      return `<section class="building-data-card"><div class="building-data-card-heading"><div><h3>${title}</h3><span>${grids.length} grid ${grids.length === 1 ? 'line' : 'lines'}</span></div><button type="button" class="btn" data-building-action="add-grid">＋ Add ${axis.toUpperCase()} grid</button></div>
        <div class="building-data-list">${grids.map((grid, index) => `<button type="button" class="building-data-row" data-grid-axis="${axis}" data-grid-id="${esc(grid.id)}"><span class="building-row-index">${String(index + 1).padStart(2, '0')}</span><span class="building-row-name">Grid ${esc(grid.label)}</span><span class="building-row-meta">${fmt(grid.position)} mm</span><span class="building-row-action">Edit</span></button>`).join('') || '<div class="building-data-empty">No grid lines defined.</div>'}</div></section>`;
    };
    const storeys = m.storeys.slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const levelCards = storeys.map((level, index) => {
      const metrics = Model.getStoreyMetrics ? Model.getStoreyMetrics(m, level.id) : { counts: {}, total: 0, planAreaM2: 0, volumeM3: 0 };
      const countText = ['column','beam','slab','wall','footing','stair'].filter((type) => metrics.counts[type]).map((type) => `${type} ${metrics.counts[type]}`).join(' · ') || 'No elements on this level';
      const hasLinks = m.physicalElements.some((element) => [element.storeyId, element.baseStoreyId, element.topStoreyId, element.levelStoreyId].includes(level.id));
      return `<div class="building-data-row-wrap building-level-row"><button type="button" class="building-data-row" data-storey-id="${esc(level.id)}"><span class="building-row-index">L${index + 1}</span><span class="building-row-name">${esc(level.shortName)} <small>${esc(level.name)} · ${esc(countText)}</small></span><span class="building-row-meta">${fmt(level.elevation)} mm<br><small>Floor-to-floor ${fmt(level.floorToFloorHeight || 3000)} mm</small><small>${fmt(metrics.planAreaM2, 2)} m² · ${fmt(metrics.volumeM3, 3)} m³</small></span><span class="building-row-action">Edit</span></button><button type="button" class="building-row-show" data-delete-storey="${esc(level.id)}" ${hasLinks ? 'disabled title="Remove or reassign element references before deleting this level."' : 'title="Delete empty storey"'}>×</button></div>`;
    }).join('');
    const totals = storeys.reduce((sum, level) => { const metric = Model.getStoreyMetrics ? Model.getStoreyMetrics(m, level.id) : null; if (metric) { sum.elements += metric.total; sum.area += metric.planAreaM2; sum.volume += metric.volumeM3; } return sum; }, { elements: 0, area: 0, volume: 0 });
    $('building-grid-manager').innerHTML = `${axisCard('x', 'X-axis grids')}${axisCard('y', 'Y-axis grids')}
      <section class="building-data-card building-level-card"><div class="building-data-card-heading"><div><h3>Storeys / Levels</h3><span>${storeys.length} levels · sorted by elevation from global datum</span></div><button type="button" class="btn btn-primary" data-building-action="add-storey">＋ Add storey</button></div>
      <div class="building-level-total-strip"><span>${totals.elements} elements</span><span>${fmt(totals.area, 2)} m² plan area</span><span>${fmt(totals.volume, 3)} m³ volume</span></div>
      <div class="building-data-list">${levelCards || '<div class="building-data-empty">No storeys defined.</div>'}</div></section>`;
  }

  function renderElementSchedule() {
    const m = currentModel();
    const groups = [
      { type: 'column', title: 'Columns', symbol: '▥' }, { type: 'beam', title: 'Beams', symbol: '━' },
      { type: 'slab', title: 'Slabs', symbol: '▱' }, { type: 'wall', title: 'Shear walls', symbol: '▤' },
      { type: 'footing', title: 'Footings', symbol: '▰' }, { type: 'stair', title: 'Staircases', symbol: '⌁' },
    ];
    $('building-elements-total').textContent = `${m.physicalElements.length} elements`;
    $('building-elements-manager').innerHTML = groups.map((group) => {
      const items = m.physicalElements.filter((element) => element.type === group.type);
      return `<section class="building-data-card"><div class="building-data-card-heading"><div><h3><span class="building-element-symbol">${group.symbol}</span>${group.title}</h3><span>${items.length} ${items.length === 1 ? 'instance' : 'instances'}</span></div></div>
        <div class="building-data-list">${items.map((element) => {
          const record = App.StructuralRegistry ? App.StructuralRegistry.getElement(m, element.id) : null;
          const isSelected = m.selectedElementId === element.id;
          const name = displayElementName(element, m);
          const profileLabel = App.StructuralTypes ? App.StructuralTypes.label(element.type, element.typeDefinitionId) : element.type;
          const linkedType = record && record.designTypeName ? record.designTypeName : 'UNLINKED';
          let detail = profileLabel;
          if (element.type === 'column') {
            const base = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId);
            detail = `${profileLabel} · ${(base || {}).shortName || '—'} → ${(top || {}).shortName || '—'} · ${fmt(element.width)} × ${fmt(element.depth)} mm`;
          } else if (element.type === 'beam') detail = `${profileLabel} · C2C ${fmt(Math.hypot(element.end.x-element.start.x, element.end.y-element.start.y, element.end.z-element.start.z))} mm · ${fmt(element.width)} × ${fmt(element.depth)} mm`;
          else if (element.type === 'slab') detail = `${profileLabel} · ${(storeyById(element.storeyId) || {}).shortName || '—'} · ${fmt(element.thickness)} mm thick`;
          else if (element.type === 'wall') detail = `${profileLabel} · ${(storeyById(element.baseStoreyId) || {}).shortName || '—'} → ${(storeyById(element.topStoreyId) || {}).shortName || '—'} · ${fmt(element.thickness)} mm`;
          else if (element.type === 'footing') detail = `${profileLabel} · ${fmt(element.widthX)} × ${fmt(element.widthY)} × ${fmt(element.thickness)} mm`;
          else if (element.type === 'stair') { const definition = state.getStair(element.designLinks && element.designLinks.stair); const base = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId); detail = `${definition ? definition.name : 'Unlinked'} · ${(base || {}).shortName || '—'} → ${(top || {}).shortName || '—'} · ${fmt((top || {}).elevation - (base || {}).elevation)} mm`; }
          detail = `${linkedType} · ${detail}`;
          return `<div class="building-data-row-wrap ${isSelected ? 'selected' : ''}"><button type="button" class="building-data-row building-data-element" data-building-data-element="${esc(element.id)}"><span class="building-element-symbol">${group.symbol}</span><span class="building-row-name">${esc(name)}<small>${esc(detail)}</small></span><span class="building-row-meta">${isSelected ? 'Selected' : 'Inspect'}</span></button><button type="button" class="building-row-show" data-building-show-element="${esc(element.id)}" title="Show in 3D model">3D</button></div>`;
        }).join('') || '<div class="building-data-empty">No members of this type in the model.</div>'}</div></section>`;
    }).join('');
  }

  function renderConnectionsManager() {
    const m = currentModel();
    const connections = m.elementConnections || [];
    const current = m.connectivity && m.connectivity.sourceRevision === m.revision;
    const status = $('building-connectivity-status');
    status.textContent = current ? `${connections.length} relationships · Current` : 'Connectivity needs refresh';
    status.className = current ? 'badge-ok' : 'badge-neutral';
    const byId = new Map(m.physicalElements.map((element) => [element.id, element]));
    $('building-connections-manager').innerHTML = connections.length ? `<section class="building-data-card"><div class="building-data-card-heading"><div><h3>Detected relationships</h3><span>Geometric candidate connections and manually defined relationships.</span></div><span class="badge-neutral">${connections.length} links</span></div>
      <div class="building-connection-list">${connections.map((connection) => {
        const a = byId.get(connection.fromElementId), b = byId.get(connection.toElementId);
        return `<div class="building-connection-card"><button type="button" class="building-connection-member" data-building-data-element="${esc(connection.fromElementId)}"><strong>${esc(a ? displayElementName(a, m) : connection.fromElementId)}</strong><small>${esc(a ? a.type : 'Missing member')}</small></button><span class="building-connection-type"><strong>${esc(String(connection.type || 'connected').replace(/-/g, ' '))}</strong><small>${connection.source === 'manual' ? 'Manual' : `Automatic · ${esc(connection.confidence || 'geometric')}`}</small></span><span class="building-connection-arrow">↔</span><button type="button" class="building-connection-member" data-building-data-element="${esc(connection.toElementId)}"><strong>${esc(b ? displayElementName(b, m) : connection.toElementId)}</strong><small>${esc(b ? b.type : 'Missing member')}</small></button></div>`;
      }).join('')}</div></section>` : '<div class="building-data-empty large"><strong>No structural connections detected</strong><span>Add physical members and ensure their geometry meets at valid support locations. You can also add manual relationships from the Element Properties panel.</span></div>';
  }

  function renderAnalysisSummary() {
    const m = currentModel();
    const cards = [
      ['Physical elements', m.physicalElements.length], ['Analytical nodes', (m.analytical.nodes || []).length],
      ['Frame members', (m.analytical.members || []).length], ['Shells', (m.analytical.shells || []).length],
      ['Connections', (m.elementConnections || []).length], ['Storeys', m.storeys.length],
    ];
    $('building-analysis-summary').innerHTML = cards.map(([label, value]) => `<div class="building-analysis-metric"><span>${label}</span><strong>${fmt(value)}</strong></div>`).join('');
  }

  function renderDataWorkspaces() {
    renderGridManager();
    renderElementSchedule();
    renderConnectionsManager();
    renderAnalysisSummary();
  }

  function setBuildingWorkstation(name) {
    if (!['create', 'view'].includes(name)) return;
    activeBuildingWorkstation = name;
    mountSnapPanelForActiveWorkspace();
    document.querySelectorAll('[data-building-workstation]').forEach((button) => {
      const active = button.dataset.buildingWorkstation === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-building-workstation-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.buildingWorkstationPanel !== name;
    });
    renderToolbox();
    renderInspector();
  }

  function renderToolbox() {
    const title = $('building-toolbox-context-title');
    const context = $('building-toolbox-context');
    const body = $('building-toolbox-context-body');
    if (!title || !context || !body) return;
    const modelWorkstations = { create: 'Create & Edit', view: 'View & Display' };
    const planWorkstations = { draw: 'Draw & Select', display: 'Layers & Display', export: 'View & Export' };
    const onModel = activeBuildingTab === 'model';
    const onPlan = activeBuildingTab === 'plan';
    if (onModel) title.textContent = `3D Model · ${modelWorkstations[activeBuildingWorkstation] || 'Tools'}`;
    else if (onPlan) title.textContent = `2D Plan · ${planWorkstations[activeBuildingPlanWorkstation] || 'Tools'}`;
    else title.textContent = ({ explorer: 'Project Explorer · Navigation', grids: 'Grids & Levels · Setup', elements: 'Elements · Schedule', connectivity: 'Connectivity · Model Links', check: 'Model QA · Integrity', analysis: 'Analytical Model · Validation', takedown: 'Load Take-down · Gravity Load Path' })[activeBuildingTab] || 'Building Modeler · Tools';
    context.hidden = onModel || onPlan;
    if (!onModel && !onPlan) {
      const selected = currentModel().physicalElements.find((element) => element.id === currentModel().selectedElementId);
      const quickTool = (tool, label) => `<button type="button" class="building-toolbox-command ${activeTool === tool ? 'active' : ''}" data-toolbox-tool="${tool}" aria-pressed="${activeTool === tool ? 'true' : 'false'}">${toolboxIcon(tool)}<span>${label}</span></button>`;
      const openModel = (label) => `<button type="button" class="building-toolbox-context-button primary" data-toolbox-tab="model">${toolboxIcon('open')}<span>${label}</span>${toolboxIcon('arrow')}</button>`;
      const contextAction = (action, label, icon, primary) => `<button type="button" class="building-toolbox-context-button ${primary ? 'primary' : ''}" data-toolbox-action="${action}">${toolboxIcon(icon)}<span>${label}</span></button>`;
      const contextMap = {
        explorer: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">PROJECT NAVIGATION</span><p>Browse grids, levels and physical elements in Project Explorer. Select any item to inspect it in the shared Properties panel.</p></div>${openModel('Open 3D Model')}${selected ? `<div class="building-toolbox-note"><span>ACTIVE ELEMENT</span><strong>${esc(selected.name)}</strong></div>` : ''}`,
        grids: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">REFERENCE SYSTEM</span><p>Manage the building grid and storey datum. Coordinates and elevations are stored in millimetres.</p></div><div class="building-toolbox-context-actions">${contextAction('add-grid','Add grid','grid',true)}${contextAction('add-storey','Add storey','levels',false)}</div>${openModel('Return to 3D Model')}`,
        elements: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">STRUCTURAL ELEMENTS</span><p>Choose a creation or editing command. Move affects only the selected element by default; connected-structure movement is an explicit option.</p></div><div class="building-toolbox-tool-grid">${quickTool('select','Select')}${quickTool('move','Move')}${quickTool('column','Column')}${quickTool('beam','Beam')}${quickTool('slab','Slab')}${quickTool('wall','Wall')}${quickTool('footing','Footing')}</div><button type="button" class="building-toolbox-context-button" data-building-action="add-stair">${toolboxIcon('stair')}<span>Add linked staircase</span></button>${openModel('Open placement tools')}`,
        connectivity: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">MODEL CONNECTIONS</span><p>Validate physical element connectivity before generating the analytical representation. Analytical data is derived from the physical model.</p></div><div class="building-toolbox-context-actions">${contextAction('validate','Validate geometry','validate',false)}${contextAction('generate-analytical','Generate analytical','analytical',true)}</div>`,
        analysis: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">ANALYTICAL MODEL</span><p>Review model validation and analytical status. Resolve geometry issues before generating a new representation.</p></div><div class="building-toolbox-context-actions">${contextAction('validate','Run validation','validate',false)}${contextAction('generate-analytical','Generate analytical','analytical',true)}</div><div class="building-toolbox-status" id="building-toolbox-analysis-status"></div>`,
        check: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">MODEL INTEGRITY</span><p>Check physical references, connectivity, instance results and stale calculations across the project. These checks do not certify structural adequacy.</p></div><div class="building-toolbox-context-actions">${contextAction('run-model-check','Run model check','validate',true)}</div>${openModel('Open 3D Model')}`,
        takedown: `<div class="building-toolbox-context-intro"><span class="building-toolbox-kicker">GRAVITY LOAD PATH</span><p>Review the load-transfer table in the central workspace. Unsupported edges and incomplete connections are reported as warnings, not silently distributed.</p></div>${openModel('Return to 3D Model')}`,
      };
      body.innerHTML = contextMap[activeBuildingTab] || '<p>Choose a Building Modeler workstation to see its tools.</p>';
      const status = $('building-toolbox-analysis-status');
      if (status) {
        const result = currentModel().analytical;
        status.textContent = result.status === 'current' && result.sourceRevision === currentModel().revision ? 'Analytical model is current.' : result.status === 'stale' ? 'Analytical model is out of date.' : 'Analytical model has not been generated.';
      }
    }
    const selected = currentModel().physicalElements.find((element) => element.id === currentModel().selectedElementId);
    const selectionCard = $('building-toolbox-current-selection');
    if (selectionCard) selectionCard.hidden = !selected;
    const name = $('building-toolbox-selection-name');
    const meta = $('building-toolbox-selection-meta');
    if (name && selected) name.textContent = selected.name;
    if (meta && selected) meta.textContent = `${selected.type.toUpperCase()} · ${selected.levelName || selected.baseStoreyName || selected.storeyName || 'Building element'}`;
    const selectionState = $('building-toolbox-selection-state');
    if (selectionState) {
      selectionState.textContent = selected ? 'SELECTED' : '';
      selectionState.classList.toggle('is-selected', !!selected);
      selectionState.classList.remove('is-active');
    }
    document.querySelectorAll('[data-toolbox-action="duplicate"], [data-toolbox-action="delete"]').forEach((button) => { button.disabled = !selected; });
    const undo = document.querySelector('[data-toolbox-action="undo-point"]');
    const cancel = document.querySelector('[data-toolbox-action="cancel"]');
    if (undo) undo.disabled = placementPoints.length === 0;
    if (cancel) cancel.disabled = activeTool === 'select' && placementPoints.length === 0;
    const gridToggle = $('building-show-construction-grid');
    if (gridToggle) gridToggle.checked = showConstructionGrid;
  }

  function setBuildingPlanWorkstation(name) {
    if (!['draw', 'display', 'export'].includes(name)) return;
    activeBuildingPlanWorkstation = name;
    mountSnapPanelForActiveWorkspace();
    document.querySelectorAll('[data-building-plan-workstation]').forEach((button) => {
      const active = button.dataset.buildingPlanWorkstation === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-building-plan-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.buildingPlanPanel !== name;
    });
    renderToolbox();
    renderInspector();
  }

  function ensurePlanViewport() {
    if (!App.BuildingPlan2D) return false;
    return App.BuildingPlan2D.init({
      stage: $('building-plan-stage'),
      modelProvider: currentModel,
      onSelect: (id) => selectElement(id),
      onGridDimensionSelect: (dimension) => selectGridDimension(dimension),
      onPlace: (point) => placeFromViewport(point),
      onPointer: (point) => {
        const readout = $('building-plan-coordinate-readout');
        if (readout) readout.textContent = `X ${fmt(point.x)} · Y ${fmt(point.y)} mm`;
      },
    });
  }

  function renderPlanWorkspace(fitOnLevelChange) {
    if (!App.BuildingPlan2D || !$('building-plan-stage')) return;
    const model = currentModel();
    renderActiveLevelSelects();
    const profile = $('building-plan-profile');
    const family = ['column','beam','slab','wall','footing'].includes(activeTool) ? activeTool : 'column';
    if (profile && App.StructuralTypes) {
      const defs = App.StructuralTypes.list(family);
      if (!defs.some((item) => item.key === selectedProfileTypes[family])) selectedProfileTypes[family] = (App.StructuralTypes.defaultKeys || {})[family];
      profile.innerHTML = defs.map((item) => `<option value="${esc(item.key)}">${esc(item.label)}</option>`).join('');
      profile.value = selectedProfileTypes[family] || '';
      profile.disabled = activeTool === 'select' || activeTool === 'move';
      profile.title = activeTool === 'select' ? 'Choose an element command to select its shared profile.' : 'Shared structural type used by the 2D and 3D model.';
    }
    ensurePlanViewport();
    App.BuildingPlan2D.setTool(activeTool);
    App.BuildingPlan2D.setPending(placementPoints);
    App.BuildingPlan2D.setLevel(activeWorkplaneId);
    App.BuildingPlan2D.setSelectedGridDimension(selectedGridDimension);
    App.BuildingPlan2D.render(model, { levelId: activeWorkplaneId, modelProvider: currentModel, snapModes, snapTolerancePx, snapNodes, snapGrid, inferenceGuides });
    document.querySelectorAll('[data-building-plan-tool]').forEach((button) => {
      const active = button.dataset.buildingPlanTool === activeTool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if ($('building-plan-element-count')) $('building-plan-element-count').textContent = `${model.physicalElements.filter((element) => App.BuildingPlan2D.elementVisibleAtLevel(element, model, storeyById(activeWorkplaneId))).length} visible elements`;
    if ($('building-plan-command-label')) $('building-plan-command-label').textContent = activeTool === 'select' ? 'SELECT' : `${activeTool.toUpperCase()} COMMAND`;
    if ($('building-plan-hint')) $('building-plan-hint').textContent = activeTool === 'select'
      ? 'Select an element · Drag to pan · Wheel to zoom · Fit/export from View & Export.'
      : `${activeTool.toUpperCase()}: ${Placement.getPrompt(activeTool, placementPoints.length)} · ${placementPoints.length}/${Placement.getCommand(activeTool).requiredPoints} points · Esc cancels`;
    if (fitOnLevelChange && App.BuildingPlan2D.fit) global.requestAnimationFrame(() => App.BuildingPlan2D.fit());
  }

  function setBuildingTab(name) {
    if (!['model', 'plan', 'explorer', 'grids', 'elements', 'connectivity', 'check', 'analysis', 'takedown'].includes(name)) return;
    if (name === 'plan' && activeTool === 'move') setTool('select');
    activeBuildingTab = name;
    document.querySelectorAll('[data-building-tab]').forEach((button) => {
      const active = button.dataset.buildingTab === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-building-pane]').forEach((pane) => { pane.hidden = pane.dataset.buildingPane !== name; });
    const isModel = name === 'model', isPlan = name === 'plan';
    $('building-model-workstations').hidden = !isModel;
    $('building-workstation-controls').hidden = !isModel;
    $('building-plan-workstations').hidden = !isPlan;
    $('building-plan-controls').hidden = !isPlan;
    mountSnapPanelForActiveWorkspace();
    if (name === 'explorer') renderExplorer();
    if (name === 'analysis') renderValidation();
    if (name === 'connectivity') renderConnectionsManager();
    if (name === 'check') renderModelCheck();
    if (name === 'elements') renderElementSchedule();
    if (name === 'grids') renderGridManager();
    if (name === 'takedown' && global.App.LoadTakedownPanel) global.App.LoadTakedownPanel.render();
    if (isModel) {
      setBuildingWorkstation(activeBuildingWorkstation);
      global.requestAnimationFrame(() => {
        if (state.activeModule === 'building' && activeBuildingTab === 'model') {
          if (App.BuildingViewport) App.BuildingViewport.activate();
          renderCanvas();
        }
      });
    } else if (isPlan) {
      setBuildingPlanWorkstation(activeBuildingPlanWorkstation);
      global.requestAnimationFrame(() => { if (state.activeModule === 'building' && activeBuildingTab === 'plan') renderPlanWorkspace(true); });
    }
    renderToolbox();
    renderInspector();
  }

  function renderGridDimensionInspector() {
    const body = $('building-properties-body');
    const title = $('building-properties-title');
    const sharedPanel = App.SharedPropertiesPanel;
    if (sharedPanel) sharedPanel.setGroup(title, [{ value: 'dimension', label: 'Grid Dimension' }], 'dimension', null, { disabled: true, ariaLabel: 'Grid dimension properties' });
    else if (title) title.textContent = 'Grid dimension properties';
    const selected = selectedGridDimension;
    if (!selected || !Model.getGridDimensionPairs) {
      body.innerHTML = '<div class="building-property-empty">Select a grid dimension label in the 2D Plan to edit bay spacing.</div>';
      return;
    }
    const pair = Model.getGridDimensionPairs(currentModel(), selected.axis)
      .find((item) => item.startGridId === selected.startGridId && item.endGridId === selected.endGridId);
    if (!pair) {
      selectedGridDimension = null;
      if (sharedPanel) sharedPanel.setGroup(title, [{ value: 'dimension', label: 'Grid Dimension' }], 'dimension', null, { disabled: true, ariaLabel: 'Grid dimension properties' });
      else if (title) title.textContent = 'Grid dimension properties';
      body.innerHTML = '<div class="building-property-empty">This grid dimension is no longer available. Select another dimension.</div>';
      return;
    }
    const axisName = selected.axis.toUpperCase();
    const nextGrid = currentModel().grids[selected.axis]
      .slice().sort((a,b) => Number(a.position)-Number(b.position))
      .findIndex((grid) => grid.id === pair.endGridId);
    const downstreamCount = Math.max(0, currentModel().grids[selected.axis].length - nextGrid - 1);
    body.innerHTML = `
      <div class="building-property-title">${esc(pair.startLabel)} – ${esc(pair.endLabel)}</div>
      <div class="building-property-subtitle">${axisName} GRID · BAY DIMENSION · MILLIMETRES</div>
      <section class="building-inspector-section">
        <div class="building-inspector-heading">Selected bay</div>
        <div class="building-grid-dimension-equation"><span>${esc(pair.startLabel)}</span><span class="dimension-equation-rule"></span><span>${esc(pair.endLabel)}</span></div>
        <div class="building-prop-grid">
          <div class="building-prop-field full"><label for="building-grid-dimension-distance">Centre-to-centre spacing (mm)</label><input id="building-grid-dimension-distance" type="number" min="1" step="any" value="${esc(pair.distance)}"></div>
        </div>
        <div class="building-prop-note">${esc(pair.startLabel)} position: ${fmt(pair.startPosition)} mm<br>${esc(pair.endLabel)} current position: ${fmt(pair.endPosition)} mm<br>Current bay spacing: ${fmt(pair.distance)} mm</div>
      </section>
      <section class="building-inspector-section">
        <div class="building-inspector-heading">Downstream grid behaviour</div>
        <label class="building-grid-lock-option"><input type="checkbox" id="building-grid-lock-beyond" ${gridLockBeyond ? 'checked' : ''}><span><strong>Lock grids beyond ${esc(pair.endLabel)}</strong><small>Keep their absolute positions fixed. Only the next bay spacing will change.</small></span></label>
        <div class="building-prop-note">Uncheck to move all ${downstreamCount} subsequent ${axisName} grid line(s) by the same offset as ${esc(pair.endLabel)}, preserving their existing bay spacings.</div>
      </section>
      <div class="building-inspector-actions"><button type="button" class="btn btn-primary" id="building-grid-dimension-apply">Apply spacing</button><button type="button" class="btn" id="building-grid-dimension-clear">Clear selection</button></div>
      <div class="building-prop-note">Changing a grid dimension updates attached columns, beams, walls, footings and grid-referenced slab boundaries. The analytical model is marked stale.</div>`;
    $('building-grid-lock-beyond').addEventListener('change', (event) => { gridLockBeyond = event.target.checked; });
    $('building-grid-dimension-apply').addEventListener('click', () => {
      const distance = Number($('building-grid-dimension-distance').value);
      const lockBeyond = $('building-grid-lock-beyond').checked;
      try {
        const draft = Model.clone(currentModel());
        Model.setGridDimension(draft, {
          axis: selected.axis, startGridId: selected.startGridId, endGridId: selected.endGridId,
          distance, lockBeyond,
        });
        state.updateBuildingModel((model) => {
          model.grids = draft.grids;
          model.physicalElements = draft.physicalElements;
        });
        App.Toast.show(`${axisName} grid spacing ${pair.startLabel}–${pair.endLabel} updated to ${fmt(distance)} mm.`);
        render();
      } catch (error) {
        App.Toast.show(error.message || 'Grid spacing could not be updated.', { danger: true });
      }
    });
    $('building-grid-dimension-clear').addEventListener('click', () => {
      selectedGridDimension = null;
      if (App.BuildingPlan2D) App.BuildingPlan2D.setSelectedGridDimension(null);
      renderInspector();
      if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    });
  }

  function syncPlanGridAxisControls() {
    const master = document.querySelector('[data-plan-flag="grids"]');
    const enabled = !!(master && master.checked);
    ['gridX', 'gridY'].forEach((axis) => {
      const control = document.querySelector(`[data-plan-flag="${axis}"]`);
      if (!control) return;
      control.disabled = !enabled;
      const row = control.closest('label');
      if (row) row.setAttribute('aria-disabled', enabled ? 'false' : 'true');
    });
  }

  function mountCommandProperties() {
    const move = (node, slotId) => {
      const slot = $(slotId);
      if (node && slot && node.parentElement !== slot) slot.appendChild(node);
    };
    const moveParent = (selector, slotId) => {
      const node = document.querySelector(selector);
      move(node && node.parentElement, slotId);
    };

    // Move the existing, event-bound controls rather than cloning them. This
    // keeps one authoritative input per setting and preserves all listeners.
    move($('building-move-connected') && $('building-move-connected').closest('label'), 'building-command-move-slot');
    move(document.querySelector('.building-guide-tools'), 'building-command-guide-tools-slot');
    move(document.querySelector('.building-guide-editor'), 'building-command-guide-editor-slot');
    move($('building-guide-instructions'), 'building-command-guide-instructions-slot');
    moveParent('#building-element-profile', 'building-command-profile-slot');
    moveParent('#building-workplane', 'building-model-level-slot');
    // The 2D plan structural profile stays in the left Draw toolbox; it must
    // not be portalled into or take over the right Properties inspector.
    moveParent('#building-plan-workplane', 'building-plan-level-slot');
    const groundToggle = $('building-show-construction-grid');
    move(groundToggle && groundToggle.closest('label'), 'building-command-ground-slot');

    const planPanel = document.querySelector('[data-building-plan-panel="display"]');
    if (planPanel) {
      move(planPanel.querySelector('.building-plan-toggle-group'), 'building-command-plan-display-slot');
      move(planPanel.querySelector('.building-control-note'), 'building-command-plan-display-slot');
    }
  }

  function mountSnapPanelForActiveWorkspace() {
    const panel = $('building-snap-panel');
    if (!panel) return;
    const onModel = activeBuildingTab === 'model';
    const onPlan = activeBuildingTab === 'plan';
    const modelSlot = $('building-model-snap-slot');
    const planSlot = $('building-plan-snap-slot');
    const target = onModel ? modelSlot : onPlan ? planSlot : null;
    if (target && panel.parentElement !== target) target.appendChild(panel);
    if (modelSlot) modelSlot.hidden = !(onModel && activeBuildingWorkstation === 'create');
    if (planSlot) planSlot.hidden = !(onPlan && activeBuildingPlanWorkstation === 'draw');
  }

  function isPlacementTool(tool) {
    return ['column', 'beam', 'slab', 'wall', 'footing'].includes(tool);
  }

  function syncCommandPropertiesPanel() {
    const header = $('building-command-properties-header');
    const body = $('building-command-properties-body');
    const elementHeader = $('building-element-properties-header');
    const elementBody = $('building-properties-body');
    if (!header || !body || !elementHeader || !elementBody) return false;

    const model = currentModel();
    const hasSelectedGuide = !!selectedGuideId && (model.constructionGuides || []).some((guide) => guide.id === selectedGuideId);
    const isModel = activeBuildingTab === 'model';
    const isPlan = activeBuildingTab === 'plan';
    const showCommandPanel = !selectedGridDimension && (
      (isPlan && activeBuildingPlanWorkstation !== 'draw') || (isModel && (activeBuildingWorkstation === 'view' || activeTool !== 'select' || hasSelectedGuide))
    );
    // The Building Modeler command inspector is context-exclusive. It must
    // never remain visible over the member-module Properties inspectors.
    const buildingMode = document.body.classList.contains('mode-building');
    header.hidden = !buildingMode || !showCommandPanel;
    body.hidden = !buildingMode || !showCommandPanel;
    elementHeader.hidden = !buildingMode || showCommandPanel;
    elementBody.hidden = !buildingMode || showCommandPanel;
    header.setAttribute('aria-hidden', header.hidden ? 'true' : 'false');
    body.setAttribute('aria-hidden', body.hidden ? 'true' : 'false');
    if (!showCommandPanel) return false;

    let title = 'Command Properties';
    let subtitle = 'Active tool settings';
    let stateLabel = 'READY';
    if (isPlan) {
      title = activeBuildingPlanWorkstation === 'display' ? '2D Display Properties' : activeBuildingPlanWorkstation === 'export' ? '2D Plan Settings' : '2D Command Properties';
      subtitle = activeBuildingPlanWorkstation === 'draw' ? `${activeTool.toUpperCase()} · DRAW & SELECT` : activeBuildingPlanWorkstation === 'display' ? 'Layers, labels and snapping' : 'Drawing visibility and output';
      stateLabel = activeBuildingPlanWorkstation.toUpperCase();
    } else if (activeBuildingWorkstation === 'view') {
      title = 'View & Display Properties';
      subtitle = '3D representation and ground display';
      stateLabel = 'VIEW';
    } else if (activeTool === 'guide' || hasSelectedGuide) {
      title = 'Construction Guide Properties';
      subtitle = activeTool === 'guide' ? 'Pick a reference edge and set an offset' : 'Selected guide controls';
      stateLabel = activeTool === 'guide' ? 'PLACE GUIDE' : 'GUIDE SELECTED';
    } else if (activeTool === 'move') {
      title = 'Move Properties';
      subtitle = 'Move scope and selection precision';
      stateLabel = 'MOVE';
    } else if (isPlacementTool(activeTool)) {
      title = `${activeTool[0].toUpperCase()}${activeTool.slice(1)} Properties`;
      subtitle = 'Structural profile and placement settings';
      stateLabel = 'CREATE';
    }
    $('building-command-properties-title').textContent = title;
    $('building-command-properties-subtitle').textContent = subtitle;
    $('building-command-properties-state').textContent = stateLabel;

    const visible = {
      move: isModel && activeBuildingWorkstation === 'create' && activeTool === 'move',
      guide: isModel && activeBuildingWorkstation === 'create' && (activeTool === 'guide' || hasSelectedGuide),
      placement: isModel && activeBuildingWorkstation === 'create' && isPlacementTool(activeTool),
      'model-display': isModel && activeBuildingWorkstation === 'view',
      'plan-display': isPlan,
    };
    document.querySelectorAll('[data-command-property-section]').forEach((section) => {
      section.hidden = !visible[section.dataset.commandPropertySection];
    });
    const moveOption = $('building-move-connected');
    if (moveOption) moveOption.checked = moveConnectedGroup;
    const groundToggle = $('building-show-construction-grid');
    if (groundToggle) groundToggle.checked = showConstructionGrid;
    return true;
  }

  function renderInspector() {
    if (syncCommandPropertiesPanel()) return;
    const title = $('building-properties-title');
    if (selectedGridDimension) { renderGridDimensionInspector(); return; }
    const m = currentModel();
    const element = m.physicalElements.find((e) => e.id === m.selectedElementId);
    const sharedPanel = App.SharedPropertiesPanel;
    if (!element) {
      inspectorElementId = null;
      activeInspectorSection = 'element';
      if (sharedPanel) sharedPanel.setGroup(title, [{ value: 'element', label: 'Element Properties' }], 'element', null, { disabled: true, ariaLabel: 'Building element properties' });
      else if (title) title.textContent = 'Element properties';
      $('building-properties-body').innerHTML = '<div class="building-property-empty">Select a physical element in the model or explorer to inspect its properties.</div>';
      return;
    }
    if (inspectorElementId !== element.id) { inspectorElementId = element.id; activeInspectorSection = 'element'; }
    const propertyGroups = [
      { value: 'element', label: 'Element Properties' },
      { value: 'geometry', label: 'Geometry' },
      { value: 'materials', label: 'Materials' },
      { value: 'connections', label: 'Connections' },
      { value: 'identity', label: 'Identity & Measurements' },
    ];
    const changeInspectorSection = (value) => {
      activeInspectorSection = value;
      if (sharedPanel) sharedPanel.showSections($('building-properties-body'), '[data-shared-property-section]', activeInspectorSection);
    };
    if (sharedPanel) sharedPanel.setGroup(title, propertyGroups, activeInspectorSection, changeInspectorSection, { ariaLabel: 'Building element property group' });
    else if (title) title.textContent = propertyGroups.find((item) => item.value === activeInspectorSection)?.label || 'Element properties';
    const definitionAccess = {
      column: { get: (id) => state.getColumn(id), list: state.columns, label: 'Column design type' },
      beam: { get: (id) => state.getBeam(id), list: state.beams, label: 'Beam design type' },
      footing: { get: (id) => state.getFooting(id), list: state.footings, label: 'Footing design type' },
      slab: { get: (id) => state.getSlab(id), list: state.slabs, label: 'Slab design type' },
      wall: { get: (id) => state.getWall(id), list: state.walls, label: 'RCC wall design type' },
      stair: { get: (id) => state.getStair(id), list: state.stairs, label: 'Staircase design type' },
    }[element.type];
    const currentDefinitionId = element.designLinks && element.designLinks[element.type] || null;
    const linkedDefinition = definitionAccess && currentDefinitionId ? definitionAccess.get(currentDefinitionId) : null;
    const typeCatalog = App.StructuralTypes;
    const profileDefinition = typeCatalog ? typeCatalog.get(element.typeDefinitionId) : null;
    const profileOptions = typeCatalog ? typeCatalog.list(element.type) : [];
    const profileLocked = !!linkedDefinition;
    const profileControl = profileOptions.length ? `<div class="building-prop-field"><label>Structural type / section</label><select id="building-prop-profile" ${profileLocked ? 'disabled title="Controlled by the linked design schedule type."' : ''}>${profileOptions.map((item) => `<option value="${esc(item.id)}" ${item.id === element.typeDefinitionId ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}</select><div class="building-profile-description">${profileLocked ? `Controlled by ${esc(definitionAccess.label)} ${esc(linkedDefinition.name)}.` : 'Select a section profile. Link a design schedule below to share its geometry and detailing defaults.'}</div></div>` : '';
    const designLinkControl = definitionAccess ? `<div class="building-prop-field full"><label for="building-prop-design-definition">${esc(definitionAccess.label)}</label><select id="building-prop-design-definition"><option value="">Unlinked physical element</option>${definitionAccess.list.map((definition) => `<option value="${esc(definition.id)}" ${currentDefinitionId === definition.id ? 'selected' : ''}>${esc(definition.name)}</option>`).join('')}</select><div class="building-profile-description">${linkedDefinition ? `Linked to ${esc(linkedDefinition.name)}. Geometry defaults come from this schedule; physical position and instance-specific loads/results remain on this element.` : 'Link this physical element to a design schedule so its geometry and detailing can be managed from the matching module.'}</div></div>` : '';
    const mappedProfileFields = {
      beam: ['width','depth','flangeWidth'], slab: ['thickness'], wall: ['thickness'], footing: ['widthX','widthY','thickness'],
    };
    // Column profile dimensions are shown from the shared type definition
    // itself (side, length/width, diameter, etc.) so the design and model
    // envelopes cannot silently diverge.
    const extraProfileFields = profileDefinition && !profileLocked
      ? (element.type === 'column'
        ? (profileDefinition.fields || []).filter((item) => !(profileDefinition.key === 'custom' && ['boundingLength','boundingWidth'].includes(item.key)))
        : (profileDefinition.fields || []).filter((item) => !(mappedProfileFields[element.type] || []).includes(item.key)))
      : [];
    const extraProfileHtml = extraProfileFields.length ? `<div class="building-inspector-section"><div class="building-inspector-heading">${element.type === 'column' ? 'Cross-section geometry' : 'Profile parameters'}</div><div class="building-prop-grid">${extraProfileFields.map((item) => { const value = element.sectionParameters && element.sectionParameters[item.key] != null ? element.sectionParameters[item.key] : item.default; return item.unit === 'points' ? `<div class="building-prop-field full"><label>${esc(item.label)}</label><textarea rows="4" data-profile-param-text="${esc(item.key)}" spellcheck="false">${esc(value)}</textarea><div class="building-prop-note">Enter local x,z coordinates in millimetres, separated by semicolons. Example: 0,0; 600,0; 600,250; 250,250; 250,600; 0,600</div></div>` : `<div class="building-prop-field"><label>${esc(item.label)} (${esc(item.unit || '—')})</label><input type="number" min="${esc(item.min || 0)}" step="${esc(item.step || 1)}" data-profile-param="${esc(item.key)}" value="${esc(value)}"></div>`; }).join('')}</div></div>` : '';
    const levelOptions = (selected) => m.storeys.slice().sort((a, b) => Number(a.elevation) - Number(b.elevation)).map((level) => `<option value="${esc(level.id)}" ${level.id === selected ? 'selected' : ''}>${esc(level.shortName)} · ${fmt(level.elevation)} mm</option>`).join('');
    const verticalLevelFields = (baseId, topId, base, top) => `<div class="building-level-reference-grid"><div class="building-prop-field"><label for="${baseId}">Base level</label><select id="${baseId}">${levelOptions(base)}</select></div><div class="building-prop-field"><label for="${topId}">Top level</label><select id="${topId}">${levelOptions(top)}</select></div></div>`;
    const common = `
      <section class="building-inspector-section" data-shared-property-section="element">
        <div class="building-property-title">${esc(element.name)}</div>
        <div class="building-property-subtitle">${esc(element.type.toUpperCase())} · ${esc(profileDefinition ? profileDefinition.label : 'Default profile')} · ID ${esc(element.id)}</div>
        <div class="building-prop-field"><label for="building-prop-name">Element mark</label><input id="building-prop-name" value="${esc(element.name)}"></div>${profileControl}${designLinkControl}
        <div class="building-prop-note">Changes to a shared type/section can affect every physical instance linked to that definition.</div>
      </section>`;
    let geometry = '';
    if (element.type === 'column') {
      const base = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId);
      const sectionLocked = linkedDefinition ? 'disabled title="Section size is controlled by the linked Column Schedule type."' : '';
      geometry = `${verticalLevelFields('building-prop-base-storey', 'building-prop-top-storey', element.baseStoreyId, element.topStoreyId)}<div class="building-prop-note">Section envelope: ${fmt(element.width)} × ${fmt(element.depth)} mm<br>Grid: ${esc((gridById('x', element.gridXId) || {}).label || '—')} / ${esc((gridById('y', element.gridYId) || {}).label || '—')}<br>Position: X ${fmt(element.x)} · Y ${fmt(element.y)} mm${linkedDefinition ? `<br>Section controlled by schedule type ${esc(linkedDefinition.name)}.` : ''}</div>`;
    } else if (element.type === 'beam') {
      geometry = `<div class="building-prop-grid">
        <div class="building-prop-field"><label>Width (mm)</label><input id="building-prop-width" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.width)}"></div>
        <div class="building-prop-field"><label>Depth (mm)</label><input id="building-prop-depth" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.depth)}"></div>
      </div><div class="building-prop-note">Start: (${fmt(element.start.x)}, ${fmt(element.start.y)}, ${fmt(element.start.z)})<br>End: (${fmt(element.end.x)}, ${fmt(element.end.y)}, ${fmt(element.end.z)}) mm${linkedDefinition ? `<br>Section dimensions are controlled by ${esc(linkedDefinition.name)}.` : ''}</div>`;
    } else if (element.type === 'slab') {
      geometry = `<div class="building-prop-field"><label>Thickness (mm)</label><input id="building-prop-thickness" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.thickness)}"></div><div class="building-prop-note">${element.corners.length} corner points · Level ${esc((storeyById(element.storeyId) || {}).shortName || '—')}${linkedDefinition ? `<br>Thickness is controlled by ${esc(linkedDefinition.name)}.` : ''}</div>`;
    } else if (element.type === 'wall') {
      const base = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId);
      const placement = element.wallPlacement || null;
      const faceStart = placement && placement.referenceStart ? placement.referenceStart : element.start;
      const faceEnd = placement && placement.referenceEnd ? placement.referenceEnd : element.end;
      const length = Math.hypot(faceEnd.x - faceStart.x, faceEnd.y - faceStart.y);
      const pointText = (point) => `(${fmt(point.x)}, ${fmt(point.y)})`;
      const sideText = placement && placement.normal ? `Thickness direction: ${fmt(placement.normal.x)} X, ${fmt(placement.normal.y)} Y` : 'Legacy wall axis: thickness is centred on its start/end line';
      const gridText = element.gridLine ? `Grid reference: ${esc(element.gridLine.label || '—')} · ${fmt(element.gridLine.offsetMm || 0)} mm from beam face` : '';
      const boundaryColumns = (element.boundaryColumnIds || []).map((id) => m.physicalElements.find((item) => item.id === id)).filter(Boolean).map((item) => item.name);
      const boundaryText = boundaryColumns.length ? `Boundary columns: ${boundaryColumns.map(esc).join(' ↔ ')}` : '';
      geometry = `${verticalLevelFields('building-prop-base-storey', 'building-prop-top-storey', element.baseStoreyId, element.topStoreyId)}<div class="building-prop-field"><label>Wall thickness (mm)</label><input id="building-prop-thickness" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.thickness)}"></div><div class="building-prop-note">Plan length: ${fmt(length)} mm<br>Picked reference face P1 ${pointText(faceStart)} → P2 ${pointText(faceEnd)} mm<br>${sideText}<br>${gridText ? `${gridText}<br>` : ''}${boundaryText ? `${boundaryText}<br>` : ''}Height: ${fmt((top || {}).elevation - (base || {}).elevation)} mm${linkedDefinition ? `<br>Thickness is controlled by ${esc(linkedDefinition.name)}.` : ''}</div>`;
    } else if (element.type === 'footing') {
      geometry = `<div class="building-prop-grid"><div class="building-prop-field"><label>X width (mm)</label><input id="building-prop-widthX" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.widthX)}"></div><div class="building-prop-field"><label>Y width (mm)</label><input id="building-prop-widthY" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.widthY)}"></div></div><div class="building-prop-field"><label>Thickness (mm)</label><input id="building-prop-thickness" type="number" min="1" ${profileLocked ? 'disabled' : ''} value="${esc(element.thickness)}"></div><div class="building-prop-note">Centre: X ${fmt(element.x)} · Y ${fmt(element.y)} mm<br>Top level: ${esc((storeyById(element.storeyId) || {}).shortName || '—')}${linkedDefinition ? `<br>Section dimensions are controlled by ${esc(linkedDefinition.name)}.` : ''}</div>`;
    } else if (element.type === 'stair') {
      const base = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId);
      geometry = `<div class="building-prop-grid"><div class="building-prop-field"><label>X position (mm)</label><input id="building-prop-x" type="number" value="${esc(element.x)}"></div><div class="building-prop-field"><label>Y position (mm)</label><input id="building-prop-y" type="number" value="${esc(element.y)}"></div><div class="building-prop-field"><label>Rotation (°)</label><input id="building-prop-rotation" type="number" value="${esc(element.rotation || 0)}"></div><div class="building-prop-field"><label>Base storey</label><select id="building-prop-stair-base">${m.storeys.map((level) => `<option value="${esc(level.id)}" ${level.id === element.baseStoreyId ? 'selected' : ''}>${esc(level.shortName)} · ${fmt(level.elevation)} mm</option>`).join('')}</select></div><div class="building-prop-field"><label>Top storey</label><select id="building-prop-stair-top">${m.storeys.map((level) => `<option value="${esc(level.id)}" ${level.id === element.topStoreyId ? 'selected' : ''}>${esc(level.shortName)} · ${fmt(level.elevation)} mm</option>`).join('')}</select></div></div><div class="building-prop-note">Floor-to-floor height: ${fmt((top || {}).elevation - (base || {}).elevation)} mm. The selected levels define the modelled stair rise.</div>`;
    }
    const registry = App.StructuralRegistry;
    const record = registry ? registry.getElement(m, element.id) : null;
    const instancePosition = record && record.positionName ? record.positionName : '—';
    const links = registry ? registry.getConnected(m, element.id) : [];
    const connectedHtml = links.length ? links.map(({ connection, elementId }) => {
      const other = m.physicalElements.find((item) => item.id === elementId);
      return `<div class="building-connect-row"><span>${esc(other ? other.name : elementId)}${connection.source === 'manual' ? ' · manual' : ''}</span><span>${esc(connection.type.replace(/-/g, ' '))}${connection.source === 'manual' ? `<button type="button" class="building-connection-remove" data-connection-id="${esc(connection.id)}" title="Remove manual connection">×</button>` : ''}</span></div>`;
    }).join('') : '<div class="building-prop-note">No automatic structural connections detected yet.</div>';
    const measurements = record && record.measurements ? record.measurements : {};
    const measurementItems = Object.entries(measurements).filter(([key, value]) => typeof value === 'number' && Number.isFinite(value));
    const measurementHtml = measurementItems.length ? `<div class="building-measure-grid">${measurementItems.map(([key, value]) => `<div><span>${esc(key.replace(/([A-Z])/g, ' $1'))}</span><strong>${fmt(value)}${/areaM2/.test(key) ? ' m²' : /area/i.test(key) ? ' mm²' : /volume/.test(key) ? ' m³' : ' mm'}</strong></div>`).join('')}</div>` : '<div class="building-prop-note">Geometry measurements are not available for this element.</div>';
    const concreteMaterials = Array.isArray(m.materials && m.materials.concrete) ? m.materials.concrete : [];
    const reinforcementMaterials = Array.isArray(m.materials && m.materials.reinforcement) ? m.materials.reinforcement : [];
    const concreteSelected = element.materialId || '';
    const reinforcementSelected = element.reinforcementMaterialId || '';
    const materialOptions = (items, selected, fallbackLabel) => {
      const hasSelected = items.some((item) => item.id === selected);
      return `${!hasSelected && selected ? `<option value="${esc(selected)}" selected>${esc(fallbackLabel || 'Current assigned material')}</option>` : ''}${items.map((item) => `<option value="${esc(item.id)}" ${item.id === selected ? 'selected' : ''}>${esc(item.name)} · ${esc(item.type === 'concrete' ? `fck ${item.grade} MPa` : `fy ${item.grade} MPa`)}</option>`).join('')}`;
    };
    const materialsHtml = `
      <section class="building-inspector-section" data-shared-property-section="materials">
        <div class="building-inspector-heading">Material assignments</div>
        <div class="building-prop-grid">
          <div class="building-prop-field full"><label for="building-prop-material">Concrete material</label><select id="building-prop-material">${materialOptions(concreteMaterials, concreteSelected, 'Assigned concrete (not in project list)')}</select></div>
          <div class="building-prop-field full"><label for="building-prop-rebar-material">Reinforcement material</label><select id="building-prop-rebar-material">${materialOptions(reinforcementMaterials, reinforcementSelected, 'Assigned reinforcement (not in project list)')}</select></div>
        </div>
        <div class="building-prop-note">Material IDs are stored on the physical element. Design workstations may maintain their own schedule-level grades; verify that both assignments agree before analysis and issue.</div>
      </section>`;
    const geometrySection = `<section class="building-inspector-section" data-shared-property-section="geometry"><div class="building-inspector-heading">Physical geometry</div>${geometry}${extraProfileHtml}</section>`;
    const connectionsSection = `<section class="building-inspector-section" data-shared-property-section="connections"><div class="building-inspector-heading">Structural connections <span class="badge-neutral">${links.length}</span></div>${connectedHtml}<button type="button" class="btn btn-block building-add-connection" id="building-add-connection">＋ Add manual connection</button><div class="building-prop-note">Connections describe geometric or manually asserted relationships. They do not, by themselves, define solver restraints or load transfer.</div></section>`;
    const identitySection = `<section class="building-inspector-section" data-shared-property-section="identity"><div class="building-inspector-heading">Structural identity <span class="badge-neutral">${esc(element.type)}</span></div><div class="building-prop-note">Persistent element ID: ${esc(element.structuralElementId || element.id)}<br>Shared profile: ${esc(profileDefinition ? profileDefinition.id : 'Default')}<br>Design schedule: ${esc(linkedDefinition ? linkedDefinition.name : 'Unlinked')}<br>Registry: ${record ? 'Synchronized' : 'Pending'}<br>Instance name: ${esc(record && record.name ? record.name : element.name)}${element.type === 'column' ? `<br>Grid position: ${esc(instancePosition)}` : ''}</div><div class="building-inspector-heading">Geometry-derived measurements</div>${measurementHtml}</section>`;
    $('building-properties-body').innerHTML = common + geometrySection + materialsHtml + connectionsSection + identitySection + `
      <div class="building-inspector-actions"><button type="button" class="btn btn-primary" id="building-prop-save">Apply</button><button type="button" class="btn btn-danger-outline" id="building-prop-delete">Delete</button></div>
      <div class="building-prop-note">Measurements are geometry-derived. Global analysis and load transfer are not calculated by this connectivity registry. Editing physical geometry invalidates analytical results.</div>`;
    if (sharedPanel) sharedPanel.showSections($('building-properties-body'), '[data-shared-property-section]', activeInspectorSection);
    const profileControlEl = $('building-prop-profile');
    if (profileControlEl && !profileLocked) profileControlEl.addEventListener('change', (event) => {
      const typeDefinitionId = event.target.value;
      state.updateBuildingModel((model) => {
        const target = model.physicalElements.find((item) => item.id === element.id);
        if (target && App.StructuralTypes) App.StructuralTypes.applyToElement(target, target.type, typeDefinitionId, false);
      });
      App.Toast.show(`Updated ${element.name} to ${App.StructuralTypes.label(element.type, typeDefinitionId)}.`);
      render();
    });
    const addConnectionButton = $('building-add-connection');
    if (addConnectionButton) addConnectionButton.addEventListener('click', () => {
      const others = m.physicalElements.filter((item) => item.id !== element.id);
      if (!others.length) { App.Toast.show('Add another structural element before creating a connection.', { danger: true }); return; }
      openDialog(`Connect ${element.name}`,
        field('Connected element', 'targetId', others[0].id, 'select', others.map((item) => ({ value: item.id, label: `${item.name} · ${item.type}` }))) +
        field('Relationship', 'relationship', 'supports', 'select', [
          { value: 'supports', label: 'Supports' }, { value: 'supported-by', label: 'Supported by' },
          { value: 'continuous-with', label: 'Continuous with' }, { value: 'connected-to', label: 'Connected to' },
        ]) + '<div class="building-prop-note full">Manual relationships are preserved when automatic geometric connectivity is rebuilt. They do not, by themselves, define solver restraints or load transfer.</div>',
        (data) => {
          state.updateBuildingModel((model) => {
            model.manualConnections = Array.isArray(model.manualConnections) ? model.manualConnections : [];
            const key = [element.id, data.targetId].sort().join('|') + '|' + data.relationship;
            if (!model.manualConnections.some((c) => (c.key || [c.fromElementId, c.toElementId].sort().join('|') + '|' + c.type) === key)) {
              model.manualConnections.push({ id: `manual_${Date.now().toString(36)}`, key, fromElementId: element.id, toElementId: data.targetId, type: data.relationship, source: 'manual' });
            }
          });
        });
    });
    document.querySelectorAll('.building-connection-remove').forEach((button) => button.addEventListener('click', () => {
      const connectionId = button.dataset.connectionId;
      state.updateBuildingModel((model) => { model.manualConnections = (model.manualConnections || []).filter((c) => c.id !== connectionId); });
    }));
    $('building-prop-save').addEventListener('click', () => {
      const patch = { name: $('building-prop-name').value.trim() || element.name };
      const concreteMaterial = $('building-prop-material');
      const rebarMaterial = $('building-prop-rebar-material');
      if (concreteMaterial) patch.materialId = concreteMaterial.value;
      if (rebarMaterial) patch.reinforcementMaterialId = rebarMaterial.value;
      const profileParameterPatch = {};
      document.querySelectorAll('[data-profile-param]').forEach((input) => { profileParameterPatch[input.dataset.profileParam] = Number(input.value); });
      document.querySelectorAll('[data-profile-param-text]').forEach((input) => { profileParameterPatch[input.dataset.profileParamText] = String(input.value || '').trim(); });
      if (['column', 'wall', 'stair'].includes(element.type)) {
        const baseSelect = $(element.type === 'stair' ? 'building-prop-stair-base' : 'building-prop-base-storey');
        const topSelect = $(element.type === 'stair' ? 'building-prop-stair-top' : 'building-prop-top-storey');
        if (baseSelect && topSelect) {
          const baseIndex = m.storeys.findIndex((level) => level.id === baseSelect.value);
          const topIndex = m.storeys.findIndex((level) => level.id === topSelect.value);
          if (baseIndex < 0 || topIndex <= baseIndex) { App.Toast.show('Top level must be above the base level.', { danger: true }); return; }
          patch.baseStoreyId = baseSelect.value;
          patch.topStoreyId = topSelect.value;
        }
      }
      if (element.type === 'column') {
        // Column dimensions are edited through the shared profile's actual shape fields above.
      } else if (element.type === 'slab' || element.type === 'wall') patch.thickness = Number($('building-prop-thickness').value);
      else if (element.type === 'footing') {
        patch.widthX = Number($('building-prop-widthX').value);
        patch.widthY = Number($('building-prop-widthY').value);
        patch.thickness = Number($('building-prop-thickness').value);
      } else { patch.width = Number($('building-prop-width').value); patch.depth = Number($('building-prop-depth').value); }
      if ((patch.width != null && !(patch.width > 0)) || (patch.depth != null && !(patch.depth > 0)) || (patch.thickness != null && !(patch.thickness > 0)) || (patch.widthX != null && !(patch.widthX > 0)) || (patch.widthY != null && !(patch.widthY > 0)) || Object.values(profileParameterPatch).some((value) => typeof value === 'number' && (!Number.isFinite(value) || value <= 0))) {
        App.Toast.show('Section dimensions and profile parameters must be positive.', { danger: true }); return;
      }
      if (element.type === 'column' && element.profileType === 'custom' && profileParameterPatch.outlineVerticesText != null) {
        const parsed = App.StructuralTypes ? App.StructuralTypes.parseOutlineText(profileParameterPatch.outlineVerticesText) : [];
        const outline = parsed.map(([x, y]) => ({ x, y }));
        const validation = App.StructuralTypes ? App.StructuralTypes.validateOutline(parsed) : { valid: parsed.length >= 3 };
        if (!validation.valid) {
          App.Toast.show(`Custom column outline is invalid: ${validation.reason || 'Enter at least three non-collinear points.'}`, { danger: true }); return;
        }
      }
      const designDefinitionSelect = $('building-prop-design-definition');
      const currentLink = element.designLinks && element.designLinks[element.type] || null;
      const nextLink = designDefinitionSelect ? (designDefinitionSelect.value || null) : currentLink;
      const linkChanged = !!designDefinitionSelect && nextLink !== currentLink;
      if (linkChanged) {
        try { state.setBuildingElementDesignLink(element.type, element.id, nextLink); }
        catch (error) { App.Toast.show(error.message || 'Could not update the linked design schedule.', { danger: true }); return; }
        // A newly linked design definition owns section dimensions. Do not
        // write stale values from the pre-link form back over its geometry.
        if (nextLink) {
          delete patch.width; delete patch.depth; delete patch.thickness;
          delete patch.widthX; delete patch.widthY;
          Object.keys(profileParameterPatch).forEach((key) => delete profileParameterPatch[key]);
        }
      }
      state.updateBuildingModel((model) => {
        const target = model.physicalElements.find((e) => e.id === element.id);
        if (target) {
          Object.assign(target, patch);
          target.sectionParameters = Object.assign({}, target.sectionParameters || {}, profileParameterPatch);
          // Mirror visible dimensions only when the physical instance owns
          // its geometry (unlinked, or explicitly unlinked in this operation).
          // On a new/replacement link the schedule is authoritative and its
          // link mapper has already applied the correct profile geometry.
          if (!nextLink || !linkChanged) {
            if (target.type === 'beam') {
              if (target.profileType === 'rectangular') target.sectionParameters.width = Number(patch.width);
              else target.sectionParameters.flangeWidth = Number(patch.width);
              target.sectionParameters.depth = Number(patch.depth);
            } else if (target.type === 'slab' || target.type === 'wall') target.sectionParameters.thickness = Number(patch.thickness);
            else if (target.type === 'footing') {
              target.sectionParameters.widthX = Number(patch.widthX);
              target.sectionParameters.widthY = Number(patch.widthY);
              target.sectionParameters.thickness = Number(patch.thickness);
            }
          }
          if (App.StructuralTypes) App.StructuralTypes.applyToElement(target, target.type, target.typeDefinitionId, true);
        }
      }, { skipHistory: linkChanged });
      App.Toast.show(`${patch.name} updated`);
      render();
    });
    $('building-prop-delete').addEventListener('click', () => {
      if (global.confirm(`Delete ${element.name} from the physical model?`)) {
        state.deleteBuildingElement(element.id);
        App.Toast.show(`${element.name} deleted`);
      }
    });
  }

  function renderValidation() {
    const m = currentModel();
    const issues = Model.validate(m);
    const errors = issues.filter((i) => i.severity === 'error').length;
    const warnings = issues.filter((i) => i.severity === 'warning').length;
    const current = m.analytical.status === 'current' && m.analytical.sourceRevision === m.revision;
    $('building-analysis-state').textContent = current ? 'Current' : (m.analytical.status === 'stale' ? 'Out of date' : 'Not generated');
    $('building-analysis-state').className = current ? 'badge-ok' : 'badge-neutral';
    const modelStatus = $('building-model-status');
    if (modelStatus) { modelStatus.textContent = current ? 'Analytical model current' : (m.analytical.status === 'stale' ? 'Analytical model out of date' : 'Model not generated'); modelStatus.className = current ? 'badge-ok' : 'badge-neutral'; }
    $('building-validation-summary').innerHTML = issues.length
      ? issues.slice(0, 5).map((i) => `<div class="building-validation-item ${i.severity === 'error' ? 'error' : ''}">${esc(i.message)}</div>`).join('')
      : '<div class="building-validation-item success">No basic geometry issues found.</div>';
    if (errors) $('building-analysis-state').textContent += ` · ${errors} errors`;
    const countLabel = `${m.analytical.nodes.length} nodes · ${m.analytical.members.length} frame members · ${m.analytical.shells.length} shells · ${(m.analytical.foundations || []).length} foundations`;
    const countTarget = $('building-analytical-counts');
    if (countTarget) countTarget.textContent = countLabel;
    const footerCounts = $('building-footer-counts');
    if (footerCounts) footerCounts.textContent = countLabel;
    return { issues, errors, warnings };
  }

  function renderModelCheck() {
    const root = $('building-model-check-root');
    if (!root || !App.ModelAudit) return null;
    let report;
    try { report = App.ModelAudit.audit(state); }
    catch (error) {
      root.innerHTML = `<div class="building-model-check-empty error">${esc(error.message || 'Model check could not run.')}</div>`;
      return null;
    }
    const metric = (label, value, tone, detail) => `<article class="model-check-metric ${tone || ''}"><span>${esc(label)}</span><strong>${value}</strong><small>${esc(detail || '')}</small></article>`;
    const familyRows = Object.entries(report.families).map(([family, data]) => `<tr><th>${esc(family.toUpperCase())}</th><td>${data.total}</td><td>${data.linked}</td><td>${data.unlinked}</td><td>${data.resultCurrent}</td><td>${data.resultMissing}</td><td>${data.resultStale}</td></tr>`).join('');
    const visibleIssues = report.issues.slice(0, 80);
    const issueRows = visibleIssues.map((issue) => `<article class="model-check-issue ${esc(issue.severity)}"><div class="model-check-issue-status">${esc(issue.severity.toUpperCase())}</div><div class="model-check-issue-copy"><strong>${esc(issue.code.replace(/_/g, ' '))}</strong><p>${esc(issue.message)}</p><small>${esc(issue.family ? issue.family.toUpperCase() : 'PROJECT')} · ${esc(issue.elementId || 'Project-level issue')}</small></div>${issue.elementId ? `<button type="button" class="btn" data-model-check-select="${esc(issue.elementId)}">Locate</button>` : ''}</article>`).join('');
    const analytical = report.analytical;
    const slab = report.slabAnalysis || { total: 0, current: 0, missing: 0, stale: 0, unlinked: 0 };
    root.innerHTML = `<div class="model-check-overview">
      ${metric('PHYSICAL ELEMENTS', report.totalElements, '', 'One shared project model')}
      ${metric('ERRORS', report.counts.error, report.counts.error ? 'error' : 'ok', 'Invalid geometry or references')}
      ${metric('WARNINGS', report.counts.warning, report.counts.warning ? 'warning' : 'ok', 'Unlinked or out-of-date data')}
      ${metric('INFORMATION', report.counts.info, '', 'Readiness and scope notes')}
    </div>
    <section class="model-check-card"><div class="model-check-card-heading"><div><h3>Structural family status</h3><p>Physical objects, linked definitions and stored instance results.</p></div><span class="badge-neutral">${Object.keys(report.families).length} families</span></div>
      <div class="model-check-table-wrap"><table class="model-check-table"><thead><tr><th>Family</th><th>Physical</th><th>Linked</th><th>Unlinked</th><th>Results current</th><th>Missing</th><th>Stale</th></tr></thead><tbody>${familyRows}</tbody></table></div></section>
    <section class="model-check-readiness"><article><span>ANALYTICAL GEOMETRY</span><strong>${esc(analytical.status.toUpperCase())}</strong><small>${analytical.nodes} nodes · ${analytical.members} frame members · ${analytical.shells} shells</small></article><article><span>CONNECTIVITY GRAPH</span><strong>${esc(report.connectivity.status.toUpperCase())}</strong><small>${report.connectivity.connections} candidate/manual connections</small></article><article><span>PHYSICAL SLAB ANALYSIS</span><strong>${slab.current}/${slab.total} CURRENT</strong><small>${slab.missing} missing · ${slab.stale} stale · ${slab.unlinked} unlinked</small></article></section>
    <section class="model-check-card"><div class="model-check-card-heading"><div><h3>Review items</h3><p>Select Locate to open the corresponding physical member in the 3D model.</p></div><span class="badge-neutral">${report.issues.length} items</span></div>
      ${issueRows || '<div class="building-validation-item success">No model-integrity issues were reported.</div>'}
      ${report.issues.length > visibleIssues.length ? `<p class="model-check-overflow">Showing the first ${visibleIssues.length} of ${report.issues.length} issues. Resolve higher-severity issues first.</p>` : ''}
    </section>
    <div class="model-check-scope"><strong>Scope limitation</strong><span>${esc(report.scope)}</span></div>`;
    return report;
  }

  function projectBuilder(width, height) {
    const m = currentModel();
    const xs = m.grids.x.map((g) => Number(g.position));
    const ys = m.grids.y.map((g) => Number(g.position));
    const zs = m.storeys.map((s) => Number(s.elevation));
    (m.physicalElements || []).forEach((el) => {
      if (el.type === 'column') { xs.push(el.x); ys.push(el.y); }
      if (el.type === 'beam') { xs.push(el.start.x, el.end.x); ys.push(el.start.y, el.end.y); }
      if (el.type === 'slab') el.corners.forEach((p) => { xs.push(p.x); ys.push(p.y); });
    });
    const minX = Math.min(0, ...xs), maxX = Math.max(4000, ...xs);
    const minY = Math.min(0, ...ys), maxY = Math.max(4000, ...ys);
    const maxZ = Math.max(3000, ...zs, ...m.physicalElements.filter((e) => e.type === 'column').map((e) => (storeyById(e.topStoreyId) || {}).elevation || 0));
    const planSpan = (maxX - minX) + (maxY - minY);
    const verticalSpan = maxZ * 0.9 + planSpan * 0.36;
    const k = Math.max(0.012, Math.min(0.064, (width - 170) / Math.max(planSpan * 0.72, 1), (height - 120) / Math.max(verticalSpan, 1)));
    const cx = width / 2 + (minX + maxX - minY - maxY) * k * 0.36;
    const baseY = height - 48 + (minX + minY) * k * 0.36;
    const point = (p) => ({ x: cx + (Number(p.x) - Number(p.y)) * k * 0.72, y: baseY - (Number(p.x) + Number(p.y)) * k * 0.36 - Number(p.z) * k * 0.9 });
    return { point, k, minX, maxX, minY, maxY, baseY, cx };
  }

  function polygon(points) { return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '); }

  function renderGrid(m, project) {
    const z = Math.min(...m.storeys.map((s) => s.elevation), 0);
    const p = project.point;
    const parts = [];
    m.grids.y.forEach((gy) => {
      const a = p({ x: project.minX, y: gy.position, z });
      const b = p({ x: project.maxX, y: gy.position, z });
      parts.push(`<line class="building-grid-line" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`);
      const label = p({ x: project.minX, y: gy.position, z });
      parts.push(`<text class="building-grid-label" x="${label.x - 16}" y="${label.y + 4}">${esc(gy.label)}</text>`);
    });
    m.grids.x.forEach((gx) => {
      const a = p({ x: gx.position, y: project.minY, z });
      const b = p({ x: gx.position, y: project.maxY, z });
      parts.push(`<line class="building-grid-line" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`);
      const label = p({ x: gx.position, y: project.minY, z });
      parts.push(`<text class="building-grid-label" x="${label.x + 5}" y="${label.y + 15}">${esc(gx.label)}</text>`);
    });
    return parts.join('');
  }

  function renderPhysicalElement(element, project, selected) {
    const p = project.point, k = project.k;
    const active = selected === element.id ? ' selected' : '';
    if (element.type === 'column') {
      const bottom = storeyById(element.baseStoreyId), top = storeyById(element.topStoreyId);
      if (!bottom || !top) return '';
      const angle = (Number(element.rotation) || 0) * Math.PI / 180;
      const hw = Number(element.width) / 2, hd = Number(element.depth) / 2;
      const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({
        x: element.x + x * Math.cos(angle) - y * Math.sin(angle),
        y: element.y + x * Math.sin(angle) + y * Math.cos(angle),
      }));
      const b = corners.map((c) => p({ x: c.x, y: c.y, z: bottom.elevation }));
      const t = corners.map((c) => p({ x: c.x, y: c.y, z: top.elevation }));
      const mid = p({ x: element.x, y: element.y, z: top.elevation });
      return `<g class="building-physical column${active}" data-element-id="${esc(element.id)}">
        <polygon class="face-main" points="${polygon([b[0], b[1], t[1], t[0]])}"/>
        <polygon class="face-side" points="${polygon([b[1], b[2], t[2], t[1]])}"/>
        <polygon class="face-top" points="${polygon(t)}"/>
        <text class="building-element-label" x="${mid.x + 6}" y="${mid.y - 5}">${esc(element.name)}</text>
      </g>`;
    }
    if (element.type === 'beam') {
      const a = p(element.start), b = p(element.end);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len * Math.max(2.5, Number(element.width) * k * 0.22);
      const ny = dx / len * Math.max(2.5, Number(element.width) * k * 0.22);
      const drop = Math.max(3, Number(element.depth) * k * 0.45);
      const a1 = { x: a.x + nx, y: a.y + ny }, b1 = { x: b.x + nx, y: b.y + ny };
      const a2 = { x: a.x - nx, y: a.y - ny }, b2 = { x: b.x - nx, y: b.y - ny };
      const a3 = { x: a1.x, y: a1.y + drop }, b3 = { x: b1.x, y: b1.y + drop };
      const label = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 7 };
      return `<g class="building-physical beam${active}" data-element-id="${esc(element.id)}">
        <polygon class="face-side" points="${polygon([a1, b1, b3, a3])}"/><polygon class="face-top" points="${polygon([a1, b1, b2, a2])}"/>
        <polygon class="face-main" points="${polygon([a1, b1, b3, a3])}"/><text class="building-element-label" x="${label.x}" y="${label.y}">${esc(element.name)}</text>
      </g>`;
    }
    if (element.type === 'slab') {
      const top = element.corners.map(p);
      const bottom = element.corners.map((corner) => p({ x: corner.x, y: corner.y, z: corner.z - element.thickness }));
      const label = p(element.corners[0]);
      return `<g class="building-physical slab${active}" data-element-id="${esc(element.id)}">
        <polygon class="face-side" points="${polygon([top[0], top[1], bottom[1], bottom[0]])}"/>
        <polygon class="face-main" points="${polygon(top)}"/><text class="building-element-label" x="${label.x + 8}" y="${label.y - 8}">${esc(element.name)}</text>
      </g>`;
    }
    return '';
  }

  function renderAnalytical(m, project, selected) {
    const nodes = new Map(m.analytical.nodes.map((node) => [node.id, node]));
    const parts = [];
    m.analytical.shells.forEach((shell) => {
      const points = shell.nodeIds.map((id) => nodes.get(id)).filter(Boolean).map(project.point);
      if (points.length < 3) return;
      const active = selected === shell.physicalElementId ? ' selected' : '';
      parts.push(`<polygon class="building-analytical slab${active}" data-element-id="${esc(shell.physicalElementId)}" points="${polygon(points)}"/>`);
    });
    m.analytical.members.forEach((member) => {
      const a = nodes.get(member.nodeIds[0]), b = nodes.get(member.nodeIds[1]);
      if (!a || !b) return;
      const pa = project.point(a), pb = project.point(b);
      const active = selected === member.physicalElementId ? ' selected' : '';
      parts.push(`<g class="building-analytical ${member.type}${active}" data-element-id="${esc(member.physicalElementId)}"><line x1="${pa.x}" y1="${pa.y}" x2="${pb.x}" y2="${pb.y}"/><text class="building-element-label" x="${(pa.x + pb.x) / 2 + 5}" y="${(pa.y + pb.y) / 2 - 5}">${esc(member.name)}</text></g>`);
    });
    m.analytical.nodes.forEach((node) => {
      const pt = project.point(node);
      const linkedSelected = selected && node.physicalElementIds.includes(selected);
      parts.push(`<circle class="building-node ${linkedSelected ? 'selected' : ''}" cx="${pt.x}" cy="${pt.y}" r="${linkedSelected ? 5 : 3}"/>`);
    });
    return parts.join('');
  }

  function renderCanvas() {
    const m = currentModel();
    const level = storeyById(activeWorkplaneId) || m.storeys[0] || { elevation: 0 };
    const previewDefinition = App.StructuralTypes && ['column', 'beam', 'slab', 'wall', 'footing'].includes(activeTool)
      ? profileDefinition(activeTool, selectedProfileTypes[activeTool]) : null;
    const previewProfileOptions = previewDefinition ? {
      previewProfileType: previewDefinition.key,
      previewProfileParameters: App.StructuralTypes.defaults(previewDefinition),
    } : { previewProfileType: null, previewProfileParameters: null };
    if (App.BuildingViewport) {
      App.BuildingViewport.configure(Object.assign({
        tool: activeTool,
        workplaneStoreyId: level.id || null,
        workplaneElevation: Number(level.elevation) || 0,
        levelDisplayMode,
        snapGrid,
        snapNodes,
        inferenceGuides,
        snapModes,
        snapTolerancePx,
        guideReference,
        selectedGuideId,
        showConstructionGrid,
        moveElementIds: activeTool === 'move' ? moveElementIds : [],
        mode: m.viewMode,
      }, previewProfileOptions));
      App.BuildingViewport.render(m, Object.assign({
        mode: m.viewMode,
        selectedElementId: m.selectedElementId,
        tool: activeTool,
        workplaneStoreyId: level.id || null,
        workplaneElevation: Number(level.elevation) || 0,
        levelDisplayMode,
        snapGrid,
        snapNodes,
        inferenceGuides,
        snapModes,
        snapTolerancePx,
        guideReference,
        selectedGuideId,
        showConstructionGrid,
        moveElementIds: activeTool === 'move' ? moveElementIds : [],
      }, previewProfileOptions));
    }
    if (m.physicalElements.length > 0) welcomeDismissed = true;
    $('building-empty-state').hidden = m.physicalElements.length > 0 || welcomeDismissed;
    $('building-empty-stats').innerHTML = `<span>${m.grids.x.length} X grids</span><span>${m.grids.y.length} Y grids</span><span>${m.storeys.length} storeys</span>`;
    $('building-canvas-hint').textContent = activeTool === 'select'
      ? 'Left click: select · Middle drag: orbit · Right drag: pan · Wheel: zoom to cursor · Double-click: focus'
      : placementHint();
    renderCommandPrompt();
  }

  function placementHint() {
    if (activeTool === 'move') {
      return placementPoints.length
        ? `MOVE: set destination point · ${moveElementIds.length} element(s) · ${moveConnectedGroup ? 'connected structure' : 'selected element only'} · M: restart · Esc: cancel`
        : `MOVE: specify a base point, then a destination. ${moveConnectedGroup ? `${moveElementIds.length} connected element(s)` : 'Only the selected element'} will move. M: cancel · Esc: cancel`;
    }
    if (activeTool === 'guide') {
      return guideReference
        ? `PLACE GUIDE: ${guideReference.elementName} edge selected · move perpendicular to define offset · click to place · T: place another guide · Esc: finish`
        : 'PLACE GUIDE: click an edge or face on a physical element · move away to set parallel offset · click to place · Esc: cancel';
    }
    const command = Placement && Placement.getCommand(activeTool);
    if (!command) return 'Select a tool to begin placing structural elements.';
    const prompt = Placement.getPrompt(activeTool, placementPoints.length);
    return `${command.label}: ${prompt} · ${placementPoints.length}/${command.requiredPoints} points · G: inference guides · Middle: orbit · Right: pan · Wheel: zoom to cursor · Backspace: undo · Esc: cancel`;
  }

  function renderCommandPrompt() {
    const bar = $('building-command-bar');
    if (!bar) return;
    if (activeTool === 'move') {
      bar.hidden = false;
      $('building-command-name').textContent = 'MOVE ELEMENT';
      $('building-command-prompt').textContent = placementPoints.length ? (moveConnectedGroup ? 'Specify destination point. The connected structure is previewed together.' : 'Specify destination point. Only the selected element is previewed.') : `Specify base point for ${moveElementIds.length} element(s).`;
      $('building-command-progress').textContent = `${placementPoints.length} / 2 points`;
      const undo = bar.querySelector('[data-building-command="undo"]');
      if (undo) undo.disabled = placementPoints.length === 0;
      const toolboxUndo = document.querySelector('[data-toolbox-action="undo-point"]');
      const toolboxCancel = document.querySelector('[data-toolbox-action="cancel"]');
      if (toolboxUndo) toolboxUndo.disabled = placementPoints.length === 0;
      if (toolboxCancel) toolboxCancel.disabled = false;
      return;
    }
    if (activeTool === 'guide') {
      bar.hidden = false;
      $('building-command-name').textContent = 'PLACE GUIDE';
      $('building-command-prompt').textContent = guideReference
        ? `Click to place a parallel guide from ${guideReference.elementName}. Move to set offset.`
        : 'Pick an edge or face on a physical element.';
      $('building-command-progress').textContent = guideReference ? '2 / 2 picks' : '1 / 2 picks';
      const undo = bar.querySelector('[data-building-command="undo"]');
      if (undo) undo.disabled = !guideReference;
      const toolboxUndo = document.querySelector('[data-toolbox-action="undo-point"]');
      const toolboxCancel = document.querySelector('[data-toolbox-action="cancel"]');
      if (toolboxUndo) toolboxUndo.disabled = !guideReference;
      if (toolboxCancel) toolboxCancel.disabled = false;
      return;
    }
    const command = Placement && Placement.getCommand(activeTool);
    bar.hidden = !command;
    if (!command) return;
    $('building-command-name').textContent = command.label.toUpperCase();
    $('building-command-prompt').textContent = Placement.getPrompt(activeTool, placementPoints.length);
    $('building-command-progress').textContent = `${placementPoints.length} / ${command.requiredPoints} points`;
    const undo = bar.querySelector('[data-building-command="undo"]');
    if (undo) undo.disabled = placementPoints.length === 0;
    const toolboxUndo = document.querySelector('[data-toolbox-action="undo-point"]');
    const toolboxCancel = document.querySelector('[data-toolbox-action="cancel"]');
    if (toolboxUndo) toolboxUndo.disabled = placementPoints.length === 0;
    if (toolboxCancel) toolboxCancel.disabled = activeTool === 'select' && placementPoints.length === 0;
  }

  function renderActiveLevelSelects() {
    const model = currentModel();
    const levels = (model.storeys || []).slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    if (!levels.some((level) => level.id === activeWorkplaneId)) activeWorkplaneId = (levels[0] || {}).id || null;
    const markup = levels.map((level) =>
      `<option value="${esc(level.id)}">${esc(level.shortName)} · ${fmt(level.elevation)} mm</option>`
    ).join('');
    ['building-workplane', 'building-plan-workplane'].forEach((id) => {
      const select = $(id);
      if (!select) return;
      if (select.innerHTML !== markup) select.innerHTML = markup;
      select.value = activeWorkplaneId || '';
      select.title = 'Shared active storey level used by the physical model';
    });
  }

  function renderWorkplaneControl() {
    renderActiveLevelSelects();
  }

  function profileDefinition(family, key) {
    return App.StructuralTypes ? App.StructuralTypes.getFor(family, key) : null;
  }

  function renderProfileSelector() {
    const select = $('building-element-profile');
    if (!select || !App.StructuralTypes || !['column', 'beam', 'slab', 'wall', 'footing'].includes(activeTool)) {
      if (select) select.disabled = true;
      return;
    }
    const definitions = App.StructuralTypes.list(activeTool);
    if (!definitions.length) { select.innerHTML = ''; select.disabled = true; return; }
    if (!definitions.some((definition) => definition.key === selectedProfileTypes[activeTool])) {
      selectedProfileTypes[activeTool] = (App.StructuralTypes.defaultKeys || {})[activeTool] || definitions[0].key;
    }
    select.innerHTML = definitions.map((definition) => `<option value="${esc(definition.key)}">${esc(definition.label)}</option>`).join('');
    select.value = selectedProfileTypes[activeTool];
    select.disabled = false;
    const definition = profileDefinition(activeTool, selectedProfileTypes[activeTool]);
    select.title = definition ? `${definition.label}${definition.source === 'column-design' ? ' · Shared with Column Design' : ' · Shared structural type'}` : '';
    const planSelect = $('building-plan-profile');
    if (planSelect && App.StructuralTypes) {
      const planFamily = ['column','beam','slab','wall','footing'].includes(activeTool) ? activeTool : 'column';
      const planDefinitions = App.StructuralTypes.list(planFamily);
      planSelect.innerHTML = planDefinitions.map((item) => `<option value="${esc(item.key)}">${esc(item.label)}</option>`).join('');
      planSelect.value = selectedProfileTypes[planFamily] || (App.StructuralTypes.defaultKeys || {})[planFamily] || '';
      planSelect.disabled = activeTool === 'select' || activeTool === 'move';
    }
    renderToolbox();
  }

  function syncToolButtons() {
    document.querySelectorAll('[data-building-tool], [data-toolbox-tool]').forEach((button) => {
      const tool = button.dataset.buildingTool || button.dataset.toolboxTool;
      const active = tool === activeTool;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-building-snap-toggle]').forEach((button) => {
      const active = button.dataset.buildingSnapToggle === 'grid' ? snapGrid : snapNodes;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.querySelectorAll('[data-building-snap-mode]').forEach((input) => {
      const key = input.dataset.buildingSnapMode;
      input.checked = snapModes[key] !== false;
    });
    const toleranceInput = $('building-snap-tolerance');
    const toleranceOutput = $('building-snap-tolerance-value');
    if (toleranceInput) toleranceInput.value = String(snapTolerancePx);
    if (toleranceOutput) toleranceOutput.textContent = `${snapTolerancePx} px`;
    const inferenceButton = document.querySelector('[data-building-inference-toggle]');
    if (inferenceButton) {
      inferenceButton.classList.toggle('active', inferenceGuides);
      inferenceButton.setAttribute('aria-pressed', inferenceGuides ? 'true' : 'false');
      const stateLabel = inferenceButton.querySelector('small');
      if (stateLabel) stateLabel.textContent = inferenceGuides ? 'ON' : 'OFF';
    }
    const moveConnectedInput = $('building-move-connected');
    if (moveConnectedInput) moveConnectedInput.checked = moveConnectedGroup;
    const moveButton = document.querySelector('[data-building-tool="move"], [data-toolbox-tool="move"]');
    if (moveButton) moveButton.title = moveSourceId ? (moveConnectedGroup ? `Move ${moveElementIds.length} connected element(s) · M` : 'Move selected element only · M') : 'Select an element before moving · M';
    const guideButton = document.querySelector('[data-building-guide-command="place"]');
    if (guideButton) {
      guideButton.classList.toggle('active', activeTool === 'guide');
      guideButton.setAttribute('aria-pressed', activeTool === 'guide' ? 'true' : 'false');
    }
    const clearGuidesButton = document.querySelector('[data-building-guide-command="clear"]');
    if (clearGuidesButton) clearGuidesButton.disabled = !(currentModel().constructionGuides || []).length;
    const guideCount = $('building-guide-count');
    const placedGuideCount = String((currentModel().constructionGuides || []).length);
    if (guideCount) guideCount.textContent = placedGuideCount;
    const guideToolCount = $('building-guide-tool-count');
    if (guideToolCount) guideToolCount.textContent = placedGuideCount;
    const guideInstructions = $('building-guide-instructions');
    if (guideInstructions) {
      guideInstructions.textContent = activeTool === 'guide'
        ? (guideReference ? `Reference picked: ${guideReference.elementName}. Move perpendicular to the picked edge, then click to place the guide. Esc cancels.` : 'Place Guide active: click an edge or face on a physical element. Then move away and click to set the guide offset.')
        : 'Pick an edge on a physical element, move away to set the offset, then click to place a persistent parallel guide.';
    }
    const selectedGuide = (currentModel().constructionGuides || []).find((guide) => guide.id === selectedGuideId) || null;
    const selectedGuideLabel = $('building-guide-selected-label');
    if (selectedGuideLabel) selectedGuideLabel.textContent = selectedGuide ? `${selectedGuide.name || 'GUIDE'} · ${Math.round(Number(selectedGuide.offsetMm) || 0).toLocaleString('en-IN')} mm${selectedGuide.locked ? ' · LOCKED' : ''}` : 'NO GUIDE SELECTED';
    const guideOffsetInput = $('building-guide-offset');
    if (guideOffsetInput) { if (selectedGuide && document.activeElement !== guideOffsetInput) guideOffsetInput.value = String(Number(selectedGuide.offsetMm) || 0); guideOffsetInput.disabled = !selectedGuide || !!selectedGuide.locked; }
    const guideAnchorMode = $('building-guide-anchor-mode');
    if (guideAnchorMode) { guideAnchorMode.disabled = !selectedGuide || !!selectedGuide.locked; guideAnchorMode.value = selectedGuide ? (selectedGuide.anchorMode || 'free') : 'free'; }
    document.querySelectorAll('[data-building-guide-edit]').forEach((button) => {
      const action = button.dataset.buildingGuideEdit;
      button.disabled = !selectedGuide || (selectedGuide.locked && ['offset'].includes(action));
      if (action === 'lock') button.textContent = selectedGuide && selectedGuide.locked ? 'Unlock' : 'Lock';
    });
    const commandLabel = $('building-active-command-label');
    if (commandLabel) commandLabel.textContent = activeTool === 'select' ? 'SELECT' : `${activeTool.toUpperCase()} COMMAND`;
    renderProfileSelector();
  }

  function activateGuideCommand() {
    if (activeTool === 'guide') { cancelPlacementCommand(); return; }
    activeTool = 'guide';
    guideReference = null;
    placementPoints = [];
    renderInspector();
    if (App.BuildingViewport) {
      App.BuildingViewport.clearPending();
      App.BuildingViewport.configure({ tool: 'guide', guideReference: null });
    }
    syncToolButtons();
    renderCanvas();
    $('building-canvas-hint').textContent = placementHint();
    renderCommandPrompt();
    App.Toast.show('Place Guide: pick an edge on a physical element, then click an offset location.');
  }

  function handleGuidePick(reference) {
    if (!reference) return;
    guideReference = reference;
    if (reference.elementId) state.selectBuildingElement(reference.elementId);
    if (App.BuildingViewport) App.BuildingViewport.configure({ tool: 'guide', guideReference });
    syncToolButtons();
    renderCanvas();
    $('building-canvas-hint').textContent = placementHint();
    renderCommandPrompt();
    App.Toast.show(`Picked ${reference.elementName || 'element'} edge. Move away and click to place a parallel guide.`);
  }

  function handleGuidePlace(placement) {
    if (!guideReference || !placement) return;
    if (Math.abs(Number(placement.offsetMm) || 0) < 1) {
      App.Toast.show('Move away from the picked edge to define a guide offset.', { danger: true });
      return;
    }
    const existing = currentModel().constructionGuides || [];
    const index = existing.length + 1;
    const guide = {
      id: `guide_${Date.now().toString(36)}_${index.toString(36)}`,
      name: `Guide ${index}`,
      type: 'parallel-edge',
      locked: false,
      anchorMode: 'free',
      ...placement,
      createdAt: new Date().toISOString(),
    };
    state.updateBuildingModel((model) => {
      model.constructionGuides = Array.isArray(model.constructionGuides) ? model.constructionGuides : [];
      model.constructionGuides.push(guide);
    }, { metadataOnly: true });
    guideReference = null;
    selectedGuideId = guide.id;
    if (App.BuildingViewport) App.BuildingViewport.configure({ tool: 'guide', guideReference: null });
    syncToolButtons();
    $('building-canvas-hint').textContent = placementHint();
    renderCommandPrompt();
    App.Toast.show(`${guide.name} placed ${Math.round(guide.offsetMm).toLocaleString('en-IN')} mm from ${guide.sourceElementName}. Pick another edge or press Esc to finish.`);
  }

  function selectConstructionGuide(id) {
    selectedGuideId = (currentModel().constructionGuides || []).some((guide) => guide.id === id) ? id : null;
    renderInspector();
    syncToolButtons();
    renderCanvas();
    const guide = (currentModel().constructionGuides || []).find((item) => item.id === selectedGuideId);
    if (guide) App.Toast.show(`${guide.name || 'Guide'} selected. Set its exact offset, follow mode, lock state or parallel copies in the Guide editor.`);
  }

  function updateSelectedConstructionGuide(mutator, successMessage) {
    const id = selectedGuideId;
    if (!id) { App.Toast.show('Select a construction guide in the 3D model first.', { danger: true }); return false; }
    let changed = false;
    try {
      state.updateBuildingModel((model) => {
        const guide = (model.constructionGuides || []).find((item) => item.id === id);
        if (!guide) return;
        mutator(guide, model);
        changed = true;
      }, { metadataOnly: true });
    } catch (error) {
      App.Toast.show(error.message || 'Could not update construction guide.', { danger: true });
      syncToolButtons();
      return false;
    }
    if (!changed) { selectedGuideId = null; syncToolButtons(); return false; }
    syncToolButtons();
    renderCanvas();
    if (successMessage) App.Toast.show(successMessage);
    return true;
  }

  function applySelectedGuideOffset() {
    const input = $('building-guide-offset');
    const value = input ? Number(input.value) : NaN;
    if (!Number.isFinite(value)) { App.Toast.show('Enter a valid offset in millimetres.', { danger: true }); return; }
    updateSelectedConstructionGuide((guide) => {
      const next = Placement.setConstructionGuideOffset(guide, value);
      Object.assign(guide, next);
    }, `Guide offset set to ${value.toLocaleString('en-IN')} mm.`);
  }

  function setSelectedGuideAnchorMode() {
    const select = $('building-guide-anchor-mode');
    const mode = select && select.value === 'element' ? 'element' : 'free';
    updateSelectedConstructionGuide((guide, model) => {
      if (guide.locked) throw new Error('Unlock this guide before changing its reference mode.');
      if (mode === 'element') {
        const element = (model.physicalElements || []).find((item) => item.id === guide.sourceElementId);
        if (!element) throw new Error('The guide source element is no longer in this model.');
        guide.anchorMode = 'element';
        Object.assign(guide, Placement.reanchorConstructionGuide(guide, element));
      } else guide.anchorMode = 'free';
    }, `Guide reference mode set to ${mode === 'element' ? 'Follow source element' : 'Free / fixed'}.`);
  }

  function duplicateSelectedGuide() {
    const spacing = Number(($('building-guide-copy-spacing') || {}).value);
    const count = Number(($('building-guide-copy-count') || {}).value);
    const guide = (currentModel().constructionGuides || []).find((item) => item.id === selectedGuideId);
    if (!guide) { App.Toast.show('Select a construction guide first.', { danger: true }); return; }
    try {
      const copies = Placement.duplicateConstructionGuides(guide, spacing, count, { idPrefix: 'guide' });
      state.updateBuildingModel((model) => { model.constructionGuides = (model.constructionGuides || []).concat(copies); }, { metadataOnly: true });
      selectedGuideId = copies[0].id;
      syncToolButtons(); renderCanvas();
      App.Toast.show(`${copies.length} parallel guide${copies.length === 1 ? '' : 's'} created at ${spacing.toLocaleString('en-IN')} mm spacing.`);
    } catch (error) { App.Toast.show(error.message || 'Could not duplicate guide.', { danger: true }); }
  }

  function toggleSelectedGuideLock() {
    updateSelectedConstructionGuide((guide) => { guide.locked = !guide.locked; }, 'Guide lock state updated.');
  }

  function deleteSelectedGuide() {
    if (!selectedGuideId) return;
    const id = selectedGuideId;
    let removed = false;
    state.updateBuildingModel((model) => {
      const guides = model.constructionGuides || [];
      const next = guides.filter((guide) => guide.id !== id);
      removed = next.length !== guides.length;
      model.constructionGuides = next;
    }, { metadataOnly: true });
    selectedGuideId = null;
    syncToolButtons(); renderCanvas();
    if (removed) App.Toast.show('Construction guide deleted.');
  }

  function handleGuideEditAction(action) {
    if (action === 'offset') applySelectedGuideOffset();
    else if (action === 'duplicate') duplicateSelectedGuide();
    else if (action === 'lock') toggleSelectedGuideLock();
    else if (action === 'delete') deleteSelectedGuide();
  }

  function clearConstructionGuides() {
    const count = (currentModel().constructionGuides || []).length;
    if (!count) { App.Toast.show('There are no construction guides to clear.'); return; }
    state.updateBuildingModel((model) => { model.constructionGuides = []; }, { metadataOnly: true });
    selectedGuideId = null;
    syncToolButtons();
    App.Toast.show(`${count} construction guide${count === 1 ? '' : 's'} cleared.`);
  }

  function setTool(tool) {
    if (!['select', 'move', 'column', 'beam', 'slab', 'wall', 'footing'].includes(tool)) return;
    if (tool === 'move') {
      if (activeBuildingTab !== 'model') { App.Toast.show('Move is available in the 3D Model workstation.', { danger: true }); return; }
      const selected = currentModel().physicalElements.find((element) => element.id === currentModel().selectedElementId);
      if (!selected) { App.Toast.show('Select a physical element first, then activate Move.', { danger: true }); return; }
      moveSourceId = selected.id;
      moveElementIds = Model.getMoveElementIds ? Model.getMoveElementIds(currentModel(), selected.id, { includeConnected: moveConnectedGroup }) : [selected.id];
    } else { moveSourceId = null; moveElementIds = []; }
    activeTool = tool;
    guideReference = null;
    placementPoints = [];
    if (App.BuildingViewport) {
      App.BuildingViewport.clearPending();
      App.BuildingViewport.configure({ tool: activeTool, guideReference: null });
    }
    syncToolButtons();
    if (App.BuildingPlan2D) { App.BuildingPlan2D.setTool(activeTool); App.BuildingPlan2D.setPending([]); }
    renderInspector();
    renderCanvas();
    if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    $('building-canvas-hint').textContent = activeTool === 'select'
      ? 'Left click: select · Middle drag: orbit · Right drag: pan · Wheel: zoom to cursor · Double-click: focus'
      : placementHint();
    renderCommandPrompt();
  }

  function nextStorey(levelId) {
    const level = storeyById(levelId);
    if (!level) return null;
    return currentModel().storeys.filter((s) => Number(s.elevation) > Number(level.elevation)).sort((a, b) => Number(a.elevation) - Number(b.elevation))[0] || null;
  }

  function gridAt(axis, position) {
    return currentModel().grids[axis].find((grid) => Math.abs(Number(grid.position) - Number(position)) < 1);
  }

  function gridReference(point) {
    const gx = gridAt('x', point.x), gy = gridAt('y', point.y);
    return { gx, gy };
  }

  function undoPlacementPoint() {
    if (activeTool === 'guide' && guideReference) {
      guideReference = null;
      if (App.BuildingViewport) App.BuildingViewport.configure({ tool: 'guide', guideReference: null });
      syncToolButtons(); renderCanvas(); renderCommandPrompt();
      App.Toast.show('Guide edge selection cleared. Pick another element edge.');
      return;
    }
    if (!placementPoints.length) return;
    placementPoints.pop();
    if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints);
    if (App.BuildingPlan2D) { App.BuildingPlan2D.setPending(placementPoints); if (activeBuildingTab === 'plan') renderPlanWorkspace(false); }
    $('building-canvas-hint').textContent = placementHint();
    renderCommandPrompt();
    renderToolbox();
  }

  function cancelPlacementCommand() {
    placementPoints = [];
    if (App.BuildingViewport) App.BuildingViewport.clearPending();
    if (App.BuildingPlan2D) App.BuildingPlan2D.setPending([]);
    setTool('select');
    renderToolbox();
  }

  function placeFromViewport(point) {
    const m = currentModel();
    if (activeTool === 'move') {
      const source = m.physicalElements.find((element) => element.id === moveSourceId);
      if (!source) { App.Toast.show('The selected element is no longer available. Select it again.', { danger: true }); cancelPlacementCommand(); return; }
      placementPoints.push({ x: Number(point.x), y: Number(point.y), z: Number(point.z) || 0 });
      if (placementPoints.length < 2) {
        if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints);
        $('building-canvas-hint').textContent = placementHint();
        renderCommandPrompt();
        return;
      }
      const [basePoint, targetPoint] = placementPoints;
      const delta = { x: targetPoint.x - basePoint.x, y: targetPoint.y - basePoint.y };
      if (Math.hypot(delta.x, delta.y) < 1) { App.Toast.show('Move distance must be at least 1 mm. Pick a different destination.', { danger: true }); placementPoints = placementPoints.slice(0, 1); if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints); renderCommandPrompt(); return; }
      const ids = new Set(moveElementIds.length ? moveElementIds : [moveSourceId]);
      try {
        state.updateBuildingModel((model) => {
          model.physicalElements.forEach((element, index) => {
            if (!ids.has(element.id)) return;
            const moved = Model.translateElementGeometry(element, delta);
            Object.keys(element).forEach((key) => { if (!Object.prototype.hasOwnProperty.call(moved, key)) delete element[key]; });
            Object.assign(element, moved);
          });
          model.selectedElementId = moveSourceId;
        });
        const movedCount = ids.size;
        const moveSummary = movedCount > 1 ? `Moved ${source.name} and ${movedCount - 1} connected element(s)` : `Moved ${source.name}`;
        App.Toast.show(`${moveSummary} by X ${Math.round(delta.x).toLocaleString('en-IN')} mm, Y ${Math.round(delta.y).toLocaleString('en-IN')} mm.`);
        placementPoints = [];
        if (App.BuildingViewport) App.BuildingViewport.clearPending();
        setTool('select');
        render();
      } catch (error) {
        App.Toast.show(error.message || 'The element move could not be applied.', { danger: true });
        placementPoints = placementPoints.slice(0, 1);
        if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints);
        renderCommandPrompt();
      }
      return;
    }
    const level = storeyById(activeWorkplaneId) || m.storeys[0];
    if (!level) { App.Toast.show('Create a storey before placing structural elements.', { danger: true }); return; }
    const upper = nextStorey(level.id);
    const command = Placement.getCommand(activeTool);
    if (!command) return;
    if ((activeTool === 'column' || activeTool === 'wall') && !upper) {
      App.Toast.show(`Add a storey above ${level.shortName} before placing ${activeTool === 'column' ? 'columns' : 'shear walls'}.`, { danger: true });
      return;
    }

    const picked = { x: Number(point.x), y: Number(point.y), z: Number(level.elevation) };
    if (![picked.x, picked.y, picked.z].every(Number.isFinite)) return;
    const candidatePoints = placementPoints.concat(picked);

    if (!Placement.isComplete(activeTool, candidatePoints)) {
      placementPoints = candidatePoints;
      if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints);
      if (App.BuildingPlan2D) { App.BuildingPlan2D.setPending(placementPoints); if (activeBuildingTab === 'plan') renderPlanWorkspace(false); }
      $('building-canvas-hint').textContent = placementHint();
      renderCommandPrompt();
      renderToolbox();
      return;
    }

    const points = candidatePoints.slice(0, command.requiredPoints);
    const index = (type) => m.physicalElements.filter((element) => element.type === type).length + 1;
    let type = activeTool;
    let payload = null;

    try {
      if (activeTool === 'column') {
        if (!upper) throw new Error('Add a higher storey before placing a column from this level.');
        const refs = gridReference(points[0]);
        payload = {
          name: `C${index('column')}`, profileType: selectedProfileTypes.column, x: points[0].x, y: points[0].y,
          gridXId: refs.gx ? refs.gx.id : null, gridYId: refs.gy ? refs.gy.id : null,
          baseStoreyId: level.id, topStoreyId: upper.id,
        };
      } else if (activeTool === 'beam') {
        const [start, end] = points;
        if (Math.hypot(end.x - start.x, end.y - start.y) < 1) throw new Error('Beam start and end points must be different.');
        const startRefs = gridReference(start), endRefs = gridReference(end);
        payload = {
          name: `B${index('beam')}`, profileType: selectedProfileTypes.beam, start, end, levelStoreyId: level.id,
          startGrid: startRefs.gx || startRefs.gy ? { xId: startRefs.gx && startRefs.gx.id, yId: startRefs.gy && startRefs.gy.id, x: startRefs.gx && startRefs.gx.label, y: startRefs.gy && startRefs.gy.label } : null,
          endGrid: endRefs.gx || endRefs.gy ? { xId: endRefs.gx && endRefs.gx.id, yId: endRefs.gy && endRefs.gy.id, x: endRefs.gx && endRefs.gx.label, y: endRefs.gy && endRefs.gy.label } : null,
        };
      } else if (activeTool === 'slab') {
        const corners = Placement.createSlabCorners(points, level.elevation);
        payload = { name: `S${index('slab')}`, profileType: selectedProfileTypes.slab, storeyId: level.id, corners, gridRefs: null };
      } else if (activeTool === 'wall') {
        if (!upper) throw new Error('Add a higher storey before drawing a full-height shear wall.');
        const wallDefinition = profileDefinition('wall', selectedProfileTypes.wall);
        const wallDefaults = App.StructuralTypes.defaults(wallDefinition);
        const thickness = Number(wallDefaults.thickness) || 200;
        const placement = Placement.createWallFromThreePoints(points, thickness);
        const wallCheck = Placement.validateWallPlacement(m, Object.assign({}, placement, {
          profileType: selectedProfileTypes.wall,
          sectionParameters: Object.assign({}, wallDefaults, { thickness }),
        }), level.id, upper.id);
        if (!wallCheck.valid) throw new Error(wallCheck.errors[0]);
        payload = {
          name: `SW${index('wall')}`, profileType: selectedProfileTypes.wall, ...placement,
          typeDefinitionId: wallDefinition && wallDefinition.id,
          sectionParameters: Object.assign({}, wallDefaults, { thickness }),
          baseStoreyId: level.id, topStoreyId: upper.id,
        };
      } else if (activeTool === 'footing') {
        const footprint = Placement.createFootingFromCorners(points[0], points[1]);
        if (selectedProfileTypes.footing === 'isolated-square') {
          footprint.widthX = footprint.widthY = Math.min(footprint.widthX, footprint.widthY);
        }
        const refs = gridReference(footprint);
        payload = {
          name: `F${index('footing')}`, profileType: selectedProfileTypes.footing, ...footprint,
          gridXId: refs.gx ? refs.gx.id : null, gridYId: refs.gy ? refs.gy.id : null,
          storeyId: level.id,
        };
      }

      placementPoints = [];
      if (App.BuildingViewport) App.BuildingViewport.clearPending();
      if (App.BuildingPlan2D) App.BuildingPlan2D.setPending([]);
      const element = state.addBuildingElement(type, payload);
      App.Toast.show(`${element.name} created`);
      $('building-canvas-hint').textContent = placementHint();
      renderCommandPrompt();
    } catch (error) {
      App.Toast.show(error.message || 'Could not place the element.', { danger: true });
      // Keep already accepted points so the user can retry the current step.
      placementPoints = candidatePoints.slice(0, -1);
      if (App.BuildingViewport) App.BuildingViewport.setPending(placementPoints);
      if (App.BuildingPlan2D) { App.BuildingPlan2D.setPending(placementPoints); if (activeBuildingTab === 'plan') renderPlanWorkspace(false); }
      $('building-canvas-hint').textContent = placementHint();
      renderCommandPrompt();
    }
  }

  function render() {
    renderExplorer();
    renderWorkplaneControl();
    renderInspector();
    renderValidation();
    renderDataWorkspaces();
    renderCanvas();
    if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    if (activeBuildingTab === 'takedown' && App.LoadTakedownPanel) App.LoadTakedownPanel.render();
    if (activeBuildingTab === 'check') renderModelCheck();
    syncToolButtons();
    renderToolbox();
    document.querySelectorAll('[data-building-view]').forEach((button) => button.classList.toggle('active', button.dataset.buildingView === currentModel().viewMode));
    const loadLegend = $('building-load-legend');
    if (loadLegend) loadLegend.hidden = currentModel().viewMode !== 'visual-load';
    if (currentModel().viewMode === 'visual-load' && App.BuildingViewport && App.BuildingViewport.getVisualLoadSummary) {
      const summary = App.BuildingViewport.getVisualLoadSummary();
      const maxLabel = $('building-load-legend-max');
      const summaryLabel = $('building-load-legend-summary');
      if (maxLabel) maxLabel.textContent = `${fmt(summary.max)} kN`;
      if (summaryLabel) summaryLabel.textContent = `${summary.count} members with calculated loads${summary.isPreview ? ' · preview' : ''}`;
    }
    const projectSubtitle = $('building-project-subtitle');
    if (projectSubtitle) projectSubtitle.textContent = `${state.project.name || 'Untitled Project'} · Global coordinates in mm`;
  }

  function selectGridDimension(dimension) {
    if (!dimension || !['x','y'].includes(dimension.axis)) return;
    selectedGridDimension = { axis: dimension.axis, startGridId: dimension.startGridId, endGridId: dimension.endGridId };
    if (App.BuildingPlan2D) App.BuildingPlan2D.setSelectedGridDimension(selectedGridDimension);
    state.selectBuildingElement(null);
    renderExplorer();
    renderInspector();
    renderCanvas();
    if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
  }

  function selectElement(id) {
    selectedGridDimension = null;
    if (App.BuildingPlan2D) App.BuildingPlan2D.setSelectedGridDimension(null);
    state.selectBuildingElement(id);
    renderExplorer();
    renderInspector();
    renderCanvas();
    if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
  }

  function duplicateSelected() {
    const source = currentModel().physicalElements.find((e) => e.id === currentModel().selectedElementId);
    if (!source) return;
    const copy = Model.clone(source);
    delete copy.id;
    copy.name = `${source.name}-copy`;
    const duplicate = state.addBuildingElement(source.type, copy);
    App.Toast.show(`${source.name} duplicated as ${duplicate.name}`);
  }

  function deleteSelected() {
    const id = currentModel().selectedElementId;
    const element = currentModel().physicalElements.find((item) => item.id === id);
    if (!element) { App.Toast.show('Select a physical element before deleting.', { danger: true }); return false; }
    if (!global.confirm(`Delete ${element.name} from the building model?`)) return false;
    state.deleteBuildingElement(id);
    App.Toast.show(`${element.name} deleted`);
    return true;
  }

  function handleBuildingAction(action) {
    if (action === 'add-grid') openAddGrid();
    else if (action === 'add-storey') openAddStorey();
    else if (action === 'add-stair') openAddElement('stair');
    else if (action.startsWith('add-')) {
      setBuildingTab('model');
      setBuildingWorkstation('create');
      setTool(action.slice(4));
    }
  }

  function bindEvents() {
    const toolbox = $('building-toolbox');
    if (toolbox) toolbox.addEventListener('click', (event) => {
      const buildingAction = event.target.closest('[data-building-action]');
      if (buildingAction && toolbox.contains(buildingAction)) {
        handleBuildingAction(buildingAction.dataset.buildingAction);
        return;
      }
      const tab = event.target.closest('[data-toolbox-tab]');
      if (tab) { setBuildingTab(tab.dataset.toolboxTab); return; }
      const tool = event.target.closest('[data-toolbox-tool]');
      if (tool) { setBuildingTab('model'); setBuildingWorkstation('create'); setTool(tool.dataset.toolboxTool); return; }
      const action = event.target.closest('[data-toolbox-action]');
      if (!action || action.disabled) return;
      const name = action.dataset.toolboxAction;
      if (name === 'duplicate') duplicateSelected();
      else if (name === 'delete') deleteSelected();
      else if (name === 'undo-point') undoPlacementPoint();
      else if (name === 'cancel') cancelPlacementCommand();
      else if (name === 'fit') App.BuildingViewport && App.BuildingViewport.fit();
      else if (name === 'place-guide') activateGuideCommand();
      else if (name === 'clear-guides') clearConstructionGuides();
      else if (name === 'add-grid') openAddGrid();
      else if (name === 'add-storey') openAddStorey();
      else if (name === 'add-stair') openAddElement('stair');
      else if (name === 'validate') { const result = renderValidation(); App.Toast.show(`Geometry validation: ${result.errors} error(s), ${result.warnings} warning(s).`, result.errors ? { danger: true } : undefined); renderToolbox(); }
      else if (name === 'run-model-check') { setBuildingTab('check'); renderModelCheck(); }
      else if (name === 'generate-analytical') $('building-generate-analytical').click();
    });
    const moveConnectedInput = $('building-move-connected');
    if (moveConnectedInput) moveConnectedInput.addEventListener('change', () => {
      moveConnectedGroup = moveConnectedInput.checked;
      if (activeTool === 'move' && moveSourceId) {
        moveElementIds = Model.getMoveElementIds ? Model.getMoveElementIds(currentModel(), moveSourceId, { includeConnected: moveConnectedGroup }) : [moveSourceId];
        renderCanvas(); renderCommandPrompt();
      }
      renderToolbox();
    });
    const constructionGrid = $('building-show-construction-grid');
    if (constructionGrid) constructionGrid.addEventListener('change', () => {
      showConstructionGrid = constructionGrid.checked;
      renderCanvas();
      renderToolbox();
    });
    document.querySelectorAll('[data-building-plan-workstation]').forEach((button) => button.addEventListener('click', () => setBuildingPlanWorkstation(button.dataset.buildingPlanWorkstation)));
    document.querySelectorAll('[data-building-plan-tool]').forEach((button) => button.addEventListener('click', () => {
      activeTool = button.dataset.buildingPlanTool;
      placementPoints = [];
      if (App.BuildingViewport) App.BuildingViewport.clearPending();
      if (App.BuildingPlan2D) { App.BuildingPlan2D.setTool(activeTool); App.BuildingPlan2D.setPending([]); }
      syncToolButtons();
      renderInspector();
      renderProfileSelector();
      renderPlanWorkspace(false);
    }));
    const planLevel = $('building-plan-workplane');
    if (planLevel) planLevel.addEventListener('change', () => {
      activeWorkplaneId = planLevel.value;
      renderActiveLevelSelects();
      if (App.BuildingPlan2D) App.BuildingPlan2D.setLevel(activeWorkplaneId);
      renderPlanWorkspace(true);
    });
    const planProfile = $('building-plan-profile');
    if (planProfile) planProfile.addEventListener('change', () => {
      const family = ['column','beam','slab','wall','footing'].includes(activeTool) ? activeTool : null;
      if (!family) return;
      selectedProfileTypes[family] = planProfile.value;
      renderProfileSelector();
      if (activeBuildingTab === 'model') renderCanvas();
      else if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    });
    document.querySelectorAll('[data-plan-flag]').forEach((control) => control.addEventListener('change', () => {
      syncPlanGridAxisControls();
      if (App.BuildingPlan2D) App.BuildingPlan2D.setFlags({ [control.dataset.planFlag]: control.checked });
    }));
    syncPlanGridAxisControls();
    document.querySelectorAll('[data-plan-action]').forEach((button) => button.addEventListener('click', () => {
      const action = button.dataset.planAction;
      if (!App.BuildingPlan2D) return;
      if (action === 'fit') App.BuildingPlan2D.fit();
      else if (action === 'zoom-in') App.BuildingPlan2D.zoom(1.2);
      else if (action === 'zoom-out') App.BuildingPlan2D.zoom(1/1.2);
      else if (action === 'svg') App.BuildingPlan2D.exportSVG();
      else if (action === 'dxf') App.BuildingPlan2D.exportDXF(currentModel());
    }));
    // Actions inside the central workspace are delegated once at the stage.
    // The left Toolbox has its own delegated handler above. Do not also bind
    // every action button directly: bubbling used to invoke dialogs twice.
    $('building-stage').addEventListener('click', (event) => {
      const refreshModelCheck = event.target.closest('[data-model-check-refresh]');
      if (refreshModelCheck) { renderModelCheck(); return; }
      const locateModelIssue = event.target.closest('[data-model-check-select]');
      if (locateModelIssue) { const id = locateModelIssue.dataset.modelCheckSelect; setBuildingTab('model'); selectElement(id); return; }
      const action = event.target.closest('[data-building-action]');
      if (action && $('building-stage').contains(action)) {
        handleBuildingAction(action.dataset.buildingAction);
        return;
      }
      const grid = event.target.closest('[data-grid-id]');
      if (grid && $('building-grid-manager').contains(grid)) {
        openEditGrid(grid.dataset.gridAxis, grid.dataset.gridId);
        return;
      }
      const deleteStorey = event.target.closest('[data-delete-storey]');
      if (deleteStorey && $('building-grid-manager').contains(deleteStorey)) {
        const id = deleteStorey.dataset.deleteStorey;
        try {
          state.updateBuildingModel((model) => Model.deleteStorey(model, id));
          renderActiveLevelSelects();
          renderDataWorkspaces();
          renderCanvas();
          renderPlanWorkspace(false);
          App.Toast.show('Empty storey deleted');
        } catch (error) { App.Toast.show(error.message || 'Storey could not be deleted.', { danger: true }); }
        return;
      }
      const storey = event.target.closest('[data-storey-id]');
      if (storey && $('building-grid-manager').contains(storey)) {
        openEditStorey(storey.dataset.storeyId);
        return;
      }
      const showElement = event.target.closest('[data-building-show-element]');
      if (showElement) {
        selectElement(showElement.dataset.buildingShowElement);
        setBuildingTab('model');
        return;
      }
      const dataElement = event.target.closest('[data-building-data-element]');
      if (dataElement) selectElement(dataElement.dataset.buildingDataElement);
    });
    document.querySelectorAll('[data-building-tab]').forEach((button) => button.addEventListener('click', () => setBuildingTab(button.dataset.buildingTab)));
    document.querySelectorAll('[data-building-workstation]').forEach((button) => button.addEventListener('click', () => setBuildingWorkstation(button.dataset.buildingWorkstation)));
    document.querySelectorAll('[data-building-view]').forEach((button) => {
      button.addEventListener('click', () => {
        state.setBuildingViewMode(button.dataset.buildingView);
        render();
      });
    });
    document.querySelectorAll('[data-building-tool]').forEach((button) => {
      button.addEventListener('click', () => setTool(button.dataset.buildingTool));
    });
    const profileSelect = $('building-element-profile');
    if (profileSelect) profileSelect.addEventListener('change', () => {
      if (!['column', 'beam', 'slab', 'wall', 'footing'].includes(activeTool)) return;
      selectedProfileTypes[activeTool] = profileSelect.value;
      const definition = profileDefinition(activeTool, profileSelect.value);
      App.Toast.show(`${definition ? definition.label : 'Structural profile'} selected for ${activeTool} placement.`);
      renderCanvas();
      $('building-canvas-hint').textContent = activeTool === 'select' ? 'Select an element.' : placementHint();
    });
    document.querySelectorAll('[data-building-snap-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.buildingSnapToggle === 'grid') snapGrid = !snapGrid;
        else snapNodes = !snapNodes;
        syncToolButtons();
        renderCanvas();
        if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
      });
    });
    document.querySelectorAll('[data-building-guide-command]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.buildingGuideCommand === 'place') activateGuideCommand();
        else if (button.dataset.buildingGuideCommand === 'clear') clearConstructionGuides();
      });
    });
    document.querySelectorAll('[data-building-guide-edit]').forEach((button) => {
      button.addEventListener('click', () => handleGuideEditAction(button.dataset.buildingGuideEdit));
    });
    const guideAnchorMode = $('building-guide-anchor-mode');
    if (guideAnchorMode) guideAnchorMode.addEventListener('change', setSelectedGuideAnchorMode);
    document.querySelectorAll('[data-building-inference-toggle]').forEach((button) => {
      button.addEventListener('click', () => {
        inferenceGuides = !inferenceGuides;
        syncToolButtons();
        renderCanvas();
        if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
        App.Toast.show(`SketchUp inference guides ${inferenceGuides ? 'enabled' : 'disabled'}.`);
      });
    });
    document.querySelectorAll('[data-building-snap-mode]').forEach((input) => {
      input.addEventListener('change', () => {
        const key = input.dataset.buildingSnapMode;
        if (!Object.prototype.hasOwnProperty.call(DEFAULT_SNAP_MODES, key)) return;
        snapModes[key] = !!input.checked;
        renderCanvas();
        if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
      });
    });
    const snapToleranceInput = $('building-snap-tolerance');
    if (snapToleranceInput) snapToleranceInput.addEventListener('input', () => {
      snapTolerancePx = Math.max(6, Math.min(30, Number(snapToleranceInput.value) || 15));
      const output = $('building-snap-tolerance-value');
      if (output) output.textContent = `${snapTolerancePx} px`;
      renderCanvas();
      if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    });
    document.querySelectorAll('[data-building-command]').forEach((button) => {
      button.addEventListener('click', () => {
        if (button.dataset.buildingCommand === 'undo') undoPlacementPoint();
        else if (button.dataset.buildingCommand === 'cancel') cancelPlacementCommand();
      });
    });
    document.querySelectorAll('[data-building-camera]').forEach((button) => {
      button.addEventListener('click', () => App.BuildingViewport && App.BuildingViewport.setCameraPreset(button.dataset.buildingCamera));
    });
    $('building-workplane').addEventListener('change', (event) => {
      activeWorkplaneId = event.target.value;
      placementPoints = [];
      renderActiveLevelSelects();
      if (App.BuildingViewport) App.BuildingViewport.clearPending();
      renderCanvas();
    });
    $('building-level-display').addEventListener('change', (event) => {
      levelDisplayMode = ['all', 'context', 'active'].includes(event.target.value) ? event.target.value : 'all';
      renderCanvas();
    });
    $('building-generate-analytical').addEventListener('click', () => {
      const result = renderValidation();
      if (result.errors) {
        App.Toast.show(`Resolve ${result.errors} geometry error(s) before generating the analytical model.`, { danger: true });
        return;
      }
      const analysis = state.generateBuildingAnalytical();
      state.setBuildingViewMode('overlay');
      App.Toast.show(`Analytical model generated: ${analysis.nodes.length} nodes, ${analysis.members.length} frame members, ${analysis.shells.length} shells.`);
      render();
    });
    $('building-fit-view').addEventListener('click', () => { if (App.BuildingViewport) App.BuildingViewport.fit(); });
    $('building-start-modelling').addEventListener('click', () => {
      welcomeDismissed = true;
      setBuildingWorkstation('create');
      setTool('column');
      renderCanvas();
      App.Toast.show('Column command ready. Click the first column location in the 3D viewport.');
    });
    $('building-configure-model').addEventListener('click', () => {
      welcomeDismissed = true;
      renderCanvas();
      openBuildingSetup();
    });
    $('building-dialog-close').addEventListener('click', closeDialog);
    $('building-dialog-cancel').addEventListener('click', closeDialog);
    $('building-dialog-backdrop').addEventListener('click', (event) => { if (event.target.id === 'building-dialog-backdrop') closeDialog(); });
    $('building-element-tree').addEventListener('click', (event) => {
      const row = event.target.closest('[data-element-id]');
      if (row) selectElement(row.dataset.elementId);
    });
    $('building-explorer-search').addEventListener('input', renderExplorer);
    $('building-explorer-family-filter').addEventListener('change', renderExplorer);
    $('building-grid-tree').addEventListener('click', (event) => {
      const row = event.target.closest('[data-grid-id]');
      if (row) openEditGrid(row.dataset.gridAxis, row.dataset.gridId);
    });
    $('building-storey-tree').addEventListener('click', (event) => {
      const row = event.target.closest('[data-storey-id]');
      if (row) openEditStorey(row.dataset.storeyId);
    });
    window.addEventListener('resize', () => {
      if (state.activeModule !== 'building') return;
      if (activeBuildingTab === 'model') renderCanvas();
      else if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
    });
  }

  function init() {
    activeWorkplaneId = (currentModel().storeys[0] || {}).id || null;
    welcomeDismissed = currentModel().physicalElements.length > 0;
    mountCommandProperties();
    mountSnapPanelForActiveWorkspace();
    if (App.BuildingViewport) {
      App.BuildingViewport.init('building-canvas-host', {
        onSelect: (id) => selectElement(id),
        onGuideSelect: (id) => selectConstructionGuide(id),
        onPlace: (point) => placeFromViewport(point),
        onGuidePick: (reference) => handleGuidePick(reference),
        onGuidePlace: (placement) => handleGuidePlace(placement),
        onGuideHover: (data) => {
          if (data && data.phase === 'offset') {
            const snapText = data.snapKind ? ` · ${String(data.snapKind).toUpperCase()} SNAP` : ' · FREE OFFSET';
            $('building-coordinate-readout').textContent = `GUIDE OFFSET ${Math.round(Number(data.offsetMm) || 0).toLocaleString('en-IN')} mm${snapText}`;
          } else if (data) {
            const snapText = data.snapKind ? ` · ${String(data.snapKind).toUpperCase()} SNAP` : ' · FREE EDGE PICK';
            $('building-coordinate-readout').textContent = `EDGE · ${data.elementName || data.elementType || 'ELEMENT'}${snapText}`;
          }
        },
        onHover: (point, snapKind) => {
          $('building-coordinate-readout').textContent = `X ${fmt(point.x)} · Y ${fmt(point.y)} · Z ${fmt(point.z)} mm${snapKind ? ` · ${snapKind.toUpperCase()}` : ''}`;
        },
      });
    }
    bindEvents();
    setBuildingTab(activeBuildingTab);
    setBuildingWorkstation(activeBuildingWorkstation);
    document.addEventListener('keydown', (event) => {
      if (!document.body.classList.contains('mode-building')) return;
      const target = event.target;
      if (target && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable)) return;
      if ((event.key === 't' || event.key === 'T') && activeBuildingTab === 'model') {
        event.preventDefault();
        activateGuideCommand();
      } else if ((event.key === 'm' || event.key === 'M') && activeBuildingTab === 'model' && activeBuildingWorkstation === 'create') {
        event.preventDefault();
        if (activeTool === 'move') cancelPlacementCommand(); else setTool('move');
      } else if ((event.key === 'g' || event.key === 'G') && ((activeBuildingTab === 'model' && activeBuildingWorkstation === 'create') || activeBuildingTab === 'plan')) {
        event.preventDefault();
        inferenceGuides = !inferenceGuides;
        syncToolButtons();
        renderCanvas();
        if (activeBuildingTab === 'plan') renderPlanWorkspace(false);
        App.Toast.show(`SketchUp inference guides ${inferenceGuides ? 'enabled' : 'disabled'}.`);
      } else if (event.key === 'Escape' && activeTool !== 'select') {
        event.preventDefault();
        cancelPlacementCommand();
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && activeTool === 'select' && selectedGuideId) {
        event.preventDefault();
        deleteSelectedGuide();
      } else if ((event.key === 'Backspace' || event.key === 'Delete') && activeTool !== 'select' && placementPoints.length) {
        event.preventDefault();
        undoPlacementPoint();
      }
    });
    App.bus.on('building:changed', render);
    App.bus.on('slab:instances-batch-updated', () => { if (activeBuildingTab === 'check') renderModelCheck(); });
    App.bus.on('state:changed', () => { if (state.activeModule === 'building') render(); });
    App.bus.on('building:selected', () => { renderExplorer(); renderInspector(); renderCanvas(); renderToolbox(); });
    App.bus.on('building:view-changed', render);
    App.bus.on('state:loaded', render);
    App.bus.on('state:imported', () => {
      welcomeDismissed = currentModel().physicalElements.length > 0;
      render();
    });
    App.bus.on('project:renamed', render);
    render();
  }

  global.App = global.App || {};
  global.App.BuildingWorkspace = { init, render, openAddElement, duplicateSelected, deleteSelected, setTool, setBuildingTab, setBuildingWorkstation, setBuildingPlanWorkstation, currentTab: () => activeBuildingTab, currentWorkstation: () => activeBuildingWorkstation, activate: () => setBuildingTab(activeBuildingTab), placeFromViewport, undoPlacementPoint, cancelPlacementCommand };
})(window);
