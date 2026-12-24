/**
 * BuildingInference — SketchUp-style construction inference layered on the
 * shared BuildingSnap candidate engine. Pure geometry only; no DOM/Three.js.
 *
 * v38 adds axis locks, edge extensions, parallel and perpendicular inferences.
 * It deliberately emits existing resolver kinds so v37's geometric snap
 * priority and screen-space tolerance remain authoritative.
 */
(function (global) {
  'use strict';

  const finite = (value) => Number.isFinite(Number(value));
  const EPS = 1e-8;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function point(x, y, z) { return { x: Number(x), y: Number(y), z: Number(z) || 0 }; }
  function distance(a, b) { return Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y)); }
  function dot(ax, ay, bx, by) { return ax * bx + ay * by; }

  function projectToLine(cursor, a, b, infinite = true) {
    const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq < EPS) return null;
    const rawT = dot(Number(cursor.x) - Number(a.x), Number(cursor.y) - Number(a.y), dx, dy) / lengthSq;
    const t = infinite ? rawT : clamp(rawT, 0, 1);
    return { point: point(Number(a.x) + dx * t, Number(a.y) + dy * t, cursor.z), t: rawT, length: Math.sqrt(lengthSq) };
  }

  function guide(label, color, lines, type) {
    return { type, label, color, lines: lines.filter((line) => line && line.start && line.end && distance(line.start, line.end) > 1) };
  }

  function candidate(out, target, kind, sourceId, guideData) {
    if (!target || ![target.x, target.y, target.z].every(finite)) return;
    out.push({
      point: point(target.x, target.y, target.z),
      kind,
      sourceId: sourceId || null,
      guide: guideData,
    });
  }

  function enrichCandidates(model, cursor, pendingPoints, baseCandidates, options) {
    const snap = global.App && global.App.BuildingSnap;
    if (!snap || !model || !cursor || !Array.isArray(baseCandidates)) return baseCandidates || [];
    const pending = Array.isArray(pendingPoints) ? pendingPoints.filter(Boolean) : [];
    if (!pending.length) return baseCandidates;

    const context = snap.prepare(model, Number(cursor.z) || 0, options || {});
    const anchor = pending[pending.length - 1];
    const z = Number(cursor.z) || Number(anchor.z) || 0;
    const out = baseCandidates.filter((item) => item.kind !== 'Axis alignment');

    // Red X and green Y alignment guides. A fixed Y coordinate means travel
    // along X; a fixed X coordinate means travel along Y.
    const alongX = point(cursor.x, anchor.y, z);
    const alongY = point(anchor.x, cursor.y, z);
    candidate(out, alongX, 'Axis alignment', null,
      guide('X AXIS', 0xe05252, [{ start: anchor, end: alongX, role: 'primary' }], 'axis-x'));
    candidate(out, alongY, 'Axis alignment', null,
      guide('Y AXIS', 0x32a875, [{ start: anchor, end: alongY, role: 'primary' }], 'axis-y'));

    // A third point in a two/three-point tool should infer from the actual
    // first edge selected by the user, not only from the building grid.
    const references = (context.segments || []).slice();
    if (pending.length >= 2 && distance(pending[0], pending[1]) > 1) {
      references.push({ a: point(pending[0].x, pending[0].y, z), b: point(pending[1].x, pending[1].y, z), sourceId: '__placement-baseline__' });
    }

    references.forEach((segment) => {
      const a = segment.a, b = segment.b;
      const dx = Number(b.x) - Number(a.x), dy = Number(b.y) - Number(a.y);
      const length = Math.hypot(dx, dy);
      if (length < 1) return;
      const ux = dx / length, uy = dy / length;
      const source = segment.sourceId || null;
      const referenceLine = { start: point(a.x, a.y, z), end: point(b.x, b.y, z), role: 'reference' };

      // Parallel: project the cursor onto a line through the latest picked
      // point, parallel to this existing member or selected baseline.
      const parallelT = dot(Number(cursor.x) - Number(anchor.x), Number(cursor.y) - Number(anchor.y), ux, uy);
      const parallelPoint = point(Number(anchor.x) + ux * parallelT, Number(anchor.y) + uy * parallelT, z);
      candidate(out, parallelPoint, 'Axis alignment', source,
        guide('PARALLEL', 0x9272d4, [
          { start: anchor, end: parallelPoint, role: 'primary' },
          referenceLine,
        ], 'parallel'));

      // Perpendicular: project onto the normal passing through the latest
      // picked point. This is especially useful for the third point of walls
      // and slabs, where the baseline is the first two selected points.
      const nx = -uy, ny = ux;
      const perpendicularT = dot(Number(cursor.x) - Number(anchor.x), Number(cursor.y) - Number(anchor.y), nx, ny);
      const perpendicularPoint = point(Number(anchor.x) + nx * perpendicularT, Number(anchor.y) + ny * perpendicularT, z);
      candidate(out, perpendicularPoint, 'Perpendicular', source,
        guide('90° PERPENDICULAR', 0x269fc4, [
          { start: anchor, end: perpendicularPoint, role: 'primary' },
          referenceLine,
        ], 'perpendicular'));

      // Extend a member's supporting line beyond either end. Clamp extension
      // distance so distant/infinite candidates cannot hijack unrelated snaps.
      if (source !== '__placement-baseline__') {
        const projected = projectToLine(cursor, a, b, true);
        if (projected && (projected.t < -1e-5 || projected.t > 1 + 1e-5)) {
          const extensionDistance = projected.t < 0 ? -projected.t * length : (projected.t - 1) * length;
          const maxExtension = Math.max(2500, Math.min(30000, length * 3));
          if (extensionDistance <= maxExtension) {
            const endpoint = projected.t < 0 ? a : b;
            const extended = point(projected.point.x, projected.point.y, z);
            candidate(out, extended, 'On edge', source,
              guide('EDGE EXTENSION', 0xe39a36, [
                { start: endpoint, end: extended, role: 'primary' },
                referenceLine,
              ], 'extension'));
          }
        }
      }
    });

    // Decorate v37's existing perpendicular-to-edge foot candidates with
    // explicit construction guides rather than discarding their behaviour.
    out.forEach((item) => {
      if (item.kind !== 'Perpendicular' || item.guide) return;
      item.guide = guide('PERPENDICULAR TO EDGE', 0x269fc4, [
        { start: anchor, end: item.point, role: 'primary' },
      ], 'perpendicular-foot');
    });

    return out;
  }

  global.App = global.App || {};
  global.App.BuildingInference = { enrichCandidates, projectToLine };
})(typeof window !== 'undefined' ? window : globalThis);
