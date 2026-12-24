/**
 * Building placement command definitions and point-to-geometry helpers.
 * Kept DOM/Three.js independent so command sequences can be regression-tested.
 */
(function (global) {
  'use strict';

  const DRAFTING_COMMANDS = {
    placeGuide: {
      label: 'Place construction guide',
      shortcut: 'T',
      description: 'Pick or snap to physical member edges, endpoints, corners, midpoints, intersections and joints; then snap the guide offset to nearby model geometry.',
      steps: ['Pick a physical edge or nearby object-snap point', 'Move to preview a snapped perpendicular offset', 'Click to place the persistent guide'],
    },
    inferenceGuides: {
      label: 'SketchUp inference guides', shortcut: 'G', defaultEnabled: true,
      description: 'Show axis alignment, perpendicular, parallel and edge-extension construction guides while creating or editing geometry.',
    },
  };

  const COMMANDS = {
    column: { label: 'Column', requiredPoints: 1, prompts: ['Specify column insertion point'] },
    beam: { label: 'Beam', requiredPoints: 2, prompts: ['Specify beam start point', 'Specify beam end point'] },
    slab: { label: 'Slab', requiredPoints: 3, prompts: ['Specify first slab corner', 'Specify adjacent slab corner', 'Specify opposite (diagonal) slab corner'] },
    wall: { label: 'Shear wall', requiredPoints: 3, prompts: ['Specify wall reference-face start', 'Specify wall reference-face end', 'Specify the side for wall thickness'] },
    footing: { label: 'Footing', requiredPoints: 2, prompts: ['Specify first footing corner', 'Specify opposite footing corner'] },
    move: { label: 'Move element', requiredPoints: 2, prompts: ['Specify move base point', 'Specify move destination point'] },
  };

  function getCommand(tool) { return COMMANDS[tool] || null; }
  function getDraftingCommand(name) { return DRAFTING_COMMANDS[name] || null; }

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
    const length = Math.hypot(dx, dy);
    const t = Number(thickness);
    if (!(length > 1e-9 && Number.isFinite(t) && t > 0)) return [];
    const nx = -dy / length * t / 2;
    const ny = dx / length * t / 2;
    return [
      { x: Number(start.x) + nx, y: Number(start.y) + ny },
      { x: Number(end.x) + nx, y: Number(end.y) + ny },
      { x: Number(end.x) - nx, y: Number(end.y) - ny },
      { x: Number(start.x) - nx, y: Number(start.y) - ny },
    ];
  }

  /**
   * Canonical plan footprint for a physical wall. Every consumer (3D, 2D,
   * validation and clash checks) uses this same polygon so reference-face
   * placement cannot drift because of a second, independent thickness offset.
   *
   * Three-point walls keep the picked P1-P2 face in wallPlacement and derive
   * the opposite face by the selected unit normal. Legacy walls remain centred
   * on start/end. Core walls are represented as one concave U-shaped polygon.
   */
  function wallElementFootprint(element) {
    if (!element || !element.start || !element.end) return [];
    const thickness = Number(element.thickness || (element.sectionParameters && element.sectionParameters.thickness));
    if (!(Number.isFinite(thickness) && thickness > 0)) return [];

    const placement = element.wallPlacement || null;
    const a = placement && placement.referenceStart ? placement.referenceStart : element.start;
    const b = placement && placement.referenceEnd ? placement.referenceEnd : element.end;
    const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
    const length = Math.hypot(dx, dy);
    if (!(length > 1e-6)) return [];
    const ux = dx / length, uy = dy / length;
    let nx = -uy, ny = ux;
    if (placement && placement.normal) {
      const normalLength = Math.hypot(Number(placement.normal.x), Number(placement.normal.y));
      if (normalLength > 1e-9) {
        nx = Number(placement.normal.x) / normalLength;
        ny = Number(placement.normal.y) / normalLength;
      }
    }

    if (element.profileType === 'core') {
      const returnLength = Number(element.sectionParameters && element.sectionParameters.returnLength) || 1500;
      if (!(returnLength > 0 && length > thickness * 2)) return [];
      const along = (point, distance) => ({ x: Number(point.x) + ux * distance, y: Number(point.y) + uy * distance });
      const offset = (point, distance) => ({ x: Number(point.x) + nx * distance, y: Number(point.y) + ny * distance });
      const aInner = along(a, thickness), bInner = along(b, -thickness);
      return [
        { x: Number(a.x), y: Number(a.y) },
        { x: Number(b.x), y: Number(b.y) },
        offset(b, thickness),
        offset(bInner, thickness),
        offset(bInner, thickness + returnLength),
        offset(aInner, thickness + returnLength),
        offset(aInner, thickness),
        offset(a, thickness),
      ];
    }

    if (placement && placement.referenceStart && placement.referenceEnd) {
      return [
        { x: Number(a.x), y: Number(a.y) },
        { x: Number(b.x), y: Number(b.y) },
        { x: Number(b.x) + nx * thickness, y: Number(b.y) + ny * thickness },
        { x: Number(a.x) + nx * thickness, y: Number(a.y) + ny * thickness },
      ];
    }
    return wallFootprint(element.start, element.end, thickness);
  }
  /**
   * Convex pieces used for clash tests. A U/core wall is concave, so applying
   * the Separating Axis Theorem to its outline as if it were convex can report
   * false clashes (or miss a real one). Decompose its web and two returns into
   * three rectangles while retaining wallElementFootprint() as the display
   * outline shared by 2D and 3D.
   */
  function wallElementCollisionFootprints(element) {
    const outline = wallElementFootprint(element);
    if (outline.length < 3) return [];
    if (!element || element.profileType !== 'core') return [outline];
    const placement = element.wallPlacement || null;
    const a = placement && placement.referenceStart ? placement.referenceStart : element.start;
    const b = placement && placement.referenceEnd ? placement.referenceEnd : element.end;
    const thickness = Number(element.thickness || (element.sectionParameters && element.sectionParameters.thickness));
    const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
    const length = Math.hypot(dx, dy);
    if (!(length > thickness * 2 && thickness > 0)) return [];
    const ux = dx / length, uy = dy / length;
    let nx = -uy, ny = ux;
    if (placement && placement.normal) {
      const nl = Math.hypot(Number(placement.normal.x), Number(placement.normal.y));
      if (nl > 1e-9) { nx = Number(placement.normal.x) / nl; ny = Number(placement.normal.y) / nl; }
    }
    const returnLength = Number(element.sectionParameters && element.sectionParameters.returnLength) || 1500;
    const along = (point, distance) => ({ x: Number(point.x) + ux * distance, y: Number(point.y) + uy * distance });
    const offset = (point, distance) => ({ x: Number(point.x) + nx * distance, y: Number(point.y) + ny * distance });
    const aIn = along(a, thickness), bIn = along(b, -thickness);
    return [
      [ { x:Number(a.x), y:Number(a.y) }, { x:Number(b.x), y:Number(b.y) }, offset(b, thickness), offset(a, thickness) ],
      [ offset(a, thickness), offset(aIn, thickness), offset(aIn, thickness + returnLength), offset(a, thickness + returnLength) ],
      [ offset(bIn, thickness), offset(b, thickness), offset(b, thickness + returnLength), offset(bIn, thickness + returnLength) ],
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
  function slabVerticalRange(element) {
    const corners = element && Array.isArray(element.corners) ? element.corners : [];
    if (corners.length < 3 || !corners.every((point) => Number.isFinite(Number(point.z)))) return null;
    const top = corners.reduce((sum, point) => sum + Number(point.z), 0) / corners.length;
    const thickness = Number(element.thickness || (element.sectionParameters && element.sectionParameters.thickness));
    if (!(Number.isFinite(top) && Number.isFinite(thickness) && thickness > 0)) return null;
    return { bottom: top - thickness, top, thickness };
  }

  function elementVerticalRange(element, model) {
    const levels = model && model.storeys || [];
    const level = (id) => levels.find((item) => item.id === id);
    if (element.type === 'column' || element.type === 'wall' || element.type === 'stair') {
      const a = level(element.baseStoreyId), b = level(element.topStoreyId);
      return a && b ? [Math.min(Number(a.elevation), Number(b.elevation)), Math.max(Number(a.elevation), Number(b.elevation))] : null;
    }
    if (element.type === 'beam') {
      // Beam start/end Z is the top-of-beam / floor datum. Concrete depth
      // therefore extends downward from that reference elevation.
      const top = Number(element.start && element.start.z);
      const depth = Math.max(1, Number(element.depth) || 1);
      return Number.isFinite(top) ? [top - depth, top] : null;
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

  function guidePlanFootprint(element) {
    if (!element) return [];
    if (element.type === 'slab' && Array.isArray(element.corners) && element.corners.length >= 3) {
      return element.corners.map((point) => ({ x: Number(point.x), y: Number(point.y), z: Number(point.z) || 0 }));
    }
    if (element.type === 'wall') {
      const outline = wallElementFootprint(element);
      if (outline.length >= 3) return outline;
    }
    if (element.type === 'beam') {
      const outline = beamPlanFootprint(element);
      if (outline.length >= 3) return outline;
      if (element.start && element.end) return [element.start, element.end];
    }
    if (element.type === 'column') return columnPlanFootprint(element);
    if (element.type === 'footing') {
      const outline = rectangleFootprint(element, Number(element.widthX) || 1800, Number(element.widthY) || 1800, element.rotation);
      return outline;
    }
    if (element.type === 'stair') {
      const geometry = element.stairInstance && element.stairInstance.geometry || {};
      const width = Number(geometry.width || geometry.W || element.width || 1500);
      const depth = Number(geometry.length || geometry.totalLength || element.depth || 3000);
      return rectangleFootprint(element, width, depth, element.rotation);
    }
    if (Array.isArray(element.footprint) && element.footprint.length >= 3) return element.footprint;
    return [];
  }

  function closestPointOnSegment2D(point, a, b) {
    const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-9) return { x: Number(a.x), y: Number(a.y), t: 0, distance: Math.hypot(Number(point.x)-Number(a.x), Number(point.y)-Number(a.y)) };
    const t = Math.max(0, Math.min(1, ((Number(point.x)-Number(a.x))*dx + (Number(point.y)-Number(a.y))*dy) / lengthSquared));
    const x = Number(a.x) + dx * t, y = Number(a.y) + dy * t;
    return { x, y, t, distance: Math.hypot(Number(point.x)-x, Number(point.y)-y) };
  }

  /** Resolve the closest real plan edge on a picked physical member. The returned
   *  reference is plain model-coordinate data so it can be previewed, tested,
   *  saved and restored without retaining a Three.js object or raycast hit. */
  function createGuideReference(element, hitPoint, snapResult) {
    if (!element || !hitPoint || ![hitPoint.x, hitPoint.y].every((value) => Number.isFinite(Number(value)))) return null;
    const outline = guidePlanFootprint(element);
    if (!Array.isArray(outline) || outline.length < 2) return null;
    const segments = outline.length === 2 ? [[outline[0], outline[1]]] : outline.map((point, index) => [point, outline[(index + 1) % outline.length]]);
    let best = null;
    segments.forEach(([a, b], index) => {
      if (![a.x, a.y, b.x, b.y].every((value) => Number.isFinite(Number(value)))) return;
      const projected = closestPointOnSegment2D(hitPoint, a, b);
      const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
      const length = Math.hypot(dx, dy);
      if (length < 1) return;
      if (!best || projected.distance < best.distance) {
        const zA = Number.isFinite(Number(a.z)) ? Number(a.z) : Number(hitPoint.z) || 0;
        const zB = Number.isFinite(Number(b.z)) ? Number(b.z) : Number(hitPoint.z) || zA;
        best = {
          distance: projected.distance,
          length,
          segmentIndex: index,
          anchor: { x: projected.x, y: projected.y, z: Number(hitPoint.z) || zA },
          edgeStart: { x: Number(a.x), y: Number(a.y), z: zA },
          edgeEnd: { x: Number(b.x), y: Number(b.y), z: zB },
          direction: { x: dx / length, y: dy / length },
          normal: { x: -dy / length, y: dx / length },
        };
      }
    });
    if (!best) return null;
    // Preserve the clicked face/edge as the orientation reference, but project
    // a nearby object-snap target onto that same physical edge. This allows an
    // endpoint/joint snap on a member centreline to land on the corresponding
    // physical edge without randomly switching to the member end-cap.
    const snapPoint = snapResult && snapResult.point && [snapResult.point.x, snapResult.point.y].every((value) => Number.isFinite(Number(value)))
      ? closestPointOnSegment2D(snapResult.point, best.edgeStart, best.edgeEnd)
      : null;
    if (snapPoint) best.anchor = { x: snapPoint.x, y: snapPoint.y, z: Number(hitPoint.z) || Number(best.anchor.z) || 0 };
    return {
      elementId: element.id,
      elementName: element.name || element.type || 'Element',
      elementType: element.type || 'element',
      ...best,
      snapKind: snapResult && snapResult.kind || '',
      snapSourceId: snapResult && snapResult.sourceId || null,
      snapPoint: snapPoint ? { x: snapPoint.x, y: snapPoint.y, z: Number(hitPoint.z) || 0 } : null,
      snapTarget: snapResult && snapResult.point ? { ...snapResult.point } : null,
      elevation: Number(hitPoint.z) || Number(best.anchor.z) || 0,
    };
  }

  /** Place a guide parallel to the picked edge, using the cursor's signed
   *  perpendicular distance in the global XY plan plane. A resolved object
   *  snap is used instead of the raw cursor point when one is supplied. */
  function placeGuideFromReference(reference, cursorPoint, snapResult) {
    if (!reference || !reference.anchor || !reference.direction || !reference.normal || !cursorPoint) return null;
    const targetPoint = snapResult && snapResult.point ? snapResult.point : cursorPoint;
    const nx = Number(reference.normal.x), ny = Number(reference.normal.y);
    const offsetMm = (Number(targetPoint.x) - Number(reference.anchor.x)) * nx + (Number(targetPoint.y) - Number(reference.anchor.y)) * ny;
    const origin = {
      x: Number(reference.anchor.x) + nx * offsetMm,
      y: Number(reference.anchor.y) + ny * offsetMm,
      z: Number(reference.elevation != null ? reference.elevation : reference.anchor.z) || 0,
    };
    return {
      sourceElementId: reference.elementId,
      sourceElementName: reference.elementName,
      sourceElementType: reference.elementType,
      sourceSegmentIndex: reference.segmentIndex,
      sourceEdgeStart: { ...reference.edgeStart },
      sourceEdgeEnd: { ...reference.edgeEnd },
      sourceEdgeAnchor: { ...reference.anchor },
      sourceEdgeT: (() => {
        const ex = Number(reference.edgeEnd.x) - Number(reference.edgeStart.x);
        const ey = Number(reference.edgeEnd.y) - Number(reference.edgeStart.y);
        const lengthSquared = ex * ex + ey * ey;
        return lengthSquared > 1e-9
          ? Math.max(0, Math.min(1, ((Number(reference.anchor.x) - Number(reference.edgeStart.x)) * ex + (Number(reference.anchor.y) - Number(reference.edgeStart.y)) * ey) / lengthSquared))
          : 0;
      })(),
      origin,
      direction: { x: Number(reference.direction.x), y: Number(reference.direction.y), z: 0 },
      normal: { x: nx, y: ny },
      offsetMm,
      elevation: origin.z,
      length: Math.hypot(Number(reference.edgeEnd.x)-Number(reference.edgeStart.x), Number(reference.edgeEnd.y)-Number(reference.edgeStart.y)),
      snapKind: snapResult && snapResult.kind || '',
      snapSourceId: snapResult && snapResult.sourceId || null,
      snapPoint: snapResult && snapResult.point ? { ...snapResult.point } : { ...targetPoint },
      rawCursorPoint: { x: Number(cursorPoint.x), y: Number(cursorPoint.y), z: Number(cursorPoint.z) || origin.z },
    };
  }

  function createConstructionGuide(reference, cursorPoint, options = {}) {
    const placement = placeGuideFromReference(reference, cursorPoint);
    if (!placement) throw new Error('Pick a valid element edge before placing a guide.');
    if (Math.abs(placement.offsetMm) < 1) throw new Error('Move away from the picked edge to set a measurable guide offset.');
    return {
      id: options.id || `guide_${Date.now().toString(36)}`,
      name: options.name || `Guide ${Number(options.index) || 1}`,
      type: 'parallel-edge',
      locked: false,
      anchorMode: 'free',
      ...placement,
      createdAt: options.createdAt || new Date().toISOString(),
    };
  }

  /** Recalculate a guide's origin from its reference edge and exact signed offset. */
  function setConstructionGuideOffset(guide, offsetMm) {
    const offset = Number(offsetMm);
    if (!guide || !guide.origin || !guide.direction || !Number.isFinite(offset)) throw new Error('Enter a valid guide offset in millimetres.');
    if (guide.locked) throw new Error('Unlock this guide before changing its offset.');
    const directionLength = Math.hypot(Number(guide.direction.x), Number(guide.direction.y));
    if (directionLength < 1e-9) throw new Error('The guide direction is invalid.');
    const direction = { x: Number(guide.direction.x) / directionLength, y: Number(guide.direction.y) / directionLength };
    let normal = guide.normal && { x: Number(guide.normal.x), y: Number(guide.normal.y) };
    if (!normal || !Number.isFinite(normal.x) || !Number.isFinite(normal.y) || Math.hypot(normal.x, normal.y) < 1e-9) normal = { x: -direction.y, y: direction.x };
    const normalLength = Math.hypot(normal.x, normal.y);
    normal = { x: normal.x / normalLength, y: normal.y / normalLength };
    let anchor = guide.sourceEdgeAnchor && { ...guide.sourceEdgeAnchor };
    if (!anchor || !Number.isFinite(Number(anchor.x)) || !Number.isFinite(Number(anchor.y))) {
      const a = guide.sourceEdgeStart, b = guide.sourceEdgeEnd;
      if (a && b) anchor = closestPointOnSegment2D(guide.origin, a, b);
      else anchor = { x: Number(guide.origin.x) - normal.x * Number(guide.offsetMm || 0), y: Number(guide.origin.y) - normal.y * Number(guide.offsetMm || 0), z: Number(guide.elevation || guide.origin.z || 0) };
    }
    const elevation = Number(guide.elevation != null ? guide.elevation : guide.origin.z) || 0;
    return {
      ...guide,
      direction,
      normal,
      sourceEdgeAnchor: { x: Number(anchor.x), y: Number(anchor.y), z: Number(anchor.z) || elevation },
      origin: { x: Number(anchor.x) + normal.x * offset, y: Number(anchor.y) + normal.y * offset, z: elevation },
      offsetMm: offset,
    };
  }

  /** Re-anchor an element-following guide to the same fractional point on its source edge. */
  function reanchorConstructionGuide(guide, element) {
    if (!guide || !element || guide.anchorMode !== 'element') return guide;
    const outline = guidePlanFootprint(element);
    if (!outline || outline.length < 2) return guide;
    const segments = outline.length === 2 ? [[outline[0], outline[1]]] : outline.map((point, index) => [point, outline[(index + 1) % outline.length]]);
    const index = Math.max(0, Math.min(segments.length - 1, Number(guide.sourceSegmentIndex) || 0));
    const [a, b] = segments[index];
    const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
    const length = Math.hypot(dx, dy);
    if (length < 1) return guide;
    const t = Number.isFinite(Number(guide.sourceEdgeT)) ? Math.max(0, Math.min(1, Number(guide.sourceEdgeT))) : 0.5;
    const anchor = { x: Number(a.x) + dx * t, y: Number(a.y) + dy * t, z: Number(guide.elevation != null ? guide.elevation : a.z) || 0 };
    let direction = { x: dx / length, y: dy / length };
    let normal = { x: -direction.y, y: direction.x };
    const previousNormal = guide.normal || normal;
    if (normal.x * Number(previousNormal.x) + normal.y * Number(previousNormal.y) < 0) {
      direction = { x: -direction.x, y: -direction.y };
      normal = { x: -normal.x, y: -normal.y };
    }
    const offset = Number(guide.offsetMm) || 0;
    return {
      ...guide,
      sourceEdgeStart: { x: Number(a.x), y: Number(a.y), z: Number(a.z) || anchor.z },
      sourceEdgeEnd: { x: Number(b.x), y: Number(b.y), z: Number(b.z) || anchor.z },
      sourceEdgeAnchor: anchor,
      direction,
      normal,
      origin: { x: anchor.x + normal.x * offset, y: anchor.y + normal.y * offset, z: anchor.z },
      elevation: anchor.z,
      sourceElementName: element.name || element.type || guide.sourceElementName,
    };
  }

  /** Create one or more unlocked parallel copies at exact millimetre spacing. */
  function duplicateConstructionGuides(guide, spacingMm, count = 1, options = {}) {
    const spacing = Number(spacingMm), copies = Math.floor(Number(count));
    if (!guide || !Number.isFinite(spacing) || Math.abs(spacing) < 1) throw new Error('Copy spacing must be at least 1 mm.');
    if (!Number.isInteger(copies) || copies < 1 || copies > 20) throw new Error('Choose between 1 and 20 guide copies.');
    const result = [];
    for (let i = 1; i <= copies; i += 1) {
      const next = setConstructionGuideOffset({ ...guide, locked: false }, Number(guide.offsetMm || 0) + spacing * i);
      result.push({ ...next, id: `${options.idPrefix || 'guide'}_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`, name: `${guide.name || 'Guide'} copy ${i}`, locked: false, createdAt: new Date().toISOString() });
    }
    return result;
  }
  /** Checks the placed wall's full physical footprint, not just its centreline.
   *  It rejects out-of-envelope placement and plan collisions with columns,
   *  beams at intermediate elevations, and other overlapping wall panels. */
  function validateWallPlacement(model, placement, baseStoreyId, topStoreyId) {
    const errors = [], warnings = [];
    if (!model || !placement || !placement.start || !placement.end) return { valid: false, errors: ['Wall placement geometry is incomplete.'], warnings, polygon: [] };
    const thickness = Number(placement.thickness);
    // Keep the selected profile and its complete geometry parameters during
    // validation. Core walls have a U-shaped footprint, not just a straight
    // panel, and every return must be checked against the model envelope.
    const proposedElement = Object.assign({ type: 'wall' }, placement, { thickness });
    const polygon = wallElementFootprint(proposedElement);
    const proposedPieces = wallElementCollisionFootprints(proposedElement);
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
        // A beam whose top datum is an internal floor crosses this wall span.
        // Beams at the wall's base/top datum are permitted to frame into it.
        ? range[1] > z0 + 2 && range[1] < z1 - 2
        : Math.min(z1, range[1]) - Math.max(z0, range[0]) > 2;
      if (!verticalOverlap) return;
      let otherPieces = [];
      if (element.type === 'column') otherPieces = [columnPlanFootprint(element)];
      else if (element.type === 'beam') otherPieces = [beamPlanFootprint(element)];
      else if (element.type === 'wall' && element.start && element.end) otherPieces = wallElementCollisionFootprints(element);
      if (proposedPieces.some((proposedPiece) => otherPieces.some((otherPiece) => polygonsOverlap(proposedPiece, otherPiece, 2)))) {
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
  global.App.BuildingPlacement = { COMMANDS, DRAFTING_COMMANDS, getCommand, getDraftingCommand, getPrompt, isComplete, createSlabCorners, createWallFromThreePoints, validateWallPlacement, createFootingFromCorners, wallFootprint, wallElementFootprint, wallElementCollisionFootprints, slabVerticalRange, polygonsOverlap, createGuideReference, placeGuideFromReference, createConstructionGuide, setConstructionGuideOffset, reanchorConstructionGuide, duplicateConstructionGuides, guidePlanFootprint, beamVerticalRange: (beam) => elementVerticalRange(beam, { storeys: [] }) };
})(window);
