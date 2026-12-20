/**
 * ProjectState
 * -----------------------------------------------------------------------
 * Single source of truth for the whole app. UI modules never mutate
 * columns directly — they call methods here, which mutate, snapshot for
 * undo/redo, persist to localStorage (debounced), and emit events on
 * App.bus. This is the seam future modules (beams, footings, slabs...)
 * will also go through, so it is intentionally generic:
 *   state.project        -> { name, code, currency, meta }
 *   state.columns         -> Column[]
 *   state.selectedId      -> string|null
 */
(function (global) {
  'use strict';

  const bus = global.App.bus;
  const Storage = global.App.Storage;
  const { createColumn, cloneColumn, suggestName } = global.App.ColumnModel;

  const STORAGE_KEY = 'project';
  const MAX_HISTORY = 50;
  const AUTOSAVE_DEBOUNCE_MS = 400;

  // Column schedule definitions own section geometry. Physical column
  // instances keep their own position and instance-load data, while their
  // plan envelope is synchronized from the linked definition. The column
  // design geometry uses X=length and Y=width; the 3D viewport maps those
  // axes to element.width (world X) and element.depth (world Z).
  function columnSectionEnvelope(column) {
    if (!column || !column.geometry) return null;
    const g = column.geometry;
    let width = 0, depth = 0;
    switch (column.type) {
      case 'square': width = depth = Number(g.side) || 0; break;
      case 'rectangle': width = Number(g.length) || 0; depth = Number(g.width) || 0; break;
      case 'circular': width = depth = Number(g.diameter) || 0; break;
      case 'polygon': width = depth = Number(g.circumDiameter) || 0; break;
      case 'lshape':
      case 'tshape': width = Number(g.length) || 0; depth = Number(g.width) || 0; break;
      case 'custom': width = Number(g.boundingLength) || 0; depth = Number(g.boundingWidth) || 0; break;
      default: return null;
    }
    return width > 0 && depth > 0 ? { width, depth } : null;
  }

  function defaultProject() {
    return {
      name: 'Untitled Project',
      designCode: global.App.DESIGN_CODES[0],
      currency: '₹',
      steelRatePerKg: 68,
      concreteRatePerM3: 6500,
    };
  }

  function ProjectState() {
    this.project = defaultProject();
    this.columns = [];
    this.selectedId = null;
    this.selectedColumnInstanceId = null;
    this.searchTerm = '';
    // Staircase module — same CRUD / undo / autosave plumbing as columns.
    this.stairs = [];
    this.selectedStairId = null;
    this.stairSearchTerm = '';
    this.activeModule = 'column'; // 'column' | 'stair' | 'building'
    this.buildingModel = global.App.BuildingModel.createDefaultModel();
    this._undoStack = [];
    this._redoStack = [];
    this._saveTimer = null;
    this._dirty = false;
  }

  // ---- persistence -------------------------------------------------

  ProjectState.prototype.load = function () {
    const saved = Storage.get(STORAGE_KEY, null);
    if (saved && Array.isArray(saved.columns)) {
      this.project = Object.assign(defaultProject(), saved.project);
      this.columns = saved.columns;
      this.columns.forEach((column) => {
        if (column && column.type) { if (!column.typeDefinitionId) column.typeDefinitionId = `column.${column.type}`; if (!column.profileType) column.profileType = column.type; }
      });
      this.selectedId = saved.selectedId || (this.columns[0] && this.columns[0].id) || null;
      this.selectedColumnInstanceId = saved.selectedColumnInstanceId || null;
    } else {
      this._seedSampleProject();
      this.selectedColumnInstanceId = null;
    }
    // Staircases: restore, or seed one sample the first time the module exists
    if (saved && Array.isArray(saved.stairs)) {
      this.stairs = saved.stairs.map((s) => global.App.StairModel.normalizeStair(s));
      this.selectedStairId = saved.selectedStairId || (this.stairs[0] && this.stairs[0].id) || null;
    } else {
      this._seedSampleStairs();
    }
    this.buildingModel = global.App.BuildingModel.normalizeModel(saved && saved.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    const selectedPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedColumnInstanceId);
    if (!selectedPhysical || !selectedPhysical.designLinks || selectedPhysical.designLinks.column !== this.selectedId) this.selectedColumnInstanceId = null;
    this.activeModule = (saved && ['stair', 'building'].includes(saved.activeModule)) ? saved.activeModule : 'column';
    bus.emit('state:loaded', this.snapshot());
  };

  ProjectState.prototype._seedSampleProject = function () {
    // A couple of realistic starter columns so the app is never a blank
    // void on first run — demonstrates the data model without being fake
    // "demo" logic baked into calculations.
    const c1 = createColumn({ name: 'C1', type: 'rectangle', quantity: 12 });
    const c2 = createColumn({
      name: 'C2', type: 'square', quantity: 8,
      bars: [
        { id: global.App.ColumnModel.nextId(), diameter: 20, count: 4, placement: 'corner', manualPositions: null },
        { id: global.App.ColumnModel.nextId(), diameter: 16, count: 4, placement: 'middle', manualPositions: null },
      ],
    });
    this.columns = [c1, c2];
    this.selectedId = c1.id;
  };

  ProjectState.prototype._seedSampleStairs = function () {
    const S = global.App.StairModel;
    const s1 = S.createStair({ name: 'S1', type: 'dogleg', quantity: 2, story: 'GF → FF' });
    this.stairs = [s1];
    this.selectedStairId = s1.id;
  };

  ProjectState.prototype._scheduleSave = function () {
    this._dirty = true;
    bus.emit('state:dirty', true);
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      Storage.set(STORAGE_KEY, {
        project: this.project,
        columns: this.columns,
        selectedId: this.selectedId,
        selectedColumnInstanceId: this.selectedColumnInstanceId,
        stairs: this.stairs,
        selectedStairId: this.selectedStairId,
        activeModule: this.activeModule,
        buildingModel: this.buildingModel,
      });
      this._dirty = false;
      bus.emit('state:saved', { at: Date.now() });
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  // ---- undo / redo ---------------------------------------------------

  ProjectState.prototype._historySnapshot = function () {
    return JSON.stringify({
      columns: this.columns, selectedId: this.selectedId, selectedColumnInstanceId: this.selectedColumnInstanceId,
      stairs: this.stairs, selectedStairId: this.selectedStairId,
      buildingModel: this.buildingModel,
    });
  };

  ProjectState.prototype._restoreSnapshot = function (data) {
    this.columns = data.columns;
    this.selectedId = data.selectedId;
    this.selectedColumnInstanceId = data.selectedColumnInstanceId || null;
    if (Array.isArray(data.stairs)) {
      this.stairs = data.stairs;
      this.selectedStairId = data.selectedStairId;
    }
    if (data.buildingModel) this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
  };

  ProjectState.prototype._pushHistory = function () {
    this._undoStack.push(this._historySnapshot());
    if (this._undoStack.length > MAX_HISTORY) this._undoStack.shift();
    this._redoStack.length = 0;
  };

  ProjectState.prototype.undo = function () {
    if (!this._undoStack.length) return;
    this._redoStack.push(this._historySnapshot());
    this._restoreSnapshot(JSON.parse(this._undoStack.pop()));
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.redo = function () {
    if (!this._redoStack.length) return;
    this._undoStack.push(this._historySnapshot());
    this._restoreSnapshot(JSON.parse(this._redoStack.pop()));
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.canUndo = function () { return this._undoStack.length > 0; };
  ProjectState.prototype.canRedo = function () { return this._redoStack.length > 0; };

  // ---- column CRUD ---------------------------------------------------

  ProjectState.prototype.addColumn = function (partial = {}) {
    this._pushHistory();
    const name = partial.name || suggestName(this.columns);
    const col = createColumn(Object.assign({}, partial, { name }));
    this.columns.push(col);
    this.selectedId = col.id;
    this.selectedColumnInstanceId = null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('column:added', col);
    return col;
  };

  ProjectState.prototype.duplicateColumn = function (id) {
    const src = this.getColumn(id);
    if (!src) return null;
    this._pushHistory();
    const copy = cloneColumn(src);
    copy.id = global.App.ColumnModel.nextId();
    copy.name = suggestName(this.columns);
    copy.createdAt = Date.now();
    this.columns.splice(this.columns.indexOf(src) + 1, 0, copy);
    this.selectedId = copy.id;
    this.selectedColumnInstanceId = null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    return copy;
  };

  ProjectState.prototype.deleteColumn = function (id) {
    const idx = this.columns.findIndex((c) => c.id === id);
    if (idx === -1) return;
    this._pushHistory();
    this.columns.splice(idx, 1);
    // Deleting a schedule definition never deletes physical model geometry.
    // Its instances become unassigned so they can be linked to another type.
    let unlinked = false;
    (this.buildingModel.physicalElements || []).forEach((element) => {
      if (element.type === 'column' && element.designLinks && element.designLinks.column === id) {
        element.designLinks.column = null;
        unlinked = true;
      }
    });
    if (this.selectedId === id) {
      const fallback = this.columns[idx] || this.columns[idx - 1];
      this.selectedId = fallback ? fallback.id : null;
      this.selectedColumnInstanceId = null;
    }
    if (unlinked) {
      this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
      if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
      this.buildingModel.analytical.status = 'stale';
      bus.emit('building:changed', this.buildingModel);
    }
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.updateColumn = function (id, patch, opts = {}) {
    const col = this.getColumn(id);
    if (!col) return;
    if (!opts.skipHistory) this._pushHistory();
    Object.keys(patch).forEach((key) => {
      const val = patch[key];
      if (val && typeof val === 'object' && !Array.isArray(val) && col[key] && typeof col[key] === 'object') {
        Object.assign(col[key], val);
      } else {
        col[key] = val;
      }
    });
    if (col.type) { col.typeDefinitionId = `column.${col.type}`; col.profileType = col.type; }
    const linkedInstances = (this.buildingModel.physicalElements || []).filter((element) =>
      element.type === 'column' && element.designLinks && element.designLinks.column === col.id);
    let physicalGeometryChanged = false;
    if (linkedInstances.length && (Object.prototype.hasOwnProperty.call(patch, 'type') || Object.prototype.hasOwnProperty.call(patch, 'geometry'))) {
      const envelope = columnSectionEnvelope(col);
      if (envelope) linkedInstances.forEach((element) => {
        if (Number(element.width) !== envelope.width || Number(element.depth) !== envelope.depth || element.profileType !== col.type) {
          element.width = envelope.width;
          element.depth = envelope.depth;
          physicalGeometryChanged = true;
        }
        element.profileType = col.type;
        element.typeDefinitionId = `column.${col.type}`;
        element.sectionParameters = Object.assign({}, col.geometry || {});
        if (global.App.StructuralTypes) global.App.StructuralTypes.applyToElement(element, 'column', element.typeDefinitionId, true);
      });
    }
    // Refresh registry-derived display names/type references on every schedule
    // update (including a C1 -> C1A rename), not only when section dimensions change.
    if (linkedInstances.length && global.App.StructuralRegistry) {
      if (physicalGeometryChanged) this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
      global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
      if (physicalGeometryChanged || Object.prototype.hasOwnProperty.call(patch, 'type') || Object.prototype.hasOwnProperty.call(patch, 'geometry')) {
        this.buildingModel.analytical.status = 'stale';
        bus.emit('building:changed', this.buildingModel);
      }
    }
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('column:updated', col);
  };

  ProjectState.prototype.getColumn = function (id) {
    return this.columns.find((c) => c.id === id) || null;
  };

  ProjectState.prototype.selectColumn = function (id) {
    this.selectedId = id;
    this.selectedColumnInstanceId = null;
    this._scheduleSave();
    bus.emit('state:selected', id);
    bus.emit('column:instance-selected', null);
  };

  ProjectState.prototype.getSelected = function () {
    return this.selectedId ? this.getColumn(this.selectedId) : null;
  };

  ProjectState.prototype.getColumnInstances = function (columnDefinitionId) {
    return (this.buildingModel.physicalElements || [])
      .filter((element) => element.type === 'column' && element.designLinks && element.designLinks.column === columnDefinitionId)
      .slice()
      .sort((a, b) => {
        const position = (element) => global.App.StructuralRegistry
          ? global.App.StructuralRegistry.gridPositionName(this.buildingModel, element) : '';
        return position(a).localeCompare(position(b), undefined, { numeric: true }) || (Number(a.x) - Number(b.x)) || (Number(a.y) - Number(b.y));
      });
  };

  ProjectState.prototype.getUnlinkedBuildingColumns = function () {
    return (this.buildingModel.physicalElements || []).filter((element) =>
      element.type === 'column' && !(element.designLinks && element.designLinks.column));
  };

  ProjectState.prototype.selectColumnInstance = function (definitionId, physicalElementId) {
    const definition = this.getColumn(definitionId);
    const element = (this.buildingModel.physicalElements || []).find((item) => item.id === physicalElementId);
    if (!definition || !element || element.type !== 'column' || !element.designLinks || element.designLinks.column !== definitionId) return false;
    this.selectedId = definitionId;
    this.selectedColumnInstanceId = physicalElementId;
    this._scheduleSave();
    bus.emit('state:selected', definitionId);
    bus.emit('column:instance-selected', { definitionId, physicalElementId });
    return true;
  };

  ProjectState.prototype.linkBuildingColumn = function (definitionId, physicalElementId) {
    const definition = this.getColumn(definitionId);
    const element = (this.buildingModel.physicalElements || []).find((item) => item.id === physicalElementId);
    if (!definition) throw new Error('Select a valid column schedule type first.');
    if (!element || element.type !== 'column') throw new Error('Choose a physical column from the 3D building model.');
    if (element.designLinks && element.designLinks.column && element.designLinks.column !== definitionId) {
      const current = this.getColumn(element.designLinks.column);
      throw new Error(`This model column is already linked to ${current ? current.name : 'another type'}. Unlink it first.`);
    }
    this._pushHistory();
    element.designLinks = element.designLinks || {};
    element.designLinks.column = definitionId;
    element.profileType = definition.type || 'rectangle';
    element.typeDefinitionId = `column.${element.profileType}`;
    element.sectionParameters = Object.assign({}, definition.geometry || {});
    if (global.App.StructuralTypes) global.App.StructuralTypes.applyToElement(element, 'column', element.typeDefinitionId, true);
    const envelope = columnSectionEnvelope(definition);
    if (envelope) {
      element.width = envelope.width;
      element.depth = envelope.depth;
    }
    // Loads/results belong to the individual physical instance, not to the
    // shared design definition. This keeps C1-A1 and C1-B2 independent.
    if (!element.instanceLoads || typeof element.instanceLoads !== 'object') {
      element.instanceLoads = { cases: [], results: null, status: 'not-calculated' };
    }
    if (!Array.isArray(element.instanceLoads.cases)) element.instanceLoads.cases = [];
    this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    this.buildingModel.analytical.status = 'stale';
    this.selectedId = definitionId;
    this.selectedColumnInstanceId = physicalElementId;
    this._scheduleSave();
    bus.emit('building:changed', this.buildingModel);
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:selected', definitionId);
    bus.emit('column:instance-selected', { definitionId, physicalElementId });
    bus.emit('column:linked', { definitionId, physicalElementId });
    return element;
  };

  ProjectState.prototype.unlinkBuildingColumn = function (definitionId, physicalElementId) {
    const element = (this.buildingModel.physicalElements || []).find((item) => item.id === physicalElementId);
    if (!element || element.type !== 'column' || !element.designLinks || element.designLinks.column !== definitionId) return false;
    this._pushHistory();
    element.designLinks.column = null;
    this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    this.buildingModel.analytical.status = 'stale';
    if (this.selectedColumnInstanceId === physicalElementId) this.selectedColumnInstanceId = null;
    this._scheduleSave();
    bus.emit('building:changed', this.buildingModel);
    bus.emit('state:changed', this.snapshot());
    bus.emit('column:instance-selected', null);
    bus.emit('column:unlinked', { definitionId, physicalElementId });
    return true;
  };

  ProjectState.prototype.setSearch = function (term) {
    this.searchTerm = term || '';
    bus.emit('state:search', this.searchTerm);
  };

  ProjectState.prototype.getFilteredColumns = function () {
    const term = this.searchTerm.trim().toLowerCase();
    if (!term) return this.columns;
    return this.columns.filter((c) => {
      if (c.name.toLowerCase().includes(term) || c.type.toLowerCase().includes(term) || (c.story || '').toLowerCase().includes(term)) return true;
      return this.getColumnInstances(c.id).some((element) => {
        const pos = global.App.StructuralRegistry ? global.App.StructuralRegistry.gridPositionName(this.buildingModel, element) : '';
        const label = global.App.StructuralRegistry ? global.App.StructuralRegistry.instanceName(this.buildingModel, c.name, element) : `${c.name} ${pos}`;
        return `${pos} ${label} ${element.name || ''}`.toLowerCase().includes(term);
      });
    });
  };

  // ---- staircase CRUD ------------------------------------------------

  ProjectState.prototype.setModule = function (name) {
    const next = ['stair', 'building'].includes(name) ? name : 'column';
    if (this.activeModule === next) return;
    this.activeModule = next;
    this._scheduleSave();
    bus.emit('module:changed', next);
  };

  ProjectState.prototype.addStair = function (partial = {}) {
    const S = global.App.StairModel;
    this._pushHistory();
    const name = partial.name || S.suggestName(this.stairs);
    const st = S.createStair(Object.assign({}, partial, { name }));
    this.stairs.push(st);
    this.selectedStairId = st.id;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('stair:added', st);
    return st;
  };

  ProjectState.prototype.duplicateStair = function (id) {
    const S = global.App.StairModel;
    const src = this.getStair(id);
    if (!src) return null;
    this._pushHistory();
    const copy = S.cloneStair(src);
    copy.id = S.nextId();
    copy.name = S.suggestName(this.stairs);
    copy.createdAt = Date.now();
    this.stairs.splice(this.stairs.indexOf(src) + 1, 0, copy);
    this.selectedStairId = copy.id;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    return copy;
  };

  ProjectState.prototype.deleteStair = function (id) {
    const idx = this.stairs.findIndex((s) => s.id === id);
    if (idx === -1) return;
    this._pushHistory();
    this.stairs.splice(idx, 1);
    if (this.selectedStairId === id) {
      const fallback = this.stairs[idx] || this.stairs[idx - 1];
      this.selectedStairId = fallback ? fallback.id : null;
    }
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.updateStair = function (id, patch, opts = {}) {
    const st = this.getStair(id);
    if (!st) return;
    if (!opts.skipHistory) this._pushHistory();
    Object.keys(patch).forEach((key) => {
      const val = patch[key];
      if (val && typeof val === 'object' && !Array.isArray(val) && st[key] && typeof st[key] === 'object') {
        Object.assign(st[key], val);
      } else {
        st[key] = val;
      }
    });
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('stair:updated', st);
  };

  ProjectState.prototype.getStair = function (id) {
    return this.stairs.find((s) => s.id === id) || null;
  };

  ProjectState.prototype.selectStair = function (id) {
    this.selectedStairId = id;
    this._scheduleSave();
    bus.emit('stair:selected', id);
  };

  ProjectState.prototype.getSelectedStair = function () {
    return this.selectedStairId ? this.getStair(this.selectedStairId) : null;
  };

  ProjectState.prototype.setStairSearch = function (term) {
    this.stairSearchTerm = term || '';
    bus.emit('stair:search', this.stairSearchTerm);
  };

  ProjectState.prototype.getFilteredStairs = function () {
    const term = this.stairSearchTerm.trim().toLowerCase();
    if (!term) return this.stairs;
    const types = global.App.StairTypes;
    return this.stairs.filter((s) =>
      s.name.toLowerCase().includes(term) ||
      s.type.toLowerCase().includes(term) ||
      ((types[s.type] && types[s.type].label) || '').toLowerCase().includes(term) ||
      (s.story || '').toLowerCase().includes(term)
    );
  };

  ProjectState.prototype.getStairSummary = function () {
    return {
      totalStairs: this.stairs.length,
      totalQuantity: this.stairs.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0),
    };
  };


  // ---- unified building model ----------------------------------------

  ProjectState.prototype.updateBuildingModel = function (mutator, opts = {}) {
    if (typeof mutator !== 'function') throw new TypeError('Building model update requires a mutator function.');
    if (!opts.skipHistory) this._pushHistory();
    const beforeSections = new Map((this.buildingModel.physicalElements || []).map((element) => [element.id, {
      family: element.type, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null,
      geometry: JSON.stringify({ width: element.width, depth: element.depth, thickness: element.thickness, widthX: element.widthX, widthY: element.widthY }),
      parameters: JSON.stringify(element.sectionParameters || {}),
    }]));
    mutator(this.buildingModel);
    if (global.App.StructuralTypes) (this.buildingModel.physicalElements || []).forEach((element) => {
      const previous = beforeSections.get(element.id);
      if (!previous || previous.family !== element.type) return;
      const geometryNow = JSON.stringify({ width: element.width, depth: element.depth, thickness: element.thickness, widthX: element.widthX, widthY: element.widthY });
      const parametersNow = JSON.stringify(element.sectionParameters || {});
      const geometryChanged = geometryNow !== previous.geometry;
      const parametersChanged = parametersNow !== previous.parameters;
      const profileChanged = previous.typeDefinitionId !== (element.typeDefinitionId || null) || previous.profileType !== (element.profileType || null);
      if (profileChanged && !parametersChanged) global.App.StructuralTypes.applyToElement(element, element.type, element.typeDefinitionId || element.profileType, false);
      else if (parametersChanged || profileChanged) global.App.StructuralTypes.applyToElement(element, element.type, element.typeDefinitionId || element.profileType, true);
      else if (geometryChanged) global.App.StructuralTypes.syncFromGeometry(element);
    });
    this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    if (!opts.keepAnalytical) this.buildingModel.analytical.status = 'stale';
    this._scheduleSave();
    bus.emit('building:changed', this.buildingModel);
    bus.emit('state:changed', this.snapshot());
    return this.buildingModel;
  };

  ProjectState.prototype.selectBuildingElement = function (id) {
    this.buildingModel.selectedElementId = id || null;
    bus.emit('building:selected', this.buildingModel.selectedElementId);
  };

  ProjectState.prototype.setBuildingViewMode = function (mode) {
    if (!['physical', 'analytical', 'overlay'].includes(mode)) return;
    if (this.buildingModel.viewMode === mode) return;
    this.buildingModel.viewMode = mode;
    this._scheduleSave();
    bus.emit('building:view-changed', mode);
  };

  ProjectState.prototype.addBuildingElement = function (type, data) {
    const element = global.App.BuildingModel.createElement(type, data);
    this.updateBuildingModel((model) => {
      model.physicalElements.push(element);
      model.selectedElementId = element.id;
    });
    bus.emit('building:element-added', element);
    return element;
  };

  ProjectState.prototype.deleteBuildingElement = function (id) {
    const exists = this.buildingModel.physicalElements.some((element) => element.id === id);
    if (!exists) return false;
    this.updateBuildingModel((model) => {
      model.physicalElements = model.physicalElements.filter((element) => element.id !== id);
      model.selectedElementId = null;
    });
    if (this.selectedColumnInstanceId === id) {
      this.selectedColumnInstanceId = null;
      bus.emit('column:instance-selected', null);
    }
    return true;
  };

  ProjectState.prototype.generateBuildingAnalytical = function () {
    this._pushHistory();
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    this.buildingModel.analytical = global.App.BuildingModel.generateAnalytical(this.buildingModel);
    this.buildingModel.analytical.sourceRevision = this.buildingModel.revision;
    this._scheduleSave();
    bus.emit('building:analytical-generated', this.buildingModel.analytical);
    bus.emit('building:changed', this.buildingModel);
    bus.emit('state:changed', this.snapshot());
    return this.buildingModel.analytical;
  };

  ProjectState.prototype.getBuildingSummary = function () {
    const elements = this.buildingModel.physicalElements || [];
    return {
      columns: elements.filter((e) => e.type === 'column').length,
      beams: elements.filter((e) => e.type === 'beam').length,
      slabs: elements.filter((e) => e.type === 'slab').length,
      nodes: (this.buildingModel.analytical.nodes || []).length,
      members: (this.buildingModel.analytical.members || []).length,
      shells: (this.buildingModel.analytical.shells || []).length,
      walls: elements.filter((e) => e.type === 'wall').length,
      footings: elements.filter((e) => e.type === 'footing').length,
      foundations: (this.buildingModel.analytical.foundations || []).length,
    };
  };

  // ---- project-level summary (basic counts only — Phase 6 owns the
  // engineering totals: steel weight, concrete volume, cost, etc.) ------

  ProjectState.prototype.getSummary = function () {
    const totalColumns = this.columns.length;
    const totalQuantity = this.columns.reduce((sum, c) => sum + (Number(c.quantity) || 0), 0);
    return { totalColumns, totalQuantity };
  };

  // ---- project lifecycle ----------------------------------------------

  /**
   * Replace the active project with a new blank or template-backed project.
   * The caller is responsible for the explicit user confirmation in the UI.
   * All schedules, physical elements, selections and history are replaced as
   * one operation, then the normal autosave/event pipeline is used.
   */
  ProjectState.prototype.createNewProject = function (data = {}) {
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = null;
    this._undoStack.length = 0;
    this._redoStack.length = 0;
    this._dirty = false;

    const source = data && typeof data === 'object' ? data : {};
    this.project = Object.assign(defaultProject(), source.project || {});
    this.project.name = String(this.project.name || 'Untitled Project').trim().slice(0, 100) || 'Untitled Project';
    this.columns = Array.isArray(source.columns) ? source.columns : [];
    this.columns.forEach((column) => {
      if (column && column.type) {
        if (!column.typeDefinitionId) column.typeDefinitionId = `column.${column.type}`;
        if (!column.profileType) column.profileType = column.type;
      }
    });
    this.selectedId = (this.columns[0] && this.columns[0].id) || null;
    this.selectedColumnInstanceId = null;
    this.searchTerm = '';

    this.stairs = Array.isArray(source.stairs)
      ? source.stairs.map((stair) => global.App.StairModel.normalizeStair(stair))
      : [];
    this.selectedStairId = (this.stairs[0] && this.stairs[0].id) || null;
    this.stairSearchTerm = '';

    this.buildingModel = global.App.BuildingModel.normalizeModel(source.buildingModel || global.App.BuildingModel.createDefaultModel());
    this.activeModule = 'building';
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });

    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:loaded', this.snapshot());
    bus.emit('state:imported');
    bus.emit('project:renamed', this.project.name);
    bus.emit('module:changed', this.activeModule);
    return this.snapshot();
  };

  // ---- import / export ------------------------------------------------

  ProjectState.prototype.exportJSON = function () {
    return JSON.stringify({ schemaVersion: 3, project: this.project, columns: this.columns, selectedId: this.selectedId, selectedColumnInstanceId: this.selectedColumnInstanceId, stairs: this.stairs, buildingModel: this.buildingModel }, null, 2);
  };

  ProjectState.prototype.importJSON = function (text) {
    const data = JSON.parse(text);
    if (!data || (!Array.isArray(data.columns) && !Array.isArray(data.stairs) && !data.buildingModel)) throw new Error('Invalid project file: expected columns, stairs, or buildingModel data.');
    this._pushHistory();
    this.project = Object.assign(defaultProject(), data.project || {});
    this.columns = Array.isArray(data.columns) ? data.columns : [];
    this.columns.forEach((column) => { if (column && column.type) { if (!column.typeDefinitionId) column.typeDefinitionId = `column.${column.type}`; if (!column.profileType) column.profileType = column.type; } });
    this.selectedId = (this.columns[0] && this.columns[0].id) || null;
    this.selectedColumnInstanceId = null;
    this.stairs = Array.isArray(data.stairs) ? data.stairs.map((st) => global.App.StairModel.normalizeStair(st)) : [];
    this.selectedStairId = (this.stairs[0] && this.stairs[0].id) || null;
    this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns });
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:imported');
  };

  ProjectState.prototype.snapshot = function () {
    return {
      project: this.project, columns: this.columns, selectedId: this.selectedId, selectedColumnInstanceId: this.selectedColumnInstanceId,
      stairs: this.stairs, selectedStairId: this.selectedStairId,
      buildingModel: this.buildingModel,
    };
  };

  global.App = global.App || {};
  global.App.state = new ProjectState();
})(window);
