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
    this.beams = [];
    this.selectedBeamId = null;
    this.selectedBeamInstanceId = null;
    this.beamSearchTerm = '';
    this.footings = [];
    this.selectedFootingId = null;
    this.selectedFootingInstanceId = null;
    this.footingSearchTerm = '';
    this.slabs = [];
    this.selectedSlabId = null;
    this.selectedSlabInstanceId = null;
    this.slabSearchTerm = '';
    this.walls = [];
    this.selectedWallId = null;
    this.selectedWallInstanceId = null;
    this.wallSearchTerm = '';
    // Staircase module — same CRUD / undo / autosave plumbing as columns.
    this.stairs = [];
    this.selectedStairId = null;
    this.stairSearchTerm = '';
    this.activeModule = 'column'; // column | stair | building | beam | footing | slab | wall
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
    this.beams = saved && Array.isArray(saved.beams) ? saved.beams.map((b) => global.App.BeamModel.normalizeBeam(b)) : [];
    this.selectedBeamId = saved && saved.selectedBeamId && this.beams.some((b) => b.id === saved.selectedBeamId)
      ? saved.selectedBeamId : (this.beams[0] && this.beams[0].id) || null;
    this.selectedBeamInstanceId = saved && saved.selectedBeamInstanceId || null;
    this.beamSearchTerm = '';
    this.footings = saved && Array.isArray(saved.footings) ? saved.footings.map((f) => global.App.FootingModel.normalizeFooting(f)) : [];
    this.selectedFootingId = saved && saved.selectedFootingId && this.footings.some((f) => f.id === saved.selectedFootingId) ? saved.selectedFootingId : (this.footings[0] && this.footings[0].id) || null;
    this.selectedFootingInstanceId = saved && saved.selectedFootingInstanceId || null;
    this.footingSearchTerm = '';
    this.slabs = saved && Array.isArray(saved.slabs) ? saved.slabs.map((slab) => global.App.SlabModel.normalizeSlab(slab)) : [];
    this.selectedSlabId = saved && saved.selectedSlabId && this.slabs.some((slab) => slab.id === saved.selectedSlabId) ? saved.selectedSlabId : (this.slabs[0] && this.slabs[0].id) || null;
    this.selectedSlabInstanceId = saved && saved.selectedSlabInstanceId || null;
    this.slabSearchTerm = '';
    this.walls = saved && Array.isArray(saved.walls) ? saved.walls.map((w) => global.App.WallModel.normalizeWall(w)) : [];
    this.selectedWallId = saved && saved.selectedWallId && this.walls.some((w) => w.id === saved.selectedWallId) ? saved.selectedWallId : (this.walls[0] && this.walls[0].id) || null;
    this.selectedWallInstanceId = saved && saved.selectedWallInstanceId || null;
    this.wallSearchTerm = '';
    this.buildingModel = global.App.BuildingModel.normalizeModel(saved && saved.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
    const selectedPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedColumnInstanceId);
    if (!selectedPhysical || !selectedPhysical.designLinks || selectedPhysical.designLinks.column !== this.selectedId) this.selectedColumnInstanceId = null;
    this.activeModule = (saved && ['stair', 'building', 'beam', 'footing', 'slab', 'wall'].includes(saved.activeModule)) ? saved.activeModule : 'column';
    const selectedBeamPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedBeamInstanceId);
    if (!selectedBeamPhysical || !selectedBeamPhysical.designLinks || selectedBeamPhysical.designLinks.beam !== this.selectedBeamId) this.selectedBeamInstanceId = null;
    const selectedFootingPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedFootingInstanceId);
    if (!selectedFootingPhysical || !selectedFootingPhysical.designLinks || selectedFootingPhysical.designLinks.footing !== this.selectedFootingId) this.selectedFootingInstanceId = null;
    const selectedSlabPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedSlabInstanceId);
    if (!selectedSlabPhysical || !selectedSlabPhysical.designLinks || selectedSlabPhysical.designLinks.slab !== this.selectedSlabId) this.selectedSlabInstanceId = null;
    const selectedWallPhysical = (this.buildingModel.physicalElements || []).find((e) => e.id === this.selectedWallInstanceId);
    if (!selectedWallPhysical || !selectedWallPhysical.designLinks || selectedWallPhysical.designLinks.wall !== this.selectedWallId) this.selectedWallInstanceId = null;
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
        beams: this.beams, selectedBeamId: this.selectedBeamId, selectedBeamInstanceId: this.selectedBeamInstanceId,
        footings: this.footings, selectedFootingId: this.selectedFootingId, selectedFootingInstanceId: this.selectedFootingInstanceId,
        slabs: this.slabs, selectedSlabId: this.selectedSlabId, selectedSlabInstanceId: this.selectedSlabInstanceId,
        walls: this.walls, selectedWallId: this.selectedWallId, selectedWallInstanceId: this.selectedWallInstanceId,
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
      beams: this.beams, selectedBeamId: this.selectedBeamId, selectedBeamInstanceId: this.selectedBeamInstanceId,
      footings: this.footings, selectedFootingId: this.selectedFootingId, selectedFootingInstanceId: this.selectedFootingInstanceId,
      slabs: this.slabs, selectedSlabId: this.selectedSlabId, selectedSlabInstanceId: this.selectedSlabInstanceId,
      walls: this.walls, selectedWallId: this.selectedWallId, selectedWallInstanceId: this.selectedWallInstanceId,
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
    if (Array.isArray(data.beams)) { this.beams = data.beams.map((b) => global.App.BeamModel.normalizeBeam(b)); this.selectedBeamId = data.selectedBeamId || null; this.selectedBeamInstanceId = data.selectedBeamInstanceId || null; }
    if (Array.isArray(data.footings)) { this.footings = data.footings.map((f) => global.App.FootingModel.normalizeFooting(f)); this.selectedFootingId = data.selectedFootingId || null; this.selectedFootingInstanceId = data.selectedFootingInstanceId || null; }
    if (Array.isArray(data.slabs)) { this.slabs = data.slabs.map((slab) => global.App.SlabModel.normalizeSlab(slab)); this.selectedSlabId = data.selectedSlabId || null; this.selectedSlabInstanceId = data.selectedSlabInstanceId || null; }
    if (Array.isArray(data.walls)) { this.walls = data.walls.map((wall) => global.App.WallModel.normalizeWall(wall)); this.selectedWallId = data.selectedWallId || null; this.selectedWallInstanceId = data.selectedWallInstanceId || null; }
    if (data.buildingModel) this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
      if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
      global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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


  // ---- beam schedule / physical instance links ----------------------
  ProjectState.prototype.getBeam = function(id) { return this.beams.find((b)=>b.id===id)||null; };
  ProjectState.prototype.getSelectedBeam = function() { return this.selectedBeamId?this.getBeam(this.selectedBeamId):null; };
  ProjectState.prototype.getFilteredBeams = function() {
    const term=this.beamSearchTerm.trim().toLowerCase();
    if(!term)return this.beams;
    return this.beams.filter((b)=>`${b.name} ${b.profileType} ${b.story} ${b.notes}`.toLowerCase().includes(term)||this.getBeamInstances(b.id).some((e)=>global.App.StructuralRegistry.beamGridPositionName(this.buildingModel,e).toLowerCase().includes(term)));
  };
  ProjectState.prototype.setBeamSearch = function(term) { this.beamSearchTerm=term||''; bus.emit('beam:search',this.beamSearchTerm); };
  ProjectState.prototype.addBeam = function(partial={}) {
    const M=global.App.BeamModel; this._pushHistory();
    const beam=M.createBeam(Object.assign({},partial,{name:partial.name||M.suggestName(this.beams)}));
    beam.designCode=this.project.designCode||beam.designCode; this.beams.push(beam); this.selectedBeamId=beam.id; this.selectedBeamInstanceId=null;
    this._scheduleSave(); bus.emit('state:changed',this.snapshot()); bus.emit('beam:added',beam); bus.emit('beam:selected',beam.id); return beam;
  };
  ProjectState.prototype.duplicateBeam = function(id) {
    const src=this.getBeam(id); if(!src)return null; this._pushHistory(); const copy=global.App.BeamModel.cloneBeam(src);
    copy.id=global.App.BeamModel.nextId(); copy.name=global.App.BeamModel.suggestName(this.beams); copy.createdAt=Date.now();
    // A duplicate is a new design definition, never a clone of cached calculations.
    copy.lastAnalysis=null; copy.lastDesign=null; copy.lastBbs=null; copy.lastCalculatedAt=null; copy.instanceResults={}; this.beams.splice(this.beams.indexOf(src)+1,0,copy);
    this.selectedBeamId=copy.id; this.selectedBeamInstanceId=null; this._scheduleSave(); bus.emit('state:changed',this.snapshot()); return copy;
  };
  ProjectState.prototype.deleteBeam = function(id) {
    const index=this.beams.findIndex((b)=>b.id===id); if(index<0)return false; this._pushHistory(); this.beams.splice(index,1);
    let changed=false; (this.buildingModel.physicalElements||[]).forEach((e)=>{if(e.type==='beam'&&e.designLinks&&e.designLinks.beam===id){e.designLinks.beam=null;changed=true;}});
    if(this.selectedBeamId===id){const next=this.beams[index]||this.beams[index-1]||null;this.selectedBeamId=next?next.id:null;this.selectedBeamInstanceId=null;}
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';if(global.App.StructuralRegistry)global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.updateBeam = function(id,patch,opts={}) {
    const beam=this.getBeam(id);if(!beam)return null;if(!opts.skipHistory)this._pushHistory();
    const invalidating = Object.keys(patch||{}).some((key)=>!['lastAnalysis','lastDesign','lastBbs','lastCalculatedAt'].includes(key));
    const sharedMemberChange = ['profileType','type','geometry','materials','designCode'].some(key=>Object.prototype.hasOwnProperty.call(patch||{},key));
    const oldProfile=beam.profileType,oldSection=JSON.parse(JSON.stringify(beam.geometry&&beam.geometry.sectionParameters||{}));
    Object.keys(patch||{}).forEach((key)=>{const value=patch[key];if(value&&typeof value==='object'&&!Array.isArray(value)&&beam[key]&&typeof beam[key]==='object')Object.assign(beam[key],value);else beam[key]=value;});
    // Profile switching maps the existing web/depth into the new family, rather
    // than accidentally retaining an old flange envelope as a rectangular width.
    if(typeof beam.profileType==='string'&&beam.profileType!==oldProfile&&global.App.StructuralTypes){
      const next=global.App.StructuralTypes.get(`beam.${beam.profileType}`);
      if(next){
        const defaults=global.App.StructuralTypes.defaults(next),depth=Number(oldSection.depth||beam.geometry.depth)||Number(defaults.depth)||450;
        if(beam.profileType==='rectangular'){
          const width=Number(oldSection.webWidth||oldSection.width)||Number(defaults.width)||230;
          beam.geometry.sectionParameters={width,depth};
        }else{
          const webWidth=Number(oldSection.webWidth||oldSection.width)||Number(defaults.webWidth)||300;
          const flangeWidth=Math.max(webWidth+1,Number(oldSection.flangeWidth)||Number(beam.geometry.effectiveFlangeWidth)||Number(defaults.flangeWidth)||900);
          beam.geometry.sectionParameters=Object.assign({},defaults,{width:webWidth,webWidth,flangeWidth,depth,flangeThickness:Number(oldSection.flangeThickness)||Number(defaults.flangeThickness)||125});
          beam.geometry.effectiveFlangeWidth=flangeWidth;
        }
      }
    }
    if(invalidating){beam.lastAnalysis=null;beam.lastDesign=null;beam.lastBbs=null;beam.status='draft';}
    global.App.BeamModel.normalizeBeam(beam);
    const linked=this.getBeamInstances(id); let physicalChanged=false;
    linked.forEach((e)=>{
      if(patch.profileType||patch.type||patch.geometry&&patch.geometry.sectionParameters){
        const old=JSON.stringify({width:e.width,depth:e.depth,type:e.typeDefinitionId,params:e.sectionParameters});
        e.sectionParameters=JSON.parse(JSON.stringify(beam.geometry.sectionParameters||{}));
        global.App.StructuralTypes.applyToElement(e,'beam',beam.typeDefinitionId,true);
        const next=JSON.stringify({width:e.width,depth:e.depth,type:e.typeDefinitionId,params:e.sectionParameters});
        if(old!==next)physicalChanged=true;
      }
      if(patch.materials){e.materialId=beam.materials.concreteGrade;physicalChanged=true;}
      if(!e.instanceLoads)e.instanceLoads=global.App.BeamModel.instanceLoads(beam);
      if(sharedMemberChange){
        e.instanceLoads.results=null;e.instanceLoads.status='not-calculated';
        e.instanceLoads.sourceRevision=(e.instanceLoads.sourceRevision||0)+1;
      }
    });
    if(linked.length&&global.App.StructuralRegistry)global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    if(physicalChanged){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('beam:updated',beam);return beam;
  };
  ProjectState.prototype.selectBeam = function(id) { if(!this.getBeam(id))return false;this.selectedBeamId=id;this.selectedBeamInstanceId=null;this._scheduleSave();bus.emit('beam:selected',id);return true; };
  ProjectState.prototype.getBeamInstances = function(definitionId) {
    return (this.buildingModel.physicalElements||[]).filter((e)=>e.type==='beam'&&e.designLinks&&e.designLinks.beam===definitionId).slice().sort((a,b)=>global.App.StructuralRegistry.beamGridPositionName(this.buildingModel,a).localeCompare(global.App.StructuralRegistry.beamGridPositionName(this.buildingModel,b),undefined,{numeric:true}));
  };
  ProjectState.prototype.getUnlinkedBuildingBeams = function() { return (this.buildingModel.physicalElements||[]).filter((e)=>e.type==='beam'&&!(e.designLinks&&e.designLinks.beam)); };
  ProjectState.prototype.selectBeamInstance = function(definitionId,physicalId) {
    const def=this.getBeam(definitionId),e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);
    if(!def||!e||e.type!=='beam'||!e.designLinks||e.designLinks.beam!==definitionId)return false;
    this.selectedBeamId=definitionId;this.selectedBeamInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;
    this._scheduleSave();bus.emit('beam:selected',definitionId);bus.emit('beam:instance-selected',{definitionId,physicalElementId:physicalId});bus.emit('building:selected',physicalId);return true;
  };
  ProjectState.prototype.linkBuildingBeam = function(definitionId,physicalId) {
    const def=this.getBeam(definitionId),e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);
    if(!def)throw new Error('Select a valid beam schedule type first.');if(!e||e.type!=='beam')throw new Error('Choose a physical beam from the Building Modeler.');
    if(e.designLinks&&e.designLinks.beam&&e.designLinks.beam!==definitionId){const other=this.getBeam(e.designLinks.beam);throw new Error(`This physical beam is already linked to ${other?other.name:'another beam type'}. Unlink it first.`);}
    this._pushHistory();e.designLinks=e.designLinks||{};e.designLinks.beam=definitionId;
    global.App.StructuralTypes.applyToElement(e,'beam',def.typeDefinitionId,false);
    e.instanceLoads=Object.assign(global.App.BeamModel.instanceLoads(def),e.instanceLoads||{});
    e.instanceLoads.loads=e.instanceLoads.loads||global.App.BeamModel.cloneLoads(def.loads);
    e.instanceLoads.analysis=e.instanceLoads.analysis||JSON.parse(JSON.stringify(def.analysis));
    e.instanceLoads.reinforcement=e.instanceLoads.reinforcement||JSON.parse(JSON.stringify(def.reinforcement));
    e.instanceLoads.detailing=e.instanceLoads.detailing||JSON.parse(JSON.stringify(def.detailing));
    e.instanceLoads.geometry=e.instanceLoads.geometry||{};
    const dx=e.end.x-e.start.x,dy=e.end.y-e.start.y,dz=e.end.z-e.start.z;
    e.instanceLoads.geometry.spanLength=Math.hypot(dx,dy,dz);
    const defaultSupports=e.instanceLoads.analysis.supportPositions||[];
    if(defaultSupports.length===2&&Math.abs(Number(defaultSupports[0]))<1e-6&&Math.abs(Number(defaultSupports[1])-6000)<1e-6)e.instanceLoads.analysis.supportPositions=[0,e.instanceLoads.geometry.spanLength];
    e.instanceLoads.results=null;e.instanceLoads.status='not-calculated';e.instanceLoads.sourceRevision=(e.instanceLoads.sourceRevision||0)+1;
    this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    this.selectedBeamId=definitionId;this.selectedBeamInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;
    this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('beam:selected',definitionId);bus.emit('beam:instance-selected',{definitionId,physicalElementId:physicalId});return e;
  };
  ProjectState.prototype.unlinkBuildingBeam = function(definitionId,physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);if(!e||e.type!=='beam'||!e.designLinks||e.designLinks.beam!==definitionId)return false;
    this._pushHistory();e.designLinks.beam=null;this.buildingModel.revision++;this.buildingModel.analytical.status='stale';
    global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});if(this.selectedBeamInstanceId===physicalId)this.selectedBeamInstanceId=null;
    this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('beam:instance-selected',null);return true;
  };
  ProjectState.prototype.getBeamForPhysicalInstance = function(physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);if(!e||!e.designLinks||!e.designLinks.beam)return null;
    const definition=this.getBeam(e.designLinks.beam);if(!definition)return null;const beam=global.App.BeamModel.cloneBeam(definition);
    const instance=e.instanceLoads||{};const length=Math.max(1,numDistance(e.start,e.end));
    beam.geometry.spanLength=length;beam.loads=instance.loads||global.App.BeamModel.cloneLoads(definition.loads);beam.analysis=Object.assign({},definition.analysis,instance.analysis||{});
    const positions=Array.isArray(beam.analysis.supportPositions)?beam.analysis.supportPositions:[];
    if(positions.length===2&&Math.abs(Number(positions[0]))<1e-6&&Math.abs(Number(positions[1])-6000)<1e-6)beam.analysis.supportPositions=[0,length];
    beam.reinforcement=instance.reinforcement||JSON.parse(JSON.stringify(definition.reinforcement));beam.detailing=instance.detailing||JSON.parse(JSON.stringify(definition.detailing));
    beam.physicalElementId=e.id;beam.physicalName=global.App.StructuralRegistry.beamInstanceName(this.buildingModel,definition.name,e);beam.instanceLoads=instance;return global.App.BeamModel.normalizeBeam(beam);
  };
  ProjectState.prototype.storeBeamInstanceResult = function(definitionId,physicalId,result) {
    const e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.beam!==definitionId)return false;
    this._pushHistory();e.instanceLoads=e.instanceLoads||global.App.BeamModel.instanceLoads(this.getBeam(definitionId));e.instanceLoads.results=result;e.instanceLoads.status='calculated';e.instanceLoads.sourceRevision=(e.instanceLoads.sourceRevision||0)+1;
    this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.updateBeamInstance = function(definitionId,physicalId,patch) {
    const e=(this.buildingModel.physicalElements||[]).find((x)=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.beam!==definitionId)return false;
    this._pushHistory();e.instanceLoads=e.instanceLoads||global.App.BeamModel.instanceLoads(this.getBeam(definitionId));
    const merge=(target,source)=>{Object.keys(source||{}).forEach(k=>{const v=source[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&target[k]&&typeof target[k]==='object')merge(target[k],v);else target[k]=v;});return target;};
    Object.keys(patch||{}).forEach((key)=>{if(['loads','analysis','reinforcement','detailing'].includes(key))e.instanceLoads[key]=merge(e.instanceLoads[key]||{},patch[key]);else e.instanceLoads[key]=patch[key];});
    e.instanceLoads.results=null;e.instanceLoads.status='not-calculated';e.instanceLoads.sourceRevision=(e.instanceLoads.sourceRevision||0)+1;this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('beam:instance-updated',{definitionId,physicalElementId:physicalId});return true;
  };
  function numDistance(a,b){return Math.hypot((Number(b&&b.x)||0)-(Number(a&&a.x)||0),(Number(b&&b.y)||0)-(Number(a&&a.y)||0),(Number(b&&b.z)||0)-(Number(a&&a.z)||0));}
  ProjectState.prototype.getBeamSummary = function() {return {totalBeams:this.beams.length,totalQuantity:this.beams.reduce((s,b)=>s+(Number(b.quantity)||0),0),instances:(this.buildingModel.physicalElements||[]).filter((e)=>e.type==='beam').length,linked:this.beams.reduce((s,b)=>s+this.getBeamInstances(b.id).length,0)};};

  // ---- footing schedule / physical instance links -------------------
  ProjectState.prototype.getFooting = function(id) { return this.footings.find((f)=>f.id===id)||null; };
  ProjectState.prototype.getSelectedFooting = function() { return this.selectedFootingId?this.getFooting(this.selectedFootingId):null; };
  ProjectState.prototype.getFilteredFootings = function() {
    const term=(this.footingSearchTerm||'').trim().toLowerCase();
    if(!term)return this.footings;
    return this.footings.filter((f)=>`${f.name} ${f.profileType} ${f.story} ${f.notes}`.toLowerCase().includes(term)||this.getFootingInstances(f.id).some((e)=>global.App.StructuralRegistry.footingGridPositionName(this.buildingModel,e).toLowerCase().includes(term)));
  };
  ProjectState.prototype.setFootingSearch = function(term) { this.footingSearchTerm=term||''; bus.emit('footing:search',this.footingSearchTerm); };
  ProjectState.prototype.addFooting = function(partial={}) {
    const M=global.App.FootingModel; this._pushHistory();
    const footing=M.createFooting(Object.assign({},partial,{name:partial.name||M.suggestName(this.footings)}));
    footing.designCode=this.project.designCode||footing.designCode; this.footings.push(footing); this.selectedFootingId=footing.id; this.selectedFootingInstanceId=null;
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('footing:added',footing);bus.emit('footing:selected',footing.id);return footing;
  };
  ProjectState.prototype.duplicateFooting = function(id) {
    const source=this.getFooting(id);if(!source)return null;this._pushHistory();const copy=global.App.FootingModel.cloneFooting(source);
    copy.id=global.App.FootingModel.nextId('footing');copy.name=global.App.FootingModel.suggestName(this.footings);copy.createdAt=Date.now();copy.lastDesign=null;copy.lastBbs=null;copy.lastCalculatedAt=null;
    this.footings.splice(this.footings.indexOf(source)+1,0,copy);this.selectedFootingId=copy.id;this.selectedFootingInstanceId=null;this._scheduleSave();bus.emit('state:changed',this.snapshot());return copy;
  };
  ProjectState.prototype.deleteFooting = function(id) {
    const index=this.footings.findIndex((f)=>f.id===id);if(index<0)return false;this._pushHistory();this.footings.splice(index,1);
    let changed=false;(this.buildingModel.physicalElements||[]).forEach((e)=>{if(e.type==='footing'&&e.designLinks&&e.designLinks.footing===id){e.designLinks.footing=null;changed=true;}});
    if(this.selectedFootingId===id){const next=this.footings[index]||this.footings[index-1]||null;this.selectedFootingId=next?next.id:null;this.selectedFootingInstanceId=null;}
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('footing:updated');return true;
  };
  ProjectState.prototype.updateFooting = function(id,patch,opts={}) {
    const f=this.getFooting(id);if(!f)return false;if(!opts.skipHistory)this._pushHistory();
    const merge=(t,s)=>{Object.keys(s||{}).forEach(k=>{const v=s[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&t[k]&&typeof t[k]==='object')merge(t[k],v);else t[k]=v;});return t;};
    const invalidatesDesign=['profileType','type','geometry','materials','reinforcement','detailing'].some(k=>Object.prototype.hasOwnProperty.call(patch||{},k));
    merge(f,patch);global.App.FootingModel.normalizeFooting(f);
    if(invalidatesDesign){f.lastDesign=null;f.lastBbs=null;f.lastCalculatedAt=null;}
    const linked=this.getFootingInstances(id);let changed=false;
    linked.forEach(e=>{
      const before=JSON.stringify({widthX:e.widthX,widthY:e.widthY,thickness:e.thickness,profileType:e.profileType,sectionParameters:e.sectionParameters||{}});
      e.widthX=Number(f.geometry.widthX);e.widthY=Number(f.geometry.widthY);e.thickness=Number(f.geometry.thickness);e.profileType=f.profileType;e.typeDefinitionId=f.typeDefinitionId;e.sectionParameters=Object.assign({},f.geometry);
      global.App.StructuralTypes.applyToElement(e,'footing',f.typeDefinitionId,true);
      if(before!==JSON.stringify({widthX:e.widthX,widthY:e.widthY,thickness:e.thickness,profileType:e.profileType,sectionParameters:e.sectionParameters||{}}))changed=true;
      if(e.footingInstance&&invalidatesDesign){e.footingInstance.results=null;e.footingInstance.status='not-calculated';}
    });
    if(linked.length)global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('footing:updated',f);return true;
  };
  ProjectState.prototype.selectFooting = function(id) { this.selectedFootingId=id;this.selectedFootingInstanceId=null;this._scheduleSave();bus.emit('footing:selected',id);bus.emit('footing:instance-selected',null); };
  ProjectState.prototype.getFootingInstances = function(definitionId) { return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='footing'&&e.designLinks&&e.designLinks.footing===definitionId).slice().sort((a,b)=>global.App.StructuralRegistry.footingGridPositionName(this.buildingModel,a).localeCompare(global.App.StructuralRegistry.footingGridPositionName(this.buildingModel,b),undefined,{numeric:true})); };
  ProjectState.prototype.getUnlinkedBuildingFootings = function() { return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='footing'&&!(e.designLinks&&e.designLinks.footing)); };
  ProjectState.prototype.selectFootingInstance = function(definitionId,physicalId) {
    const def=this.getFooting(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def||!e||e.type!=='footing'||!e.designLinks||e.designLinks.footing!==definitionId)return false;
    this.selectedFootingId=definitionId;this.selectedFootingInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;this._scheduleSave();
    bus.emit('footing:selected',definitionId);bus.emit('footing:instance-selected',{definitionId,physicalElementId:physicalId});bus.emit('building:selected',physicalId);return true;
  };
  ProjectState.prototype.linkBuildingFooting = function(definitionId,physicalId) {
    const def=this.getFooting(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def)throw new Error('Select a valid footing schedule type first.');if(!e||e.type!=='footing')throw new Error('Choose a physical footing from the Building Modeler.');
    if(e.designLinks&&e.designLinks.footing&&e.designLinks.footing!==definitionId)throw new Error('This physical footing is already linked to another schedule type. Unlink it first.');
    this._pushHistory();e.designLinks=e.designLinks||{};e.designLinks.footing=definitionId;e.profileType=def.profileType;e.typeDefinitionId=def.typeDefinitionId;e.sectionParameters=Object.assign({},def.geometry);
    e.widthX=Number(def.geometry.widthX);e.widthY=Number(def.geometry.widthY);e.thickness=Number(def.geometry.thickness);
    global.App.StructuralTypes.applyToElement(e,'footing',def.typeDefinitionId,true);
    if(!e.footingInstance)e.footingInstance=global.App.FootingModel.instanceData(def);
    this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    this.selectedFootingId=definitionId;this.selectedFootingInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;this._scheduleSave();
    bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('footing:selected',definitionId);bus.emit('footing:instance-selected',{definitionId,physicalElementId:physicalId});return e;
  };
  ProjectState.prototype.unlinkBuildingFooting = function(definitionId,physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||e.type!=='footing'||!e.designLinks||e.designLinks.footing!==definitionId)return false;
    this._pushHistory();e.designLinks.footing=null;this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    if(this.selectedFootingInstanceId===physicalId)this.selectedFootingInstanceId=null;this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('footing:instance-selected',null);return true;
  };
  ProjectState.prototype.getFootingForPhysicalInstance = function(physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||!e.designLinks.footing)return null;
    const def=this.getFooting(e.designLinks.footing);if(!def)return null;const clone=global.App.FootingModel.cloneFooting(def);clone.physicalElementId=e.id;clone.physicalName=global.App.StructuralRegistry.footingInstanceName(this.buildingModel,def.name,e);
    const hasInstance=!!e.footingInstance;
    const data=e.footingInstance||global.App.FootingModel.instanceData(def);
    clone.loads=data.loads||clone.loads;clone.soil=data.soil||clone.soil;
    clone.reinforcement=data.reinforcement||clone.reinforcement;clone.detailing=data.detailing||clone.detailing;
    // A linked physical member must never inherit another instance's cached
    // design result when its own result has been invalidated.
    clone.lastDesign=hasInstance?(data.results&&data.results.design||null):(def.lastDesign||null);
    clone.lastBbs=hasInstance?(data.results&&data.results.bbs||null):(def.lastBbs||null);
    clone.lastCalculatedAt=hasInstance?(data.generatedAt||null):(def.lastCalculatedAt||null);
    return global.App.FootingModel.normalizeFooting(clone);
  };
  ProjectState.prototype.updateFootingInstance = function(definitionId,physicalId,patch) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.footing!==definitionId)return false;
    this._pushHistory();e.footingInstance=e.footingInstance||global.App.FootingModel.instanceData(this.getFooting(definitionId));
    const merge=(t,s)=>{Object.keys(s||{}).forEach(k=>{const v=s[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&t[k]&&typeof t[k]==='object')merge(t[k],v);else t[k]=v;});return t;};
    merge(e.footingInstance,patch);e.footingInstance.results=null;e.footingInstance.status='not-calculated';e.footingInstance.sourceRevision=(e.footingInstance.sourceRevision||0)+1;
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('footing:instance-updated',{definitionId,physicalElementId:physicalId});return true;
  };
  ProjectState.prototype.storeFootingInstanceResult = function(definitionId,physicalId,result) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.footing!==definitionId)return false;
    this._pushHistory();e.footingInstance=e.footingInstance||global.App.FootingModel.instanceData(this.getFooting(definitionId));e.footingInstance.results=result;e.footingInstance.status='calculated';e.footingInstance.generatedAt=new Date().toISOString();this._scheduleSave();bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.storeFootingDefinitionResult = function(id,result) { const f=this.getFooting(id);if(!f)return false;f.lastDesign=result;f.lastCalculatedAt=Date.now();this._scheduleSave();bus.emit('footing:updated',f);return true; };
  ProjectState.prototype.getFootingSummary = function() { return {totalFootings:this.footings.length,quantity:this.footings.reduce((s,f)=>s+(Number(f.quantity)||0),0),instances:(this.buildingModel.physicalElements||[]).filter(e=>e.type==='footing').length,linked:this.footings.reduce((s,f)=>s+this.getFootingInstances(f.id).length,0)}; };

  // ---- slab schedule / physical panel instance links -----------------
  ProjectState.prototype.getSlab = function(id) { return this.slabs.find((s)=>s.id===id)||null; };
  ProjectState.prototype.getSelectedSlab = function() { return this.selectedSlabId?this.getSlab(this.selectedSlabId):null; };
  ProjectState.prototype.getFilteredSlabs = function() {
    const term=String(this.slabSearchTerm||'').trim().toLowerCase();
    if(!term)return this.slabs;
    return this.slabs.filter((s)=>`${s.name} ${s.profileType} ${s.story} ${s.notes}`.toLowerCase().includes(term)||this.getSlabInstances(s.id).some((e)=>global.App.StructuralRegistry.slabGridPositionName(this.buildingModel,e).toLowerCase().includes(term)));
  };
  ProjectState.prototype.setSlabSearch = function(term) { this.slabSearchTerm=term||'';bus.emit('slab:search',this.slabSearchTerm); };
  ProjectState.prototype.addSlab = function(partial={}) {
    const M=global.App.SlabModel;this._pushHistory();
    const slab=M.createSlab(Object.assign({},partial,{name:partial.name||M.suggestName(this.slabs)}));
    slab.designCode=this.project.designCode||slab.designCode;this.slabs.push(slab);this.selectedSlabId=slab.id;this.selectedSlabInstanceId=null;
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('slab:added',slab);bus.emit('slab:selected',slab.id);return slab;
  };
  ProjectState.prototype.duplicateSlab = function(id) {
    const src=this.getSlab(id);if(!src)return null;this._pushHistory();const copy=global.App.SlabModel.cloneSlab(src);
    copy.id=global.App.SlabModel.nextId('slab');copy.name=global.App.SlabModel.suggestName(this.slabs);copy.createdAt=Date.now();
    copy.lastAnalysis=null;copy.lastDesign=null;copy.lastBbs=null;copy.lastCalculatedAt=null;copy.instanceResults={};
    this.slabs.splice(this.slabs.indexOf(src)+1,0,copy);this.selectedSlabId=copy.id;this.selectedSlabInstanceId=null;
    this._scheduleSave();bus.emit('state:changed',this.snapshot());return copy;
  };
  ProjectState.prototype.deleteSlab = function(id) {
    const index=this.slabs.findIndex((s)=>s.id===id);if(index<0)return false;this._pushHistory();this.slabs.splice(index,1);
    let changed=false;(this.buildingModel.physicalElements||[]).forEach((e)=>{if(e.type==='slab'&&e.designLinks&&e.designLinks.slab===id){e.designLinks.slab=null;changed=true;}});
    if(this.selectedSlabId===id){const next=this.slabs[index]||this.slabs[index-1]||null;this.selectedSlabId=next?next.id:null;this.selectedSlabInstanceId=null;}
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.updateSlab = function(id,patch={},opts={}) {
    const slab=this.getSlab(id);if(!slab)return null;if(!opts.skipHistory)this._pushHistory();
    const invalidating=Object.keys(patch||{}).some(k=>!['lastAnalysis','lastDesign','lastBbs','lastCalculatedAt','instanceResults'].includes(k));
    const sharedChange=['profileType','type','typeDefinitionId','geometry','materials','designCode'].some(k=>Object.prototype.hasOwnProperty.call(patch,k));
    Object.keys(patch||{}).forEach(k=>{const v=patch[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&slab[k]&&typeof slab[k]==='object')Object.assign(slab[k],v);else slab[k]=v;});
    global.App.SlabModel.normalizeSlab(slab);
    if(invalidating){slab.lastAnalysis=null;slab.lastDesign=null;slab.lastBbs=null;slab.lastCalculatedAt=null;slab.status='draft';}
    const linked=this.getSlabInstances(id);let physicalChanged=false;
    linked.forEach(e=>{
      e.slabInstance=e.slabInstance||global.App.SlabModel.instanceData(slab);
      if(sharedChange){
        if(patch.profileType||patch.type||patch.typeDefinitionId){global.App.StructuralTypes.applyToElement(e,'slab',slab.typeDefinitionId,false);physicalChanged=true;}
        if(patch.geometry&&Object.prototype.hasOwnProperty.call(patch.geometry,'thickness')){e.thickness=Number(slab.geometry.thickness);e.sectionParameters=Object.assign({},e.sectionParameters||{},{thickness:e.thickness});physicalChanged=true;}
        if(patch.materials){e.materialId=slab.materials.concreteGrade;physicalChanged=true;}
        e.slabInstance.results=null;e.slabInstance.status='not-calculated';e.slabInstance.sourceRevision=(e.slabInstance.sourceRevision||0)+1;
      }
    });
    if(linked.length&&global.App.StructuralRegistry)global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    if(physicalChanged){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('slab:updated',slab);return slab;
  };
  ProjectState.prototype.selectSlab = function(id) { if(!this.getSlab(id))return false;this.selectedSlabId=id;this.selectedSlabInstanceId=null;this._scheduleSave();bus.emit('slab:selected',id);return true; };
  ProjectState.prototype.getSlabInstances = function(definitionId) {
    return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='slab'&&e.designLinks&&e.designLinks.slab===definitionId).slice().sort((a,b)=>global.App.StructuralRegistry.slabGridPositionName(this.buildingModel,a).localeCompare(global.App.StructuralRegistry.slabGridPositionName(this.buildingModel,b),undefined,{numeric:true}));
  };
  ProjectState.prototype.getUnlinkedBuildingSlabs = function() { return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='slab'&&!(e.designLinks&&e.designLinks.slab)); };
  ProjectState.prototype.selectSlabInstance = function(definitionId,physicalId) {
    const def=this.getSlab(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def||!e||e.type!=='slab'||!e.designLinks||e.designLinks.slab!==definitionId)return false;
    this.selectedSlabId=definitionId;this.selectedSlabInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;
    this._scheduleSave();bus.emit('slab:selected',definitionId);bus.emit('slab:instance-selected',{definitionId,physicalElementId:physicalId});bus.emit('building:selected',physicalId);return true;
  };
  ProjectState.prototype.linkBuildingSlab = function(definitionId,physicalId) {
    const def=this.getSlab(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def)throw new Error('Select a valid slab schedule type first.');if(!e||e.type!=='slab')throw new Error('Choose a physical slab panel from the Building Modeler.');
    if(e.designLinks&&e.designLinks.slab&&e.designLinks.slab!==definitionId)throw new Error('This physical slab is already linked to another schedule type. Unlink it first.');
    this._pushHistory();e.designLinks=e.designLinks||{};e.designLinks.slab=definitionId;
    global.App.StructuralTypes.applyToElement(e,'slab',def.typeDefinitionId,false);
    e.thickness=Number(def.geometry.thickness)||Number(e.thickness)||150;e.sectionParameters=Object.assign({},e.sectionParameters||{},def.geometry,{thickness:e.thickness});e.materialId=def.materials.concreteGrade;
    if(!e.slabInstance)e.slabInstance=global.App.SlabModel.instanceData(def);
    const corners=e.corners||[];if(corners.length>=3){const xs=corners.map(p=>Number(p.x)||0),ys=corners.map(p=>Number(p.y)||0);e.slabInstance.geometry=e.slabInstance.geometry||{};e.slabInstance.geometry.spanX=Math.max(...xs)-Math.min(...xs);e.slabInstance.geometry.spanY=Math.max(...ys)-Math.min(...ys);e.slabInstance.geometry.thickness=e.thickness;}
    e.slabInstance.results=null;e.slabInstance.status='not-calculated';e.slabInstance.sourceRevision=(e.slabInstance.sourceRevision||0)+1;
    this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    this.selectedSlabId=definitionId;this.selectedSlabInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;this._scheduleSave();
    bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('slab:selected',definitionId);bus.emit('slab:instance-selected',{definitionId,physicalElementId:physicalId});return e;
  };
  ProjectState.prototype.unlinkBuildingSlab = function(definitionId,physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||e.type!=='slab'||!e.designLinks||e.designLinks.slab!==definitionId)return false;
    this._pushHistory();e.designLinks.slab=null;this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs});
    if(this.selectedSlabInstanceId===physicalId)this.selectedSlabInstanceId=null;this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('slab:instance-selected',null);return true;
  };
  ProjectState.prototype.getSlabForPhysicalInstance = function(physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||!e.designLinks.slab)return null;
    const definition=this.getSlab(e.designLinks.slab);if(!definition)return null;const slab=global.App.SlabModel.cloneSlab(definition);
    const pos=global.App.StructuralRegistry.slabGridPositionName(this.buildingModel,e),data=e.slabInstance||global.App.SlabModel.instanceData(definition),corners=e.corners||[];
    slab.physicalElementId=e.id;slab.physicalName=`${definition.name} - ${pos}`;
    if(corners.length>=3){const xs=corners.map(p=>Number(p.x)||0),ys=corners.map(p=>Number(p.y)||0);slab.geometry.spanX=Math.max(...xs)-Math.min(...xs);slab.geometry.spanY=Math.max(...ys)-Math.min(...ys);slab.geometry.panelArea=global.App.StructuralRegistry.measure(e,this.buildingModel).area;}
    if(data.geometry)Object.assign(slab.geometry,data.geometry);slab.geometry.thickness=Number(e.thickness)||slab.geometry.thickness;
    ['loads','supports','reinforcement','detailing'].forEach(k=>{if(data[k])slab[k]=JSON.parse(JSON.stringify(data[k]));});
    const hasInstance=!!e.slabInstance;slab.lastAnalysis=hasInstance?(data.results&&data.results.analysis||null):(definition.lastAnalysis||null);slab.lastDesign=hasInstance?(data.results&&data.results.design||null):(definition.lastDesign||null);slab.lastBbs=hasInstance?(data.results&&data.results.bbs||null):(definition.lastBbs||null);slab.lastCalculatedAt=hasInstance?(data.generatedAt||null):(definition.lastCalculatedAt||null);
    return global.App.SlabModel.normalizeSlab(slab);
  };
  ProjectState.prototype.updateSlabInstance = function(definitionId,physicalId,patch) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.slab!==definitionId)return false;
    this._pushHistory();e.slabInstance=e.slabInstance||global.App.SlabModel.instanceData(this.getSlab(definitionId));
    const merge=(t,s)=>{Object.keys(s||{}).forEach(k=>{const v=s[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&t[k]&&typeof t[k]==='object')merge(t[k],v);else t[k]=v;});return t;};merge(e.slabInstance,patch);
    e.slabInstance.results=null;e.slabInstance.status='not-calculated';e.slabInstance.sourceRevision=(e.slabInstance.sourceRevision||0)+1;this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('slab:instance-updated',{definitionId,physicalElementId:physicalId});return true;
  };
  ProjectState.prototype.storeSlabInstanceResult = function(definitionId,physicalId,result) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.slab!==definitionId)return false;
    this._pushHistory();e.slabInstance=e.slabInstance||global.App.SlabModel.instanceData(this.getSlab(definitionId));e.slabInstance.results=result;e.slabInstance.status='calculated';e.slabInstance.generatedAt=new Date().toISOString();this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.storeSlabDefinitionResult = function(id,result) {const s=this.getSlab(id);if(!s)return false;s.lastAnalysis=result.analysis||s.lastAnalysis;s.lastDesign=result.design||s.lastDesign;s.lastBbs=result.bbs||s.lastBbs;s.lastCalculatedAt=Date.now();this._scheduleSave();bus.emit('slab:updated',s);return true;};
  ProjectState.prototype.getSlabSummary = function() {return {totalSlabs:this.slabs.length,quantity:this.slabs.reduce((s,x)=>s+(Number(x.quantity)||1),0),instances:(this.buildingModel.physicalElements||[]).filter(e=>e.type==='slab').length,linked:this.slabs.reduce((s,x)=>s+this.getSlabInstances(x.id).length,0)};};

  // ---- RCC wall schedule / physical instance links ------------------
  ProjectState.prototype.getWall = function(id) { return this.walls.find((w)=>w.id===id)||null; };
  ProjectState.prototype.getSelectedWall = function() { return this.selectedWallId?this.getWall(this.selectedWallId):null; };
  ProjectState.prototype.getFilteredWalls = function() {
    const term=(this.wallSearchTerm||'').trim().toLowerCase();
    if(!term)return this.walls;
    return this.walls.filter((w)=>`${w.name} ${w.profileType} ${w.story} ${w.notes}`.toLowerCase().includes(term)||this.getWallInstances(w.id).some((e)=>String(e.name||e.id).toLowerCase().includes(term)));
  };
  ProjectState.prototype.setWallSearch = function(term) { this.wallSearchTerm=term||'';bus.emit('wall:search',this.wallSearchTerm); };
  ProjectState.prototype.addWall = function(partial={}) {
    const M=global.App.WallModel;this._pushHistory();
    const wall=M.createWall(Object.assign({},partial,{name:partial.name||M.suggestName(this.walls)}));
    wall.designCode=this.project.designCode||wall.designCode;this.walls.push(wall);this.selectedWallId=wall.id;this.selectedWallInstanceId=null;
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('wall:added',wall);bus.emit('wall:selected',wall.id);return wall;
  };
  ProjectState.prototype.duplicateWall = function(id) {
    const source=this.getWall(id);if(!source)return null;this._pushHistory();const copy=global.App.WallModel.cloneWall(source);
    copy.id=global.App.WallModel.nextId('wall');copy.name=global.App.WallModel.suggestName(this.walls);copy.createdAt=Date.now();copy.lastDesign=null;copy.lastBbs=null;copy.lastCalculatedAt=null;
    this.walls.splice(this.walls.indexOf(source)+1,0,copy);this.selectedWallId=copy.id;this.selectedWallInstanceId=null;this._scheduleSave();bus.emit('state:changed',this.snapshot());return copy;
  };
  ProjectState.prototype.deleteWall = function(id) {
    const index=this.walls.findIndex((w)=>w.id===id);if(index<0)return false;this._pushHistory();this.walls.splice(index,1);
    let changed=false;(this.buildingModel.physicalElements||[]).forEach((e)=>{if(e.type==='wall'&&e.designLinks&&e.designLinks.wall===id){e.designLinks.wall=null;delete e.wallInstance;changed=true;}});
    if(this.selectedWallId===id){const next=this.walls[index]||this.walls[index-1]||null;this.selectedWallId=next?next.id:null;this.selectedWallInstanceId=null;}
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs,walls:this.walls});bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('wall:updated');return true;
  };
  ProjectState.prototype.updateWall = function(id,patch={},opts={}) {
    const wall=this.getWall(id);if(!wall)return null;if(!opts.skipHistory)this._pushHistory();
    const merge=(t,s)=>{Object.keys(s||{}).forEach(k=>{const v=s[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&t[k]&&typeof t[k]==='object')merge(t[k],v);else t[k]=v;});return t;};
    const invalidates=['profileType','type','geometry','materials','reinforcement','detailing','loads'].some(k=>Object.prototype.hasOwnProperty.call(patch||{},k));
    merge(wall,patch);global.App.WallModel.normalizeWall(wall);
    if(invalidates){wall.lastDesign=null;wall.lastBbs=null;wall.lastCalculatedAt=null;}
    let changed=false;this.getWallInstances(id).forEach(e=>{
      const before=JSON.stringify({thickness:e.thickness,profileType:e.profileType,sectionParameters:e.sectionParameters||{}});
      e.thickness=Number(wall.geometry.thickness)||Number(e.thickness)||200;e.profileType=wall.profileType;e.typeDefinitionId=wall.typeDefinitionId;e.sectionParameters=Object.assign({},e.sectionParameters||{},wall.geometry,{thickness:e.thickness});
      global.App.StructuralTypes.applyToElement(e,'wall',wall.typeDefinitionId,true);
      if(before!==JSON.stringify({thickness:e.thickness,profileType:e.profileType,sectionParameters:e.sectionParameters||{}}))changed=true;
      if(e.wallInstance&&invalidates){e.wallInstance.results=null;e.wallInstance.status='not-calculated';e.wallInstance.sourceRevision=(e.wallInstance.sourceRevision||0)+1;}
    });
    const linked=this.getWallInstances(id);if(linked.length)global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs,walls:this.walls});
    if(changed){this.buildingModel.revision++;this.buildingModel.analytical.status='stale';bus.emit('building:changed',this.buildingModel);}
    this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('wall:updated',wall);return wall;
  };
  ProjectState.prototype.selectWall = function(id) { if(!this.getWall(id))return false;this.selectedWallId=id;this.selectedWallInstanceId=null;this._scheduleSave();bus.emit('wall:selected',id);bus.emit('wall:instance-selected',null);return true; };
  ProjectState.prototype.getWallInstances = function(definitionId) {
    return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='wall'&&e.designLinks&&e.designLinks.wall===definitionId).slice().sort((a,b)=>String(global.App.StructuralRegistry.wallGridPositionName?global.App.StructuralRegistry.wallGridPositionName(this.buildingModel,a):a.name).localeCompare(String(global.App.StructuralRegistry.wallGridPositionName?global.App.StructuralRegistry.wallGridPositionName(this.buildingModel,b):b.name),undefined,{numeric:true}));
  };
  ProjectState.prototype.getUnlinkedBuildingWalls = function() { return (this.buildingModel.physicalElements||[]).filter(e=>e.type==='wall'&&!(e.designLinks&&e.designLinks.wall)); };
  ProjectState.prototype.selectWallInstance = function(definitionId,physicalId) {
    const def=this.getWall(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def||!e||e.type!=='wall'||!e.designLinks||e.designLinks.wall!==definitionId)return false;
    this.selectedWallId=definitionId;this.selectedWallInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;this._scheduleSave();
    bus.emit('wall:selected',definitionId);bus.emit('wall:instance-selected',{definitionId,physicalElementId:physicalId});bus.emit('building:selected',physicalId);return true;
  };
  ProjectState.prototype.linkBuildingWall = function(definitionId,physicalId) {
    const def=this.getWall(definitionId),e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);
    if(!def)throw new Error('Select a valid RCC wall schedule first.');if(!e||e.type!=='wall')throw new Error('Choose a physical wall from the Building Modeler.');
    if(e.designLinks&&e.designLinks.wall&&e.designLinks.wall!==definitionId)throw new Error('This physical wall is already linked to another schedule type. Unlink it first.');
    this._pushHistory();e.designLinks=e.designLinks||{};e.designLinks.wall=definitionId;e.profileType=def.profileType;e.typeDefinitionId=def.typeDefinitionId;e.sectionParameters=Object.assign({},e.sectionParameters||{},def.geometry);e.thickness=Number(def.geometry.thickness)||Number(e.thickness)||200;
    global.App.StructuralTypes.applyToElement(e,'wall',def.typeDefinitionId,true);if(!e.wallInstance)e.wallInstance=global.App.WallModel.instanceData(def);
    const metric=global.App.StructuralRegistry.measure(e,this.buildingModel);e.wallInstance.geometry=Object.assign({},e.wallInstance.geometry||{},{length:metric.centrelineLength||def.geometry.length,height:metric.height||def.geometry.height,thickness:e.thickness});
    this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs,walls:this.walls});
    this.selectedWallId=definitionId;this.selectedWallInstanceId=physicalId;this.buildingModel.selectedElementId=physicalId;this._scheduleSave();
    bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('wall:selected',definitionId);bus.emit('wall:instance-selected',{definitionId,physicalElementId:physicalId});return e;
  };
  ProjectState.prototype.unlinkBuildingWall = function(definitionId,physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||e.type!=='wall'||!e.designLinks||e.designLinks.wall!==definitionId)return false;
    this._pushHistory();e.designLinks.wall=null;delete e.wallInstance;this.buildingModel.revision++;this.buildingModel.analytical.status='stale';global.App.StructuralRegistry.rebuild(this.buildingModel,{columns:this.columns,beams:this.beams,footings:this.footings,slabs:this.slabs,walls:this.walls});
    if(this.selectedWallInstanceId===physicalId)this.selectedWallInstanceId=null;this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());bus.emit('wall:instance-selected',null);return true;
  };
  ProjectState.prototype.getWallForPhysicalInstance = function(physicalId) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||!e.designLinks.wall)return null;
    const definition=this.getWall(e.designLinks.wall);if(!definition)return null;const wall=global.App.WallModel.cloneWall(definition),data=e.wallInstance||global.App.WallModel.instanceData(definition),metric=global.App.StructuralRegistry.measure(e,this.buildingModel);
    const pos=global.App.StructuralRegistry.wallGridPositionName?global.App.StructuralRegistry.wallGridPositionName(this.buildingModel,e):(e.name||e.id);
    wall.physicalElementId=e.id;wall.physicalName=`${definition.name} · ${pos}`;wall.geometry.length=metric.centrelineLength||wall.geometry.length;wall.geometry.height=metric.height||wall.geometry.height;wall.geometry.thickness=Number(e.thickness)||wall.geometry.thickness;
    ['loads','reinforcement','detailing'].forEach(k=>{if(data[k])wall[k]=JSON.parse(JSON.stringify(data[k]));});
    wall.lastDesign=data.results&&data.results.design||null;wall.lastBbs=data.results&&data.results.bbs||null;wall.lastCalculatedAt=data.generatedAt||null;wall.instanceData=data;
    return global.App.WallModel.normalizeWall(wall);
  };
  ProjectState.prototype.updateWallInstance = function(definitionId,physicalId,patch={}) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.wall!==definitionId)return false;
    this._pushHistory();e.wallInstance=e.wallInstance||global.App.WallModel.instanceData(this.getWall(definitionId));
    const merge=(t,s)=>{Object.keys(s||{}).forEach(k=>{const v=s[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&t[k]&&typeof t[k]==='object')merge(t[k],v);else t[k]=v;});return t;};merge(e.wallInstance,patch);
    e.wallInstance.results=null;e.wallInstance.status='not-calculated';e.wallInstance.sourceRevision=(e.wallInstance.sourceRevision||0)+1;this._scheduleSave();bus.emit('state:changed',this.snapshot());bus.emit('wall:instance-updated',{definitionId,physicalElementId:physicalId});return true;
  };
  ProjectState.prototype.storeWallInstanceResult = function(definitionId,physicalId,result) {
    const e=(this.buildingModel.physicalElements||[]).find(x=>x.id===physicalId);if(!e||!e.designLinks||e.designLinks.wall!==definitionId)return false;
    this._pushHistory();e.wallInstance=e.wallInstance||global.App.WallModel.instanceData(this.getWall(definitionId));e.wallInstance.results=result;e.wallInstance.status='calculated';e.wallInstance.generatedAt=new Date().toISOString();this._scheduleSave();bus.emit('building:changed',this.buildingModel);bus.emit('state:changed',this.snapshot());return true;
  };
  ProjectState.prototype.storeWallDefinitionResult = function(id,result) {const w=this.getWall(id);if(!w)return false;w.lastDesign=result.design||w.lastDesign;w.lastBbs=result.bbs||w.lastBbs;w.lastCalculatedAt=Date.now();this._scheduleSave();bus.emit('wall:updated',w);return true;};
  ProjectState.prototype.getWallSummary = function() {return {totalWalls:this.walls.length,quantity:this.walls.reduce((s,w)=>s+(Number(w.quantity)||1),0),instances:(this.buildingModel.physicalElements||[]).filter(e=>e.type==='wall').length,linked:this.walls.reduce((s,w)=>s+this.getWallInstances(w.id).length,0)};};

  // ---- staircase CRUD ------------------------------------------------

  ProjectState.prototype.setModule = function (name) {
    const next = ['stair', 'building', 'beam', 'footing', 'slab', 'wall'].includes(name) ? name : 'column';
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
    const beforeSections = new Map((this.buildingModel.physicalElements || []).map((element) => {
      const a = element.start || {}, b = element.end || {};
      return [element.id, {
        family: element.type, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null,
        geometry: JSON.stringify({ width: element.width, depth: element.depth, thickness: element.thickness, widthX: element.widthX, widthY: element.widthY }),
        endpoints: JSON.stringify({ start: element.start || null, end: element.end || null }),
        length: Math.hypot((Number(b.x)||0)-(Number(a.x)||0),(Number(b.y)||0)-(Number(a.y)||0),(Number(b.z)||0)-(Number(a.z)||0)),
        materialId: element.materialId || null,
        parameters: JSON.stringify(element.sectionParameters || {}),
        corners: JSON.stringify(element.corners || []),
      }];
    }));
    mutator(this.buildingModel);
    if (global.App.StructuralTypes) (this.buildingModel.physicalElements || []).forEach((element) => {
      const previous = beforeSections.get(element.id);
      if (!previous || previous.family !== element.type) return;
      const geometryNow = JSON.stringify({ width: element.width, depth: element.depth, thickness: element.thickness, widthX: element.widthX, widthY: element.widthY });
      const parametersNow = JSON.stringify(element.sectionParameters || {});
      const geometryChanged = geometryNow !== previous.geometry;
      const parametersChanged = parametersNow !== previous.parameters;
      const profileChanged = previous.typeDefinitionId !== (element.typeDefinitionId || null) || previous.profileType !== (element.profileType || null);
      const endpointsChanged = previous.endpoints !== JSON.stringify({ start: element.start || null, end: element.end || null });
      const materialChanged = previous.materialId !== (element.materialId || null);
      const cornersChanged = previous.corners !== JSON.stringify(element.corners || []);
      if (profileChanged && !parametersChanged) global.App.StructuralTypes.applyToElement(element, element.type, element.typeDefinitionId || element.profileType, false);
      else if (parametersChanged || profileChanged) global.App.StructuralTypes.applyToElement(element, element.type, element.typeDefinitionId || element.profileType, true);
      else if (geometryChanged) global.App.StructuralTypes.syncFromGeometry(element);
      if (element.type === 'slab' && element.designLinks && element.designLinks.slab && (geometryChanged || parametersChanged || profileChanged || materialChanged || cornersChanged)) {
        const instance = element.slabInstance || (element.slabInstance = global.App.SlabModel.instanceData(this.getSlab(element.designLinks.slab)));
        const corners = element.corners || [];
        if (corners.length >= 3) {
          const xs = corners.map(p => Number(p.x) || 0), ys = corners.map(p => Number(p.y) || 0);
          instance.geometry = instance.geometry || {};
          instance.geometry.spanX = Math.max(...xs) - Math.min(...xs);
          instance.geometry.spanY = Math.max(...ys) - Math.min(...ys);
          try { instance.geometry.panelArea = global.App.StructuralRegistry.measure(element, this.buildingModel).area; } catch (_) { instance.geometry.panelArea = null; }
        }
        instance.geometry = instance.geometry || {};
        instance.geometry.thickness = Number(element.thickness) || instance.geometry.thickness || 150;
        instance.results = null; instance.status = 'not-calculated'; instance.sourceRevision = (instance.sourceRevision || 0) + 1;
      }
      if (element.type === 'beam' && element.designLinks && element.designLinks.beam && (geometryChanged || parametersChanged || profileChanged || endpointsChanged || materialChanged)) {
        const instance = element.instanceLoads || (element.instanceLoads = { loads: { cases: [] }, analysis: {}, reinforcement: {}, detailing: {}, results: null, status: 'not-calculated', sourceRevision: 0 });
        const a = element.start || {}, b = element.end || {};
        instance.geometry = instance.geometry || {};
        const newLength = Math.hypot((Number(b.x)||0)-(Number(a.x)||0),(Number(b.y)||0)-(Number(a.y)||0),(Number(b.z)||0)-(Number(a.z)||0));
        const oldLength = previous.length;
        instance.geometry.spanLength = newLength;
        // Carry a default two-end support layout with a moved beam end. Internal
        // supports are explicit analysis inputs and are left for engineer review.
        const positions = instance.analysis && instance.analysis.supportPositions;
        if (Array.isArray(positions) && positions.length === 2 && Math.abs(Number(positions[0])) < 1e-6 && Math.abs(Number(positions[1]) - oldLength) < 1e-4) {
          instance.analysis.supportPositions = [0, newLength];
        }
        instance.results = null; instance.status = 'not-calculated'; instance.sourceRevision = (instance.sourceRevision || 0) + 1;
      }
    });
    this.buildingModel.revision = (Number(this.buildingModel.revision) || 0) + 1;
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
    if (!['physical', 'analytical', 'overlay', 'visual-load'].includes(mode)) return;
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
    if (this.selectedSlabInstanceId === id) { this.selectedSlabInstanceId = null; bus.emit('slab:instance-selected', null); }
    if (this.selectedWallInstanceId === id) { this.selectedWallInstanceId = null; bus.emit('wall:instance-selected', null); }
    return true;
  };

  ProjectState.prototype.generateBuildingAnalytical = function () {
    this._pushHistory();
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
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
    this.beams = Array.isArray(source.beams) ? source.beams.map((b) => global.App.BeamModel.normalizeBeam(b)) : [];
    this.selectedBeamId = (this.beams[0] && this.beams[0].id) || null;
    this.selectedBeamInstanceId = null;
    this.beamSearchTerm = '';
    this.footings = Array.isArray(source.footings) ? source.footings.map((f) => global.App.FootingModel.normalizeFooting(f)) : [];
    this.selectedFootingId = (this.footings[0] && this.footings[0].id) || null;
    this.selectedFootingInstanceId = null;
    this.footingSearchTerm = '';
    this.slabs = Array.isArray(source.slabs) ? source.slabs.map((slab) => global.App.SlabModel.normalizeSlab(slab)) : [];
    this.selectedSlabId = (this.slabs[0] && this.slabs[0].id) || null;
    this.selectedSlabInstanceId = null;
    this.slabSearchTerm = '';
    this.walls = Array.isArray(source.walls) ? source.walls.map((wall) => global.App.WallModel.normalizeWall(wall)) : [];
    this.selectedWallId = (this.walls[0] && this.walls[0].id) || null;
    this.selectedWallInstanceId = null;
    this.wallSearchTerm = '';

    this.stairs = Array.isArray(source.stairs)
      ? source.stairs.map((stair) => global.App.StairModel.normalizeStair(stair))
      : [];
    this.selectedStairId = (this.stairs[0] && this.stairs[0].id) || null;
    this.stairSearchTerm = '';

    this.buildingModel = global.App.BuildingModel.normalizeModel(source.buildingModel || global.App.BuildingModel.createDefaultModel());
    this.activeModule = 'building';
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });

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
    return JSON.stringify({ schemaVersion: 6, project: this.project, columns: this.columns, selectedId: this.selectedId, selectedColumnInstanceId: this.selectedColumnInstanceId, beams: this.beams, selectedBeamId: this.selectedBeamId, selectedBeamInstanceId: this.selectedBeamInstanceId, footings: this.footings, selectedFootingId: this.selectedFootingId, selectedFootingInstanceId: this.selectedFootingInstanceId, slabs: this.slabs, selectedSlabId: this.selectedSlabId, selectedSlabInstanceId: this.selectedSlabInstanceId, walls: this.walls, selectedWallId: this.selectedWallId, selectedWallInstanceId: this.selectedWallInstanceId, stairs: this.stairs, buildingModel: this.buildingModel }, null, 2);
  };

  ProjectState.prototype.importJSON = function (text) {
    const data = JSON.parse(text);
    if (!data || (!Array.isArray(data.columns) && !Array.isArray(data.beams) && !Array.isArray(data.footings) && !Array.isArray(data.slabs) && !Array.isArray(data.walls) && !Array.isArray(data.stairs) && !data.buildingModel)) throw new Error('Invalid project file: expected columns, stairs, or buildingModel data.');
    this._pushHistory();
    this.project = Object.assign(defaultProject(), data.project || {});
    this.columns = Array.isArray(data.columns) ? data.columns : [];
    this.columns.forEach((column) => { if (column && column.type) { if (!column.typeDefinitionId) column.typeDefinitionId = `column.${column.type}`; if (!column.profileType) column.profileType = column.type; } });
    this.selectedId = (this.columns[0] && this.columns[0].id) || null;
    this.selectedColumnInstanceId = null;
    this.beams = Array.isArray(data.beams) ? data.beams.map((b) => global.App.BeamModel.normalizeBeam(b)) : [];
    this.selectedBeamId = (this.beams[0] && this.beams[0].id) || null;
    this.selectedBeamInstanceId = null;
    this.beamSearchTerm = '';
    this.footings = Array.isArray(data.footings) ? data.footings.map((f) => global.App.FootingModel.normalizeFooting(f)) : [];
    this.selectedFootingId = (this.footings[0] && this.footings[0].id) || null;
    this.selectedFootingInstanceId = null;
    this.footingSearchTerm = '';
    this.slabs = Array.isArray(data.slabs) ? data.slabs.map((slab) => global.App.SlabModel.normalizeSlab(slab)) : [];
    this.selectedSlabId = (this.slabs[0] && this.slabs[0].id) || null;
    this.selectedSlabInstanceId = null;
    this.slabSearchTerm = '';
    this.walls = Array.isArray(data.walls) ? data.walls.map((wall) => global.App.WallModel.normalizeWall(wall)) : [];
    this.selectedWallId = (this.walls[0] && this.walls[0].id) || null;
    this.selectedWallInstanceId = null;
    this.wallSearchTerm = '';
    this.stairs = Array.isArray(data.stairs) ? data.stairs.map((st) => global.App.StairModel.normalizeStair(st)) : [];
    this.selectedStairId = (this.stairs[0] && this.stairs[0].id) || null;
    this.buildingModel = global.App.BuildingModel.normalizeModel(data.buildingModel);
    if (global.App.StructuralRegistry) global.App.StructuralRegistry.rebuild(this.buildingModel, { columns: this.columns, beams: this.beams, footings: this.footings, slabs: this.slabs, walls: this.walls });
    this._scheduleSave();
    bus.emit('state:changed', this.snapshot());
    bus.emit('state:imported');
  };

  ProjectState.prototype.snapshot = function () {
    return {
      project: this.project, columns: this.columns, selectedId: this.selectedId, selectedColumnInstanceId: this.selectedColumnInstanceId,
      stairs: this.stairs, selectedStairId: this.selectedStairId,
      beams: this.beams, selectedBeamId: this.selectedBeamId, selectedBeamInstanceId: this.selectedBeamInstanceId,
      footings: this.footings, selectedFootingId: this.selectedFootingId, selectedFootingInstanceId: this.selectedFootingInstanceId,
      slabs: this.slabs, selectedSlabId: this.selectedSlabId, selectedSlabInstanceId: this.selectedSlabInstanceId,
      walls: this.walls, selectedWallId: this.selectedWallId, selectedWallInstanceId: this.selectedWallInstanceId,
      buildingModel: this.buildingModel,
    };
  };

  global.App = global.App || {};
  global.App.state = new ProjectState();
})(window);
