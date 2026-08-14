/**
 * Geometry
 * -----------------------------------------------------------------------
 * All geometry lives in real millimetres here — pixel conversion happens
 * only at the very last step in ui/canvas.js. That keeps this module
 * reusable by the Phase 6 calculation engine (spacing checks, steel %,
 * etc.) without dragging drawing concerns into it.
 *
 * Core idea for bar placement: every column shape (including circles,
 * approximated as a fine polygon) is reduced to an ordered vertex list.
 * Bars are placed by:
 *   - "corner"  -> directly on the shape's true vertices
 *   - "top/bottom/left-face/right-face" -> evenly spaced along whichever
 *      edge is classified as that face (by extreme position)
 *   - "middle/custom" -> evenly spaced around the full perimeter
 * Each bar group gets its own inward offset (cover + tie dia + bar
 * radius), because different diameter groups sit at different depths
 * from the same face — this is real detailing behaviour, not a visual
 * trick. Because the offset polygon preserves vertex/edge correspondence
 * with the outer polygon, a point described as "edge i, fraction t" on
 * the outer shape maps directly onto any inset polygon at the same
 * (i, t) — that correspondence is what makes per-group offsets cheap.
 */
(function (global) {
  'use strict';

  const CIRCLE_APPROX_SIDES = 48;

  function dist(a, b) { return Math.hypot(b.x - a.x, b.y - a.y); }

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

  /** Point at parametric fraction t (0..1) along edge (a -> b). */
  function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

  // Small mm-space vector helpers, used only by resolveTieGeometry below.
  // Deliberately NOT the same names as crossSectionView.js's own pixel-
  // space vnorm/vadd/vscale — these operate in real mm, before any
  // MM_TO_PX conversion, so the same numbers work for drawing, a future
  // 3D view, or a print-scale export without re-deriving anything.
  function vecSub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
  function vecAdd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function vecScale(a, s) { return { x: a.x * s, y: a.y * s }; }
  function vecNorm(a) { const len = Math.hypot(a.x, a.y) || 1; return { x: a.x / len, y: a.y / len }; }

  /**
   * Offset a (possibly concave, e.g. L/T) polygon inward by distance d.
   * Works by shifting every edge along its inward normal, then
   * re-intersecting consecutive offset edges to find new vertices.
   * "Inward" is resolved per-edge by checking which normal direction
   * points toward the polygon centroid, so winding order doesn't matter.
   */
  function offsetPolygon(vertices, d) {
    const n = vertices.length;
    if (d <= 0) return vertices.map((v) => ({ x: v.x, y: v.y }));
    const centroid = polygonCentroid(vertices);

    const offsetLines = []; // { p, dir } — a point on the offset line + its direction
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
    if (Math.abs(denom) < 1e-9) return null; // parallel edges — keep original vertex
    const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / denom;
    return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
  }

  /**
   * Classify which edge index best represents each face direction, by
   * picking the longest edge whose midpoint sits within `tol` of the
   * bounding box's extreme on that axis. Works for simple rectilinear
   * shapes and degrades gracefully (still picks *an* edge) for others.
   */
  function classifyEdges(vertices) {
    const xs = vertices.map((v) => v.x), ys = vertices.map((v) => v.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const tolX = Math.max(4, (maxX - minX) * 0.08);
    const tolY = Math.max(4, (maxY - minY) * 0.08);
    const n = vertices.length;

    const edges = [];
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      edges.push({ index: i, a, b, len: dist(a, b), mid: lerp(a, b, 0.5) });
    }

    function bestEdge(filterFn) {
      const candidates = edges.filter(filterFn);
      if (!candidates.length) return null;
      return candidates.reduce((best, e) => (e.len > best.len ? e : best), candidates[0]).index;
    }

    return {
      top: bestEdge((e) => e.mid.y <= minY + tolY),
      bottom: bestEdge((e) => e.mid.y >= maxY - tolY),
      left: bestEdge((e) => e.mid.x <= minX + tolX),
      right: bestEdge((e) => e.mid.x >= maxX - tolX),
    };
  }

  /** Build the true-vertex outline (mm, local coordinates) for a column. */
  function buildOutline(column) {
    const g = column.geometry;
    switch (column.type) {
      case 'square': {
        const s = g.side;
        return { vertices: rectVerts(s, s), isCircle: false };
      }
      case 'rectangle': {
        return { vertices: rectVerts(g.length, g.width), isCircle: false };
      }
      case 'circular': {
        const r = g.diameter / 2;
        return {
          vertices: regularPolygon(r, CIRCLE_APPROX_SIDES, r, r),
          isCircle: true,
          circle: { cx: r, cy: r, r },
        };
      }
      case 'polygon': {
        const r = g.circumDiameter / 2;
        return { vertices: regularPolygon(r, Math.max(3, g.sides), r, r), isCircle: false };
      }
      case 'lshape': {
        const L = g.length, W = g.width, t1 = g.flangeThk1, t2 = g.flangeThk2;
        return {
          vertices: [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: t1 }, { x: t2, y: t1 }, { x: t2, y: W }, { x: 0, y: W }],
          isCircle: false,
        };
      }
      case 'tshape': {
        const L = g.length, W = g.width, ft = g.flangeThk, wt = g.webThk;
        const webX = (L - wt) / 2;
        return {
          vertices: [
            { x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: ft }, { x: webX + wt, y: ft },
            { x: webX + wt, y: W }, { x: webX, y: W }, { x: webX, y: ft }, { x: 0, y: ft },
          ],
          isCircle: false,
        };
      }
      case 'custom': {
        if (Array.isArray(g.vertices) && g.vertices.length >= 3) {
          return { vertices: g.vertices, isCircle: false };
        }
        // Not drawn yet (brand-new custom column) — a placeholder
        // rectangle so nothing downstream (area/centroid/bar layout)
        // divides by zero while the person is about to draw it.
        return { vertices: rectVerts(g.boundingLength || 600, g.boundingWidth || 600), isCircle: false };
      }
      default: {
        return { vertices: rectVerts(g.boundingLength || 600, g.boundingWidth || 600), isCircle: false };
      }
    }
  }

  function rectVerts(w, h) {
    return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  }

  // -------------------------------------------------------- polygon validity

  function segmentsIntersect(p1, p2, p3, p4) {
    function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
    function onSegment(p, q, r) {
      return Math.min(p.x, r.x) - 1e-9 <= q.x && q.x <= Math.max(p.x, r.x) + 1e-9
        && Math.min(p.y, r.y) - 1e-9 <= q.y && q.y <= Math.max(p.y, r.y) + 1e-9;
    }
    const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    if (Math.abs(d1) < 1e-9 && onSegment(p3, p1, p4)) return true;
    if (Math.abs(d2) < 1e-9 && onSegment(p3, p2, p4)) return true;
    if (Math.abs(d3) < 1e-9 && onSegment(p1, p3, p2)) return true;
    if (Math.abs(d4) < 1e-9 && onSegment(p1, p4, p2)) return true;
    return false;
  }

  /** Is this a valid simple polygon — at least 3 points, no duplicate
   *  consecutive points, no two non-adjacent edges crossing, non-zero
   *  area? A HARD gate before committing any hand-drawn custom shape: a
   *  self-intersecting polygon doesn't error, it silently produces a
   *  WRONG area/centroid/inertia (the shoelace/scanline math both assume
   *  a simple polygon, with no way to detect the violation after the
   *  fact) — so this has to be checked at the moment of drawing, not
   *  discovered later from a nonsensical calc result. */
  function isValidSimplePolygon(vertices) {
    const n = vertices.length;
    if (n < 3) return { valid: false, reason: 'Needs at least 3 points.' };
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) return { valid: false, reason: 'Two consecutive points are the same — remove the duplicate.' };
    }
    for (let i = 0; i < n; i++) {
      const a1 = vertices[i], a2 = vertices[(i + 1) % n];
      for (let j = i + 1; j < n; j++) {
        const adjacent = (j === i + 1) || (i === 0 && j === n - 1);
        if (adjacent) continue;
        const b1 = vertices[j], b2 = vertices[(j + 1) % n];
        if (segmentsIntersect(a1, a2, b1, b2)) return { valid: false, reason: 'Outline edges cross themselves — the shape must be simple (non-crossing).' };
      }
    }
    const area = Math.abs(polygonArea(vertices));
    if (area < 1) return { valid: false, reason: 'Outline has zero (or near-zero) area.' };
    return { valid: true, reason: null };
  }

  function regularPolygon(r, sides, cx, cy) {
    const pts = [];
    for (let i = 0; i < sides; i++) {
      const angle = (Math.PI * 2 * i) / sides - Math.PI / 2;
      pts.push({ x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
    }
    return pts;
  }

  /**
   * Place one bar group's bars (mm coordinates), given the column's
   * outer outline. Returns [{ x, y }] in the same order/count as the
   * group. `depth` is the inward offset (cover + tie dia + bar radius).
   */
  function placeGroupBars(outerVertices, edgeMap, group, depth) {
    const n = outerVertices.length;
    const inset = offsetPolygon(outerVertices, depth);
    const count = Math.max(1, Number(group.count) || 1);
    const positions = [];

    if (group.placement === 'corner') {
      const useCount = Math.min(count, n);
      for (let i = 0; i < useCount; i++) positions.push(inset[i]);
      if (count > n) {
        // Overflow beyond available corners: spread the remainder around
        // the whole perimeter rather than stacking bars on one vertex.
        positions.push(...evenlyAroundPerimeter(outerVertices, inset, count - n, 0.5));
      }
    } else if (group.placement === 'top' || group.placement === 'bottom' || group.placement === 'left-face' || group.placement === 'right-face') {
      const key = group.placement === 'left-face' ? 'left' : group.placement === 'right-face' ? 'right' : group.placement;
      const edgeIdx = edgeMap[key];
      if (edgeIdx === null || edgeIdx === undefined) {
        positions.push(...evenlyAroundPerimeter(outerVertices, inset, count, 0.5));
      } else {
        const a = inset[edgeIdx], b = inset[(edgeIdx + 1) % n];
        const margin = 0.14; // keep face bars clear of the corner bars
        for (let i = 0; i < count; i++) {
          const t = count === 1 ? 0.5 : margin + (i / (count - 1)) * (1 - 2 * margin);
          positions.push(lerp(a, b, t));
        }
      }
    } else {
      // middle / custom — evenly around the full perimeter, phase-shifted
      // half a step so bars don't land exactly on the corners.
      positions.push(...evenlyAroundPerimeter(outerVertices, inset, count, 0.5));
    }
    return positions;
  }

  /** Evenly space `count` points around the inset polygon's perimeter,
   *  parametrized by arc-length fraction on the OUTER polygon (so shapes
   *  with unequal edge lengths, like L/T, still get visually even spacing)
   *  then mapped to the inset polygon via (edgeIndex, localT) correspondence. */
  function evenlyAroundPerimeter(outer, inset, count, phase) {
    const n = outer.length;
    const edgeLens = [];
    for (let i = 0; i < n; i++) edgeLens.push(dist(outer[i], outer[(i + 1) % n]));
    const total = edgeLens.reduce((a, b) => a + b, 0);

    const points = [];
    for (let k = 0; k < count; k++) {
      const targetLen = ((k + phase) / count) * total;
      let acc = 0, edgeIdx = 0, localT = 0;
      for (let i = 0; i < n; i++) {
        if (acc + edgeLens[i] >= targetLen) { edgeIdx = i; localT = (targetLen - acc) / (edgeLens[i] || 1); break; }
        acc += edgeLens[i];
        edgeIdx = i; localT = 1;
      }
      const a = inset[edgeIdx], b = inset[(edgeIdx + 1) % n];
      points.push(lerp(a, b, localT));
    }
    return points;
  }

  /**
   * Full placement pass for a column: returns every individual bar with
   * its mm position, plus per-group spacing (center-to-center distance
   * to the next bar in the same group, where that is meaningful).
   */
  function placeAllBars(column) {
    const outline = buildOutline(column);
    const edgeMap = classifyEdges(outline.vertices);

    const bars = [];
    column.bars.forEach((group, groupIndex) => {
      const depth = groupDepth(column, group);
      const positions = placeGroupBars(outline.vertices, edgeMap, group, depth);
      positions.forEach((pos, i) => {
        bars.push({
          groupId: group.id,
          groupIndex,
          markNumber: groupIndex + 1,
          diameter: group.diameter,
          placement: group.placement,
          x: pos.x,
          y: pos.y,
          indexInGroup: i,
          countInGroup: positions.length,
        });
      });
    });

    recomputeSpacing(bars);
    return { outline, edgeMap, bars };
  }

  /** Recompute (in place) center-to-center spacing to the next bar within
   *  each group, by current index order. Shared by auto layout and by
   *  Phase 5's manual-override merge, since a drag changes real distances. */
  function recomputeSpacing(bars) {
    const byGroup = {};
    bars.forEach((b) => { (byGroup[b.groupId] = byGroup[b.groupId] || []).push(b); });
    Object.values(byGroup).forEach((groupBars) => {
      groupBars.sort((a, b) => a.indexInGroup - b.indexInGroup);
      groupBars.forEach((b, i) => {
        const nextB = groupBars[i + 1];
        b.spacingToNext = nextB ? Math.round(dist(b, nextB)) : null;
      });
    });
  }

  /** The tie diameter that actually governs how far bars sit from the
   *  concrete face: the main perimeter hoop's diameter (IS 456 detailing
   *  — longitudinal bars sit inside the tie, so the tie's own thickness
   *  is part of the offset). `column.ties` is the array-of-configurations
   *  shape (see column.js's normalizeTies) — this mirrors exactly how
   *  crossSectionView.js and calc.js already resolve the main leg, so
   *  bar placement, the drawn tie ring, and the BBS weight all agree on
   *  the same real diameter instead of three different assumptions.
   *  Defensively normalizes first, the same way every other ties-reading
   *  call site in the app does, so an old pre-array saved project (or a
   *  hand-built test fixture using the old scalar shape) doesn't crash
   *  or silently misread here. Falls back to 8mm only if no main leg is
   *  configured at all (an already-invalid state calc.js's own safety
   *  checks flag separately). */
  function mainTieDiameter(column) {
    const ColumnModel = global.App.ColumnModel;
    if (ColumnModel && ColumnModel.normalizeTies) ColumnModel.normalizeTies(column);
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const mainConfig = ties.find((c) => (c.legs || []).some((l) => l.role === 'main'));
    return (mainConfig && mainConfig.diameter) || 8;
  }

  /** Inward offset for one bar group: cover + tie diameter + this group's
   *  own bar radius. Different-diameter groups genuinely sit at different
   *  depths from the same face — exported so Phase 5's drag/snap logic can
   *  recompute the exact same ring a bar was auto-placed on.
   *
   *  Clamped to maxSafeDepth(): offsetting a polygon inward by more than
   *  half its smallest dimension makes the inset polygon invert (winding
   *  reverses, vertices cross the section's centerline) — verified with
   *  a standalone test before this clamp existed, where a 150mm column
   *  with a large cover+tie+bar depth produced bars mirrored to the
   *  wrong side of center instead of failing loudly. Clamping keeps bar
   *  positions inside a real, non-degenerate core; runSafetyChecks() in
   *  calc.js surfaces a warning whenever the clamp actually engages, so
   *  the geometric fix doesn't silently hide an input problem. */
  function groupDepth(column, group) {
    const tieDia = mainTieDiameter(column);
    const cover = column.geometry.clearCover || 40;
    const raw = cover + tieDia + group.diameter / 2;
    return Math.min(raw, maxSafeDepth(buildOutline(column)));
  }

  /** The largest inward offset that still leaves a real, non-inverted
   *  core — half the smallest bounding dimension, minus a 2mm margin so
   *  the result never collapses to a single point. */
  function maxSafeDepth(outline) {
    if (outline.isCircle) return Math.max(2, outline.circle.r - 2);
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    return Math.max(2, Math.min(w, h) / 2 - 2);
  }

  /** Same as groupDepth() but also reports whether clamping actually
   *  engaged — calc.js uses this to surface a safety-check warning
   *  instead of silently reshaping the bar ring. */
  function groupDepthInfo(column, group) {
    const tieDia = mainTieDiameter(column);
    const cover = column.geometry.clearCover || 40;
    const raw = cover + tieDia + group.diameter / 2;
    const outline = buildOutline(column);
    const safe = Math.min(raw, maxSafeDepth(outline));
    return { raw, safe, wasClamped: safe < raw - 1e-6 };
  }

  /** Clamp any raw inward-offset distance (e.g. a cover line or tie-ring
   *  offset computed directly, outside groupDepth()) to the same safe
   *  maximum, so every place that offsets this column's outline inward
   *  is protected against inversion consistently. */
  function safeDepth(outline, rawDepth) {
    return Math.min(rawDepth, maxSafeDepth(outline));
  }

  /** The inset shape (ring) a given group's bars sit on — a polygon for
   *  every shape except true circles, which keep an exact circular ring.
   *  `depth` is clamped the same way groupDepth() is, so a caller that
   *  builds its own depth (e.g. cover-line or tie-ring drawing, which
   *  don't go through groupDepth) still gets a safe, non-inverted ring. */
  function insetShapeForGroup(outline, depth) {
    const safeDepth = Math.min(depth, maxSafeDepth(outline));
    if (outline.isCircle) {
      const r = Math.max(0, outline.circle.r - safeDepth);
      return { isCircle: true, circle: { cx: outline.circle.cx, cy: outline.circle.cy, r } };
    }
    return { isCircle: false, vertices: offsetPolygon(outline.vertices, safeDepth) };
  }

  function nearestPointOnSegment(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const len2 = (abx * abx + aby * aby) || 1;
    let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
    t = Math.max(0, Math.min(1, t));
    const proj = { x: a.x + abx * t, y: a.y + aby * t };
    return { point: proj, dist: dist(p, proj) };
  }

  /** Closest point on a closed polygon's boundary to an arbitrary point —
   *  used to snap a dragged bar back onto its group's rebar ring. */
  function nearestPointOnPolygon(p, vertices) {
    const n = vertices.length;
    let best = null;
    for (let i = 0; i < n; i++) {
      const r = nearestPointOnSegment(p, vertices[i], vertices[(i + 1) % n]);
      if (!best || r.dist < best.dist) best = r;
    }
    return best.point;
  }

  function nearestPointOnCircle(p, cx, cy, r) {
    const dx = p.x - cx, dy = p.y - cy;
    const len = Math.hypot(dx, dy) || 1;
    return { x: cx + (dx / len) * r, y: cy + (dy / len) * r };
  }

  /** Snap an arbitrary point onto a group's inset ring — polygon or circle. */
  function snapToRing(point, insetShape) {
    return insetShape.isCircle
      ? nearestPointOnCircle(point, insetShape.circle.cx, insetShape.circle.cy, insetShape.circle.r)
      : nearestPointOnPolygon(point, insetShape.vertices);
  }

  /** Polygon area via the shoelace formula (always positive, winding-
   *  order independent). Used for gross cross-sectional area. */
  function polygonArea(vertices) {
    let sum = 0;
    const n = vertices.length;
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
  }

  /** Gross cross-sectional area in mm² — exact circle area for round
   *  columns (not the 48-gon approximation used for placement math). */
  function grossAreaMm2(column) {
    const outline = buildOutline(column);
    return outline.isCircle ? Math.PI * outline.circle.r * outline.circle.r : polygonArea(outline.vertices);
  }

  /** One group's *effective* positions: its baked manual override if
   *  present and still the right length, otherwise Phase 4's automatic
   *  layout. This is the single place that decision is made — the
   *  drawing (ui/canvas.js) and the calculation engine (models/calc.js)
   *  both call this, so a hand-dragged bar is reflected in both. */
  function groupPositions(column, outline, edgeMap, group) {
    if (group.manualPositions && group.manualPositions.length === group.count) {
      return group.manualPositions.map((p) => ({ x: p.x, y: p.y }));
    }
    const depth = groupDepth(column, group);
    return placeGroupBars(outline.vertices, edgeMap, group, depth);
  }

  /** Like placeAllBars(), but every group's positions pass through
   *  groupPositions() first, so hand-placed bars (Phase 5) show up
   *  exactly where they were left instead of at their auto position. */
  /** Resolves a cross-tie anchor {groupId, indexInGroup} against an
   *  already-resolved bars list (from resolveBars) to that bar's actual
   *  (x,y). Returns null if the anchor no longer matches any bar — e.g.
   *  the group was deleted or its bar count shrank below indexInGroup —
   *  so callers (tie weight, drawing) can skip it gracefully instead of
   *  crashing on a stale reference. */
  function resolveTieAnchor(bars, anchor) {
    if (!anchor) return null;
    return bars.find((b) => b.groupId === anchor.groupId && b.indexInGroup === anchor.indexInGroup) || null;
  }

  function resolveBars(column) {
    const outline = buildOutline(column);
    const edgeMap = classifyEdges(outline.vertices);
    const bars = [];
    column.bars.forEach((group, groupIndex) => {
      const positions = groupPositions(column, outline, edgeMap, group);
      positions.forEach((pos, i) => {
        bars.push({
          groupId: group.id, groupIndex, markNumber: groupIndex + 1,
          diameter: group.diameter, placement: group.placement,
          x: pos.x, y: pos.y, indexInGroup: i, countInGroup: positions.length,
          manual: !!(group.manualPositions && group.manualPositions.length === group.count),
        });
      });
    });
    recomputeSpacing(bars);
    return { outline, edgeMap, bars };
  }

  /** Longest edge of a ring — the same "put the hook on a real, visually
   *  stable face rather than an arbitrary short one" rule the drawing
   *  used before this function existed. This IS a real placement rule
   *  (not an arbitrary pixel heuristic), just not yet a per-instance
   *  hookCorner override — see column.js's tie schema notes. When a
   *  stored hookCorner field exists (Phase 12+), a caller can pass it
   *  straight through instead of calling this. */
  function pickHookEdgeIndex(vertices) {
    const n = vertices.length;
    let bestIdx = 0, bestLen = -1;
    for (let i = 0; i < n; i++) {
      const len = dist(vertices[i], vertices[(i + 1) % n]);
      if (len > bestLen) { bestLen = len; bestIdx = i; }
    }
    return bestIdx;
  }

  /** One hook's end geometry: a short kink along the tie, then a kick out
   *  at the given angle, `hookExtension` (mm) long. `basePt` is where the
   *  hook starts (an edge midpoint for a main hoop, a bar center for a
   *  cross-tie); `along` is the unit direction the hook runs before
   *  kicking (edge direction for a main hoop, the tie's own direction —
   *  or its reverse — for a cross-tie end); `outwardRef` is any point the
   *  kick should bend away from (the section centroid, or `along`'s own
   *  perpendicular for a cross-tie, which has no "outward" of its own). */
  function hookGeometry(basePt, along, outwardRef, angleDeg, hookExtension, kinkFraction) {
    const outward = outwardRef ? vecNorm(vecSub(basePt, outwardRef)) : { x: -along.y, y: along.x };
    const rad = ((180 - angleDeg) * Math.PI) / 180;
    const kick = {
      x: along.x * Math.cos(rad) - outward.x * Math.sin(rad),
      y: along.y * Math.cos(rad) - outward.y * Math.sin(rad),
    };
    const kinkPoint = vecAdd(basePt, vecScale(along, hookExtension * kinkFraction));
    const tip = vecAdd(kinkPoint, vecScale(vecNorm(kick), hookExtension));
    return { base: basePt, kinkPoint, tip, angle: angleDeg, extension: hookExtension };
  }

  /**
   * THE authoritative real-mm geometry for one tie configuration: the main
   * hoop's ring + hook, and every cross-tie leg's path + both hook ends.
   * Hook lengths come from DevLap.hookLength() — the same number BBS uses
   * — so a drawn hook and its BBS row can never silently disagree; only
   * the hook's PLACEMENT (which edge, which direction) is still a real-
   * but-generic rule (longest edge / along-the-tie) rather than stored
   * per-instance data, exactly the boundary your Phase 4 instruction
   * describes. crossSectionView.js's drawing reads this directly instead
   * of recomputing any of it — see that file's own header for the swap.
   *
   * `resolvedBars` is optional — pass it if the caller already has it
   * (avoids a redundant resolveBars() pass); computed internally if not.
   * Returns null main/per-leg entries gracefully (no main leg configured;
   * a cross-tie's anchor no longer resolves) rather than throwing, so
   * callers can skip cleanly the same way the old inline code did.
   */
  function resolveTieGeometry(column, config, resolvedBars) {
    const DevLap = global.App.DevLap;
    const hookLen = (diaMm, angleDeg) => (DevLap
      ? DevLap.hookLength(diaMm, angleDeg)
      : (angleDeg === 135 ? 10 : 8) * diaMm); // matches DevLap's own formula — fallback only for a context where devlap.js isn't loaded

    const outline = buildOutline(column);
    const cover = column.geometry.clearCover || 40;
    const legDia = config.diameter || 8;
    const hookAngle = config.hook || 135;
    const bars = resolvedBars || resolveBars(column).bars;

    const mainLeg = (config.legs || []).find((l) => l.role === 'main');
    let main = null;
    if (mainLeg) {
      if (outline.isCircle) {
        const { cx, cy, r } = outline.circle;
        const ringR = Math.max(0, r - cover - legDia / 2);
        const hookBase = { x: cx, y: cy - ringR }; // top of ring
        const hook = hookGeometry(hookBase, vecNorm({ x: 1.6, y: -0.6 }), null, hookAngle, hookLen(legDia, hookAngle), 0);
        main = { isCircle: true, shape: mainLeg.shape, circle: { cx, cy, r: ringR }, hook };
      } else {
        const ringVertices = offsetPolygon(outline.vertices, safeDepth(outline, cover + legDia / 2));
        const centroid = polygonCentroid(ringVertices);
        const edgeIndex = pickHookEdgeIndex(ringVertices);
        const a = ringVertices[edgeIndex], b = ringVertices[(edgeIndex + 1) % ringVertices.length];
        const mid = lerp(a, b, 0.5);
        const edgeDir = vecNorm(vecSub(b, a));
        const hook = hookGeometry(mid, edgeDir, centroid, hookAngle, hookLen(legDia, hookAngle), 0.7);
        hook.edgeIndex = edgeIndex;
        main = { isCircle: false, shape: mainLeg.shape, ringVertices, perimeter: perimeter(ringVertices), hook };
      }
    }

    const crossLegs = (config.legs || []).filter((l) => l.role === 'cross').map((leg) => {
      const barA = resolveTieAnchor(bars, leg.anchorA);
      const barB = resolveTieAnchor(bars, leg.anchorB);
      if (!barA || !barB) {
        return { legId: leg.id, anchorA: leg.anchorA, anchorB: leg.anchorB, resolved: false, pointA: null, pointB: null, hookA: null, hookB: null };
      }
      const pointA = { x: barA.x, y: barA.y }, pointB = { x: barB.x, y: barB.y };
      const dir = vecNorm(vecSub(pointB, pointA));
      // Alternating 135°/90° between the two ends — standard cross-tie
      // drafting practice (see file header: real "which end gets which
      // angle" awaits a stored per-end hookA/hookB field, Phase 12+).
      const angleA = hookAngle, angleB = hookAngle === 135 ? 90 : 135;
      const hookA = hookGeometry(pointA, dir, null, angleA, hookLen(legDia, angleA), 0);
      const hookB = hookGeometry(pointB, vecScale(dir, -1), null, angleB, hookLen(legDia, angleB), 0);
      return { legId: leg.id, anchorA: leg.anchorA, anchorB: leg.anchorB, resolved: true, pointA, pointB, hookA, hookB };
    });

    return { configId: config.id, diameter: legDia, hookAngle, main, crossLegs };
  }

  global.App = global.App || {};
  global.App.Geometry = {
    buildOutline, offsetPolygon, classifyEdges, polygonCentroid, perimeter,
    placeAllBars, placeGroupBars, recomputeSpacing, mainTieDiameter, groupDepth, groupDepthInfo,
    maxSafeDepth, safeDepth, insetShapeForGroup, nearestPointOnPolygon,
    nearestPointOnCircle, snapToRing, polygonArea, grossAreaMm2,
    groupPositions, resolveBars, resolveTieAnchor, resolveTieGeometry,
    isValidSimplePolygon, segmentsIntersect,
    dist,
  };
})(window);