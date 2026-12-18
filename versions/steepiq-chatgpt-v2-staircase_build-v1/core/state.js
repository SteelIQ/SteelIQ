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
      // Costing is driven by the separate Price Library. Keep legacy fields
      // nullable for old project-file compatibility; no default market rate.
      steelRatePerKg: null,
      concreteRatePerM3: null,
      maxAggregateSizeMm: 20,
      exposureClass: 'moderate',
      priceSnapshots: [],
    };
  }

  function ProjectState() {
    this.project = defaultProject();
    this.columns = [];
    this.selectedId = null;
    this.staircases = [];
    this.selectedStaircaseId = null;
    this.searchTerm = '';
    this._undoStack = [];
    this._redoStack = [];
    this._saveTimer = null;
    this._dirty = false;
  }

  // ---- persistence -------------------------------------------------

  ProjectState.prototype.load = function () {
    const saved = Storage.get(STORAGE_KEY, null);
    if (saved && (Array.isArray(saved.columns) || Array.isArray(saved.staircases))) {
      this.project = Object.assign(defaultProject(), saved.project);
      if (!Array.isArray(this.project.priceSnapshots)) this.project.priceSnapshots = [];
      this.columns = Array.isArray(saved.columns) ? saved.columns : [];
      this.selectedId = saved.selectedId || (this.columns[0] && this.columns[0].id) || null;
      this.staircases = (Array.isArray(saved.staircases) ? saved.staircases : []).map((item) => global.App.StaircaseModel ? global.App.StaircaseModel.normalize(item) : item);
      this.selectedStaircaseId = saved.selectedStaircaseId || (this.staircases[0] && this.staircases[0].id) || null;
    } else {
      this._seedSampleProject();
    }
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
    this.staircases = [];
    this.selectedStaircaseId = null;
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
        staircases: this.staircases,
        selectedStaircaseId: this.selectedStaircaseId,
      });
      this._dirty = false;
      bus.emit('state:saved', { at: Date.now() });
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  // ---- undo / redo ---------------------------------------------------

  ProjectState.prototype._pushHistory = function () {
    this._undoStack.push(JSON.stringify({ columns: this.columns, selectedId: this.selectedId, staircases: this.staircases, selectedStaircaseId: this.selectedStaircaseId }));
    if (this._undoStack.length > MAX_HISTORY) this._undoStack.shift();
    this._redoStack.length = 0;
  };

  ProjectState.prototype.undo = function () {
    if (!this._undoStack.length) return;
    this._redoStack.push(JSON.stringify({ columns: this.columns, selectedId: this.selectedId, staircases: this.staircases, selectedStaircaseId: this.selectedStaircaseId }));
    const prev = JSON.parse(this._undoStack.pop());
    this.columns = prev.columns;
    this.selectedId = prev.selectedId;
    this.staircases = prev.staircases || [];
    this.selectedStaircaseId = prev.selectedStaircaseId || null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.redo = function () {
    if (!this._redoStack.length) return;
    this._undoStack.push(JSON.stringify({ columns: this.columns, selectedId: this.selectedId, staircases: this.staircases, selectedStaircaseId: this.selectedStaircaseId }));
    const next = JSON.parse(this._redoStack.pop());
    this.columns = next.columns;
    this.selectedId = next.selectedId;
    this.staircases = next.staircases || [];
    this.selectedStaircaseId = next.selectedStaircaseId || null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
  };

  ProjectState.prototype.canUndo = function () { return this._undoStack.length > 0; };
  ProjectState.prototype.canRedo = function () { return this._redoStack.length > 0; };

  // ---- column CRUD ---------------------------------------------------

  ProjectState.prototype.addColumn = function (partial = {}) {
    this._pushHistory();
    const name = partial.name || suggestName(this.columns);
    const col = createColumn(Object.assign({ designCode: this.project.designCode || global.App.DESIGN_CODES[0] }, partial, { name }));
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


  // ---- staircase CRUD -------------------------------------------------

  ProjectState.prototype.addStaircase = function (partial = {}) {
    if (!global.App.StaircaseModel) throw new Error('Staircase model is not loaded.');
    this._pushHistory();
    const used = new Set(this.staircases.map((x) => x.name));
    let index = 1;
    while (used.has(`ST${index}`)) index += 1;
    const stair = global.App.StaircaseModel.createStaircase(Object.assign({ name: `ST${index}`, designCode: this.project.designCode || global.App.DESIGN_CODES[0] }, partial));
    this.staircases.push(stair);
    this.selectedStaircaseId = stair.id;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('staircase:added', stair);
    bus.emit('staircase:selected', stair.id);
    return stair;
  };

  ProjectState.prototype.updateStaircase = function (id, patch, opts = {}) {
    const stair = this.getStaircase(id);
    if (!stair) return null;
    if (!opts.skipHistory) this._pushHistory();
    Object.keys(patch || {}).forEach((key) => {
      const val = patch[key];
      if (val && typeof val === 'object' && !Array.isArray(val) && stair[key] && typeof stair[key] === 'object') stair[key] = Object.assign({}, stair[key], val);
      else stair[key] = val;
    });
    stair.updatedAt = Date.now();
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('staircase:updated', stair);
    return stair;
  };

  ProjectState.prototype.deleteStaircase = function (id) {
    const index = this.staircases.findIndex((x) => x.id === id);
    if (index < 0) return;
    this._pushHistory();
    this.staircases.splice(index, 1);
    if (this.selectedStaircaseId === id) this.selectedStaircaseId = (this.staircases[index] || this.staircases[index - 1] || {}).id || null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('staircase:deleted', id);
    bus.emit('staircase:selected', this.selectedStaircaseId);
  };

  ProjectState.prototype.getStaircase = function (id) {
    return this.staircases.find((x) => x.id === id) || null;
  };

  ProjectState.prototype.getSelectedStaircase = function () {
    return this.selectedStaircaseId ? this.getStaircase(this.selectedStaircaseId) : null;
  };

  ProjectState.prototype.selectStaircase = function (id) {
    if (id && !this.getStaircase(id)) return;
    this.selectedStaircaseId = id || null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('staircase:selected', this.selectedStaircaseId);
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
    return JSON.stringify({ project: this.project, columns: this.columns, staircases: this.staircases, selectedStaircaseId: this.selectedStaircaseId }, null, 2);
  };

  ProjectState.prototype.importJSON = function (text) {
    const data = JSON.parse(text);
    if (!data || (!Array.isArray(data.columns) && !Array.isArray(data.staircases))) throw new Error('Invalid project file: expected a columns or staircases array.');
    this._pushHistory();
    this.project = Object.assign(defaultProject(), data.project || {});
    if (!Array.isArray(this.project.priceSnapshots)) this.project.priceSnapshots = [];
    this.columns = Array.isArray(data.columns) ? data.columns : [];
    this.selectedId = (this.columns[0] && this.columns[0].id) || null;
    this.staircases = (Array.isArray(data.staircases) ? data.staircases : []).map((item) => global.App.StaircaseModel ? global.App.StaircaseModel.normalize(item) : item);
    this.selectedStaircaseId = data.selectedStaircaseId || (this.staircases[0] && this.staircases[0].id) || null;
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:imported');
  };

  ProjectState.prototype.snapshot = function () {
    return { project: this.project, columns: this.columns, selectedId: this.selectedId, staircases: this.staircases, selectedStaircaseId: this.selectedStaircaseId };
  };

  global.App = global.App || {};
  global.App.state = new ProjectState();
})(window);
