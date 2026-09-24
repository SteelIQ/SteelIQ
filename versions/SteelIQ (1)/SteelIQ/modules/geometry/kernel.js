/**
 * Geometry Kernel — constructive 2D/3D primitives for reinforcement.
 * Pure functions, millimetres. Single source of truth for Path geometry
 * consumed by 2D CAD, 3D, BBS and clearance/collision.
 */
(function (global) {
  'use strict';

  const EPS = 1e-9;
  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  function Point(x, y, z) {
    return { x: +x || 0, y: +y || 0, z: z == null ? 0 : +z };
  }
  function vec(a, b) {
    return Point(b.x - a.x, b.y - a.y, (b.z || 0) - (a.z || 0));
  }
  function add(a, b) { return Point(a.x + b.x, a.y + b.y, (a.z || 0) + (b.z || 0)); }
  function sub(a, b) { return Point(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)); }
  function scale(v, s) { return Point(v.x * s, v.y * s, (v.z || 0) * s); }
  function dot(a, b) { return a.x * b.x + a.y * b.y + (a.z || 0) * (b.z || 0); }
  function cross2(a, b) { return a.x * b.y - a.y * b.x; }
  function len(v) { return Math.hypot(v.x, v.y, v.z || 0); }
  function dist(a, b) { return len(vec(a, b)); }
  function normalize(v) {
    const L = len(v);
    return L > EPS ? scale(v, 1 / L) : Point(0, 0, 0);
  }
  function perp2(v) { return Point(-v.y, v.x, 0); }
  function lerp(a, b, t) {
    return Point(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      (a.z || 0) + ((b.z || 0) - (a.z || 0)) * t
    );
  }
  function midpoint(a, b) { return lerp(a, b, 0.5); }
  function angleOf(v) { return Math.atan2(v.y, v.x); }
  function rotate2(v, rad) {
    const c = Math.cos(rad), s = Math.sin(rad);
    return Point(v.x * c - v.y * s, v.x * s + v.y * c, v.z || 0);
  }
  function almostEqual(a, b, eps) {
    return Math.abs(a - b) <= (eps == null ? EPS : eps);
  }
  function pointsEqual(a, b, eps) {
    return dist(a, b) <= (eps == null ? EPS : eps);
  }

  // ---- Segment ----
  function Segment(a, b) {
    return { type: 'segment', a: Point(a.x, a.y, a.z), b: Point(b.x, b.y, b.z) };
  }
  function segmentLength(seg) { return dist(seg.a, seg.b); }
  function closestPointOnSegment(p, seg) {
    const ab = vec(seg.a, seg.b);
    const L2 = dot(ab, ab);
    if (L2 < EPS * EPS) return Point(seg.a.x, seg.a.y, seg.a.z);
    let t = dot(vec(seg.a, p), ab) / L2;
    t = Math.max(0, Math.min(1, t));
    return lerp(seg.a, seg.b, t);
  }
  function distancePointToSegment(p, seg) {
    return dist(p, closestPointOnSegment(p, seg));
  }

  // ---- Arc ----
  function Arc(center, radius, startAngle, endAngle, clockwise) {
    return {
      type: 'arc',
      center: Point(center.x, center.y, center.z),
      radius: Math.abs(+radius || 0),
      startAngle: +startAngle || 0,
      endAngle: +endAngle || 0,
      clockwise: !!clockwise,
    };
  }
  function arcAngleSpan(arc) {
    let span = arc.endAngle - arc.startAngle;
    if (arc.clockwise) {
      if (span > 0) span -= 2 * Math.PI;
      if (span === 0) span = -2 * Math.PI; // full circle edge case avoided by callers
    } else {
      if (span < 0) span += 2 * Math.PI;
    }
    return span;
  }
  function arcLength(arc) {
    return Math.abs(arcAngleSpan(arc)) * arc.radius;
  }
  function pointOnArc(arc, t) {
    const span = arcAngleSpan(arc);
    const ang = arc.startAngle + span * t;
    return Point(
      arc.center.x + arc.radius * Math.cos(ang),
      arc.center.y + arc.radius * Math.sin(ang),
      arc.center.z || 0
    );
  }
  function arcEndpoints(arc) {
    return { start: pointOnArc(arc, 0), end: pointOnArc(arc, 1) };
  }

  // ---- Path ----
  function Path(elements) {
    return { type: 'path', elements: (elements || []).slice() };
  }
  function pathLength(path) {
    let L = 0;
    (path.elements || []).forEach((el) => {
      if (el.type === 'segment') L += segmentLength(el);
      else if (el.type === 'arc') L += arcLength(el);
    });
    return L;
  }
  function pathEndpoints(path) {
    const els = path.elements || [];
    if (!els.length) return { start: null, end: null };
    const first = els[0], last = els[els.length - 1];
    const start = first.type === 'segment' ? first.a : pointOnArc(first, 0);
    const end = last.type === 'segment' ? last.b : pointOnArc(last, 1);
    return { start, end };
  }
  function samplePath(path, maxSegLen) {
    maxSegLen = maxSegLen || 5;
    const pts = [];
    (path.elements || []).forEach((el) => {
      if (el.type === 'segment') {
        const L = segmentLength(el);
        const n = Math.max(1, Math.ceil(L / maxSegLen));
        for (let i = 0; i <= n; i++) {
          const p = lerp(el.a, el.b, i / n);
          if (!pts.length || dist(pts[pts.length - 1], p) > EPS) pts.push(p);
        }
      } else if (el.type === 'arc') {
        const L = arcLength(el);
        const n = Math.max(1, Math.ceil(L / maxSegLen));
        for (let i = 0; i <= n; i++) {
          const p = pointOnArc(el, i / n);
          if (!pts.length || dist(pts[pts.length - 1], p) > EPS) pts.push(p);
        }
      }
    });
    return pts;
  }
  /** Sample path at constant Z for 3D extrusion of a plan centerline. */
  function samplePathAtZ(path, z, maxSegLen) {
    return samplePath(path, maxSegLen).map((p) => Point(p.x, p.y, z));
  }

  // ---- Intersection / distance ----
  function segmentSegmentIntersection(s1, s2) {
    const d1 = vec(s1.a, s1.b), d2 = vec(s2.a, s2.b);
    const den = cross2(d1, d2);
    if (Math.abs(den) < EPS) return null;
    const t = cross2(sub(s2.a, s1.a), d2) / den;
    const u = cross2(sub(s2.a, s1.a), d1) / den;
    if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null;
    return lerp(s1.a, s1.b, Math.max(0, Math.min(1, t)));
  }
  function distanceBetweenSegments(s1, s2) {
    if (segmentSegmentIntersection(s1, s2)) return 0;
    return Math.min(
      distancePointToSegment(s1.a, s2),
      distancePointToSegment(s1.b, s2),
      distancePointToSegment(s2.a, s1),
      distancePointToSegment(s2.b, s1)
    );
  }
  function distancePointToPath(p, path) {
    let minD = Infinity;
    (path.elements || []).forEach((el) => {
      if (el.type === 'segment') {
        minD = Math.min(minD, distancePointToSegment(p, el));
      } else if (el.type === 'arc') {
        // sample arc for distance
        const n = Math.max(8, Math.ceil(arcLength(el) / 2));
        for (let i = 0; i <= n; i++) {
          minD = Math.min(minD, dist(p, pointOnArc(el, i / n)));
        }
      }
    });
    return minD;
  }
  function distancePathToPath(pathA, pathB, sampleMm) {
    sampleMm = sampleMm || 4;
    const ptsA = samplePath(pathA, sampleMm);
    const ptsB = samplePath(pathB, sampleMm);
    let minD = Infinity;
    ptsA.forEach((pa) => {
      ptsB.forEach((pb) => {
        minD = Math.min(minD, dist(pa, pb));
      });
    });
    // also segment-segment for accuracy on straights
    (pathA.elements || []).forEach((ea) => {
      if (ea.type !== 'segment') return;
      (pathB.elements || []).forEach((eb) => {
        if (eb.type !== 'segment') return;
        minD = Math.min(minD, distanceBetweenSegments(ea, eb));
      });
    });
    return minD;
  }

  function clearanceResult(value, required, rule, code) {
    return {
      value: Math.round(value * 100) / 100,
      unit: 'mm',
      required,
      status: value >= required - 0.05 ? 'PASS' : 'FAIL',
      rule: rule || '',
      code: code || '',
    };
  }

  /**
   * True geometric fillet at a corner.
   * incoming: segment ending at corner (a→corner)
   * outgoing: segment starting at corner (corner→b)
   * radius: centerline bend radius
   *
   * Returns null if geometry is impossible (too short edges, collinear).
   * Otherwise:
   *   { arc, tanIn, tanOut, center, bendAngleRad, bendAngleDeg, arcLength,
   *     bendRadius, bendDirection, trimIncoming, trimOutgoing }
   * where tanIn/tanOut are tangent points on the original edges.
   */
  function filletAtCorner(incoming, outgoing, radius) {
    if (!incoming || !outgoing || radius <= EPS) return null;
    const corner = incoming.b;
    // Ensure outgoing starts at same corner
    if (dist(outgoing.a, corner) > 1e-3) {
      // allow slight mismatch; re-anchor
      outgoing = Segment(corner, outgoing.b);
    }
    const dirIn = normalize(vec(incoming.a, corner)); // toward corner
    const dirOut = normalize(vec(corner, outgoing.b)); // away from corner
    if (len(dirIn) < EPS || len(dirOut) < EPS) return null;

    // Turn: positive cross => left (CCW) turn when traveling dirIn then dirOut
    const turn = cross2(dirIn, dirOut);
    const cosA = Math.max(-1, Math.min(1, dot(dirIn, dirOut)));
    const interiorAngle = Math.acos(cosA); // angle between directions at corner
    // Bend deflection angle (change in heading) = π - interior for the path turn
    // For rebar fillet we need the angle of the arc = absolute turn angle
    const turnAngle = Math.atan2(turn, cosA); // signed turn from dirIn to dirOut
    const absTurn = Math.abs(turnAngle);
    if (absTurn < 1e-6 || absTurn > Math.PI - 1e-6) {
      // nearly collinear — no fillet
      return null;
    }

    // Distance from corner to tangent points along each edge
    const halfTurn = absTurn / 2;
    const tanDist = radius / Math.tan(halfTurn);
    const edgeInLen = dist(incoming.a, corner);
    const edgeOutLen = dist(corner, outgoing.b);
    if (tanDist > edgeInLen - EPS || tanDist > edgeOutLen - EPS) {
      // edges too short for this radius
      return null;
    }

    const tanIn = add(corner, scale(dirIn, -tanDist));
    const tanOut = add(corner, scale(dirOut, tanDist));

    // Center lies along angle bisector, offset by radius / sin(halfTurn)
    // Direction from corner to center: rotate mid-heading by 90° toward inside of turn
    const bisDir = normalize(add(normalize(scale(dirIn, -1)), dirOut));
    // For CCW turn (turn>0), center is to the left of dirIn; for CW to the right
    const leftOfIn = perp2(dirIn);
    const towardCenter = turn >= 0 ? leftOfIn : scale(leftOfIn, -1);
    // More robust: center = tanIn + radius * unit normal of incoming at tanIn
    const nIn = turn >= 0 ? perp2(dirIn) : scale(perp2(dirIn), -1);
    const center = add(tanIn, scale(nIn, radius));

    const startAng = angleOf(vec(center, tanIn));
    const endAng = angleOf(vec(center, tanOut));
    const clockwise = turn < 0;
    const arc = Arc(center, radius, startAng, endAng, clockwise);
    // Ensure arc spans the short turn, not the long way
    let span = arcAngleSpan(arc);
    if (Math.abs(span) > Math.PI + 1e-6) {
      // flip direction
      arc.clockwise = !arc.clockwise;
      span = arcAngleSpan(arc);
    }

    return {
      arc,
      tanIn: Point(tanIn.x, tanIn.y, tanIn.z),
      tanOut: Point(tanOut.x, tanOut.y, tanOut.z),
      center: Point(center.x, center.y, center.z),
      bendAngleRad: Math.abs(span),
      bendAngleDeg: Math.abs(span) * RAD2DEG,
      arcLength: Math.abs(span) * radius,
      bendRadius: radius,
      bendDirection: clockwise ? 'CW' : 'CCW',
      trimIncoming: tanIn,
      trimOutgoing: tanOut,
    };
  }

  /**
   * Convert a closed or open polyline (array of points) into a Path with
   * true fillet arcs at every corner that can accept `radius`.
   * closed=true: last connects to first.
   */
  function polylineToFilletedPath(points, radius, closed) {
    if (!points || points.length < 2) return Path([]);
    const pts = points.map((p) => Point(p.x, p.y, p.z));
    const n = pts.length;
    if (!closed && n < 2) return Path([Segment(pts[0], pts[1])]);

    const elements = [];
    const bends = [];
    const count = closed ? n : n - 1;

    // Precompute fillets at each vertex (for closed: all n; for open: interior only)
    const fillets = [];
    const startIdx = closed ? 0 : 1;
    const endIdx = closed ? n : n - 1;
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) {
        fillets[i] = null;
        continue;
      }
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const incoming = Segment(prev, curr);
      const outgoing = Segment(curr, next);
      fillets[i] = filletAtCorner(incoming, outgoing, radius);
    }

    // Build path: for each edge i → i+1, segment from (fillet[i].tanOut or pts[i]) to (fillet[i+1].tanIn or pts[i+1]), then arc at i+1
    for (let i = 0; i < count; i++) {
      const i0 = i;
      const i1 = (i + 1) % n;
      const start = fillets[i0] ? fillets[i0].tanOut : pts[i0];
      const end = fillets[i1] ? fillets[i1].tanIn : pts[i1];
      if (dist(start, end) > EPS) {
        elements.push(Segment(start, end));
      }
      if (fillets[i1]) {
        elements.push(fillets[i1].arc);
        bends.push({
          atIndex: i1,
          vertex: pts[i1],
          tanIn: fillets[i1].tanIn,
          tanOut: fillets[i1].tanOut,
          center: fillets[i1].center,
          bendAngle: fillets[i1].bendAngleDeg,
          bendRadius: fillets[i1].bendRadius,
          bendDirection: fillets[i1].bendDirection,
          arcLength: fillets[i1].arcLength,
        });
      }
    }

    return {
      path: Path(elements),
      bends,
      lengthMm: pathLength(Path(elements)),
      closed: !!closed,
    };
  }

  function pathEndSelfOverlap(path, toleranceMm) {
    toleranceMm = toleranceMm == null ? 5 : toleranceMm;
    const ep = pathEndpoints(path);
    if (!ep.start || !ep.end) return { overlap: false, distance: null };
    const d = dist(ep.start, ep.end);
    return {
      overlap: d <= toleranceMm,
      distance: d,
      toleranceMm,
      start: ep.start,
      end: ep.end,
      status: d <= 0.5 ? 'COINCIDENT' : (d <= toleranceMm ? 'OVERLAP' : 'CLEAR'),
    };
  }
  function endpointOverlap(pathA, pathB, toleranceMm) {
    toleranceMm = toleranceMm == null ? 5 : toleranceMm;
    const ea = pathEndpoints(pathA), eb = pathEndpoints(pathB);
    if (!ea.start || !eb.start) return { overlap: false, hits: [] };
    const pairs = [
      { a: ea.start, b: eb.start, label: 'start-start' },
      { a: ea.start, b: eb.end, label: 'start-end' },
      { a: ea.end, b: eb.start, label: 'end-start' },
      { a: ea.end, b: eb.end, label: 'end-end' },
    ];
    const hits = pairs
      .filter((p) => dist(p.a, p.b) <= toleranceMm)
      .map((p) => ({ kind: p.label, distance: dist(p.a, p.b), pointA: p.a, pointB: p.b }));
    return { overlap: hits.length > 0, hits, toleranceMm };
  }

  function polygonArea(verts) {
    let a = 0;
    for (let i = 0; i < verts.length; i++) {
      const p = verts[i], q = verts[(i + 1) % verts.length];
      a += p.x * q.y - q.x * p.y;
    }
    return Math.abs(a) / 2;
  }
  function isSelfIntersecting(verts) {
    if (!verts || verts.length < 4) return false;
    const n = verts.length;
    for (let i = 0; i < n; i++) {
      const s1 = Segment(verts[i], verts[(i + 1) % n]);
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
        if ((j + 1) % n === i || (i + 1) % n === j) continue;
        if (segmentSegmentIntersection(s1, Segment(verts[j], verts[(j + 1) % n]))) return true;
      }
    }
    return false;
  }
  function validatePolygon(verts) {
    const warnings = [];
    if (!verts || verts.length < 3) {
      return { valid: false, status: 'INVALID', reason: 'fewer than 3 vertices', warnings };
    }
    const area = polygonArea(verts);
    if (area < EPS) {
      return { valid: false, status: 'ZERO_AREA', reason: 'degenerate / zero area', warnings };
    }
    if (isSelfIntersecting(verts)) {
      return { valid: false, status: 'SELF_INTERSECTING', reason: 'self-intersecting', warnings: ['self-intersecting polygon'] };
    }
    return { valid: true, status: 'OK', area, warnings };
  }

  /** Min distance from point to polygon boundary (positive outside or on edge). */
  function distancePointToPolygonBoundary(p, verts) {
    let minD = Infinity;
    for (let i = 0; i < verts.length; i++) {
      const s = Segment(verts[i], verts[(i + 1) % verts.length]);
      minD = Math.min(minD, distancePointToSegment(p, s));
    }
    return minD;
  }

  /** Signed distance: positive outside, negative inside (approx via winding + boundary). */
  function pointInPolygon(p, verts) {
    let inside = false;
    for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
      const xi = verts[i].x, yi = verts[i].y;
      const xj = verts[j].x, yj = verts[j].y;
      const intersect = ((yi > p.y) !== (yj > p.y)) &&
        (p.x < (xj - xi) * (p.y - yi) / ((yj - yi) || EPS) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  global.App = global.App || {};
  global.App.GeomKernel = {
    EPS, DEG2RAD, RAD2DEG,
    Point, vec, add, sub, scale, dot, cross2, len, dist, normalize, perp2, lerp, midpoint,
    angleOf, rotate2, almostEqual, pointsEqual,
    Segment, segmentLength, closestPointOnSegment, distancePointToSegment,
    Arc, arcAngleSpan, arcLength, pointOnArc, arcEndpoints,
    Path, pathLength, pathEndpoints, samplePath, samplePathAtZ,
    segmentSegmentIntersection, distanceBetweenSegments, distancePointToPath, distancePathToPath,
    clearanceResult, filletAtCorner, polylineToFilletedPath,
    pathEndSelfOverlap, endpointOverlap,
    polygonArea, isSelfIntersecting, validatePolygon,
    distancePointToPolygonBoundary, pointInPolygon,
  };
})(typeof window !== 'undefined' ? window : global);
