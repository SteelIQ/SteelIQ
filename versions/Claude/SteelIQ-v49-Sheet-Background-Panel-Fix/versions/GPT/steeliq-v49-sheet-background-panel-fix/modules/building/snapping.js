/**
 * BuildingSnap — screen-space object inference for the 3D Building Modeler.
 * Pure geometry only: no DOM and no Three.js dependency.
 *
 * The static candidate geometry is cached per model/elevation/options. Only
 * cursor-dependent grid projections and drawing inferences are rebuilt on
 * pointer movement. Snap tolerance is resolved in projected screen pixels.
 */
(function (global) {
  'use strict';

  const PRIORITY = {
    Endpoint: 0,
    Joint: -1,
    Intersection: 1,
    Corner: 2,
    Midpoint: 3,
    Center: 4,
    Face: 5,
    Extension: 6,
    Perpendicular: 7,
    Parallel: 8,
    'On edge': 9,
    'Axis alignment': 10,
    'Grid intersection': 11,
    'Grid X': 12,
    'Grid Y': 12,
    Grid: 12,
  };
  const preparedCache = new WeakMap();
  const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  const sameLevel = (a, b, tolerance = 2) => finite(a) && Math.abs(Number(a) - Number(b)) <= tolerance;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  function add(out, x, y, z, kind, sourceId, extra) {
    if (![x, y, z].every(finite)) return;
    out.push(Object.assign({
      point: { x: Number(x), y: Number(y), z: Number(z) },
      kind,
      sourceId: sourceId || null,
    }, extra || {}));
  }

  function midpoint(a, b) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  }

  function polygonCentroid(points) {
    let twiceArea = 0, cx = 0, cy = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const cross = Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
      twiceArea += cross;
      cx += (Number(a.x) + Number(b.x)) * cross;
      cy += (Number(a.y) + Number(b.y)) * cross;
    }
    if (Math.abs(twiceArea) < 1e-9) {
      return points.reduce((acc, p) => ({ x: acc.x + Number(p.x) / points.length, y: acc.y + Number(p.y) / points.length }), { x: 0, y: 0 });
    }
    return { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) };
  }

  function closestPointOnSegment(point, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 0 ? clamp01(((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq) : 0;
    return { x: a.x + dx * t, y: a.y + dy * t, z: Number.isFinite(a.z) ? a.z + ((b.z || a.z) - a.z) * t : (b.z || 0) };
  }

  function projectPointOnLine(point, origin, direction) {
    const dx = Number(direction.x), dy = Number(direction.y);
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq < 1e-9) return { x: Number(origin.x), y: Number(origin.y), z: Number(origin.z) || 0, t: 0 };
    const t = ((Number(point.x) - Number(origin.x)) * dx + (Number(point.y) - Number(origin.y)) * dy) / lengthSq;
    return { x: Number(origin.x) + dx * t, y: Number(origin.y) + dy * t, z: Number(origin.z) || 0, t };
  }

  function axisGuide(anchor, point, axis) {
    const z = Number(anchor.z) || 0;
    const span = Math.max(1200, Math.abs(Number(point[axis]) - Number(anchor[axis])) + 1800);
    if (axis === 'x') return {
      type: 'axis-x', label: `RED AXIS · ΔX ${Math.round(Math.abs(Number(point.x) - Number(anchor.x)))} mm`, color: '#e34f4f',
      start: { x: Number(anchor.x) - span, y: Number(anchor.y), z },
      end: { x: Number(anchor.x) + span, y: Number(anchor.y), z },
    };
    return {
      type: 'axis-y', label: `GREEN AXIS · ΔY ${Math.round(Math.abs(Number(point.y) - Number(anchor.y)))} mm`, color: '#31a66b',
      start: { x: Number(anchor.x), y: Number(anchor.y) - span, z },
      end: { x: Number(anchor.x), y: Number(anchor.y) + span, z },
    };
  }

  function segmentIntersection(a, b, c, d) {
    const rx = b.x - a.x, ry = b.y - a.y;
    const sx = d.x - c.x, sy = d.y - c.y;
    const den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    const qpx = c.x - a.x, qpy = c.y - a.y;
    const t = (qpx * sy - qpy * sx) / den;
    const u = (qpx * ry - qpy * rx) / den;
    if (t < -1e-8 || t > 1 + 1e-8 || u < -1e-8 || u > 1 + 1e-8) return null;
    return { x: a.x + t * rx, y: a.y + t * ry, z: Number(a.z) || 0 };
  }

  function prepare(model, elevation, options) {
    const opts = options || {};
    const z = Number(elevation) || 0;
    const snapNodes = opts.snapNodes !== false;
    const snapGrid = opts.snapGrid !== false;
    const cacheKey = `${z}|${snapNodes ? 1 : 0}|${snapGrid ? 1 : 0}|${Number(model && model.revision) || 0}`;
    if (model && typeof model === 'object') {
      const cached = preparedCache.get(model);
      if (cached && cached.key === cacheKey) return cached.context;
    }

    const candidates = [];
    const segments = [];
    const columnFootprints = [];
    let contextPhysicalFootprints = [];
    const elements = model && Array.isArray(model.physicalElements) ? model.physicalElements : [];
    const grids = model && model.grids ? model.grids : { x: [], y: [] };
    const addSegment = (a, b, sourceId) => {
      if (!a || !b || !sameLevel(a.z, z, 5) || !sameLevel(b.z, z, 5)) return;
      const start = { x: Number(a.x), y: Number(a.y), z };
      const end = { x: Number(b.x), y: Number(b.y), z };
      if (![start.x, start.y, end.x, end.y].every(finite)) return;
      segments.push({ a: start, b: end, sourceId });
      add(candidates, start.x, start.y, z, 'Endpoint', sourceId);
      add(candidates, end.x, end.y, z, 'Endpoint', sourceId);
      const mid = midpoint(start, end);
      add(candidates, mid.x, mid.y, z, 'Midpoint', sourceId);
      // The segment itself is resolved against the pointer in screen space.
      candidates.push({ point: mid, kind: 'On edge', sourceId: sourceId || null, segment: { a: start, b: end } });
    };

    if (snapNodes) {
      elements.forEach((el) => {
        if (el.type === 'column') {
          const base = (model.storeys || []).find((s) => s.id === el.baseStoreyId);
          const top = (model.storeys || []).find((s) => s.id === el.topStoreyId);
          const low = base ? Number(base.elevation) : NaN;
          const high = top ? Number(top.elevation) : NaN;
          if (z >= Math.min(low, high) - 2 && z <= Math.max(low, high) + 2) {
            const hx = Math.max(0, Number(el.width) || 0) / 2;
            const hy = Math.max(0, Number(el.depth) || 0) / 2;
            const angle = (Number(el.rotation) || 0) * Math.PI / 180;
            const corners = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]].map(([lx, ly]) => ({
              x: Number(el.x) + lx * Math.cos(angle) - ly * Math.sin(angle),
              y: Number(el.y) + lx * Math.sin(angle) + ly * Math.cos(angle),
              z,
            }));
            columnFootprints.push({ x: Number(el.x), y: Number(el.y), hx, hy, angle, sourceId: el.id });
            corners.forEach((corner) => add(candidates, corner.x, corner.y, z, 'Corner', el.id));
            for (let i = 0; i < corners.length; i++) {
              // Column top-face edges are useful targets when laying a slab
              // across several supports, not just the column centre point.
              addSegment(corners[i], corners[(i + 1) % corners.length], el.id);
              const mid = midpoint(corners[i], corners[(i + 1) % corners.length]);
              add(candidates, mid.x, mid.y, z, 'Midpoint', el.id);
            }
            add(candidates, el.x, el.y, z, 'Center', el.id);
          }
        } else if (el.type === 'beam' && el.start && el.end) {
          addSegment(el.start, el.end, el.id);
        } else if (el.type === 'wall' && el.start && el.end) {
          const base = (model.storeys || []).find((s) => s.id === el.baseStoreyId);
          const top = (model.storeys || []).find((s) => s.id === el.topStoreyId);
          const low = base ? Number(base.elevation) : NaN;
          const high = top ? Number(top.elevation) : NaN;
          if (z >= Math.min(low, high) - 2 && z <= Math.max(low, high) + 2) {
            addSegment({ ...el.start, z }, { ...el.end, z }, el.id);
          }
        } else if (el.type === 'slab' && Array.isArray(el.corners) && el.corners.length >= 3) {
          const corners = el.corners.filter((p) => sameLevel(p.z, z, 5));
          if (corners.length >= 3) {
            corners.forEach((p) => add(candidates, p.x, p.y, z, 'Endpoint', el.id));
            for (let i = 0; i < corners.length; i++) addSegment(corners[i], corners[(i + 1) % corners.length], el.id);
            const center = polygonCentroid(corners);
            add(candidates, center.x, center.y, z, 'Center', el.id);
          }
        } else if (el.type === 'footing') {
          const level = (model.storeys || []).find((s) => s.id === el.storeyId);
          if (level && sameLevel(level.elevation, z, 5)) {
            const hx = Number(el.widthX) / 2, hy = Number(el.widthY) / 2;
            const corners = [
              { x: el.x - hx, y: el.y - hy, z }, { x: el.x + hx, y: el.y - hy, z },
              { x: el.x + hx, y: el.y + hy, z }, { x: el.x - hx, y: el.y + hy, z },
            ];
            corners.forEach((p) => add(candidates, p.x, p.y, z, 'Corner', el.id));
            for (let i = 0; i < corners.length; i++) addSegment(corners[i], corners[(i + 1) % corners.length], el.id);
            add(candidates, el.x, el.y, z, 'Center', el.id);
          }
        }
      });

      // Add each element's real physical plan boundary to the same candidate
      // graph used by every modelling command. Older versions exposed these
      // outline edges only to Place Guide, while normal column/beam/slab/wall/
      // footing placement snapped mostly to member centre lines and selected
      // support points. The outline is static for the model revision, so it is
      // built here and cached with the rest of the snap context.
      const physicalFootprints = [];
      const placement = global.App && global.App.BuildingPlacement;
      if (placement && typeof placement.guidePlanFootprint === 'function') {
        elements.forEach((element) => {
          if (!guideElementActiveAtElevation(element, model, z)) return;
          const outline = placement.guidePlanFootprint(element);
          if (!Array.isArray(outline) || outline.length < 2) return;
          const points = outline.map((p) => ({ x: Number(p.x), y: Number(p.y), z }));
          if (points.some((p) => !finite(p.x) || !finite(p.y))) return;
          physicalFootprints.push({ elementId: element.id, elementType: element.type, points });
          points.forEach((point) => add(candidates, point.x, point.y, z, 'Corner', element.id, { physicalBoundary: true }));
          if (points.length >= 3 && element.type !== 'beam') {
            // Beam centrelines already provide a midpoint snap. Adding a beam
            // footprint centroid here would incorrectly label two crossing
            // beam midpoints as a structural joint.
            const center = polygonCentroid(points);
            add(candidates, center.x, center.y, z, 'Center', element.id, { physicalBoundary: true });
          }
          const edgeCount = points.length === 2 ? 1 : points.length;
          for (let index = 0; index < edgeCount; index += 1) {
            const a = points[index], b = points[(index + 1) % points.length];
            if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
            const mid = midpoint(a, b);
            segments.push({ a, b, sourceId: element.id, physicalBoundary: true });
            add(candidates, mid.x, mid.y, z, 'Midpoint', element.id, { physicalBoundary: true });
            candidates.push({ point: mid, kind: 'On edge', sourceId: element.id, segment: { a, b }, physicalBoundary: true });
          }
        });
      }

      // Real intersections are static for a model revision and are computed
      // once across centre lines and all physical boundary edges. This catches
      // corner-to-edge T-junctions as well as member crossings.
      for (let i = 0; i < segments.length; i++) {
        for (let j = i + 1; j < segments.length; j++) {
          if (segments[i].sourceId === segments[j].sourceId) continue;
          const hit = segmentIntersection(segments[i].a, segments[i].b, segments[j].a, segments[j].b);
          if (hit) add(candidates, hit.x, hit.y, z, 'Intersection', segments[i].sourceId || segments[j].sourceId, {
            sourceIds: [segments[i].sourceId, segments[j].sourceId].filter(Boolean),
            physicalBoundary: !!(segments[i].physicalBoundary || segments[j].physicalBoundary),
          });
        }
      }

      // Explicit multi-element joints make shared beam/column and edge/edge
      // nodes distinguishable from coincident single-member endpoints.
      const jointMap = new Map();
      candidates.forEach((candidate) => {
        if (!['Endpoint', 'Corner', 'Center'].includes(candidate.kind)) return;
        const sourceIds = [candidate.sourceId, ...(candidate.sourceIds || [])].filter(Boolean);
        if (!sourceIds.length) return;
        const key = `${Math.round(candidate.point.x / 2)}:${Math.round(candidate.point.y / 2)}:${Math.round(z / 2)}`;
        const entry = jointMap.get(key) || { point: candidate.point, sourceIds: new Set() };
        sourceIds.forEach((id) => entry.sourceIds.add(id));
        jointMap.set(key, entry);
      });
      jointMap.forEach((entry) => {
        if (entry.sourceIds.size >= 2) {
          add(candidates, entry.point.x, entry.point.y, z, 'Joint', Array.from(entry.sourceIds)[0], {
            sourceIds: Array.from(entry.sourceIds), physicalBoundary: true,
          });
        }
      });

      contextPhysicalFootprints = physicalFootprints;
    }

    const context = {
      model, elevation: z, candidates, segments, columnFootprints, physicalFootprints: contextPhysicalFootprints,
      xGrids: snapGrid && Array.isArray(grids.x) ? grids.x : [],
      yGrids: snapGrid && Array.isArray(grids.y) ? grids.y : [],
      snapNodes, snapGrid,
    };
    if (model && typeof model === 'object') preparedCache.set(model, { key: cacheKey, context });
    return context;
  }

  function atCursor(context, cursor, pendingPoints, options) {
    const out = context.candidates.slice();
    const z = context.elevation;
    const opts = options || {};
    if (context.snapNodes && context.physicalFootprints && context.physicalFootprints.length) {
      // Any active structural footprint can provide a face snap. Preserve the
      // exact picked XY position inside the real plan face so grid fallback
      // cannot pull a placement point away from a support or slab boundary.
      context.physicalFootprints.forEach((footprint) => {
        if (footprint.points && footprint.points.length >= 3 && pointInPolygon(cursor, footprint.points)) {
          add(out, cursor.x, cursor.y, z, 'Face', footprint.elementId, { faceElementType: footprint.elementType, physicalBoundary: true });
        }
      });
    } else if (context.snapNodes && context.columnFootprints && context.columnFootprints.length) {
      // Compatibility fallback for pure geometry consumers that load only
      // BuildingSnap and do not load BuildingPlacement.
      context.columnFootprints.forEach((footprint) => {
        const dx = Number(cursor.x) - footprint.x;
        const dy = Number(cursor.y) - footprint.y;
        const c = Math.cos(footprint.angle), s = Math.sin(footprint.angle);
        const localX = dx * c + dy * s;
        const localY = -dx * s + dy * c;
        if (Math.abs(localX) <= footprint.hx + 1e-6 && Math.abs(localY) <= footprint.hy + 1e-6) {
          add(out, cursor.x, cursor.y, z, 'Face', footprint.sourceId);
        }
      });
    }

    if (context.snapGrid) {
      context.xGrids.forEach((grid) => {
        if (finite(grid.position)) add(out, Number(grid.position), Number(cursor.y), z, 'Grid X', grid.id, { gridId: grid.id });
      });
      context.yGrids.forEach((grid) => {
        if (finite(grid.position)) add(out, Number(cursor.x), Number(grid.position), z, 'Grid Y', grid.id, { gridId: grid.id });
      });
      context.xGrids.forEach((xGrid) => context.yGrids.forEach((yGrid) => {
        if (finite(xGrid.position) && finite(yGrid.position)) add(out, Number(xGrid.position), Number(yGrid.position), z, 'Grid intersection', `${xGrid.id || ''}:${yGrid.id || ''}`, { gridXId: xGrid.id, gridYId: yGrid.id });
      }));
    }

    const points = Array.isArray(pendingPoints) ? pendingPoints : [];
    const anchor = points.length ? points[points.length - 1] : null;
    if (anchor && opts.inferenceGuides !== false) {
      const xAligned = { x: Number(cursor.x), y: Number(anchor.y), z };
      const yAligned = { x: Number(anchor.x), y: Number(cursor.y), z };
      add(out, xAligned.x, xAligned.y, z, 'Axis alignment', null, {
        inferenceAxis: 'x', guide: axisGuide(anchor, xAligned, 'x'),
      });
      add(out, yAligned.x, yAligned.y, z, 'Axis alignment', null, {
        inferenceAxis: 'y', guide: axisGuide(anchor, yAligned, 'y'),
      });

      // Object-dependent inferences use real segment geometry and therefore
      // remain tied to the Object Snap toggle. Axis and parallel guides above
      // are drafting constraints and stay available independently.
      if (context.snapNodes) {
        // Perpendicular foot from the latest accepted point to existing member
        // edges. The guide is the construction line, while the point is the
        // exact orthogonal projection that the user can snap onto.
        context.segments.forEach((segment) => {
          const foot = closestPointOnSegment(anchor, segment.a, segment.b);
          if (Math.hypot(foot.x - anchor.x, foot.y - anchor.y) > 1) {
            add(out, foot.x, foot.y, z, 'Perpendicular', segment.sourceId, {
              guide: {
                type: 'perpendicular',
                label: `PERPENDICULAR · ${Math.round(Math.hypot(foot.x - Number(anchor.x), foot.y - Number(anchor.y)))} mm`,
                color: '#28a6c8',
                start: { x: Number(anchor.x), y: Number(anchor.y), z },
                end: { x: foot.x, y: foot.y, z },
              },
            });
          }
        });

        // Endpoint extensions: project onto the infinite line through each
        // real member only beyond its endpoint. A finite limit avoids distant,
        // unrelated geometry creating long-range snap targets.
        context.segments.forEach((segment) => {
          const dx = segment.b.x - segment.a.x, dy = segment.b.y - segment.a.y;
          const length = Math.hypot(dx, dy);
          if (length < 1) return;
          const projection = projectPointOnLine(cursor, segment.a, { x: dx, y: dy });
          const outsideStart = projection.t < 0;
          const outsideEnd = projection.t > 1;
          if (!outsideStart && !outsideEnd) return;
          const endpoint = outsideStart ? segment.a : segment.b;
          const extensionLength = Math.hypot(projection.x - endpoint.x, projection.y - endpoint.y);
          if (extensionLength < 1 || extensionLength > Math.max(5000, length * 1.5)) return;
          add(out, projection.x, projection.y, z, 'Extension', segment.sourceId, {
            guide: {
              type: 'extension',
              label: `EDGE EXTENSION · ${Math.round(extensionLength)} mm`,
              color: '#d6a33c',
              start: { x: endpoint.x, y: endpoint.y, z },
              end: { x: projection.x, y: projection.y, z },
            },
          });
        });
      }

      // With two accepted points, infer a line parallel to the segment just
      // drawn. This is useful for the third defining point of slabs and walls
      // and does not alter the stored reference geometry.
      if (points.length >= 2) {
        const previous = points[points.length - 2];
        const direction = { x: Number(anchor.x) - Number(previous.x), y: Number(anchor.y) - Number(previous.y) };
        const projection = projectPointOnLine(cursor, anchor, direction);
        const length = Math.hypot(projection.x - cursor.x, projection.y - cursor.y);
        if (Math.hypot(direction.x, direction.y) > 1 && length > 0) {
          const magnitude = Math.max(1500, Math.hypot(cursor.x - anchor.x, cursor.y - anchor.y) + 1500);
          const directionLength = Math.hypot(direction.x, direction.y);
          const ux = direction.x / directionLength, uy = direction.y / directionLength;
          add(out, projection.x, projection.y, z, 'Parallel', null, {
            guide: {
              type: 'parallel', label: `PARALLEL · OFFSET ${Math.round(length)} mm`, color: '#8b72d6',
              start: { x: anchor.x - ux * magnitude, y: anchor.y - uy * magnitude, z },
              end: { x: anchor.x + ux * magnitude, y: anchor.y + uy * magnitude, z },
            },
          });
        }
      }
    }
    return out;
  }

  function pointInPolygon(point, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      const crosses = ((Number(a.y) > Number(point.y)) !== (Number(b.y) > Number(point.y))) &&
        (Number(point.x) < (Number(b.x) - Number(a.x)) * (Number(point.y) - Number(a.y)) / ((Number(b.y) - Number(a.y)) || 1e-12) + Number(a.x));
      if (crosses) inside = !inside;
    }
    return inside;
  }

  function guideElementActiveAtElevation(element, model, elevation) {
    const z = Number(elevation) || 0;
    const levels = model && Array.isArray(model.storeys) ? model.storeys : [];
    const base = levels.find((item) => item.id === element.baseStoreyId);
    const top = levels.find((item) => item.id === element.topStoreyId);
    if (element.type === 'column' || element.type === 'wall' || element.type === 'stair') {
      if (!base || !top) return true;
      return z >= Math.min(Number(base.elevation), Number(top.elevation)) - 5 && z <= Math.max(Number(base.elevation), Number(top.elevation)) + 5;
    }
    if (element.type === 'beam' && element.start && element.end) {
      const topZ = (Number(element.start.z) + Number(element.end.z)) / 2;
      const depth = Number(element.depth) || 450;
      return z >= topZ - depth - 5 && z <= topZ + 5;
    }
    if (element.type === 'slab' && Array.isArray(element.corners) && element.corners.length) {
      const topZ = element.corners.reduce((sum, point) => sum + Number(point.z || 0) / element.corners.length, 0);
      const thickness = Number(element.thickness) || 150;
      return z >= topZ - thickness - 5 && z <= topZ + 5;
    }
    if (element.type === 'footing') {
      const level = levels.find((item) => item.id === element.storeyId);
      if (!level) return true;
      const topZ = Number(level.elevation);
      return z >= topZ - (Number(element.thickness) || 500) - 5 && z <= topZ + 5;
    }
    return true;
  }

  /**
   * Guide-tool snaps use physical plan boundaries for every supported member,
   * in addition to centreline/support nodes from the common snap cache. This
   * catches real beam/wall/slab/footing/stair edges, endpoints, midpoints,
   * intersections and multi-member joints without changing normal placement.
   */
  function buildGuideCandidates(model, cursor, elevation, options) {
    const opts = options || {};
    // Kept as a public compatibility API for the guide tool. In v42 it now
    // shares the same universal structural edge/joint graph as every create
    // command, rather than maintaining a second, divergent snap engine.
    return buildCandidates(model, cursor, elevation, [], {
      snapNodes: true,
      snapGrid: opts.snapGrid !== false,
      inferenceGuides: false,
    });
  }

  function buildCandidates(model, cursor, elevation, pendingPoints, options) {
    return atCursor(prepare(model, elevation, options), cursor, pendingPoints, options);
  }

  function resolveBest(pointer, candidates, project, tolerancePx, snapModes) {
    const tolerance = Number.isFinite(Number(tolerancePx)) ? Number(tolerancePx) : 14;
    const projected = [];
    const modeForKind = { Endpoint: 'endpoints', Joint: 'joints', Intersection: 'intersections', Corner: 'corners', Midpoint: 'midpoints', Center: 'centers', Face: 'faces', 'On edge': 'edges', Extension: 'extensions', Perpendicular: 'perpendicular', Parallel: 'parallel', 'Axis alignment': 'axis' };
    (candidates || []).forEach((candidate) => {
      const mode = modeForKind[candidate.kind];
      if (mode && snapModes && snapModes[mode] === false) return;
      let point = candidate.point;
      let screen = null;
      if (candidate.segment && candidate.segment.a && candidate.segment.b) {
        // Find the nearest point along a model edge in screen space. This is
        // important in perspective views where plan-space distance is wrong.
        const start = project(candidate.segment.a), end = project(candidate.segment.b);
        if (!start || !end) return;
        const pad = tolerance + 4;
        if (pointer.x < Math.min(start.x, end.x) - pad || pointer.x > Math.max(start.x, end.x) + pad ||
            pointer.y < Math.min(start.y, end.y) - pad || pointer.y > Math.max(start.y, end.y) + pad) return;
        let lo = 0, hi = 1;
        const at = (t) => ({
          x: candidate.segment.a.x + (candidate.segment.b.x - candidate.segment.a.x) * t,
          y: candidate.segment.a.y + (candidate.segment.b.y - candidate.segment.a.y) * t,
          z: candidate.segment.a.z + (candidate.segment.b.z - candidate.segment.a.z) * t,
        });
        const screenAt = (t) => project(at(t));
        const distanceSq = (p) => p ? (Number(p.x) - Number(pointer.x)) ** 2 + (Number(p.y) - Number(pointer.y)) ** 2 : Infinity;
        for (let i = 0; i < 18; i++) {
          const t1 = lo + (hi - lo) / 3;
          const t2 = hi - (hi - lo) / 3;
          if (distanceSq(screenAt(t1)) <= distanceSq(screenAt(t2))) hi = t2;
          else lo = t1;
        }
        point = at((lo + hi) / 2);
        screen = project(point);
      } else {
        screen = project(point);
      }
      if (!screen || !finite(screen.x) || !finite(screen.y)) return;
      const distance = Math.hypot(Number(screen.x) - Number(pointer.x), Number(screen.y) - Number(pointer.y));
      // Keep grid crossings projected even when their point is outside the
      // normal radius. If both corresponding axis lines are within tolerance,
      // the crossing must lock both coordinates even when the projected axes
      // meet at a very acute angle and the crossing itself is farther away.
      const candidateTolerance = candidate.kind === 'Grid intersection' ? tolerance * 1.5 : tolerance;
      const withinTolerance = distance <= candidateTolerance;
      if (!withinTolerance && candidate.kind !== 'Grid intersection') return;
      projected.push({ ...candidate, point, distance, withinTolerance, priority: PRIORITY[candidate.kind] == null ? 99 : PRIORITY[candidate.kind] });
    });

    // CAD inference hierarchy: an existing member/column snap must never be
    // displaced by a construction-grid projection merely because that grid
    // happens to be a few pixels nearer. Grid intersection is preferred over
    // a one-axis grid projection, so both coordinates lock together when the
    // pointer is close enough to a true X/Y crossing.
    const chooseNearest = (matches) => {
      if (!matches.length) return null;
      matches.sort((a, b) => a.distance - b.distance || a.priority - b.priority);
      return matches[0];
    };
    const active = projected.filter((candidate) => candidate.withinTolerance);

    // Existing physical geometry has priority over every construction grid.
    const geometric = chooseNearest(active.filter((c) => ['Endpoint', 'Joint', 'Intersection', 'Corner', 'Midpoint', 'Center'].includes(c.kind)));
    if (geometric) return geometric;
    const physicalEdge = chooseNearest(active.filter((c) => c.kind === 'On edge' && c.physicalBoundary));
    if (physicalEdge) return physicalEdge;
    const face = chooseNearest(active.filter((c) => c.kind === 'Face'));
    if (face) return face;
    const inference = chooseNearest(active.filter((c) => ['Extension', 'Perpendicular', 'Parallel', 'On edge', 'Axis alignment'].includes(c.kind)));
    if (inference) return inference;

    // If both projected grid axes are within the pixel tolerance, use their
    // exact shared crossing. This remains reliable when the axes appear at a
    // shallow angle in an oblique camera view.
    const xLine = chooseNearest(active.filter((c) => c.kind === 'Grid X'));
    const yLine = chooseNearest(active.filter((c) => c.kind === 'Grid Y'));
    if (xLine && yLine) {
      const crossing = projected.find((c) => c.kind === 'Grid intersection' &&
        c.gridXId === xLine.gridId && c.gridYId === yLine.gridId);
      if (crossing) return crossing;
    }

    const gridIntersection = chooseNearest(active.filter((c) => c.kind === 'Grid intersection'));
    if (gridIntersection) return gridIntersection;
    return chooseNearest(active.filter((c) => ['Grid X', 'Grid Y', 'Grid'].includes(c.kind)));
  }

  global.App = global.App || {};
  global.App.BuildingSnap = { PRIORITY, prepare, atCursor, buildCandidates, buildUniversalCandidates: buildCandidates, buildGuideCandidates, resolveBest, closestPointOnSegment, projectPointOnLine, segmentIntersection };
})(window);
