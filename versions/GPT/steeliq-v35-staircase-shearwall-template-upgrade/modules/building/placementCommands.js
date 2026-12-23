/**
 * Building placement command definitions and point-to-geometry helpers.
 * Kept DOM/Three.js independent so command sequences can be regression-tested.
 */
(function (global) {
  'use strict';

  const COMMANDS = {
    column: { label: 'Column', requiredPoints: 1, prompts: ['Specify column insertion point'] },
    beam: { label: 'Beam', requiredPoints: 2, prompts: ['Specify beam start point', 'Specify beam end point'] },
    slab: { label: 'Slab', requiredPoints: 3, prompts: ['Specify first slab corner', 'Specify adjacent slab corner', 'Specify opposite (diagonal) slab corner'] },
    wall: { label: 'Shear wall', requiredPoints: 3, prompts: ['Specify wall reference-face start', 'Specify wall reference-face end', 'Specify the side for wall thickness'] },
    footing: { label: 'Footing', requiredPoints: 2, prompts: ['Specify first footing corner', 'Specify opposite footing corner'] },
  };

  function getCommand(tool) { return COMMANDS[tool] || null; }

  function getPrompt(tool, pointsPlaced) {
    const command = getCommand(tool);
    if (!command) return '';
    const index = Math.min(Math.max(0, Number(pointsPlaced) || 0), command.requiredPoints - 1);
    return command.prompts[index];
  }

  function isComplete(tool, points) {
    const command = getCommand(tool);
    return !!command && Array.isArray(points) && points.length >= command.requiredPoints;
  }

  function createSlabCorners(points, elevation) {
    if (!Array.isArray(points) || points.length !== 3) throw new Error('A slab requires three points.');
    const [a, b, c] = points;
    const abx = Number(b.x) - Number(a.x), aby = Number(b.y) - Number(a.y);
    const acx = Number(c.x) - Number(a.x), acy = Number(c.y) - Number(a.y);
    const cross = abx * acy - aby * acx;
    if (![a.x, a.y, b.x, b.y, c.x, c.y].every(Number.isFinite) || Math.abs(cross) < 1) {
      throw new Error('The third slab point must not lie on the first edge.');
    }
    const z = Number(elevation) || 0;
    const d = { x: Number(a.x) + Number(c.x) - Number(b.x), y: Number(a.y) + Number(c.y) - Number(b.y), z };
    return [a, b, c, d].map((p) => ({ x: Number(p.x), y: Number(p.y), z }));
  }


  /** Three-point wall placement. P1–P2 define the reference face and P3
   *  selects which side receives the physical wall thickness. The stored
   *  reference face remains stable if the linked schedule thickness changes. */
  function createWallFromThreePoints(points, thickness) {
    if (!Array.isArray(points) || points.length !== 3) throw new Error('A shear wall requires three points.');
    const [a, b, side] = points;
    if (![a.x, a.y, b.x, b.y, side.x, side.y].every((value) => Number.isFinite(Number(value)))) {
      throw new Error('Specify three valid wall placement points.');
    }
    const ax = Number(a.x), ay = Number(a.y), bx = Number(b.x), by = Number(b.y);
    const sx = Number(side.x), sy = Number(side.y);
    const dx = bx - ax, dy = by - ay;
    const length = Math.hypot(dx, dy);
    const wallThickness = Number(thickness);
    if (length < 100) throw new Error('Wall reference-face length must be at least 100 mm.');
    if (!Number.isFinite(wallThickness) || wallThickness < 100) throw new Error('Wall thickness must be at least 100 mm.');
    let nx = -dy / length, ny = dx / length;
    const signedOffset = (sx - ax) * nx + (sy - ay) * ny;
    if (Math.abs(signedOffset) < Math.max(10, wallThickness * 0.1)) {
      throw new Error('The third point must be clearly on one side of the wall reference face.');
    }
    if (signedOffset < 0) { nx *= -1; ny *= -1; }
    const half = wallThickness / 2;
    const z0 = Number.isFinite(Number(a.z)) ? Number(a.z) : 0;
    const z1 = Number.isFinite(Number(b.z)) ? Number(b.z) : z0;
    const referenceStart = { x: ax, y: ay, z: z0 };
    const referenceEnd = { x: bx, y: by, z: z1 };
    return {
      start: { x: ax + nx * half, y: ay + ny * half, z: z0 },
      end: { x: bx + nx * half, y: by + ny * half, z: z1 },
      thickness: wallThickness,
      wallPlacement: {
        method: 'three-point-reference-face', referenceStart, referenceEnd,
        normal: { x: nx, y: ny }, sidePoint: { x: sx, y: sy },
      },
    };
  }



  function wallFootprint(start, end, thickness) {
    const dx = Number(end.x) - Number(start.x), dy = Number(end.y) - Number(start.y);
    const length = Math.hypot(dx, dy) || 1;
    const nx = -dy / length * Number(thickness) / 2;
    const ny = dx / length * Number(thickness) / 2;
    return [
      { x: Number(start.x) + nx, y: Number(start.y) + ny },
      { x: Number(end.x) + nx, y: Number(end.y) + ny },
      { x: Number(end.x) - nx, y: Number(end.y) - ny },
      { x: Number(start.x) - nx, y: Number(start.y) - ny },
    ];
  }
  function rectangleFootprint(center, width, depth, rotation = 0) {
    const angle = Number(rotation || 0) * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    return [[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]].map(([x,y]) => ({
      x: Number(center.x) + x*c - y*s,
      y: Number(center.y) + x*s + y*c,
    }));
  }
  function projectPolygon(points, axis) {
    const values = points.map((point) => point.x * axis.x + point.y * axis.y);
    return { min: Math.min(...values), max: Math.max(...values) };
  }
  function polygonsOverlap(a, b, tolerance = 2) {
    if (!a || !b || a.length < 3 || b.length < 3) return false;
    for (const polygon of [a, b]) {
      for (let i = 0; i < polygon.length; i += 1) {
        const p = polygon[i], q = polygon[(i + 1) % polygon.length];
        const dx = q.x - p.x, dy = q.y - p.y, length = Math.hypot(dx, dy);
        if (length < 1e-9) continue;
        const axis = { x: -dy / length, y: dx / length };
        const pa = projectPolygon(a, axis), pb = projectPolygon(b, axis);
        if (pa.max <= pb.min + tolerance || pb.max <= pa.min + tolerance) return false;
      }
    }
    return true;
  }
  function elementVerticalRange(element, model) {
    const levels = model && model.storeys || [];
    const level = (id) => levels.find((item) => item.id === id);
    if (element.type === 'column' || element.type === 'wall' || element.type === 'stair') {
      const a = level(element.baseStoreyId), b = level(element.topStoreyId);
      return a && b ? [Math.min(Number(a.elevation), Number(b.elevation)), Math.max(Number(a.elevation), Number(b.elevation))] : null;
    }
    if (element.type === 'beam') {
      const z = Number(element.start && element.start.z);
      return Number.isFinite(z) ? [z, z + Math.max(1, Number(element.depth) || 1)] : null;
    }
    return null;
  }
  function columnPlanFootprint(column) {
    const outline = global.App && global.App.StructuralTypes && global.App.StructuralTypes.columnOutline(column);
    if (Array.isArray(outline) && outline.length >= 3) {
      const angle = Number(column.rotation || 0) * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
      return outline.map(([x,y]) => ({ x: Number(column.x) + x*c-y*s, y: Number(column.y) + x*s+y*c }));
    }
    return rectangleFootprint(column, Number(column.width) || 300, Number(column.depth) || 300, column.rotation);
  }
  function beamPlanFootprint(beam) {
    const a = beam.start, b = beam.end;
    if (!a || !b) return [];
    const dx = Number(b.x)-Number(a.x), dy = Number(b.y)-Number(a.y), length = Math.hypot(dx,dy);
    if (length < 1) return [];
    const half = Math.max(1, Number(beam.width) || Number(beam.sectionParameters && beam.sectionParameters.webWidth) || 230) / 2;
    const nx = -dy/length*half, ny = dx/length*half;
    return [{x:Number(a.x)+nx,y:Number(a.y)+ny},{x:Number(b.x)+nx,y:Number(b.y)+ny},{x:Number(b.x)-nx,y:Number(b.y)-ny},{x:Number(a.x)-nx,y:Number(a.y)-ny}];
  }
  /** Checks the placed wall's full physical footprint, not just its centreline.
   *  It rejects out-of-envelope placement and plan collisions with columns,
   *  beams at intermediate elevations, and other overlapping wall panels. */
  function validateWallPlacement(model, placement, baseStoreyId, topStoreyId) {
    const errors = [], warnings = [];
    if (!model || !placement || !placement.start || !placement.end) return { valid: false, errors: ['Wall placement geometry is incomplete.'], warnings, polygon: [] };
    const thickness = Number(placement.thickness);
    const polygon = wallFootprint(placement.start, placement.end, thickness);
    const gx = model.grids && model.grids.x || [], gy = model.grids && model.grids.y || [];
    if (gx.length && gy.length) {
      const minX = Math.min(...gx.map((grid) => Number(grid.position))), maxX = Math.max(...gx.map((grid) => Number(grid.position)));
      const minY = Math.min(...gy.map((grid) => Number(grid.position))), maxY = Math.max(...gy.map((grid) => Number(grid.position)));
      if (polygon.some((point) => point.x < minX - 1 || point.x > maxX + 1 || point.y < minY - 1 || point.y > maxY + 1)) {
        errors.push('The full wall thickness extends outside the building grid envelope. Move the reference face inward or choose the other thickness side.');
      }
    }
    const levels = model.storeys || [];
    const base = levels.find((level) => level.id === baseStoreyId), top = levels.find((level) => level.id === topStoreyId);
    if (!base || !top || Number(top.elevation) <= Number(base.elevation)) errors.push('Select a valid base and top storey for the wall.');
    const z0 = base ? Number(base.elevation) : -Infinity, z1 = top ? Number(top.elevation) : Infinity;
    (model.physicalElements || []).forEach((element) => {
      if (!['column', 'beam', 'wall'].includes(element.type)) return;
      const range = elementVerticalRange(element, model);
      if (!range) return;
      const verticalOverlap = element.type === 'beam'
        ? range[0] > z0 + 2 && range[0] < z1 - 2
        : Math.min(z1, range[1]) - Math.max(z0, range[0]) > 2;
      if (!verticalOverlap) return;
      let other = [];
      if (element.type === 'column') other = columnPlanFootprint(element);
      else if (element.type === 'beam') other = beamPlanFootprint(element);
      else if (element.type === 'wall' && element.start && element.end) other = wallFootprint(element.start, element.end, Number(element.thickness) || 200);
      if (polygonsOverlap(polygon, other, 2)) {
        errors.push(`${element.name || element.type} overlaps the proposed wall footprint. Adjust the wall line so the member connects at an edge instead of occupying the same concrete volume.`);
      }
    });
    return { valid: errors.length === 0, errors, warnings, polygon };
  }

  function createFootingFromCorners(first, opposite) {
    if (!first || !opposite || ![first.x, first.y, opposite.x, opposite.y].every(Number.isFinite)) {
      throw new Error('Specify two valid footing corners.');
    }
    const widthX = Math.abs(Number(opposite.x) - Number(first.x));
    const widthY = Math.abs(Number(opposite.y) - Number(first.y));
    if (widthX < 100 || widthY < 100) throw new Error('Footing width and length must each be at least 100 mm.');
    return {
      x: (Number(first.x) + Number(opposite.x)) / 2,
      y: (Number(first.y) + Number(opposite.y)) / 2,
      widthX,
      widthY,
    };
  }

  global.App = global.App || {};
  global.App.BuildingPlacement = { COMMANDS, getCommand, getPrompt, isComplete, createSlabCorners, createWallFromThreePoints, validateWallPlacement, createFootingFromCorners, wallFootprint, polygonsOverlap };
})(window);
