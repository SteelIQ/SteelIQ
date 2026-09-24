/**
 * Geometry — Phase 1 of the new schema (see phase0-schema.md)
 * -----------------------------------------------------------------------
 * Pure functions, real millimetres, no DOM. Two responsibilities this
 * phase:
 *   1. buildOutline() — the section's true vertex polygon, reading the
 *      NEW `geometry.section` field names (shape/width/depth/...) and
 *      applying `section.orientationDeg` (this is what replaced the old
 *      invertedT/invertedL enum values — a rotation, not a second shape).
 *   2. resolveLongitudinalBars() — turns `column.longitudinalBars[]`
 *      (groups with layer/placement/count) into real {x,y} positions,
 *      the direct equivalent of the old app's Geometry.resolveBars() but
 *      built against the new nested schema and adding real multi-layer
 *      support (the old app only ever had one perimeter layer).
 *
 * Both are called fresh every time — nothing here is ever persisted back
 * onto the column (see Phase 0 decision 5). Tie resolution (resolveTies,
 * resolveTiePath) is NOT in this file yet — that's Phase 2, once
 * `ties[]`/`reinforcementZones[]` have real content instead of the
 * single-zone stub column.js ships for now.
 */
(function (global) {
   'use strict';

  const CIRCLE_APPROX_SIDES = 48;

  function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }
  function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

  function polygonCentroid(vertices) {
    let x = 0, y = 0;
    vertices.forEach((v) => { x += v.x; y += v.y; });
    return { x: x / vertices.length, y: y / vertices.length };
  }

  function perimeter(vertices) {
    let p = 0;
    for (let i = 0; i < vertices.length; i++) p += dist(vertices[i], vertices[(i + 1) % vertices.length]);
    return p;
  }

  function rectVerts(w, h) {
    return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  }

  function regularPolygon(r, sides, cx, cy) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 - Math.PI / 2;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    return pts;
  }

  /** Rotate a vertex list by `deg` about its own centroid — this is the
   *  entire mechanism behind "invertedT"/"invertedL": a 180°-rotated
   *  T-shape IS an inverted T, with identical math to the un-rotated
   *  case, so there is only ever one shape function per family, not two
   *  that have to be kept consistent with each other. */
  function rotateAboutCentroid(vertices, deg) {
    if (!deg) return vertices;
    const c = polygonCentroid(vertices);
    const rad = (deg * Math.PI) / 180;
    const cos = Math.cos(rad), sin = Math.sin(rad);
    return vertices.map((v) => {
      const dx = v.x - c.x, dy = v.y - c.y;
      return { x: c.x + dx * cos - dy * sin, y: c.y + dx * sin + dy * cos };
    });
  }

  /** Offset a (possibly concave, e.g. L/T) polygon inward by distance d.
   *  Identical algorithm to the previous geometry.js — this part of the
   *  old module was pure, correct computational geometry, not "old
   *  software architecture," so it's carried forward rather than
   *  reinvented. */
  function offsetPolygon(vertices, d) {
    const n = vertices.length;
    if (d <= 0) return vertices.map((v) => ({ x: v.x, y: v.y }));
    const centroid = polygonCentroid(vertices);
    const offsetLines = [];
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const dir = { x: dx / len, y: dy / len };
      const n1 = { x: -dir.y, y: dir.x };
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const towardCentroid = { x: centroid.x - mid.x, y: centroid.y - mid.y };
      const sign = (n1.x * towardCentroid.x + n1.y * towardCentroid.y) >= 0 ? 1 : -1;
      const normal = { x: n1.x * sign, y: n1.y * sign };
      offsetLines.push({ p: { x: a.x + normal.x * d, y: a.y + normal.y * d }, dir });
    }
    const result = [];
    for (let i = 0; i < n; i++) {
      const prev = offsetLines[(i - 1 + n) % n];
      const cur = offsetLines[i];
      const pt = lineIntersect(prev.p, prev.dir, cur.p, cur.dir);
      result.push(pt || vertices[i]);
    }
    return result;
  }

  function lineIntersect(p1, d1, p2, d2) {
    const denom = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(denom) < 1e-9) return null;
    const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / denom;
    return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
  }

  /** True vertex outline (mm, local coords), reading the NEW
   *  `geometry.section` field names. `orientationDeg` is applied last,
   *  after the raw shape is built — see rotateAboutCentroid(). */
  function buildOutline(column) {
    const s = column.geometry.section;
    let result;
    switch (s.shape) {
      case 'square':
        result = { vertices: rectVerts(s.width, s.width), isCircle: false };
        break;
      case 'rectangular':
        result = { vertices: rectVerts(s.width, s.depth), isCircle: false };
        break;
      case 'circular': {
        const r = s.diameter / 2;
        result = { vertices: regularPolygon(r, CIRCLE_APPROX_SIDES, r, r), isCircle: true, circle: { cx: r, cy: r, r } };
        break;
      }
      case 'polygon': {
        const r = s.circumDiameter / 2;
        result = { vertices: regularPolygon(r, Math.max(3, s.sides), r, r), isCircle: false };
        break;
      }
      case 'lshape': {
        const L = s.depth, W = s.width, t1 = s.flangeThickness1, t2 = s.flangeThickness2;
        result = { vertices: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: t1 }, { x: t2, y: t1 }, { x: t2, y: L }, { x: 0, y: L }], isCircle: false };
        break;
      }
      case 'tshape': {
        const L = s.width, W = s.depth, ft = s.flangeThickness, wt = s.webWidth;
        const webX = (L - wt) / 2;
        result = {
          vertices: [
            { x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: ft }, { x: webX + wt, y: ft },
            { x: webX + wt, y: W }, { x: webX, y: W }, { x: webX, y: ft }, { x: 0, y: ft },
          ],
          isCircle: false,
        };
        break;
      }
      case 'custom':
        result = Array.isArray(s.customVertices) && s.customVertices.length >= 3
          ? { vertices: s.customVertices, isCircle: false }
          : { vertices: rectVerts(s.width || 600, s.depth || 600), isCircle: false };
        break;
      default:
        result = { vertices: rectVerts(s.width || 300, s.depth || 600), isCircle: false };
    }
    if (!result.isCircle && s.orientationDeg) {
      result.vertices = rotateAboutCentroid(result.vertices, s.orientationDeg);
    }
    return result;
  }

  function mainTieDiameter(column) {
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const hoop = ties.find((t) => t.type === 'hoop');
    return (hoop && hoop.diameter) || 8;
  }

  /** Ring of points at a given inward offset from the outline (mm),
   *  handling the circle case (radius reduction) separately from the
   *  general polygon offset. */
  function ringAtOffset(outline, offsetMm) {
    if (outline.isCircle) {
      const r = Math.max(0, outline.circle.r - offsetMm);
      return regularPolygon(r, CIRCLE_APPROX_SIDES, outline.circle.cx, outline.circle.cy);
    }
    return offsetPolygon(outline.vertices, offsetMm);
  }

  /** Evenly-spaced points around a CLOSED ring's perimeter by arc length,
   *  starting `startFraction` of the way around the first edge (0 = right
   *  on the first vertex; 0.5 = half an edge-step in, used for `face`
   *  placement so intermediate bars don't land exactly on a corner). */
  function pointsAroundRing(ring, count, startFraction) {
    if (count <= 0) return [];
    const per = perimeter(ring);
    const n = ring.length;
    const points = [];
    for (let k = 0; k < count; k++) {
      const targetArc = ((k + (startFraction || 0)) / count) * per;
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        const edgeLen = dist(a, b);
        if (acc + edgeLen >= targetArc - 1e-6 || i === n - 1) {
          const t = edgeLen > 1e-9 ? Math.min(1, Math.max(0, (targetArc - acc) / edgeLen)) : 0;
          points.push(lerp(a, b, t));
          break;
        }
        acc += edgeLen;
      }
    }
    return points;
  }

  /** Resolves EVERY longitudinal bar group into real {x,y} positions.
   *  This is the direct successor to the old app's Geometry.resolveBars(),
   *  extended for real multi-layer support:
   *    layer 1 sits at (cover + main tie dia + this bar's own radius)
   *    layer N>1 sits further in by (N-1) steps of (this bar's diameter +
   *    placement.minimumClearSpacing) — an approximation (assumes uniform
   *    bar size across layers for the spacing step) that's correct for
   *    the overwhelmingly common case of same-size bars in every layer;
   *    refining it for genuinely mixed-diameter layers is a Phase 4/5
   *    placement-engine item, not a Phase 1 blocker.
   *
   *  placement handling:
   *    'corner'      — one bar per outline vertex, in vertex order, up to
   *                    min(count, vertex count). A count larger than the
   *                    vertex count falls back to 'distributed' for the
   *                    excess — every bar still gets placed, never lost.
   *    'face'        — evenly spaced around the ring, offset half a step
   *                    so bars land BETWEEN corners, not on them.
   *    'middle' | 'distributed' — evenly spaced around the whole ring.
   *    'custom'      — uses position.manualPositions verbatim if present
   *                    (already real {x,y} mm, baked by a drag interaction
   *                    — same contract the old app used); falls back to
   *                    'distributed' with a flag if missing, rather than
   *                    silently placing zero bars.
   *
   *  Returns { bars: [...], warnings: [...] } — warnings surface real
   *  situations (custom placement missing manual positions, corner count
   *  mismatch) without throwing, matching the app's existing "never
   *  crash on a mid-edit column" convention. */
  function resolveLongitudinalBars(column) {
    const outline = buildOutline(column);
    const cover = column.geometry.cover.nominal;
    const tieDia = mainTieDiameter(column);
    const minClear = (column.placement && column.placement.minimumClearSpacing) || 25;

    const bars = [];
    const warnings = [];
    let markCounter = 0;
    const markByDiameter = new Map(); // same diameter -> same mark number, matching real BBS convention

    (column.longitudinalBars || []).forEach((group) => {
      const layer = Math.max(1, group.layer || 1);
      const baseOffset = cover + tieDia + group.diameter / 2;
      const layerStep = group.diameter + minClear;
      const ringOffset = baseOffset + (layer - 1) * layerStep;
      const ring = ringAtOffset(outline, ringOffset);

      let points = [];
      if (group.placementMode === 'manual' && Array.isArray(group.position.manualPositions) && group.position.manualPositions.length === group.count) {
        points = group.position.manualPositions;
      } else if (group.placement === 'corner' && !outline.isCircle) {
        const n = Math.min(group.count, ring.length);
        points = ring.slice(0, n);
        if (group.count > ring.length) {
          const extra = pointsAroundRing(ring, group.count - ring.length, 0.5);
          points = points.concat(extra);
          warnings.push(`Group ${group.id}: ${group.count} bars requested but the section only has ${ring.length} corners — the extra ${group.count - ring.length} were placed as face bars.`);
        }
      } else if (group.placement === 'face') {
        points = pointsAroundRing(ring, group.count, 0.5);
      } else if (group.placement === 'custom') {
        if (Array.isArray(group.position.manualPositions) && group.position.manualPositions.length) {
          points = group.position.manualPositions;
        } else {
          points = pointsAroundRing(ring, group.count, 0);
          warnings.push(`Group ${group.id}: placement is "custom" but no manual positions are set — fell back to evenly distributed.`);
        }
      } else { // 'middle' | 'distributed' | fallback
        points = pointsAroundRing(ring, group.count, 0);
      }

      const markKey = group.diameter;
      if (!markByDiameter.has(markKey)) { markCounter += 1; markByDiameter.set(markKey, markCounter); }
      const markNumber = markByDiameter.get(markKey);

      points.forEach((p, i) => {
        bars.push({
          groupId: group.id, index: i, x: p.x, y: p.y,
          diameter: group.diameter, layer, markNumber,
        });
      });
    });

    return { bars, warnings, outline };
  }

  // ============================================================ Phase 2
  // Tie resolution — reads column.ties[] + column.reinforcementZones[]
  // (both real, generator-produced content as of Phase 2, no longer
  // stubs) and turns them into real geometry: which height levels each
  // tie actually appears at, the ring/path points at that level, and (for
  // a cross-tie) whether its bar references still resolve.

  /** Every Y-level (mm from column base) a tie appears at, walking each
   *  active zone in order and stepping by that zone's own tieSpacing —
   *  the direct generalization of the old app's end/middle/end tieLevels()
   *  to an arbitrary N-zone list. A tie with empty `zoneIds` is active
   *  across EVERY zone (the common case: one hoop schedule, spacing
   *  varies by zone) — zoneIds only needs to be populated to scope a tie
   *  to a SUBSET of zones (e.g. an extra heavy tie only within the
   *  confinement region). Zone boundaries never get a duplicate level. */
  function levelsForTie(tie, zones, height) {
    const activeZones = (tie.zoneIds && tie.zoneIds.length)
      ? zones.filter((z) => tie.zoneIds.includes(z.id))
      : zones;
    const sorted = activeZones.slice().sort((a, b) => a.start - b.start);
    const levels = [];
    sorted.forEach((zone) => {
      const spacing = Math.max(10, zone.tieSpacing || 150);
      const count = Math.max(1, Math.round((zone.end - zone.start) / spacing));
      for (let i = 0; i <= count; i++) {
        const y = zone.start + (i / count) * (zone.end - zone.start);
        if (levels.length === 0 || Math.abs(levels[levels.length - 1] - y) > 1e-6) levels.push(y);
      }
    });
    if (!levels.length) levels.push(0, height);
    return levels;
  }

  /** Resolves a cross-tie's `path` (bar-id/index anchors) against an
   *  already-resolved bars list — same contract as the old app's
   *  resolveTieAnchor/resolveTiePath, field names updated to barId/index
   *  per the Phase 0 schema. Returns the anchors that still resolve (in
   *  order) and whether ALL of them did, so a stale reference (a bar
   *  group deleted or shrunk) is reported, not silently mis-drawn. */
  function resolveTieAnchor(bars, anchor) {
    if (!anchor) return null;
    return bars.find((b) => b.groupId === anchor.barId && b.index === anchor.index) || null;
  }

  function resolveTiePath(bars, path) {
    const anchors = Array.isArray(path) ? path : [];
    const points = [];
    let allResolved = anchors.length >= 2;
    anchors.forEach((anchor) => {
      const p = resolveTieAnchor(bars, anchor);
      if (p) points.push(p); else allResolved = false;
    });
    return { points, allResolved };
  }

  /** Resolves every tie in column.ties[] into real geometry. Returns one
   *  entry per tie: { tie, levels, ring (hoop/spiral) OR pathPoints+
   *  allResolved (crosstie) }. This is DATA only — no SVG/3D-specific
   *  hook-glyph placement here, that's a Phase 6 rendering concern that
   *  consumes this output, the same layering as resolveLongitudinalBars()
   *  above. A spiral tie additionally reports `turns` per zone segment
   *  (arc length / pitch), since a helix isn't discrete rings the way a
   *  hoop is — pitch comes from each zone's own tieSpacing (see
   *  column.js's defaultSpiralTie doc comment for why that's correct,
   *  not a workaround). */
  function resolveTies(column) {
    const outline = buildOutline(column);
    const { bars } = resolveLongitudinalBars(column);
    const zones = column.reinforcementZones || [];
    const cover = column.geometry.cover.nominal;
    const height = column.geometry.height;
    const warnings = [];

    const resolved = (column.ties || []).map((tie) => {
      const levels = levelsForTie(tie, zones, height);

      if (tie.type === 'hoop') {
        const ring = ringAtOffset(outline, cover + tie.diameter / 2);
        return { tie, levels, ring, kind: 'hoop' };
      }

      if (tie.type === 'spiral') {
        const ring = ringAtOffset(outline, cover + tie.diameter / 2);
        const activeZones = (tie.zoneIds && tie.zoneIds.length) ? zones.filter((z) => tie.zoneIds.includes(z.id)) : zones;
        const segments = activeZones.map((z) => {
          const pitch = (tie.spiral && tie.spiral.pitch) || z.tieSpacing || 75;
          return { start: z.start, end: z.end, pitch, turns: Math.max(1, (z.end - z.start) / pitch) };
        });
        return { tie, levels, ring, kind: 'spiral', segments };
      }

      // crosstie
      const { points, allResolved } = resolveTiePath(bars, tie.path);
      if (!allResolved) warnings.push(`Cross-tie ${tie.id} references a bar that no longer exists — its path needs re-picking.`);
      return { tie, levels, pathPoints: points, allResolved, kind: 'crosstie' };
    });

    return { ties: resolved, warnings, outline };
  }

  global.App = global.App || {};
  global.App.Geometry = {
    dist, lerp, polygonCentroid, perimeter, rectVerts, regularPolygon,
    rotateAboutCentroid, offsetPolygon, buildOutline, mainTieDiameter,
    ringAtOffset, pointsAroundRing, resolveLongitudinalBars,
    levelsForTie, resolveTieAnchor, resolveTiePath, resolveTies,
  };
})(window);