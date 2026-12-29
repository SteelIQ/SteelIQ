/** Static checks for the Building Modeler primary and secondary workstation UI. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'workspaces/building/buildingWorkspace.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'css/building.css'), 'utf8');
const responsiveCss = fs.readFileSync(path.join(root, 'css/responsive.css'), 'utf8');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const moduleSwitch = fs.readFileSync(path.join(root, 'ui/moduleSwitch.js'), 'utf8');
const structuralTypes = fs.readFileSync(path.join(root, 'modules/structural/structuralTypes.js'), 'utf8');
const viewport = fs.readFileSync(path.join(root, 'workspaces/building/buildingViewport.js'), 'utf8');
const columnProperties = fs.readFileSync(path.join(root, 'panel/propertiesPanel.js'), 'utf8');
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }
const tabs = ['model', 'grids', 'elements', 'connectivity', 'analysis', 'takedown'];
check('Building Modeler has the same primary-tab shell as the other modules', tabs.every((tab) => html.includes(`data-building-tab="${tab}"`)));
check('New Project and Load Template actions appear immediately before Import and Export', html.indexOf('id="btn-new-project"') < html.indexOf('id="btn-load-template"') && html.indexOf('id="btn-load-template"') < html.indexOf('id="btn-import"') && html.indexOf('id="btn-import"') < html.indexOf('id="btn-export"'));
check('project lifecycle modal has accessible title, body, footer and close control', ['project-modal','project-modal-title','project-modal-body','project-modal-footer','project-modal-close'].every((id) => html.includes(`id="${id}"`)));
check('project template factory is loaded before the core state module', html.indexOf('modules/building/projectTemplates.js') < html.indexOf('core/state.js'));
const toolbar = fs.readFileSync(path.join(root, 'ui/toolbar.js'), 'utf8');
const state = fs.readFileSync(path.join(root, 'core/state.js'), 'utf8');
const templates = fs.readFileSync(path.join(root, 'modules/building/projectTemplates.js'), 'utf8');
check('project toolbar wires both lifecycle actions and modal confirmation', toolbar.includes("btn-new-project") && toolbar.includes("btn-load-template") && toolbar.includes('confirmProjectDialog'));
check('new project clears selections and history before autosaving', state.includes('ProjectState.prototype.createNewProject') && state.includes('this._undoStack.length = 0') && state.includes('this._redoStack.length = 0'));
check('empty saved column arrays are restored without demo seeding', state.includes('if (saved && Array.isArray(saved.columns))'));
check('template catalogue contains three new connected building models and removes the old catalogue', ['residential-apartment-g5','commercial-office-g10','institutional-campus-g4'].every((id) => templates.includes(id)) && (templates.match(/id: '(?:residential-apartment-g5|commercial-office-g10|institutional-campus-g4)'/g) || []).length === 3 && ['empty-building','residential-g1','residential-g3','rcc-core-tower-g8','institutional-block-g4'].every((id) => !templates.includes(id)));
check('complex template quantities are derived from the structural grid topology', templates.includes('function deriveCounts(config)') && templates.includes('primaryBeamsPerLevel') && templates.includes('scheduleQuantities'));
check('templates create schedules for all six modules and link their physical element families', ['makeColumnSchedules','makeStairSchedules','makeBeamSchedules','makeFootingSchedules','makeSlabSchedules','makeWallSchedules'].every((fn) => templates.includes(fn)) && ['designLinks: { column: definition.id }','designLinks: { beam: definition.id }','designLinks: { footing: footing.id }','designLinks: { slab: definition.id }','designLinks: { wall: walls[0].id }'].every((code) => templates.includes(code)));
check('3D Model has Create & Edit and View & Display sub-workstations only', ['create', 'view'].every((tab) => html.includes(`data-building-workstation="${tab}"`)) && !html.includes('data-building-workstation="snapping"') && !html.includes('data-building-workstation="takedown"'));
check('each primary tab has a matching content pane', tabs.every((tab) => html.includes(`data-building-pane="${tab}"`)));
check('Project Explorer is a first-class Building Modeler workstation', html.includes('data-building-tab="explorer"') && html.includes('data-building-pane="explorer"') && js.includes("'explorer'") && js.includes("if (name === 'explorer') renderExplorer()"));
check('Project Explorer content is hosted in the central workstation, not the left panel', html.indexOf('id="building-explorer"') > html.indexOf('id="building-stage"') && !html.includes('panel-body building-only" id="building-explorer"') && html.includes('id="building-grid-tree"') && html.includes('id="building-storey-tree"') && html.includes('id="building-element-tree"'));
check('Building Modeler left pane hosts a compact uppercase Engineering Toolbox heading', html.includes('id="building-toolbox"') && html.includes('ENGINEERING TOOLBOX') && !html.includes('panel-title">Project Explorer'));
check('create controls retain all five structural placement tools plus selection', ['select', 'column', 'beam', 'slab', 'wall', 'footing'].every((tool) => html.includes(`data-building-tool="${tool}"`)));
check('Create & Edit exposes a dedicated SketchUp inference-guides command with a visible G shortcut', html.includes('data-building-inference-toggle') && html.includes('Inference guides') && html.includes('<kbd>G</kbd>'));
check('inference-guide command is wired to accessible ON/OFF state and the G keyboard shortcut', js.includes("querySelectorAll('[data-building-inference-toggle]')") && js.includes("event.key === 'g' || event.key === 'G'") && js.includes('inferenceGuides = !inferenceGuides'));
check('viewport draws dashed, projection-aware construction guides for the active inference', viewport.includes('function addInferenceGuides') && viewport.includes('THREE.LineDashedMaterial') && viewport.includes('computeLineDistances()'));
check('SketchUp guide engine covers axis, perpendicular, parallel and endpoint-extension modes', fs.readFileSync(path.join(root, 'modules/building/snapping.js'), 'utf8').includes('axis-x') && fs.readFileSync(path.join(root, 'modules/building/snapping.js'), 'utf8').includes("type: 'perpendicular'") && fs.readFileSync(path.join(root, 'modules/building/snapping.js'), 'utf8').includes("type: 'parallel'") && fs.readFileSync(path.join(root, 'modules/building/snapping.js'), 'utf8').includes("type: 'extension'"));
check('linked staircase creation is available directly in Create & Edit and the Elements pane', (html.match(/data-building-action="add-stair"/g) || []).length >= 2 && html.includes('Add linked staircase') && html.includes('＋ Staircase'));
check('Building Modeler actions are delegated once per container rather than double-bound on every button', js.includes('toolbox.contains(buildingAction)') && js.includes('Actions inside the central workspace are delegated once at the stage') && !/querySelectorAll\(\s*['"]\[data-building-action\]/.test(js));
check('tablet and mobile layouts provide accessible left/right panel drawer toggles', ['btn-toggle-left-panel','btn-toggle-right-panel'].every((id) => html.includes(`id="${id}"`) && html.includes(`aria-controls="${id === 'btn-toggle-left-panel' ? 'panel-left' : 'panel-right'}"`)) && main.includes('function wireResponsivePanels()') && main.includes('max-width: 1120px') && main.includes('mobile-left-open') && main.includes('mobile-right-open'));
check('responsive drawers preserve a full-width model workspace and prevent page-level horizontal overflow', responsiveCss.includes('grid-template-columns: 48px minmax(0, 1fr)') && responsiveCss.includes('grid-template-columns: 42px minmax(0, 1fr)') && responsiveCss.includes('overflow: hidden'));
check('modeler exposes a shared structural-profile selector', html.includes('id="building-element-profile"') && js.includes('renderProfileSelector'));
check('3D and 2D active-level selectors are persistent sub-workstation controls in the left toolbox', html.includes('id="building-model-level-slot"') && html.includes('id="building-plan-level-slot"') && js.includes('function renderActiveLevelSelects()'));
check('one catalogue exposes column, beam, slab, wall and footing profile families', ['column:', 'beam:', 'slab:', 'wall:', 'footing:'].every((family) => structuralTypes.includes(family)));
check('placement previews use the selected shared profile instead of generic boxes', viewport.includes('addProfilePreviewElement') && viewport.includes('previewProfileType'));
check('slab ribs are generated along local axes for rotated slab geometry', viewport.includes('function addSlabRibs') && viewport.includes("element.profileType === 'waffle'"));
const placementSource = fs.readFileSync(path.join(root, 'modules/building/placementCommands.js'), 'utf8');
check('core walls render from the canonical U-shaped wall footprint in the 3D viewport', placementSource.includes("element.profileType === 'core'") && placementSource.includes('returnLength') && viewport.includes('wallElementFootprint(element)') && viewport.includes('createPlanPrismGeometry(footprint, height)'));
check('3D and 2D wall drawings use the same canonical plan footprint', viewport.includes('wallElementFootprint(element)') && fs.readFileSync(path.join(root, 'workspaces/building/buildingPlan2D.js'), 'utf8').includes('wallElementFootprint(element)'));
check('slabs use a shared top-of-floor vertical range and render a visible double-sided top face', placementSource.includes('function slabVerticalRange(element)') && viewport.includes('slabRange.bottom') && viewport.includes('slabMaterial.side = THREE.DoubleSide'));
check('beam top faces align to the same floor datum as slab top faces', viewport.includes('mesh.position.addScaledVector(sectionUp, -Math.max(1, Number(element.depth) || 450) / 2)') && viewport.includes('finished floor / TOP of beam datum'));
check('three-point wall commit passes the selected wall profile and return geometry into clash validation', js.includes('profileType: selectedProfileTypes.wall') && js.includes('sectionParameters: Object.assign({}, wallDefaults, { thickness })'));
check('shear-wall placement is three-point and previews the selected thickness side', fs.readFileSync(path.join(root, 'modules/building/placementCommands.js'), 'utf8').includes('requiredPoints: 3') && js.includes('createWallFromThreePoints') && viewport.includes('createWallFromThreePoints'));
check('pile cap layouts support 2 through 9 piles', viewport.includes('pileLayouts') && viewport.includes('9: [['));
check('column and beam renderers use canonical shared section outlines', viewport.includes('App.StructuralTypes.columnOutline') && viewport.includes('App.StructuralTypes.beamOutline'));
check('column extrusion is anchored at its base storey rather than shifted upward by half its height', viewport.includes('mesh.position.set(element.x, bottom.elevation, element.y)'));
check('invalid custom/L/T columns and non-rectangular beams do not silently render as rectangular boxes', viewport.includes("['custom', 'circular', 'polygon', 'lshape', 'tshape'].includes(element.profileType)") && viewport.includes("['t-beam', 'l-beam', 'inverted-t'].includes(element.profileType)"));
check('sloped and stepped footings use profile dimensions without silently clamping invalid shapes', viewport.includes('topX <= element.widthX') && viewport.includes('stepX <= element.widthX'));
check('pile-cap pile locations rotate with the footing profile', viewport.includes('pileRotation') && viewport.includes('worldX = cos * localX + sin * localZ'));
check('ribbed and waffle slab previews use actual profile ribs', viewport.includes('addSlabRibs(group, corners') && viewport.includes('ribSpacing'));
check('core walls use a U-shaped canonical footprint and retaining walls generate their distinct base geometry', placementSource.includes('returnLength') && viewport.includes('baseWidth') && viewport.includes("element.profileType === 'retaining'") && viewport.includes('wallElementFootprint(element)'));
check('Column Design type options are sourced through the shared catalogue API', columnProperties.includes("StructuralTypes.list('column')"));
check('inspector edits write profile parameters back into the canonical section record', js.includes('applyToElement(target, target.type, target.typeDefinitionId, true)'));
check('Snap & Align is a movable non-sticky panel after the Command panel in both 2D and 3D', html.includes('id="building-snap-panel"') && html.includes('id="building-model-snap-slot"') && html.includes('id="building-plan-snap-slot"') && js.includes('function mountSnapPanelForActiveWorkspace()') && css.includes('position: static !important') && html.indexOf('data-building-workstation-panel="create"') < html.indexOf('id="building-model-snap-slot"') && html.indexOf('data-building-plan-panel="draw"') < html.indexOf('id="building-plan-snap-slot"'));
check('View & Display exposes physical, analytical, overlay and visual-load representations', ['physical', 'analytical', 'overlay', 'visual-load'].every((mode) => html.includes(`data-building-view="${mode}"`)) && state.includes("'visual-load'"));
check('Load Take-down is a top-level workstation with its result data in the central pane', html.includes('data-building-tab="takedown"') && html.includes('data-building-pane="takedown"') && html.indexOf('id="takedown-root"') > html.indexOf('id="building-stage"') && !html.includes('data-building-workstation-panel="takedown"') && js.includes("'takedown'"));
check('Visual Load mode computes a factored-load colour scale and retains element picking', viewport.includes('function calculateVisualLoads(source)') && viewport.includes('function visualLoadColor(load, maxLoad)') && viewport.includes("mode === 'visual-load'") && viewport.includes('getVisualLoadSummary'));
check('Visual Load legend is shown only for visual-load representation', html.includes('id="building-load-legend"') && js.includes("currentModel().viewMode !== 'visual-load'") && html.includes('building-load-legend-max'));
check('Undo Point and Cancel Command remain readable and fixed in the toolbox footer', html.includes('aria-label="Undo last placement point"') && html.includes('aria-label="Cancel active placement command"') && css.includes('min-height: 36px') && css.includes('min-width: 86px') && js.includes('toolboxUndo.disabled = placementPoints.length === 0'));
check('grid and level manager has live rendering hosts', html.includes('id="building-grid-manager"') && html.includes('data-building-action="add-storey"'));
check('element schedule and show-in-3D actions have delegated event handlers', html.includes('id="building-elements-manager"') && js.includes('data-building-show-element') && js.includes('data-building-data-element'));
check('connectivity and analytical panes preserve existing registry and validation operations', html.includes('id="building-connections-manager"') && html.includes('id="building-generate-analytical"') && html.includes('id="building-validation-summary"'));
check('workstation controls are managed by tab state and are hidden outside Model', js.includes('function setBuildingTab(name)') && js.includes('function setBuildingWorkstation(name)') && js.includes("$('building-model-workstations').hidden = !isModel"));
check('main column tab handler no longer captures Building Modeler tabs', main.includes("document.querySelectorAll('.ws-tab[data-tab]')"));
check('Building Modeler panes and data tabs have consistent hidden-state styling', css.includes('#building-stage [hidden]') && css.includes('.building-pane[hidden]') && css.includes('.building-data-pane'));
check('functional 3D and 2D workstation controls are mounted inside the left Toolbox', html.indexOf('id="building-workstation-controls"') < html.indexOf('id="building-stage"') && html.indexOf('id="building-plan-controls"') < html.indexOf('id="building-stage"'));
check('toolbox selection actions refresh whenever model selection changes', js.includes("App.bus.on('building:selected', () => { renderExplorer(); renderInspector(); renderCanvas(); renderToolbox(); });") && js.includes('function duplicateSelected()') && js.includes('function deleteSelected()'));
check('toolbox includes construction-grid visibility and standard camera presets', html.includes('id="building-show-construction-grid"') && ['top','front','side','back','iso'].every((preset) => html.includes(`data-building-camera="${preset}"`)));
check('toolbox uses a compact inline SVG mark rather than oversized branding', /class=\"building-toolbox-mark\"[^>]*>[\s\S]*?<svg viewBox=\"0 0 16 16\"/.test(html));
check('all 3D creation commands use explicit inline SVG icons and readable labels', ['select','column','beam','slab','wall','footing'].every((tool) => { const start = html.indexOf(`data-building-tool="${tool}"`); return start >= 0 && html.slice(start, html.indexOf('</button>', start)).includes('<svg class="toolbox-icon"') && html.slice(start, html.indexOf('</button>', start)).includes('<span>'); }));
check('2D plan commands use inline SVG tool symbols', ['select','column','beam','slab','wall','footing'].every((tool) => { const start = html.indexOf(`data-building-plan-tool="${tool}"`); return start >= 0 && html.slice(start, html.indexOf('</button>', start)).includes('<svg class="toolbox-icon"'); }));
check('selection and command actions are pinned after the scrollable workstations', html.indexOf('id=\"building-plan-controls\"') < html.indexOf('class=\"building-toolbox-footer\"') && html.indexOf('class=\"building-toolbox-footer\"') < html.indexOf('</section>\n    </aside>'));
check('runtime context tools render real SVG icons and accessible command state', js.includes('function toolboxIcon(name)') && js.includes('toolboxIcon(tool)') && js.includes('aria-pressed=\"${activeTool === tool'));
check('toolbox current-selection card is hidden until a physical element is selected', html.includes('id="building-toolbox-current-selection" hidden') && js.includes('selectionCard.hidden = !selected') && js.includes('building-toolbox-selection-state'));
check('toolbox visibility is controlled by the active module and hidden outside Building Modeler', html.includes('id="building-toolbox" class="building-only" aria-label="Contextual engineering toolbox" hidden') && moduleSwitch.includes('toolbox.hidden = !building') && css.includes('#building-toolbox[hidden] { display: none !important; }'));
check('toolbox uses compact uppercase module-style branding and a small SVG glyph', html.includes('ENGINEERING TOOLBOX') && /class="building-toolbox-mark"[\s\S]*?<svg viewBox="0 0 16 16"/.test(html) && css.includes('width: 13px; height: 13px;') && css.includes('text-transform: uppercase'));

check('shared inspector offers one generic linked-design selector for all six element families', ['column:', 'beam:', 'footing:', 'slab:', 'wall:', 'stair:'].every((entry) => js.includes(entry)) && js.includes('id=\"building-prop-design-definition\"') && js.includes('state.setBuildingElementDesignLink(element.type, element.id, nextLink)'));
check('wall inspector reports exact picked reference-face P1/P2 coordinates, thickness direction and boundary-column links', js.includes('Picked reference face P1') && js.includes('placement.normal') && js.includes('element.boundaryColumnIds') && js.includes('element.gridLine.offsetMm'));
check('linked geometry is read-only and family schedule names are shown in the common inspector', js.includes('const profileLocked = !!linkedDefinition') && js.includes('Design schedule:') && js.includes('if (!nextLink || !linkChanged)'));
check('changing a link does not write pre-link geometry fields over the newly linked schedule geometry', js.includes('A newly linked design definition owns section dimensions') && js.includes('if (!nextLink || !linkChanged)'));
check('model browser rows identify linked design schedules or explicitly mark unlinked physical elements', js.includes('UNLINKED') && js.includes('record.designTypeName'));


check('Project Explorer includes persistent global search and structural-family filters', html.includes('id=\"building-explorer-search\"') && html.includes('id=\"building-explorer-family-filter\"') && js.includes("$('building-explorer-search').addEventListener('input', renderExplorer)") && js.includes("$('building-explorer-family-filter').addEventListener('change', renderExplorer)"));
check('Project Explorer search resolves mark, profile, design type, ID, grid and storey context', js.includes('record && record.positionName') && js.includes('baseLevel && baseLevel.shortName') && js.includes('designTypeName') && js.includes('searchable.includes(search)'));
check('Project Explorer uses real inline SVG element-family icons and accessible selected state', js.includes('${toolboxIcon(element.type)}') && js.includes('aria-pressed=\"${selected === element.id'));
check('Project Explorer reports filtered result counts and a useful no-match state', js.includes('filteredElements.length} / ${m.physicalElements.length}') && js.includes('No physical elements match this search or family filter.'));
const scheduleStart = js.indexOf('function renderElementSchedule()');
const scheduleEnd = js.indexOf('function renderConnectionsManager()', scheduleStart);
const scheduleSource = scheduleStart >= 0 && scheduleEnd > scheduleStart ? js.slice(scheduleStart, scheduleEnd) : '';
check('element schedule resolves each structural registry record inside the item renderer before using its design type', /items\.map\(\(element\) => \{\s*const record = App\.StructuralRegistry \? App\.StructuralRegistry\.getElement\(m, element\.id\) : null;[\s\S]*?const linkedType = record && record\.designTypeName/.test(scheduleSource));

// Execute the actual schedule renderer against a mixed-family model so a
// missing per-element registry lookup is caught as a runtime ReferenceError.
const scheduleModel = {
  selectedElementId: 'column-1',
  physicalElements: [
    { id: 'column-1', type: 'column', name: 'C1', baseStoreyId: 'L0', topStoreyId: 'L1', width: 300, depth: 450 },
    { id: 'beam-1', type: 'beam', name: 'B1', start: { x: 0, y: 0, z: 0 }, end: { x: 4000, y: 0, z: 0 }, width: 300, depth: 600 },
    { id: 'slab-1', type: 'slab', name: 'S1', storeyId: 'L1', thickness: 150, corners: [{}, {}, {}, {}] },
    { id: 'wall-1', type: 'wall', name: 'W1', baseStoreyId: 'L0', topStoreyId: 'L1', start: { x: 0, y: 0 }, end: { x: 3000, y: 0 }, thickness: 200 },
    { id: 'footing-1', type: 'footing', name: 'F1', widthX: 1800, widthY: 1800, thickness: 500 },
    { id: 'stair-1', type: 'stair', name: 'ST1', designLinks: { stair: 'stair-design-1' }, baseStoreyId: 'L0', topStoreyId: 'L1' },
  ],
};
const scheduleRecords = new Map([
  ['column-1', { designTypeName: 'Column Schedule C1' }],
  ['slab-1', { designTypeName: 'Slab Schedule S1' }],
  ['wall-1', { designTypeName: 'Wall Schedule W1' }],
  ['footing-1', { designTypeName: 'Footing Schedule F1' }],
  ['stair-1', { designTypeName: 'Stair Schedule ST1' }],
]);
const scheduleNodes = {
  'building-elements-total': { textContent: '' },
  'building-elements-manager': { innerHTML: '' },
};
const scheduleContext = {
  App: {
    StructuralRegistry: { getElement: (_model, id) => scheduleRecords.get(id) || null },
    StructuralTypes: { label: (type) => type.toUpperCase() },
  },
  state: { getStair: () => ({ name: 'Dog-legged Stair' }) },
  currentModel: () => scheduleModel,
  $: (id) => scheduleNodes[id],
  esc: (value) => String(value == null ? '' : value),
  fmt: (value) => String(Number(value || 0)),
  storeyById: (id) => ({ id, shortName: id, elevation: id === 'L1' ? 3000 : 0 }),
  displayElementName: (element) => element.name || element.type,
};
let scheduleRuntimeError = null;
try {
  vm.runInNewContext(`${scheduleSource}\nrenderElementSchedule();`, scheduleContext, { timeout: 1000 });
} catch (error) {
  scheduleRuntimeError = error;
}
const renderedSchedule = scheduleNodes['building-elements-manager'].innerHTML;
check('element schedule renders linked and unlinked members across all six families without a runtime ReferenceError', !scheduleRuntimeError && scheduleNodes['building-elements-total'].textContent === '6 elements' && ['Column Schedule C1', 'UNLINKED', 'Slab Schedule S1', 'Wall Schedule W1', 'Footing Schedule F1', 'Dog-legged Stair'].every((value) => renderedSchedule.includes(value)));

console.log(`Building workstation UI checks: ${pass} passed, 0 failed`);



check('v48 removes the Universal SketchUp explanatory paragraph and guide snap note', !html.includes('Universal SketchUp inference') && !html.includes('The Guides command uses the same snap modes'));
check('active level selectors precede Command and Snap in both left-panel workspaces', html.indexOf('id="building-model-level-slot"') < html.indexOf('data-building-workstation-panel="create"') && html.indexOf('data-building-workstation-panel="create"') < html.indexOf('id="building-model-snap-slot"') && html.indexOf('id="building-plan-level-slot"') < html.indexOf('data-building-plan-panel="draw"') && html.indexOf('data-building-plan-panel="draw"') < html.indexOf('id="building-plan-snap-slot"'));
check('3D level visibility options are managed from View & Display and forwarded to the viewport', html.includes('id="building-level-display"') && js.includes('levelDisplayMode') && viewport.includes('settings.levelDisplayMode'));
check('redundant construction grid and ground-plane label is simplified', html.includes('<span>Construction grid</span>') && !html.includes('Construction grid &amp; ground plane'));
check('Snap & Align has no sticky positioning and remains within the scrollable workstations', !/#building-toolbox \.building-toolbox-snap-host\s*\{[^}]*position:\s*sticky/s.test(css) && css.includes('#building-toolbox .building-workstation-controls,') && css.includes('overscroll-behavior: contain'));
check('level-aware model operations expose height, occupancy, metrics, update and safe deletion APIs', ['floorToFloorHeight', 'elementOccupiesStorey', 'getStoreyMetrics', 'updateStorey', 'deleteStorey'].every((token) => fs.readFileSync(path.join(root, 'modules/building/buildingModel.js'), 'utf8').includes(token)));
check('column and wall Properties expose editable base and top storey selectors', js.includes('building-prop-base-storey') && js.includes('building-prop-top-storey') && js.includes('Top level must be above the base level.'));
check('level manager shows per-storey element counts and quantity totals', js.includes('Model.getStoreyMetrics(m, level.id)') && js.includes('planAreaM2') && js.includes('volumeM3') && js.includes('data-delete-storey'));
