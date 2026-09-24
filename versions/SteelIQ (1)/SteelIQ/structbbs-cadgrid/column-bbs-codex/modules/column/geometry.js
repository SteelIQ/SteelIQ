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
 *   - "corner" / placementMode 'corners'
 *   - face-distributed rows on specific faces
 *   - ring-distributed rows around a perimeter or inner ring
 * Each bar group keeps its own offset depth (cover + tie dia + bar
 * radius), and can now also target a layout zone such as
 * `outer-perimeter` or `inner-ring-1`.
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

  function lerp(a, b, t) { return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }

  function vecSub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
  function vecAdd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function vecScale(a, s) { return { x: a.x * s, y: a.y * s }; }
  function vecNorm(a) { const len = Math.hypot(a.x, a.y) || 1; return { x: a.x / len, y: a.y / len }; }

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

  function buildOutline(column) {
    const g = column.geometry;
    switch (column.type) {
      case 'square': return { vertices: rectVerts(g.side, g.side), isCircle: false };
      case 'rectangle': return { vertices: rectVerts(g.length, g.width), isCircle: false };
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
      case 'custom':
        if (Array.isArray(g.vertices) && g.vertices.length >= 3) return { vertices: g.vertices, isCircle: false };
        return { vertices: rectVerts(g.boundingLength || 600, g.boundingWidth || 600), isCircle: false };
      default:
        return { vertices: rectVerts(g.boundingLength || 600, g.boundingWidth || 600), isCircle: false };
    }
  }

  function rectVerts(w, h) {
    return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  }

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

  function maxSafeDepth(outline) {
    if (outline.isCircle) return Math.max(2, outline.circle.r - 2);
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    return Math.max(2, Math.min(w, h) / 2 - 2);
  }

  function safeDepth(outline, rawDepth) {
    return Math.min(rawDepth, maxSafeDepth(outline));
  }

  function zoneDepthForLabel(outline, label) {
    const max = maxSafeDepth(outline);
    if (label === 'inner-ring-2') return Math.min(max, max * 0.82);
    if (label === 'inner-ring-1') return Math.min(max, max * 0.62);
    return 0;
  }

  function mainTieDiameter(column) {
    const ColumnModel = global.App.ColumnModel;
    if (ColumnModel && ColumnModel.normalizeTies) ColumnModel.normalizeTies(column);
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const mainTie = ties.find((t) => t.role === 'main' && (t.ringLevel || 'outer') === 'outer');
    return (mainTie && mainTie.diameter) || ((ties.find((t) => t.role === 'main') || {}).diameter) || 8;
  }

  function groupDepth(column, group) {
    const tieDia = mainTieDiameter(column);
    const cover = column.geometry.clearCover || 40;
    const raw = cover + tieDia + group.diameter / 2;
    return Math.min(raw, maxSafeDepth(buildOutline(column)));
  }

  function groupDepthInfo(column, group) {
    const tieDia = mainTieDiameter(column);
    const cover = column.geometry.clearCover || 40;
    const raw = cover + tieDia + group.diameter / 2;
    const outline = buildOutline(column);
    const safe = Math.min(raw, maxSafeDepth(outline));
    return { raw, safe, wasClamped: safe < raw - 1e-6 };
  }

  function insetShapeForGroup(outline, depth) {
    const clamped = Math.min(depth, maxSafeDepth(outline));
    if (outline.isCircle) {
      const r = Math.max(0, outline.circle.r - clamped);
      return { isCircle: true, circle: { cx: outline.circle.cx, cy: outline.circle.cy, r } };
    }
    return { isCircle: false, vertices: offsetPolygon(outline.vertices, clamped) };
  }

  function zoneShapeVertices(shape) {
    if (shape.isCircle) {
      const { cx, cy, r } = shape.circle;
      return regularPolygon(r, CIRCLE_APPROX_SIDES, cx, cy);
    }
    return shape.vertices;
  }

  function nearestPointOnSegment(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const len2 = (abx * abx + aby * aby) || 1;
    let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
    t = Math.max(0, Math.min(1, t));
    const proj = { x: a.x + abx * t, y: a.y + aby * t };
    return { point: proj, dist: dist(p, proj) };
  }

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

  function snapToRing(point, insetShape) {
    return insetShape.isCircle
      ? nearestPointOnCircle(point, insetShape.circle.cx, insetShape.circle.cy, insetShape.circle.r)
      : nearestPointOnPolygon(point, insetShape.vertices);
  }

  function polygonArea(vertices) {
    let sum = 0;
    const n = vertices.length;
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      sum += a.x * b.y - b.x * a.y;
    }
    return Math.abs(sum) / 2;
  }

  function grossAreaMm2(column) {
    const outline = buildOutline(column);
    return outline.isCircle ? Math.PI * outline.circle.r * outline.circle.r : polygonArea(outline.vertices);
  }

  function placeGroupBars(outerVertices, edgeMap, group, depth) {
    const n = outerVertices.length;
    const inset = offsetPolygon(outerVertices, depth);
    const count = Math.max(1, Number(group.count) || 1);
    const positions = [];
    const mode = group.placementMode || group.placement;

    if (mode === 'corners' || group.placement === 'corner') {
      const useCount = Math.min(count, n);
      for (let i = 0; i < useCount; i++) positions.push(inset[i]);
      if (count > n) positions.push(...evenlyAroundPerimeter(outerVertices, inset, count - n, 0.5));
    } else if (mode === 'face-distributed' || group.placement === 'top' || group.placement === 'bottom' || group.placement === 'left-face' || group.placement === 'right-face') {
      const faces = Array.isArray(group.faces) && group.faces.length
        ? group.faces
        : [group.placement === 'left-face' ? 'left' : group.placement === 'right-face' ? 'right' : group.placement];
      const validFaces = faces.filter((face) => edgeMap[face] !== null && edgeMap[face] !== undefined);
      if (!validFaces.length) {
        positions.push(...evenlyAroundPerimeter(outerVertices, inset, count, 0.5));
      } else {
        const orderedFaces = [];
        for (let i = 0; i < count; i++) orderedFaces.push(validFaces[i % validFaces.length]);
        const grouped = {};
        orderedFaces.forEach((face) => { grouped[face] = (grouped[face] || 0) + 1; });
        validFaces.forEach((face) => {
          const take = grouped[face] || 0;
          if (!take) return;
          const edgeIdx = edgeMap[face];
          const a = inset[edgeIdx], b = inset[(edgeIdx + 1) % n];
          const margin = 0.14;
          for (let i = 0; i < take; i++) {
            const t = take === 1 ? 0.5 : margin + (i / (take - 1)) * (1 - 2 * margin);
            positions.push(lerp(a, b, t));
          }
        });
      }
    } else {
      positions.push(...evenlyAroundPerimeter(outerVertices, inset, count, 0.5));
    }
    return positions;
  }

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
        edgeIdx = i;
        localT = 1;
      }
      const a = inset[edgeIdx], b = inset[(edgeIdx + 1) % n];
      points.push(lerp(a, b, localT));
    }
    return points;
  }

  function resolveBarLayout(column) {
    const ColumnModel = global.App.ColumnModel;
    if (ColumnModel && ColumnModel.normalizeBars) ColumnModel.normalizeBars(column);
    const outline = buildOutline(column);
    const edgeMap = classifyEdges(outline.vertices);

    const zoneIds = Array.from(new Set((column.bars || []).map((group) => group.layoutZone || 'outer-perimeter')));
    const zones = zoneIds.map((zoneId) => {
      const depth = zoneDepthForLabel(outline, zoneId);
      const shape = insetShapeForGroup(outline, depth);
      return {
        id: zoneId,
        type: zoneId === 'outer-perimeter' ? 'perimeter-ring' : 'inner-ring',
        depth,
        shape,
        outlineVertices: zoneShapeVertices(shape),
      };
    });
    const zoneMap = {};
    zones.forEach((zone) => { zoneMap[zone.id] = zone; });

    const bars = [];
    column.bars.forEach((group, groupIndex) => {
      const zone = zoneMap[group.layoutZone || 'outer-perimeter'] || zoneMap['outer-perimeter'];
      const placementVertices = zone.outlineVertices;
      const placementEdges = classifyEdges(placementVertices);
      const depth = (group.layoutZone || 'outer-perimeter') === 'outer-perimeter' ? groupDepth(column, group) : 0;
      const positions = placeGroupBars(placementVertices, placementEdges, group, depth);
      positions.forEach((pos, i) => {
        bars.push({
          groupId: group.id,
          groupIndex,
          markNumber: groupIndex + 1,
          diameter: group.diameter,
          placement: group.placement,
          placementMode: group.placementMode || group.placement,
          role: group.role,
          layoutZone: group.layoutZone || 'outer-perimeter',
          x: pos.x,
          y: pos.y,
          indexInGroup: i,
          countInGroup: positions.length,
        });
      });
    });

    recomputeSpacing(bars);
    return { outline, edgeMap, zones, bars };
  }

  function placeAllBars(column) {
    const { outline, edgeMap, bars } = resolveBarLayout(column);
    return { outline, edgeMap, bars };
  }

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

  function groupPositions(column, outline, edgeMap, group) {
    if (group.manualPositions && group.manualPositions.length === group.count) {
      return group.manualPositions.map((p) => ({ x: p.x, y: p.y }));
    }
    const zoneId = group.layoutZone || 'outer-perimeter';
    const zoneDepth = zoneDepthForLabel(outline, zoneId);
    const zoneShape = insetShapeForGroup(outline, zoneDepth);
    const zoneVertices = zoneShapeVertices(zoneShape);
    const depth = zoneId === 'outer-perimeter' ? groupDepth(column, group) : 0;
    return placeGroupBars(zoneVertices, classifyEdges(zoneVertices), group, depth);
  }

  function resolveTieAnchor(bars, anchor) {
    if (!anchor) return null;
    return bars.find((b) => b.groupId === anchor.groupId && b.indexInGroup === anchor.indexInGroup) || null;
  }

  function resolveBars(column) {
    const ColumnModel = global.App.ColumnModel;
    if (ColumnModel && ColumnModel.normalizeBars) ColumnModel.normalizeBars(column);
    const outline = buildOutline(column);
    const edgeMap = classifyEdges(outline.vertices);
    const bars = [];
    column.bars.forEach((group, groupIndex) => {
      const positions = groupPositions(column, outline, edgeMap, group);
      positions.forEach((pos, i) => {
        bars.push({
          groupId: group.id,
          groupIndex,
          markNumber: groupIndex + 1,
          diameter: group.diameter,
          placement: group.placement,
          placementMode: group.placementMode || group.placement,
          role: group.role,
          layoutZone: group.layoutZone || 'outer-perimeter',
          x: pos.x,
          y: pos.y,
          indexInGroup: i,
          countInGroup: positions.length,
          manual: !!(group.manualPositions && group.manualPositions.length === group.count),
        });
      });
    });
    recomputeSpacing(bars);
    return { outline, edgeMap, bars };
  }

  function pickHookEdgeIndex(vertices) {
    const n = vertices.length;
    let bestIdx = 0, bestLen = -1;
    for (let i = 0; i < n; i++) {
      const len = dist(vertices[i], vertices[(i + 1) % n]);
      if (len > bestLen) { bestLen = len; bestIdx = i; }
    }
    return bestIdx;
  }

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

  function resolveTieGeometry(column, tie, resolvedBars) {
    const DevLap = global.App.DevLap;
    const hookLen = (diaMm, angleDeg) => (DevLap ? DevLap.hookLength(diaMm, angleDeg) : (angleDeg === 135 ? 10 : 8) * diaMm);

    const outline = buildOutline(column);
    const cover = column.geometry.clearCover || 40;
    const legDia = tie.diameter || 8;
    const hookAngleA = tie.hookA != null ? tie.hookA : (tie.hook || 135);
    const hookAngleB = tie.hookB != null ? tie.hookB : (tie.role === 'cross' ? (hookAngleA === 135 ? 90 : hookAngleA) : hookAngleA);

    if (tie.role === 'main') {
      let main;
      if (outline.isCircle) {
        const { cx, cy, r } = outline.circle;
        const ringR = Math.max(0, r - cover - legDia / 2);
        const hookBase = { x: cx, y: cy - ringR };
        const hook = hookGeometry(hookBase, vecNorm({ x: 1.6, y: -0.6 }), null, hookAngleA, hookLen(legDia, hookAngleA), 0);
        main = { isCircle: true, shape: tie.shape, circle: { cx, cy, r: ringR }, hook };
      } else {
        const levelDepth = zoneDepthForLabel(outline, tie.ringLevel === 'inner-1' ? 'inner-ring-1' : tie.ringLevel === 'inner-2' ? 'inner-ring-2' : 'outer-perimeter');
        const ringVertices = offsetPolygon(outline.vertices, safeDepth(outline, cover + legDia / 2 + levelDepth));
        const centroid = polygonCentroid(ringVertices);
        const edgeIndex = pickHookEdgeIndex(ringVertices);
        const a = ringVertices[edgeIndex], b = ringVertices[(edgeIndex + 1) % ringVertices.length];
        const mid = lerp(a, b, 0.5);
        const edgeDir = vecNorm(vecSub(b, a));
        const hook = hookGeometry(mid, edgeDir, centroid, hookAngleA, hookLen(legDia, hookAngleA), 0.7);
        hook.edgeIndex = edgeIndex;
        main = { isCircle: false, shape: tie.shape, ringVertices, perimeter: perimeter(ringVertices), hook };
      }
      return { tieId: tie.id, role: 'main', family: tie.family, diameter: legDia, hookAngleA, hookAngleB, ringLevel: tie.ringLevel, levelPattern: tie.levelPattern, main };
    }

    const bars = resolvedBars || resolveBars(column).bars;
    const barA = resolveTieAnchor(bars, tie.anchorA);
    const barB = resolveTieAnchor(bars, tie.anchorB);
    if (!barA || !barB) {
      return { tieId: tie.id, role: 'cross', family: tie.family, diameter: legDia, hookAngleA, hookAngleB, ringLevel: tie.ringLevel, levelPattern: tie.levelPattern, resolved: false, pointA: null, pointB: null, hookA: null, hookB: null };
    }
    const pointA = { x: barA.x, y: barA.y };
    const pointB = { x: barB.x, y: barB.y };
    const dir = vecNorm(vecSub(pointB, pointA));
    const hookA = hookGeometry(pointA, dir, null, hookAngleA, hookLen(legDia, hookAngleA), 0);
    const hookB = hookGeometry(pointB, vecScale(dir, -1), null, hookAngleB, hookLen(legDia, hookAngleB), 0);
    return { tieId: tie.id, role: 'cross', family: tie.family, diameter: legDia, hookAngleA, hookAngleB, ringLevel: tie.ringLevel, levelPattern: tie.levelPattern, resolved: true, pointA, pointB, hookA, hookB };
  }

  function validateBarRestraint(column, resolvedBars, tieGeometries) {
    const ties = Array.isArray(column.ties) ? column.ties : [];
    const bars = resolvedBars || resolveBars(column).bars;
    if (!tieGeometries) tieGeometries = ties.map((tie) => resolveTieGeometry(column, tie, bars));
    const rows = bars.map((bar) => ({
      barKey: `${bar.groupId}:${bar.indexInGroup}`,
      groupId: bar.groupId,
      indexInGroup: bar.indexInGroup,
      role: bar.role,
      layoutZone: bar.layoutZone,
      restrainedBy: [],
    }));
    const byKey = {};
    rows.forEach((row) => { byKey[row.barKey] = row; });

    ties.forEach((tie) => {
      if (tie.role === 'main') {
        const targetZone = tie.ringLevel === 'inner-1' ? 'inner-ring-1' : tie.ringLevel === 'inner-2' ? 'inner-ring-2' : 'outer-perimeter';
        rows.forEach((row) => {
          if (row.layoutZone === targetZone) row.restrainedBy.push(tie.id);
        });
      } else if (tie.role === 'cross') {
        [tie.anchorA, tie.anchorB].forEach((anchor) => {
          if (!anchor) return;
          const row = byKey[`${anchor.groupId}:${anchor.indexInGroup}`];
          if (row) row.restrainedBy.push(tie.id);
        });
      }
    });

    const finalRows = rows.map((row) => Object.assign(row, { restrained: row.restrainedBy.length > 0 }));
    return { rows: finalRows, unrestrained: finalRows.filter((row) => !row.restrained) };
  }

  global.App = global.App || {};
  global.App.Geometry = {
    buildOutline, offsetPolygon, classifyEdges, polygonCentroid, perimeter,
    resolveBarLayout, placeAllBars, placeGroupBars, recomputeSpacing, mainTieDiameter, groupDepth, groupDepthInfo,
    maxSafeDepth, safeDepth, insetShapeForGroup, nearestPointOnPolygon,
    nearestPointOnCircle, snapToRing, polygonArea, grossAreaMm2,
    groupPositions, resolveBars, resolveTieAnchor, resolveTieGeometry, validateBarRestraint,
    isValidSimplePolygon, segmentsIntersect,
    dist,
  };
})(window);
