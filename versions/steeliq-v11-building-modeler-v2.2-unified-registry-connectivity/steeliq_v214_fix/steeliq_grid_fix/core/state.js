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
    if (saved && Array.isArray(saved.columns) && saved.columns.length) {
      this.project = Object.assign(defaultProject(), saved.project);
      this.columns = saved.columns;
      this.selectedId = saved.selectedId || (this.columns[0] && this.columns[0].id) || null;
    } else {
      this._seedSampleProject();
    }
    // Staircases: restore, or seed one sample the first time the module exists
    if (saved && Array.isArray(saved.stairs)) {
      this.stairs = saved.stairs.map((s) => global.App.StairModel.normalizeStair(s));
      this.selectedStairId = saved.selectedStairId || (this.stairs[0] && this.stairs[0].id) || null;
    } else {
      this._seedSampleStairs();
    }
    this.buildingModel = global.App.BuildingModel.normalizeModel(saved && saved.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel);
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
      columns: this.columns, selectedId: this.selectedId,
      stairs: this.stairs, selectedStairId: this.selectedStairId,
      buildingModel: this.buildingModel,
    });
  };

  ProjectState.prototype._restoreSnapshot = function (data) {
    this.columns = data.columns;
    this.selectedId = data.selectedId;
    if (Array.isArray(data.stairs)) {
      this.stairs = data.stairs;
      this.selectedStairId = data.selectedStairId;
    }
    if (data.buildingModel) this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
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
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    return copy;
  };

  ProjectState.prototype.deleteColumn = function (id) {
    const idx = this.columns.findIndex((c) => c.id === id);
    if (idx === -1) return;
    this._pushHistory();
    this.columns.splice(idx, 1);
    if (this.selectedId === id) {
      const fallback = this.columns[idx] || this.columns[idx - 1];
      this.selectedId = fallback ? fallback.id : null;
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
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('column:updated', col);
  };

  ProjectState.prototype.getColumn = function (id) {
    return this.columns.find((c) => c.id === id) || null;
  };

  ProjectState.prototype.selectColumn = function (id) {
    this.selectedId = id;
    bus.emit('state:selected', id);
  };

  ProjectState.prototype.getSelected = function () {
    return this.selectedId ? this.getColumn(this.selectedId) : null;
  };

  ProjectState.prototype.setSearch = function (term) {
    this.searchTerm = term || '';
    bus.emit('state:search', this.searchTerm);
  };

  ProjectState.prototype.getFilteredColumns = function () {
    const term = this.searchTerm.trim().toLowerCase();
    if (!term) return this.columns;
    return this.columns.filter((c) =>
      c.name.toLowerCase().includes(term) ||
      c.type.toLowerCase().includes(term) ||
      (c.story || '').toLowerCase().includes(term)
    );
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
    mutator(this.buildingModel);
    this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel);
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
    return true;
  };

  ProjectState.prototype.generateBuildingAnalytical = function () {
    this._pushHistory();
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel);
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

  // ---- import / export ------------------------------------------------

  ProjectState.prototype.exportJSON = function () {
    return JSON.stringify({ schemaVersion: 2, project: this.project, columns: this.columns, stairs: this.stairs, buildingModel: this.buildingModel }, null, 2);
  };

  ProjectState.prototype.importJSON = function (text) {
    const data = JSON.parse(text);
    if (!data || (!Array.isArray(data.columns) && !Array.isArray(data.stairs) && !data.buildingModel)) throw new Error('Invalid project file: expected columns, stairs, or buildingModel data.');
    this._pushHistory();
    this.project = Object.assign(defaultProject(), data.project || {});
    this.columns = Array.isArray(data.columns) ? data.columns : [];
    this.selectedId = (this.columns[0] && this.columns[0].id) || null;
    this.stairs = Array.isArray(data.stairs) ? data.stairs.map((st) => global.App.StairModel.normalizeStair(st)) : [];
    this.selectedStairId = (this.stairs[0] && this.stairs[0].id) || null;
    this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:imported');
  };

  ProjectState.prototype.snapshot = function () {
    return {
      project: this.project, columns: this.columns, selectedId: this.selectedId,
      stairs: this.stairs, selectedStairId: this.selectedStairId,
      buildingModel: this.buildingModel,
    };
  };

  global.App = global.App || {};
  global.App.state = new ProjectState();
})(window);
