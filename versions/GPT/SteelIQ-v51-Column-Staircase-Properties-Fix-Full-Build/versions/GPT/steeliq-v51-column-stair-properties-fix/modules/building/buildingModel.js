/**
 * BuildingModel — versioned, UI-independent building data model.
 *
 * Physical elements are the editable source geometry. The analytical model is
 * a generated representation (nodes, frame members and shell panels) carrying
 * physicalElementId links back to the source elements.
 */
(function (global) {
  'use strict';

  const SCHEMA_VERSION = 5;
  let counter = 0;

  function nextId(prefix) {
    counter += 1;
    return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}`;
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function createDefaultModel() {
    return {
      schemaVersion: SCHEMA_VERSION,
      settings: {
        units: 'mm',
        coordinateSystem: 'global-xyz',
        defaultConcrete: 'M30',
        defaultSteel: 'Fe500',
      },
      grids: {
        x: [
          { id: 'grid-x-a', label: 'A', position: 0 },
          { id: 'grid-x-b', label: 'B', position: 4000 },
          { id: 'grid-x-c', label: 'C', position: 8000 },
        ],
        y: [
          { id: 'grid-y-1', label: '1', position: 0 },
          { id: 'grid-y-2', label: '2', position: 4000 },
          { id: 'grid-y-3', label: '3', position: 8000 },
        ],
      },
      storeys: [
        { id: 'level-gf', name: 'Ground Floor', shortName: 'GF', elevation: 0, floorToFloorHeight: 3000 },
        { id: 'level-ff', name: 'First Floor', shortName: 'FF', elevation: 3000, floorToFloorHeight: 3000 },
      ],
      materials: {
        concrete: [{ id: 'mat-m30', name: 'M30', type: 'concrete', grade: 30 }],
        reinforcement: [{ id: 'mat-fe500', name: 'Fe500', type: 'reinforcement', grade: 500 }],
      },
      sections: [],
      physicalElements: [],
      constructionGuides: [],
      analytical: {
        schemaVersion: SCHEMA_VERSION,
        status: 'not-generated',
        nodes: [],
        members: [],
        shells: [],
        foundations: [],
        stairs: [],
        issues: [],
        generatedAt: null,
        sourceRevision: 0,
      },
      selectedElementId: null,
      viewMode: 'physical',
      revision: 0,
    };
  }

  function normalizeModel(input) {
    const base = createDefaultModel();
    const src = input && typeof input === 'object' ? input : {};
    const model = Object.assign(base, src);
    model.schemaVersion = SCHEMA_VERSION;
    model.settings = Object.assign(base.settings, src.settings || {});
    model.grids = Object.assign(base.grids, src.grids || {});
    model.grids.x = Array.isArray(model.grids.x) ? model.grids.x : [];
    model.grids.y = Array.isArray(model.grids.y) ? model.grids.y : [];
    model.storeys = (Array.isArray(src.storeys) && src.storeys.length ? src.storeys : base.storeys)
      .filter((level) => level && level.id && Number.isFinite(Number(level.elevation)))
      .map((level) => Object.assign({}, level, { elevation: Number(level.elevation) }))
      .sort((a, b) => a.elevation - b.elevation);
    model.storeys.forEach((level, index) => {
      const next = model.storeys[index + 1];
      const gap = next ? next.elevation - level.elevation : Number(level.floorToFloorHeight);
      level.floorToFloorHeight = Number.isFinite(gap) && gap > 0 ? gap : (Number(level.floorToFloorHeight) > 0 ? Number(level.floorToFloorHeight) : 3000);
    });
    model.materials = Object.assign(base.materials, src.materials || {});
    model.materials.concrete = Array.isArray(model.materials.concrete) ? model.materials.concrete : [];
    model.materials.reinforcement = Array.isArray(model.materials.reinforcement) ? model.materials.reinforcement : [];
    model.sections = Array.isArray(src.sections) ? src.sections : [];
    model.physicalElements = Array.isArray(src.physicalElements) ? src.physicalElements : [];
    model.constructionGuides = Array.isArray(src.constructionGuides) ? src.constructionGuides.filter((guide) => guide && guide.id && guide.origin && guide.direction) : [];
    if (global.App.StructuralTypes) model.physicalElements.forEach((element) => global.App.StructuralTypes.normalizeElement(element));
    // Backfill the explicit reinforcement material reference for projects
    // saved before the shared Modeler Materials inspector was introduced.
    model.physicalElements.forEach((element) => {
      if (!element.reinforcementMaterialId) {
        const defaultSteel = model.materials.reinforcement.find((material) => material.name === model.settings.defaultSteel);
        const fallbackSteel = defaultSteel || model.materials.reinforcement[0];
        if (fallbackSteel) element.reinforcementMaterialId = fallbackSteel.id;
      }
    });
    const analyticalSource = src.analytical && typeof src.analytical === 'object' ? src.analytical : {};
    model.analytical = Object.assign(base.analytical, analyticalSource);
    model.analytical.nodes = Array.isArray(model.analytical.nodes) ? model.analytical.nodes : [];
    model.analytical.members = Array.isArray(model.analytical.members) ? model.analytical.members : [];
    model.analytical.shells = Array.isArray(model.analytical.shells) ? model.analytical.shells : [];
    model.analytical.foundations = Array.isArray(model.analytical.foundations) ? model.analytical.foundations : [];
    model.analytical.stairs = Array.isArray(model.analytical.stairs) ? model.analytical.stairs : [];
    model.analytical.issues = Array.isArray(model.analytical.issues) ? model.analytical.issues : [];
    // Older analytical snapshots predate wall/footing reference geometry.
    // Keep the physical model, but require regeneration before using that view.
    if (Number(analyticalSource.schemaVersion || 1) < SCHEMA_VERSION && model.physicalElements.length) {
      model.analytical.status = model.analytical.status === 'not-generated' ? 'not-generated' : 'stale';
    }
    model.analytical.schemaVersion = SCHEMA_VERSION;
    model.selectedElementId = src.selectedElementId || null;
    model.viewMode = ['physical', 'analytical', 'overlay', 'visual-load'].includes(src.viewMode) ? src.viewMode : 'physical';
    model.revision = Number.isInteger(src.revision) ? src.revision : 0;
    // A staircase is a first-class physical element even though its detailed
    // section geometry comes from the linked StairModel definition.
    model.physicalElements.forEach((element) => {
      if (element.type === 'stair') {
        element.designLinks = element.designLinks && typeof element.designLinks === 'object' ? element.designLinks : {};
        if (!element.stairInstance || typeof element.stairInstance !== 'object') element.stairInstance = { results: null, status: 'not-calculated', sourceRevision: 0 };
        if (!Number.isFinite(Number(element.x))) element.x = 0;
        if (!Number.isFinite(Number(element.y))) element.y = 0;
        element.rotation = Number(element.rotation) || 0;
      }
    });
    return model;
  }

  function createGrid(axis, label, position) {
    const normalizedAxis = String(axis).toLowerCase();
    if (!['x', 'y'].includes(normalizedAxis)) throw new Error('Grid axis must be X or Y.');
    const p = Number(position);
    if (!Number.isFinite(p)) throw new Error('Grid position must be a finite number.');
    const cleanLabel = String(label || '').trim();
    if (!cleanLabel) throw new Error('Grid label is required.');
    return { id: nextId(`grid-${normalizedAxis}`), label: cleanLabel, position: p };
  }


  function getGridDimensionPairs(model, axis) {
    if (!model || !model.grids || !['x', 'y'].includes(axis)) return [];
    const grids = (model.grids[axis] || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
    return grids.slice(0, -1).map((grid, index) => {
      const next = grids[index + 1];
      return {
        axis, startGridId: grid.id, endGridId: next.id,
        startLabel: grid.label, endLabel: next.label,
        startPosition: Number(grid.position), endPosition: Number(next.position),
        distance: Number(next.position) - Number(grid.position),
      };
    });
  }

  function synchronizeGridDependentGeometry(model) {
    const findGrid = (axis, id) => (model.grids[axis] || []).find((grid) => grid.id === id);
    (model.physicalElements || []).forEach((element) => {
      if (element.type === 'column' || element.type === 'footing' || element.type === 'stair') {
        const gx = findGrid('x', element.gridXId), gy = findGrid('y', element.gridYId);
        if (gx) element.x = Number(gx.position);
        if (gy) element.y = Number(gy.position);
        if (element.type === 'stair' && element.gridXId && element.gridYId) {
          element.gridRefs = { xId: element.gridXId, yId: element.gridYId, x: gx ? gx.label : null, y: gy ? gy.label : null };
        }
      } else if (element.type === 'beam' || element.type === 'wall') {
        [['start', 'startGrid'], ['end', 'endGrid']].forEach(([pointKey, refKey]) => {
          const point = element[pointKey], ref = element[refKey];
          if (!point || !ref) return;
          const gx = findGrid('x', ref.xId), gy = findGrid('y', ref.yId);
          if (gx) { point.x = Number(gx.position); ref.x = gx.label; }
          if (gy) { point.y = Number(gy.position); ref.y = gy.label; }
        });
      } else if (element.type === 'slab' && element.gridRefs) {
        const refs = element.gridRefs;
        const x1 = findGrid('x', refs.xStartId), x2 = findGrid('x', refs.xEndId);
        const y1 = findGrid('y', refs.yStartId), y2 = findGrid('y', refs.yEndId);
        if (x1 && x2 && y1 && y2) {
          const xs = [Number(x1.position), Number(x2.position)].sort((a, b) => a - b);
          const ys = [Number(y1.position), Number(y2.position)].sort((a, b) => a - b);
          const z = Array.isArray(element.corners) && element.corners.length
            ? element.corners.reduce((sum, corner) => sum + Number(corner.z || 0), 0) / element.corners.length
            : Number(((model.storeys || []).find((level) => level.id === element.storeyId) || {}).elevation || 0);
          element.corners = [
            { x: xs[0], y: ys[0], z }, { x: xs[1], y: ys[0], z },
            { x: xs[1], y: ys[1], z }, { x: xs[0], y: ys[1], z },
          ];
        }
      }
    });
  }

  function setGridDimension(model, options) {
    const opts = options || {};
    const axis = opts.axis;
    if (!model || !model.grids || !['x', 'y'].includes(axis)) throw new Error('Grid dimension axis must be X or Y.');
    const grids = (model.grids[axis] || []).slice().sort((a, b) => Number(a.position) - Number(b.position));
    const startIndex = grids.findIndex((grid) => grid.id === opts.startGridId);
    const endIndex = grids.findIndex((grid) => grid.id === opts.endGridId);
    if (startIndex < 0 || endIndex !== startIndex + 1) throw new Error('Select two adjacent grid lines to edit their spacing.');
    const start = grids[startIndex], end = grids[endIndex];
    const distance = Number(opts.distance);
    if (!Number.isFinite(distance) || distance <= 0) throw new Error('Grid spacing must be a positive number.');
    const targetPosition = Number(start.position) + distance;
    const delta = targetPosition - Number(end.position);
    const lockBeyond = opts.lockBeyond !== false;
    const next = grids[endIndex + 1];
    const previous = grids[startIndex - 1];
    if (previous && Number(start.position) <= Number(previous.position)) throw new Error('The selected grid interval is not ordered correctly.');
    if (lockBeyond && next && targetPosition >= Number(next.position) - 0.001) {
      throw new Error(`New ${axis.toUpperCase()} spacing would overlap grid ${next.label}. Reduce the spacing or unlock downstream grids.`);
    }
    if (lockBeyond && grids.some((grid) => grid.id !== end.id && Math.abs(Number(grid.position) - targetPosition) < 0.001)) {
      throw new Error('Another grid line already occupies the requested position.');
    }
    end.position = targetPosition;
    if (!lockBeyond && Math.abs(delta) > 0.000001) {
      grids.slice(endIndex + 1).forEach((grid) => { grid.position = Number(grid.position) + delta; });
    }
    model.grids[axis].sort((a, b) => Number(a.position) - Number(b.position));
    synchronizeGridDependentGeometry(model);
    return {
      axis, startGridId: start.id, endGridId: end.id,
      oldDistance: distance - delta, newDistance: distance, delta,
      shiftedDownstream: !lockBeyond && Math.abs(delta) > 0.000001,
      downstreamCount: lockBeyond ? 0 : Math.max(0, grids.length - endIndex - 1),
    };
  }

  function getStorey(model, storeyId) {
    return (model && model.storeys || []).find((level) => level.id === storeyId) || null;
  }

  function elementOccupiesStorey(element, model, storeyId) {
    if (!element || !model) return false;
    const level = getStorey(model, storeyId);
    if (!level) return false;
    const z = Number(level.elevation) || 0;
    const at = (value) => Number.isFinite(Number(value)) && Math.abs(Number(value) - z) <= 1;
    const byRef = (id) => id === storeyId;
    if (element.type === 'column' || element.type === 'wall') {
      const base = getStorey(model, element.baseStoreyId), top = getStorey(model, element.topStoreyId);
      return !!(base && top && z >= Number(base.elevation) - 1 && z < Number(top.elevation) - 1);
    }
    if (element.type === 'stair') {
      const base = getStorey(model, element.baseStoreyId), top = getStorey(model, element.topStoreyId);
      return !!(base && top && z >= Number(base.elevation) - 1 && z <= Number(top.elevation) + 1);
    }
    if (element.type === 'beam') return byRef(element.levelStoreyId) || !!(element.start && at(element.start.z));
    if (element.type === 'slab') {
      if (byRef(element.storeyId)) return true;
      const corners = element.corners || [];
      return corners.length > 0 && at(corners.reduce((sum, point) => sum + Number(point.z || 0), 0) / corners.length);
    }
    if (element.type === 'footing') return byRef(element.storeyId) || (model.storeys[0] && byRef(model.storeys[0].id));
    return true;
  }

  function getStoreyMetrics(model, storeyId) {
    const levels = (model && model.storeys || []).slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const levelIndex = levels.findIndex((level) => level.id === storeyId);
    const level = levelIndex >= 0 ? levels[levelIndex] : null;
    if (!level) return { counts: { column: 0, beam: 0, slab: 0, wall: 0, footing: 0, stair: 0 }, total: 0, planAreaM2: 0, volumeM3: 0, elements: [] };
    const elements = (model && model.physicalElements || []).filter((element) => {
      if (!elementOccupiesStorey(element, model, storeyId)) return false;
      // A stair is one scheduled assembly. Keep its plan area and full stair
      // body quantity on its base level instead of duplicating it at every
      // intermediate/landing level it geometrically crosses.
      if (element.type === 'stair' && element.baseStoreyId && element.baseStoreyId !== storeyId) return false;
      return true;
    });
    const counts = { column: 0, beam: 0, slab: 0, wall: 0, footing: 0, stair: 0 };
    let planAreaM2 = 0, volumeM3 = 0;
    const nextLevel = levels[levelIndex + 1] || null;
    const floorBottom = Number(level.elevation) || 0;
    const floorTop = nextLevel ? Number(nextLevel.elevation) : floorBottom + (Number(level.floorToFloorHeight) || 3000);
    elements.forEach((element) => {
      if (Object.prototype.hasOwnProperty.call(counts, element.type)) counts[element.type] += 1;
      const measure = global.App.StructuralRegistry && global.App.StructuralRegistry.measure
        ? global.App.StructuralRegistry.measure(element, model) : null;
      if (!measure) return;
      let area = 0;
      if (measure.areaM2 != null) area = Number(measure.areaM2);
      else if (measure.planAreaM2 != null) area = Number(measure.planAreaM2);
      else if (measure.planArea != null) area = element.type === 'wall' ? Number(measure.planArea) : Number(measure.planArea) / 1e6;
      if (Number.isFinite(area)) planAreaM2 += area;

      let volume = Number(measure.volume);
      if (element.type === 'column' || element.type === 'wall') {
        const base = getStorey(model, element.baseStoreyId), top = getStorey(model, element.topStoreyId);
        if (base && top) {
          const segmentBottom = Math.max(floorBottom, Number(base.elevation));
          const segmentTop = Math.min(floorTop, Number(top.elevation));
          const segmentHeight = Math.max(0, segmentTop - segmentBottom);
          if (element.type === 'column') {
            volume = Number(measure.sectionArea || 0) * segmentHeight / 1e9;
          } else {
            const length = Number(measure.centrelineLength || 0);
            const thickness = Number(element.thickness || 0);
            volume = length * thickness * segmentHeight / 1e9;
            // A retaining wall's base is a single physical component at its
            // base level; allocate it there exactly once.
            if (element.profileType === 'retaining' && base.id === storeyId) {
              volume += length * Number(measure.retainingBaseWidth || 0) * Number(measure.retainingBaseThickness || 0) / 1e9;
            }
          }
        }
      }
      if (Number.isFinite(volume)) volumeM3 += volume;
    });
    return { counts, total: elements.length, planAreaM2, volumeM3, elements };
  }

  function updateStorey(model, storeyId, changes) {
    const levels = (model && model.storeys || []).slice().sort((a, b) => Number(a.elevation) - Number(b.elevation));
    const index = levels.findIndex((level) => level.id === storeyId);
    if (index < 0) throw new Error('Storey not found.');
    const target = levels[index];
    const oldElevations = new Map(levels.map((level) => [level.id, Number(level.elevation)]));
    const oldElevation = Number(target.elevation), oldGap = index < levels.length - 1 ? Number(levels[index + 1].elevation) - oldElevation : Number(target.floorToFloorHeight || 3000);
    const nextElevation = changes && changes.elevation != null ? Number(changes.elevation) : oldElevation;
    const nextGap = changes && changes.floorToFloorHeight != null ? Number(changes.floorToFloorHeight) : oldGap;
    if (!Number.isFinite(nextElevation)) throw new Error('Storey elevation must be a finite number.');
    if (!Number.isFinite(nextGap) || nextGap <= 0) throw new Error('Floor-to-floor height must be greater than zero.');
    if (index > 0 && nextElevation <= Number(levels[index - 1].elevation)) throw new Error('A storey must remain above the previous storey.');
    if (index < levels.length - 1 && nextElevation + nextGap <= Number(levels[index - 1] ? levels[index - 1].elevation : -Infinity)) throw new Error('Storey elevations must remain in ascending order.');
    const cleanName = changes && changes.name != null ? String(changes.name).trim() : target.name;
    const cleanShort = changes && changes.shortName != null ? String(changes.shortName).trim() : target.shortName;
    if (!cleanName || !cleanShort) throw new Error('Storey name and short label are required.');
    const elevationDelta = nextElevation - oldElevation;
    const gapDelta = nextGap - oldGap;
    const upperShift = elevationDelta + gapDelta;
    target.name = cleanName; target.shortName = cleanShort; target.elevation = nextElevation; target.floorToFloorHeight = nextGap;
    for (let i = index + 1; i < levels.length; i += 1) levels[i].elevation = Number(levels[i].elevation) + upperShift;
    levels.forEach((level, i) => {
      if (i < levels.length - 1) level.floorToFloorHeight = Number(levels[i + 1].elevation) - Number(level.elevation);
    });
    model.storeys = levels;
    // Keep horizontal members and slab top planes attached to level references.
    // Legacy/imported elements without explicit IDs are matched by their old Z datum.
    (model.physicalElements || []).forEach((element) => {
      if (element.type === 'beam') {
        const oldZ = element.start && Number(element.start.z);
        const refId = element.levelStoreyId || null;
        const ref = refId ? getStorey(model, refId) : null;
        const movedLevel = refId && oldElevations.has(refId) ? refId : [...oldElevations.keys()].find((id) => Number.isFinite(oldZ) && Math.abs(oldZ - oldElevations.get(id)) <= 1 && Number(getStorey(model, id).elevation) !== oldElevations.get(id));
        const level = movedLevel ? getStorey(model, movedLevel) : ref;
        if (level && element.start && element.end) { element.start.z = Number(level.elevation); element.end.z = Number(level.elevation); }
      }
      if (element.type === 'slab') {
        const corners = element.corners || [];
        const oldZ = corners.length ? corners.reduce((sum, corner) => sum + Number(corner.z || 0), 0) / corners.length : NaN;
        const refId = element.storeyId || null;
        const ref = refId ? getStorey(model, refId) : null;
        const movedLevel = refId && oldElevations.has(refId) ? refId : [...oldElevations.keys()].find((id) => Number.isFinite(oldZ) && Math.abs(oldZ - oldElevations.get(id)) <= 1 && Number(getStorey(model, id).elevation) !== oldElevations.get(id));
        const level = movedLevel ? getStorey(model, movedLevel) : ref;
        if (level) corners.forEach((corner) => { corner.z = Number(level.elevation); });
      }
    });
    if (model.analytical && model.analytical.status === 'current') model.analytical.status = 'stale';
    return { storey: target, shiftedStoreyIds: levels.slice(index + 1).map((level) => level.id), elevationDelta, upperShift };
  }

  function deleteStorey(model, storeyId) {
    if (!model || !Array.isArray(model.storeys) || model.storeys.length <= 1) throw new Error('At least one storey must remain in the model.');
    const level = getStorey(model, storeyId);
    if (!level) throw new Error('Storey not found.');
    const linked = (model.physicalElements || []).filter((element) =>
      [element.storeyId, element.baseStoreyId, element.topStoreyId, element.levelStoreyId].includes(storeyId)
      || (['column', 'beam', 'slab', 'wall', 'footing', 'stair'].includes(element.type) && elementOccupiesStorey(element, model, storeyId))
    );
    if (linked.length) throw new Error(`Cannot delete ${level.shortName}: ${linked.length} physical element(s) still reference or occupy this level.`);
    model.storeys = model.storeys.filter((item) => item.id !== storeyId).sort((a, b) => Number(a.elevation) - Number(b.elevation));
    model.storeys.forEach((item, index) => {
      if (model.storeys[index + 1]) item.floorToFloorHeight = Number(model.storeys[index + 1].elevation) - Number(item.elevation);
    });
    if (model.analytical && model.analytical.status === 'current') model.analytical.status = 'stale';
    return level;
  }

  function createStorey(name, elevation, shortName, floorToFloorHeight) {
    const e = Number(elevation), height = Number(floorToFloorHeight == null ? 3000 : floorToFloorHeight);
    if (!Number.isFinite(e)) throw new Error('Storey elevation must be a finite number.');
    if (!Number.isFinite(height) || height <= 0) throw new Error('Floor-to-floor height must be greater than zero.');
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Storey name is required.');
    return {
      id: nextId('level'), name: cleanName,
      shortName: String(shortName || cleanName).trim(), elevation: e, floorToFloorHeight: height,
    };
  }

  function createElement(type, data) {
    const allowed = ['column', 'beam', 'slab', 'wall', 'footing', 'stair'];
    if (!allowed.includes(type)) throw new Error(`Unsupported physical element type: ${type}`);
    const src = data || {};
    const base = {
      id: nextId(type), type, name: String(src.name || `${type.toUpperCase()}-${Date.now().toString().slice(-4)}`),
      materialId: src.materialId || 'mat-m30',
      reinforcementMaterialId: src.reinforcementMaterialId || 'mat-fe500',
      createdAt: Date.now(),
      designLinks: src.designLinks && typeof src.designLinks === 'object' ? clone(src.designLinks) : {},
    };
    let element;
    if (type === 'column') {
      element = Object.assign(base, {
        x: Number(src.x), y: Number(src.y),
        gridXId: src.gridXId || null, gridYId: src.gridYId || null,
        baseStoreyId: src.baseStoreyId, topStoreyId: src.topStoreyId,
        width: 300, depth: 450, rotation: Number(src.rotation || 0),
      });
    } else if (type === 'beam') {
      element = Object.assign(base, {
        start: clone(src.start), end: clone(src.end),
        width: 230, depth: 450,
        levelStoreyId: src.levelStoreyId || null,
        startGrid: src.startGrid ? clone(src.startGrid) : null,
        endGrid: src.endGrid ? clone(src.endGrid) : null,
      });
    } else if (type === 'wall') {
      element = Object.assign(base, {
        start: clone(src.start), end: clone(src.end),
        baseStoreyId: src.baseStoreyId || null, topStoreyId: src.topStoreyId || null,
        startGrid: src.startGrid ? clone(src.startGrid) : null,
        endGrid: src.endGrid ? clone(src.endGrid) : null,
        thickness: Number(src.thickness) || 200,
        wallPlacement: src.wallPlacement && typeof src.wallPlacement === 'object' ? clone(src.wallPlacement) : null,
        boundaryColumnIds: Array.isArray(src.boundaryColumnIds) ? src.boundaryColumnIds.slice() : [],
        gridLine: src.gridLine && typeof src.gridLine === 'object' ? clone(src.gridLine) : null,
      });
    } else if (type === 'footing') {
      element = Object.assign(base, {
        x: Number(src.x), y: Number(src.y),
        gridXId: src.gridXId || null, gridYId: src.gridYId || null,
        widthX: 1800, widthY: 1800,
        thickness: 500, storeyId: src.storeyId || null,
        rotation: Number(src.rotation || 0),
      });
    } else if (type === 'stair') {
      element = Object.assign(base, {
        x: Number.isFinite(Number(src.x)) ? Number(src.x) : 0,
        y: Number.isFinite(Number(src.y)) ? Number(src.y) : 0,
        gridXId: src.gridXId || null, gridYId: src.gridYId || null,
        baseStoreyId: src.baseStoreyId || null,
        topStoreyId: src.topStoreyId || null,
        rotation: Number(src.rotation || 0),
        stairInstance: src.stairInstance && typeof src.stairInstance === 'object' ? clone(src.stairInstance) : { results: null, status: 'not-calculated', sourceRevision: 0 },
      });
      element.designLinks.stair = src.designLinks && src.designLinks.stair || src.stairDefinitionId || null;
    } else {
      element = Object.assign(base, {
        corners: clone(src.corners || []), openings: clone(src.openings || []), thickness: 150,
        storeyId: src.storeyId || null,
        gridRefs: src.gridRefs ? clone(src.gridRefs) : null,
      });
    }
    if (global.App.StructuralTypes && type !== 'stair') {
      const requested = src.typeDefinitionId || src.profileType || null;
      global.App.StructuralTypes.applyToElement(element, type, requested, false);
    }
    // Explicit geometry supplied by placement/import wins over catalogue defaults.
    ['width', 'depth', 'thickness', 'widthX', 'widthY', 'rotation', 'topWidthX', 'topWidthY', 'stepWidthX', 'stepWidthY', 'stepThickness', 'endWidthX', 'pileCount', 'pileDiameter'].forEach((key) => {
      if (src[key] !== undefined && Number.isFinite(Number(src[key]))) element[key] = Number(src[key]);
    });
    if (src.sectionParameters && typeof src.sectionParameters === 'object') {
      element.sectionParameters = Object.assign({}, element.sectionParameters || {}, clone(src.sectionParameters));
    }
    if (src.typeDefinitionId) element.typeDefinitionId = src.typeDefinitionId;
    if (src.profileType) element.profileType = src.profileType;
    if (src.rotation !== undefined) element.rotation = Number(src.rotation) || 0;
    if (src.materialId) element.materialId = src.materialId;
    // Placement geometry (notably footing corner picks) defines the actual
    // envelope. Keep its mapped dimensions mirrored in the shared profile
    // snapshot so quantities, viewport geometry and design modules agree.
    if (element.sectionParameters) {
      if (type === 'column') {
        const p = element.sectionParameters;
        if (src.width !== undefined || src.depth !== undefined) {
          if (element.profileType === 'square') p.side = Number(element.width || element.depth);
          else if (element.profileType === 'rectangle' || element.profileType === 'lshape' || element.profileType === 'tshape') { p.length = Number(element.width); p.width = Number(element.depth); }
          else if (element.profileType === 'circular') p.diameter = Number(element.width || element.depth);
          else if (element.profileType === 'polygon') p.circumDiameter = Number(element.width || element.depth);
          else if (element.profileType === 'custom') { p.boundingLength = Number(element.width); p.boundingWidth = Number(element.depth); }
        }
      } else if (type === 'beam' && (src.width !== undefined || src.depth !== undefined)) {
        if (element.profileType === 'rectangular') element.sectionParameters.width = Number(element.width);
        else element.sectionParameters.flangeWidth = Number(element.width);
        element.sectionParameters.depth = Number(element.depth);
      } else if (type === 'slab' || type === 'wall') element.sectionParameters.thickness = Number(element.thickness);
      else if (type === 'footing') {
        element.sectionParameters.widthX = Number(element.widthX);
        element.sectionParameters.widthY = Number(element.widthY);
        element.sectionParameters.thickness = Number(element.thickness);
      }
    }
    return element;
  }

  function applyWallPlacement(element, thickness) {
    if (!element || element.type !== 'wall' || !element.wallPlacement) return element;
    const placement = element.wallPlacement;
    const a = placement.referenceStart, b = placement.referenceEnd, normal = placement.normal;
    if (!a || !b || !normal) return element;
    const nx = Number(normal.x), ny = Number(normal.y), length = Math.hypot(nx, ny);
    const t = Number(thickness || element.thickness);
    if (!(length > 0 && Number.isFinite(t) && t > 0)) return element;
    const offset = t / 2, ux = nx / length, uy = ny / length;
    const point = (source) => ({ x: Number(source.x) + ux * offset, y: Number(source.y) + uy * offset, z: Number(source.z || 0) });
    element.start = point(a);
    element.end = point(b);
    element.thickness = t;
    element.sectionParameters = Object.assign({}, element.sectionParameters || {}, { thickness: t });
    return element;
  }

  function coordinateKey(point) {
    const round = (n) => Math.round(Number(n) * 1000) / 1000;
    return `${round(point.x)}|${round(point.y)}|${round(point.z)}`;
  }

  function generateAnalytical(model) {
    const nodes = [];
    const members = [];
    const shells = [];
    const foundations = [];
    const stairs = [];
    const issues = [];
    const nodeByKey = new Map();

    function getNode(point) {
      const key = coordinateKey(point);
      if (nodeByKey.has(key)) return nodeByKey.get(key).id;
      const node = { id: nextId('node'), x: Number(point.x), y: Number(point.y), z: Number(point.z), physicalElementIds: [] };
      nodeByKey.set(key, node);
      nodes.push(node);
      return node.id;
    }

    (model.physicalElements || []).forEach((element) => {
      if (global.App.StructuralTypes && !global.App.StructuralTypes.get(element.typeDefinitionId)) {
        issues.push({ severity: 'warning', code: 'UNKNOWN_STRUCTURAL_TYPE', elementId: element.id, message: `${element.name}: structural profile reference is missing or unknown; using the default profile for ${element.type}.` });
      }
      if (element.type === 'column') {
        const bottom = (model.storeys || []).find((s) => s.id === element.baseStoreyId);
        const top = (model.storeys || []).find((s) => s.id === element.topStoreyId);
        if (!bottom || !top) return;
        const startId = getNode({ x: element.x, y: element.y, z: bottom.elevation });
        const endId = getNode({ x: element.x, y: element.y, z: top.elevation });
        members.push({
          id: `analytical-${element.id}`, physicalElementId: element.id,
          type: 'column', name: element.name, nodeIds: [startId, endId],
          section: { width: element.width, depth: element.depth, rotation: element.rotation || 0, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null, parameters: clone(element.sectionParameters || {}) },
          releases: { start: false, end: false },
        });
      } else if (element.type === 'beam' && element.start && element.end) {
        const startId = getNode(element.start);
        const endId = getNode(element.end);
        members.push({
          id: `analytical-${element.id}`, physicalElementId: element.id,
          type: 'beam', name: element.name, nodeIds: [startId, endId],
          section: { width: element.width, depth: element.depth, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null, parameters: clone(element.sectionParameters || {}) },
          releases: { start: false, end: false },
        });
      } else if (element.type === 'slab' && Array.isArray(element.corners) && element.corners.length >= 3) {
        const nodeIds = element.corners.map(getNode);
        const openings = (element.openings || []).map((opening) => {
          const ring = opening && (opening.corners || opening.points) || [];
          return { id: opening.id || null, name: opening.name || 'Slab opening', type: opening.type || 'opening', nodeIds: ring.map(getNode) };
        }).filter((opening) => opening.nodeIds.length >= 3);
        const polygonArea = (ring) => {
          if (!Array.isArray(ring) || ring.length < 3) return 0;
          let twice = 0;
          for (let i = 0; i < ring.length; i += 1) {
            const a = ring[i], b = ring[(i + 1) % ring.length];
            twice += Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
          }
          return Math.abs(twice) / 2;
        };
        const grossArea = polygonArea(element.corners);
        const openingArea = (element.openings || []).reduce((sum, opening) => sum + polygonArea(opening && (opening.corners || opening.points)), 0);
        shells.push({
          id: `analytical-${element.id}`, physicalElementId: element.id,
          type: 'slab', name: element.name, nodeIds, openings,
          grossArea, netArea: Math.max(0, grossArea - openingArea),
          section: { thickness: element.thickness, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null, parameters: clone(element.sectionParameters || {}) },
          note: openings.length ? 'Reference shell contains explicit opening rings; verify any future plate mesh and load redistribution against the physical openings.' : null,
        });
      } else if (element.type === 'wall' && element.start && element.end) {
        const bottom = (model.storeys || []).find((s) => s.id === element.baseStoreyId);
        const top = (model.storeys || []).find((s) => s.id === element.topStoreyId);
        if (!bottom || !top) return;
        const nodeIds = [
          getNode({ x: element.start.x, y: element.start.y, z: bottom.elevation }),
          getNode({ x: element.end.x, y: element.end.y, z: bottom.elevation }),
          getNode({ x: element.end.x, y: element.end.y, z: top.elevation }),
          getNode({ x: element.start.x, y: element.start.y, z: top.elevation }),
        ];
        shells.push({
          id: `analytical-${element.id}`, physicalElementId: element.id,
          type: 'wall', name: element.name, nodeIds,
          section: { thickness: element.thickness, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null, parameters: clone(element.sectionParameters || {}) },
        });
      } else if (element.type === 'footing') {
        const level = (model.storeys || []).find((s) => s.id === element.storeyId);
        if (!level) return;
        const hx = Number(element.widthX) / 2, hy = Number(element.widthY) / 2;
        const a = (Number(element.rotation) || 0) * Math.PI / 180;
        const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([x, y]) => ({
          x: element.x + x * Math.cos(a) - y * Math.sin(a),
          y: element.y + x * Math.sin(a) + y * Math.cos(a),
          z: level.elevation,
        }));
        foundations.push({
          id: `analytical-${element.id}`, physicalElementId: element.id,
          type: 'isolated-footing', name: element.name,
          nodeIds: corners.map(getNode),
          section: { widthX: element.widthX, widthY: element.widthY, thickness: element.thickness, typeDefinitionId: element.typeDefinitionId || null, profileType: element.profileType || null, parameters: clone(element.sectionParameters || {}) },
          note: 'Foundation reference geometry; not a finite-element footing mesh.',
        });
      } else if (element.type === 'stair') {
        const base = (model.storeys || []).find((level) => level.id === element.baseStoreyId);
        const top = (model.storeys || []).find((level) => level.id === element.topStoreyId);
        const linkedDefinition = (model._stairDefinitions || []).find((item) => item.id === (element.designLinks || {}).stair);
        const definition = linkedDefinition || (element.stairInstance && element.stairInstance.definitionSnapshot) || null;
        if (!base || !top || !definition || !global.App.StairGeometry) {
          issues.push({ severity: 'warning', code: 'INCOMPLETE_STAIR_REFERENCE', elementId: element.id, message: `${element.name}: link a valid staircase definition and base/top storeys before generating reference geometry.` });
          return;
        }
        const resolved = global.App.StairModel.cloneStair(definition);
        resolved.geometry = Object.assign({}, resolved.geometry, (element.stairInstance && element.stairInstance.geometry) || {});
        resolved.geometry.floorHeight = Number(top.elevation) - Number(base.elevation);
        const geo = global.App.StairGeometry.compute(resolved);
        const angle = (Number(element.rotation) || 0) * Math.PI / 180;
        const c = Math.cos(angle), sn = Math.sin(angle);
        const transform = (point, elevation) => ({
          x: Number(element.x) + point.x * c - point.y * sn,
          y: Number(element.y) + point.x * sn + point.y * c,
          z: Number(base.elevation) + Number(elevation || 0),
        });
        stairs.push({
          id: `analytical-${element.id}`, physicalElementId: element.id, type: resolved.type,
          name: element.name, definitionId: linkedDefinition ? linkedDefinition.id : null, unlinked: !linkedDefinition, baseStoreyId: base.id, topStoreyId: top.id,
          flights: geo.flights.map((flight) => ({
            index: flight.index,
            footprint: global.App.StairGeometry.flightPlanRect(geo, flight, 0, flight.L).map((point) => transform(point, flight.baseZ)),
            start: transform(global.App.StairGeometry.planPoint(geo, flight, 0, geo.W / 2), flight.baseZ),
            end: transform(global.App.StairGeometry.planPoint(geo, flight, flight.L, geo.W / 2), flight.baseZ + flight.rise),
          })),
          supportNodes: [
            getNode(transform(global.App.StairGeometry.planPoint(geo, geo.flights[0], 0, geo.W / 2), 0)),
            getNode(transform(global.App.StairGeometry.planPoint(geo, geo.flights[geo.flights.length - 1], geo.flights[geo.flights.length - 1].L, geo.W / 2), geo.floorHeight)),
          ],
          participation: 'reference-only',
          note: 'Stair geometry and support references only; stair stiffness is not included in structural analysis.',
        });
      }
    });

    nodes.forEach((node) => {
      members.forEach((member) => {
        if (member.nodeIds.includes(node.id) && !node.physicalElementIds.includes(member.physicalElementId)) {
          node.physicalElementIds.push(member.physicalElementId);
        }
      });
      shells.forEach((shell) => {
        if (shell.nodeIds.includes(node.id) && !node.physicalElementIds.includes(shell.physicalElementId)) {
          node.physicalElementIds.push(shell.physicalElementId);
        }
      });
      foundations.forEach((foundation) => {
        if (foundation.nodeIds.includes(node.id) && !node.physicalElementIds.includes(foundation.physicalElementId)) {
          node.physicalElementIds.push(foundation.physicalElementId);
        }
      });
      stairs.forEach((stair) => {
        if (stair.supportNodes.includes(node.id) && !node.physicalElementIds.includes(stair.physicalElementId)) node.physicalElementIds.push(stair.physicalElementId);
      });
    });

    return {
      schemaVersion: SCHEMA_VERSION, status: 'current', nodes, members, shells, foundations, stairs, issues,
      generatedAt: new Date().toISOString(), sourceRevision: model.revision || 0,
    };
  }

  function validate(model) {
    const issues = [];
    const axes = ['x', 'y'];
    axes.forEach((axis) => {
      const grids = model.grids && Array.isArray(model.grids[axis]) ? model.grids[axis] : [];
      const labels = new Set();
      grids.forEach((grid) => {
        if (labels.has(String(grid.label).toLowerCase())) issues.push({ severity: 'error', code: 'DUPLICATE_GRID_LABEL', message: `Duplicate ${axis.toUpperCase()} grid label: ${grid.label}` });
        labels.add(String(grid.label).toLowerCase());
      });
      const positions = grids.map((g) => Number(g.position));
      if (new Set(positions).size !== positions.length) issues.push({ severity: 'error', code: 'DUPLICATE_GRID_POSITION', message: `Two ${axis.toUpperCase()} grids occupy the same position.` });
      if (grids.length < 2) issues.push({ severity: 'warning', code: 'INSUFFICIENT_GRIDS', message: `Add at least two ${axis.toUpperCase()} grids to define a building bay.` });
    });

    const storeyIds = new Set((model.storeys || []).map((s) => s.id));
    const storeyElevations = (model.storeys || []).map((s) => Number(s.elevation));
    if (new Set(storeyElevations).size !== storeyElevations.length) issues.push({ severity: 'error', code: 'DUPLICATE_STOREY_ELEVATION', message: 'Two storeys have the same elevation.' });

    (model.physicalElements || []).forEach((element) => {
      if (element.type === 'column') {
        if (![element.x, element.y, element.width, element.depth].every(Number.isFinite) || element.width <= 0 || element.depth <= 0) {
          issues.push({ severity: 'error', code: 'INVALID_COLUMN_GEOMETRY', elementId: element.id, message: `${element.name}: invalid location or section dimensions.` });
        }
        if (!storeyIds.has(element.baseStoreyId) || !storeyIds.has(element.topStoreyId)) {
          issues.push({ severity: 'error', code: 'MISSING_COLUMN_LEVEL', elementId: element.id, message: `${element.name}: base or top storey is missing.` });
        } else {
          const bottom = model.storeys.find((s) => s.id === element.baseStoreyId);
          const top = model.storeys.find((s) => s.id === element.topStoreyId);
          if (top.elevation <= bottom.elevation) issues.push({ severity: 'error', code: 'INVALID_COLUMN_HEIGHT', elementId: element.id, message: `${element.name}: top elevation must be above base elevation.` });
        }
        const profile = element.sectionParameters || {};
        if (element.profileType === 'custom' && global.App.StructuralTypes) {
          const outline = global.App.StructuralTypes.parseOutlineText(profile.outlineVerticesText || profile.vertices);
          const validation = global.App.StructuralTypes.validateOutline(outline);
          if (!validation.valid) issues.push({ severity: 'error', code: 'INVALID_CUSTOM_COLUMN_OUTLINE', elementId: element.id, message: `${element.name}: ${validation.reason}` });
        } else if (element.profileType === 'lshape') {
          const length = Number(profile.length || element.width), width = Number(profile.width || element.depth);
          const t1 = Number(profile.flangeThk1), t2 = Number(profile.flangeThk2);
          if (!(t1 > 0 && t1 < length && t2 > 0 && t2 < width)) issues.push({ severity: 'error', code: 'INVALID_L_COLUMN_PROFILE', elementId: element.id, message: `${element.name}: both L-section limb thicknesses must be positive and smaller than their overall dimensions.` });
        } else if (element.profileType === 'tshape') {
          const length = Number(profile.length || element.width), width = Number(profile.width || element.depth);
          const flange = Number(profile.flangeThk), web = Number(profile.webThk);
          if (!(flange > 0 && flange < width && web > 0 && web < length)) issues.push({ severity: 'error', code: 'INVALID_T_COLUMN_PROFILE', elementId: element.id, message: `${element.name}: T-section flange and web thicknesses must be positive and smaller than their overall dimensions.` });
        }
      } else if (element.type === 'beam') {
        if (!element.start || !element.end || ![element.start.x, element.start.y, element.start.z, element.end.x, element.end.y, element.end.z, element.width, element.depth].every(Number.isFinite)) {
          issues.push({ severity: 'error', code: 'INVALID_BEAM_GEOMETRY', elementId: element.id, message: `${element.name}: incomplete beam geometry.` });
        } else if (!(Number(element.width) > 0 && Number(element.depth) > 0)) {
          issues.push({ severity: 'error', code: 'INVALID_BEAM_SECTION', elementId: element.id, message: `${element.name}: beam width and depth must be positive.` });
        } else if (coordinateKey(element.start) === coordinateKey(element.end)) {
          issues.push({ severity: 'error', code: 'ZERO_LENGTH_BEAM', elementId: element.id, message: `${element.name}: start and end points are coincident.` });
        }
        if (['t-beam', 'l-beam', 'inverted-t'].includes(element.profileType)) {
          const profile = element.sectionParameters || {};
          const flangeWidth = Number(profile.flangeWidth || element.width);
          const webWidth = Number(profile.webWidth);
          const depth = Number(profile.depth || element.depth);
          const flangeThickness = Number(profile.flangeThickness);
          if (!(flangeWidth > 0 && webWidth > 0 && webWidth < flangeWidth && depth > 0 && flangeThickness > 0 && flangeThickness < depth)) {
            issues.push({ severity: 'error', code: 'INVALID_NON_RECTANGULAR_BEAM_PROFILE', elementId: element.id, message: `${element.name}: flange width must exceed web width, and flange thickness must be smaller than overall depth.` });
          }
        }
      } else if (element.type === 'slab') {
        if (!Array.isArray(element.corners) || element.corners.length < 3 || !(Number(element.thickness) > 0)) {
          issues.push({ severity: 'error', code: 'INVALID_SLAB_GEOMETRY', elementId: element.id, message: `${element.name}: slab needs at least three corners and positive thickness.` });
        }
        const profile = element.sectionParameters || {};
        if (element.profileType === 'flat-slab' && !(Number(profile.dropPanelThickness) > Number(element.thickness) && Number(profile.dropPanelRatio) > 0 && Number(profile.dropPanelRatio) < 1)) {
          issues.push({ severity: 'error', code: 'INVALID_FLAT_SLAB_DROP', elementId: element.id, message: `${element.name}: drop-panel total depth must exceed slab thickness and its plan ratio must be between 0 and 1.` });
        }
        if (['one-way-ribbed', 'waffle'].includes(element.profileType)) {
          const ribDepth = Number(profile.ribDepth), ribWidth = Number(profile.ribWidth), ribSpacing = Number(profile.ribSpacing);
          if (!(ribDepth > 0 && ribWidth > 0 && ribSpacing > ribWidth)) issues.push({ severity: 'error', code: 'INVALID_RIBBED_SLAB_PROFILE', elementId: element.id, message: `${element.name}: rib depth and width must be positive and rib spacing must exceed rib width.` });
        }
      } else if (element.type === 'wall') {
        const bottom = (model.storeys || []).find((s) => s.id === element.baseStoreyId);
        const top = (model.storeys || []).find((s) => s.id === element.topStoreyId);
        if (!element.start || !element.end || ![element.start.x, element.start.y, element.end.x, element.end.y, element.thickness].every(Number.isFinite) || !(Number(element.thickness) > 0) || !bottom || !top || top.elevation <= bottom.elevation) {
          issues.push({ severity: 'error', code: 'INVALID_WALL_GEOMETRY', elementId: element.id, message: `${element.name}: wall needs a valid plan segment, positive thickness and ordered storey references.` });
        } else if (Math.hypot(element.end.x - element.start.x, element.end.y - element.start.y) < 0.001) {
          issues.push({ severity: 'error', code: 'ZERO_LENGTH_WALL', elementId: element.id, message: `${element.name}: wall start and end points are coincident.` });
        }
        const profile = element.sectionParameters || {};
        if (element.profileType === 'core') {
          const planLength = element.start && element.end ? Math.hypot(element.end.x - element.start.x, element.end.y - element.start.y) : 0;
          if (!(Number(profile.returnLength) > 0 && planLength > 2 * Number(element.thickness))) issues.push({ severity: 'error', code: 'INVALID_CORE_WALL_PROFILE', elementId: element.id, message: `${element.name}: U-core returns must be positive and the core baseline must exceed twice the wall thickness.` });
        }
        if (element.profileType === 'retaining' && !(Number(profile.baseWidth) >= Number(element.thickness) && Number(profile.baseThickness) > 0)) {
          issues.push({ severity: 'error', code: 'INVALID_RETAINING_WALL_BASE', elementId: element.id, message: `${element.name}: retaining-wall base width and thickness must be positive and wider than the stem.` });
        }
      } else if (element.type === 'stair') {
        const base = (model.storeys || []).find((level) => level.id === element.baseStoreyId);
        const top = (model.storeys || []).find((level) => level.id === element.topStoreyId);
        if (!Number.isFinite(Number(element.x)) || !Number.isFinite(Number(element.y)) || !base || !top || Number(top.elevation) <= Number(base.elevation)) {
          issues.push({ severity: 'error', code: 'INVALID_STAIR_PLACEMENT', elementId: element.id, message: `${element.name}: staircase needs a valid plan position and ordered base/top storeys.` });
        }
        const definitionExists = (model._stairDefinitions || []).some((stair) => stair.id === (element.designLinks || {}).stair);
        if (!definitionExists) issues.push({ severity: 'warning', code: 'UNLINKED_STAIR', elementId: element.id, message: `${element.name}: physical staircase is not linked to a Staircase design definition.` });
      } else if (element.type === 'footing') {
        const level = (model.storeys || []).find((s) => s.id === element.storeyId);
        if (![element.x, element.y, element.widthX, element.widthY, element.thickness].every(Number.isFinite) || !(element.widthX > 0 && element.widthY > 0 && element.thickness > 0) || !level) {
          issues.push({ severity: 'error', code: 'INVALID_FOOTING_GEOMETRY', elementId: element.id, message: `${element.name}: footing needs a valid storey, location and positive dimensions.` });
        }
        const profile = element.sectionParameters || {};
        if (element.profileType === 'isolated-square' && Math.abs(Number(element.widthX) - Number(element.widthY)) > 0.1) {
          issues.push({ severity: 'error', code: 'INVALID_SQUARE_FOOTING_PROFILE', elementId: element.id, message: `${element.name}: an isolated square footing must have equal X and Y dimensions.` });
        }
        if (element.profileType === 'isolated-sloped' && !(Number(profile.topWidthX) > 0 && Number(profile.topWidthY) > 0 && Number(profile.topWidthX) <= element.widthX && Number(profile.topWidthY) <= element.widthY)) {
          issues.push({ severity: 'error', code: 'INVALID_SLOPED_FOOTING_PROFILE', elementId: element.id, message: `${element.name}: top dimensions must be positive and cannot exceed the footing base dimensions.` });
        }
        if (element.profileType === 'isolated-stepped' && !(Number(profile.stepWidthX) > 0 && Number(profile.stepWidthY) > 0 && Number(profile.stepWidthX) <= element.widthX && Number(profile.stepWidthY) <= element.widthY && Number(profile.stepThickness) > 0 && Number(profile.stepThickness) < element.thickness)) {
          issues.push({ severity: 'error', code: 'INVALID_STEPPED_FOOTING_PROFILE', elementId: element.id, message: `${element.name}: upper-step plan dimensions must fit inside the base and step thickness must be smaller than total footing depth.` });
        }
        if (element.profileType === 'combined-trapezoidal' && !(Number(profile.endWidthX) > 0 && Number(profile.endWidthX) <= element.widthX)) {
          issues.push({ severity: 'error', code: 'INVALID_TRAPEZOIDAL_FOOTING_PROFILE', elementId: element.id, message: `${element.name}: the far-end width must be positive and no greater than the maximum footing width.` });
        }
        if (element.profileType === 'pile-cap' && !(Number.isInteger(Number(profile.pileCount)) && Number(profile.pileCount) >= 2 && Number(profile.pileCount) <= 9 && Number(profile.pileDiameter) > 0)) {
          issues.push({ severity: 'error', code: 'INVALID_PILE_CAP_PROFILE', elementId: element.id, message: `${element.name}: pile caps currently support 2–9 piles with a positive pile diameter.` });
        }
      }
    });

    if (!model.physicalElements || !model.physicalElements.length) {
      issues.push({ severity: 'info', code: 'EMPTY_MODEL', message: 'The building model has no physical structural elements yet.' });
    }
    return issues;
  }

  /** Return the topological connected component for a physical element.
   *  Connectivity is read from a fresh analytical projection, not from a stale
   *  cached analytical snapshot. Element IDs and design links remain untouched.
   */
  function getConnectedElementGroup(model, elementId) {
    const elements = Array.isArray(model && model.physicalElements) ? model.physicalElements : [];
    const existing = new Set(elements.map((element) => element.id));
    if (!existing.has(elementId)) return { elementIds: [], jointCount: 0, joints: [] };
    const adjacency = new Map(elements.map((element) => [element.id, new Set()]));
    const joints = [];
    const pointOwners = new Map();
    const pointKey = (point) => `${Math.round(Number(point.x) * 1000) / 1000}|${Math.round(Number(point.y) * 1000) / 1000}|${Math.round(Number(point.z) * 1000) / 1000}`;
    const registerPoint = (point, id) => {
      if (!point || ![point.x, point.y, point.z].every((value) => Number.isFinite(Number(value)))) return;
      const key = pointKey(point);
      if (!pointOwners.has(key)) pointOwners.set(key, { point: { x: Number(point.x), y: Number(point.y), z: Number(point.z) }, ids: new Set() });
      pointOwners.get(key).ids.add(id);
    };
    try {
      const projection = generateAnalytical(model);
      // The analytical projection provides the authoritative shared joints.
      (projection.nodes || []).forEach((node) => {
        (node.physicalElementIds || []).filter((id) => existing.has(id)).forEach((id) => registerPoint(node, id));
      });
      // Add each footing support centroid to the topology. The analytical
      // foundation representation uses corner nodes, while a column bears
      // at the centroid of an isolated footing.
      elements.filter((element) => element.type === 'footing').forEach((footing) => {
        const level = (model.storeys || []).find((item) => item.id === footing.storeyId);
        if (level) registerPoint({ x: footing.x, y: footing.y, z: level.elevation }, footing.id);
      });
      pointOwners.forEach((entry, key) => {
        const ids = [...entry.ids];
        if (ids.length < 2) return;
        joints.push({ nodeId: `edit-joint-${key}`, ...entry.point, elementIds: ids });
        ids.forEach((id) => ids.forEach((other) => { if (id !== other) adjacency.get(id).add(other); }));
      });
    } catch (_) {
      // In an intermediate invalid state, the safe fallback is moving only
      // the selected element rather than guessing at geometric relationships.
    }
    // Include manually reviewed physical relationships when present.
    (model.elementConnections || []).forEach((connection) => {
      const a = connection.fromElementId || connection.elementAId;
      const b = connection.toElementId || connection.elementBId;
      if (existing.has(a) && existing.has(b)) { adjacency.get(a).add(b); adjacency.get(b).add(a); }
    });
    const visited = new Set([elementId]), queue = [elementId];
    while (queue.length) {
      const current = queue.shift();
      (adjacency.get(current) || []).forEach((next) => {
        if (!visited.has(next)) { visited.add(next); queue.push(next); }
      });
    }
    const componentJoints = joints.filter((joint) => joint.elementIds.some((id) => visited.has(id)));
    return { elementIds: [...visited], jointCount: componentJoints.length, joints: componentJoints };
  }

  /** Resolve the move scope safely. A move affects only the picked element
   *  unless the user explicitly enables the connected-structure option.
   *  Keeping this policy in the model layer prevents workspace defaults from
   *  accidentally translating an entire analytical component.
   */
  function getMoveElementIds(model, elementId, options) {
    const elements = Array.isArray(model && model.physicalElements) ? model.physicalElements : [];
    if (!elements.some((element) => element.id === elementId)) return [];
    const opts = options || {};
    if (opts.includeConnected !== true) return [elementId];
    const group = getConnectedElementGroup(model, elementId);
    return group.elementIds.length ? group.elementIds : [elementId];
  }

  /** Translate a physical element in the global XY plane by a finite offset.
   *  This is a pure operation: source data is not mutated. Grid references are
   *  intentionally cleared because a moved member is no longer guaranteed to
   *  lie on its former reference grids.
   */
  function translateElementGeometry(source, delta) {
    if (!source || typeof source !== 'object') throw new Error('Choose a physical element to move.');
    const dx = Number(delta && delta.x), dy = Number(delta && delta.y);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('Move offset must contain finite X and Y values.');
    const moved = clone(source);
    const shiftPoint = (point) => {
      if (!point || typeof point !== 'object') return point;
      const next = Object.assign({}, point);
      if (Number.isFinite(Number(next.x))) next.x = Number(next.x) + dx;
      if (Number.isFinite(Number(next.y))) next.y = Number(next.y) + dy;
      return next;
    };
    if (Number.isFinite(Number(moved.x))) moved.x = Number(moved.x) + dx;
    if (Number.isFinite(Number(moved.y))) moved.y = Number(moved.y) + dy;
    if (moved.start) moved.start = shiftPoint(moved.start);
    if (moved.end) moved.end = shiftPoint(moved.end);
    if (Array.isArray(moved.corners)) moved.corners = moved.corners.map(shiftPoint);
    if (Array.isArray(moved.openings)) moved.openings = moved.openings.map((opening) => {
      const copy = Object.assign({}, opening);
      if (Array.isArray(copy.corners)) copy.corners = copy.corners.map(shiftPoint);
      if (Array.isArray(copy.points)) copy.points = copy.points.map(shiftPoint);
      return copy;
    });
    if (moved.wallPlacement) {
      moved.wallPlacement = Object.assign({}, moved.wallPlacement);
      ['referenceStart', 'referenceEnd', 'sidePoint'].forEach((key) => {
        if (moved.wallPlacement[key]) moved.wallPlacement[key] = shiftPoint(moved.wallPlacement[key]);
      });
    }
    // A free move must not continue to claim the original grid references.
    ['gridXId', 'gridYId', 'gridRefs', 'startGrid', 'endGrid', 'gridLine'].forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(moved, key)) moved[key] = null;
    });
    // Position changes make element-level design results stale even when a
    // module's own dimensional geometry is unchanged (notably columns,
    // footings and walls). Keep the invalidation inside this pure transform
    // so previews are harmless and every committed caller gets safe data.
    const instanceKeys = ['instanceLoads', 'footingInstance', 'slabInstance', 'wallInstance', 'stairInstance'];
    instanceKeys.forEach((key) => {
      const instance = moved[key];
      if (!instance || typeof instance !== 'object') return;
      instance.results = null;
      instance.status = 'not-calculated';
      instance.sourceRevision = (Number(instance.sourceRevision) || 0) + 1;
    });
    return moved;
  }

  global.App = global.App || {};
  global.App.BuildingModel = {
    SCHEMA_VERSION, nextId, clone, createDefaultModel, normalizeModel,
    createGrid, getGridDimensionPairs, setGridDimension, synchronizeGridDependentGeometry, createStorey, getStorey, elementOccupiesStorey, getStoreyMetrics, updateStorey, deleteStorey, createElement, applyWallPlacement, generateAnalytical, validate, getConnectedElementGroup, getMoveElementIds, translateElementGeometry,
  };
})(window);
