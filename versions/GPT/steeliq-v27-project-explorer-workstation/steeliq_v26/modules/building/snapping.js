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
    Intersection: 1,
    Corner: 2,
    Midpoint: 3,
    Center: 4,
    Face: 5,
    Perpendicular: 6,
    'On edge': 7,
    'Axis alignment': 8,
    'Grid intersection': 9,
    'Grid X': 10,
    'Grid Y': 10,
    Grid: 10,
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

      // Real intersections are static for a model revision and are computed once.
      for (let i = 0; i < segments.length; i++) {
        for (let j = i + 1; j < segments.length; j++) {
          if (segments[i].sourceId === segments[j].sourceId) continue;
          const hit = segmentIntersection(segments[i].a, segments[i].b, segments[j].a, segments[j].b);
          if (hit) add(candidates, hit.x, hit.y, z, 'Intersection', segments[i].sourceId || segments[j].sourceId);
        }
      }
    }

    const context = {
      model, elevation: z, candidates, segments, columnFootprints,
      xGrids: snapGrid && Array.isArray(grids.x) ? grids.x : [],
      yGrids: snapGrid && Array.isArray(grids.y) ? grids.y : [],
      snapNodes, snapGrid,
    };
    if (model && typeof model === 'object') preparedCache.set(model, { key: cacheKey, context });
    return context;
  }

  function atCursor(context, cursor, pendingPoints) {
    const out = context.candidates.slice();
    const z = context.elevation;
    if (context.snapNodes && context.columnFootprints && context.columnFootprints.length) {
      // A column's top face is a valid support surface. When the cursor is
      // inside the rotated footprint, preserve the exact picked XY point and
      // classify it as an object hit so grid fallback cannot pull a slab
      // corner away from the column face.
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
        if (finite(grid.position)) add(out, Number(grid.position), cursor.y, z, 'Grid X', grid.id, { gridAxis: 'x', gridId: grid.id });
      });
      context.yGrids.forEach((grid) => {
        if (finite(grid.position)) add(out, cursor.x, Number(grid.position), z, 'Grid Y', grid.id, { gridAxis: 'y', gridId: grid.id });
      });
      context.xGrids.forEach((gx) => context.yGrids.forEach((gy) => {
        if (finite(gx.position) && finite(gy.position)) {
          add(out, Number(gx.position), Number(gy.position), z, 'Grid intersection', `${gx.id || ''}:${gy.id || ''}`, {
            gridXId: gx.id, gridYId: gy.id,
          });
        }
      }));
    }

    const anchor = Array.isArray(pendingPoints) && pendingPoints.length ? pendingPoints[0] : null;
    if (anchor && context.snapNodes) {
      add(out, Number(anchor.x), Number(cursor.y), z, 'Axis alignment');
      add(out, Number(cursor.x), Number(anchor.y), z, 'Axis alignment');
      context.segments.forEach((segment) => {
        const foot = closestPointOnSegment(anchor, segment.a, segment.b);
        if (Math.hypot(foot.x - anchor.x, foot.y - anchor.y) > 1) add(out, foot.x, foot.y, z, 'Perpendicular', segment.sourceId);
      });
    }
    return out;
  }

  function buildCandidates(model, cursor, elevation, pendingPoints, options) {
    return atCursor(prepare(model, elevation, options), cursor, pendingPoints);
  }

  function resolveBest(pointer, candidates, project, tolerancePx) {
    const tolerance = Number.isFinite(Number(tolerancePx)) ? Number(tolerancePx) : 14;
    const projected = [];
    (candidates || []).forEach((candidate) => {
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
    const geometric = chooseNearest(active.filter((c) => ['Endpoint', 'Intersection', 'Corner', 'Midpoint', 'Center'].includes(c.kind)));
    if (geometric) return geometric;
    const face = chooseNearest(active.filter((c) => c.kind === 'Face'));
    if (face) return face;
    const inference = chooseNearest(active.filter((c) => ['Perpendicular', 'On edge', 'Axis alignment'].includes(c.kind)));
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
  global.App.BuildingSnap = { PRIORITY, prepare, atCursor, buildCandidates, resolveBest, closestPointOnSegment, segmentIntersection };
})(window);
