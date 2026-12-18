/**
 * SectionProperties — Load Analysis Phase A: Geometry Engine
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Sits next to geometry.js rather than inside it,
 * for the same reason devlap.js and calc.js are separate files: geometry.js
 * owns *outline + bar placement*; this module owns *what the section's
 * shape and rebar layout imply about capacity and buildability* — centroid,
 * moments of inertia, section moduli, principal axes, and real bar-to-bar /
 * bar-to-boundary clearance. Phase D's column design math reads this
 * module the same way it reads Calc and DevLap today.
 *
 * All values are in mm / mm² / mm³ / mm⁴ (real units, not pixels) — same
 * convention as geometry.js. Angles are degrees, measured counter-clockwise
 * from the local +x axis (the column's "B"/width direction).
 *
 * IMPORTANT SCOPE NOTE: everything below is the *gross concrete section*
 * (Ig, Zg, etc.), not a cracked/transformed section including steel. That
 * matches how Ig is actually used downstream — IS 456 Cl. 25.2/Annex E use
 * gross Ig for slenderness (effective length) and second-order moment
 * calculations, which is Phase B/D's consumer for this module. A
 * transformed-section option can be added later if a future phase needs it,
 * but nothing in the roadmap through Phase E does.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;

  // ------------------------------------------------------------- geometry

  /** True area centroid of a closed polygon (NOT the average of vertices —
   *  that's only correct for regular shapes; L/T sections need the real
   *  area-weighted centroid). Works for any simple polygon regardless of
   *  winding direction. Circles are handled exactly by the caller. */
  function polygonCentroidExact(vertices) {
    const n = vertices.length;
    let signedArea = 0, cx = 0, cy = 0;
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      const cross = a.x * b.y - b.x * a.y;
      signedArea += cross;
      cx += (a.x + b.x) * cross;
      cy += (a.y + b.y) * cross;
    }
    signedArea *= 0.5;
    if (Math.abs(signedArea) < 1e-9) return { x: vertices[0].x, y: vertices[0].y, signedArea: 0 };
    cx /= (6 * signedArea);
    cy /= (6 * signedArea);
    return { x: cx, y: cy, signedArea };
  }

  /** Second moments of area (Ix, Iy, Ixy) about the section's OWN
   *  centroidal axes, mm⁴. Polygon case uses the standard shoelace-based
   *  integral (about the origin, then parallel-axis shifted to centroid);
   *  circle case uses the closed-form solid-circle result rather than the
   *  48-gon approximation, since that approximation is fine for drawing
   *  bar rings but introduces avoidable error in a stiffness property. */
  function sectionInertia(column) {
    const outline = Geometry.buildOutline(column);

    if (outline.isCircle) {
      const r = outline.circle.r;
      const A = Math.PI * r * r;
      const I = (Math.PI / 4) * Math.pow(r, 4);
      return {
        area: A, centroid: { x: outline.circle.cx, y: outline.circle.cy },
        Ix: I, Iy: I, Ixy: 0, isCircle: true,
      };
    }

    const v = outline.vertices;
    const n = v.length;
    let A2 = 0, IxO = 0, IyO = 0, IxyO = 0; // about the origin, times the usual denominators folded in below
    for (let i = 0; i < n; i++) {
      const a = v[i], b = v[(i + 1) % n];
      const cross = a.x * b.y - b.x * a.y;
      A2 += cross;
      IxO += (a.y * a.y + a.y * b.y + b.y * b.y) * cross;
      IyO += (a.x * a.x + a.x * b.x + b.x * b.x) * cross;
      IxyO += (a.x * b.y + 2 * a.x * a.y + 2 * b.x * b.y + b.x * a.y) * cross;
    }
    const signedArea = A2 / 2;
    const A = Math.abs(signedArea);
    const centroid = polygonCentroidExact(v);
    IxO /= 12; IyO /= 12; IxyO /= 24;

    // Parallel-axis shift from origin to the true centroid. Uses the
    // SIGNED area throughout (not abs) so the shift direction is correct
    // regardless of vertex winding order.
    const Ix = IxO - signedArea * centroid.y * centroid.y;
    const Iy = IyO - signedArea * centroid.x * centroid.x;
    const Ixy = IxyO - signedArea * centroid.x * centroid.y;

    return { area: A, centroid: { x: centroid.x, y: centroid.y }, Ix: Math.abs(Ix), Iy: Math.abs(Iy), Ixy, isCircle: false };
  }

  /** Radii of gyration, mm. */
  function radiiOfGyration(inertia) {
    return {
      rx: Math.sqrt(inertia.Ix / inertia.area),
      ry: Math.sqrt(inertia.Iy / inertia.area),
    };
  }

  /** Elastic section moduli, mm³. Reports BOTH extreme-fiber values per
   *  axis (a section isn't symmetric for L/T shapes) plus the governing
   *  (smaller = more conservative) one, since stress = M·c/I is worst at
   *  the farthest fiber. */
  function sectionModuli(column, inertia) {
    const outline = Geometry.buildOutline(column);
    let xs, ys;
    if (outline.isCircle) {
      const r = outline.circle.r;
      xs = [outline.circle.cx - r, outline.circle.cx + r];
      ys = [outline.circle.cy - r, outline.circle.cy + r];
    } else {
      xs = outline.vertices.map((p) => p.x);
      ys = outline.vertices.map((p) => p.y);
    }
    const cx = inertia.centroid.x, cy = inertia.centroid.y;
    const cyTop = Math.max(...ys) - cy;     // distance to the extreme fiber governing bending about x
    const cyBottom = cy - Math.min(...ys);
    const cxRight = Math.max(...xs) - cx;   // distance to the extreme fiber governing bending about y
    const cxLeft = cx - Math.min(...xs);

    const ZxTop = inertia.Ix / Math.max(cyTop, 1e-6);
    const ZxBottom = inertia.Ix / Math.max(cyBottom, 1e-6);
    const ZyRight = inertia.Iy / Math.max(cxRight, 1e-6);
    const ZyLeft = inertia.Iy / Math.max(cxLeft, 1e-6);

    return {
      ZxTop, ZxBottom, Zx: Math.min(ZxTop, ZxBottom),
      ZyLeft, ZyRight, Zy: Math.min(ZyLeft, ZyRight),
      extremeFiberDistances: { top: cyTop, bottom: cyBottom, left: cxLeft, right: cxRight },
    };
  }

  /** Principal-axis orientation, degrees CCW from local +x. 0° for any
   *  section symmetric about both local axes (rect/square/circle/polygon,
   *  and T-shape as modeled here) — Ixy is 0 for those, so this is mostly
   *  a signal for L-shape columns, where it genuinely matters: an L-column
   *  under "axis-aligned" biaxial moments is actually bending about tilted
   *  principal axes, which Phase D's biaxial interaction check needs to
   *  know about rather than silently ignore. */
  function principalOrientationDeg(inertia) {
    if (Math.abs(inertia.Ixy) < 1e-6) return 0;
    const thetaRad = 0.5 * Math.atan2(2 * inertia.Ixy, inertia.Iy - inertia.Ix);
    return (thetaRad * 180) / Math.PI;
  }

  /** One-call summary: centroid, Ix, Iy, Ixy, rx, ry, Zx, Zy, orientation,
   *  and the local/global axis definition. "Global" axes are the section's
   *  own local axes for now (the app doesn't model in-plan column rotation
   *  yet) — kept as a distinct field so Phase B/C consumers have a stable
   *  place to read from if plan rotation is added later without needing
   *  to touch every call site. */
  function sectionGeometry(column) {
    const inertia = sectionInertia(column);
    const radii = radiiOfGyration(inertia);
    const moduli = sectionModuli(column, inertia);
    const orientationDeg = principalOrientationDeg(inertia);
    return {
      area: inertia.area,
      centroid: inertia.centroid,
      Ix: inertia.Ix, Iy: inertia.Iy, Ixy: inertia.Ixy,
      rx: radii.rx, ry: radii.ry,
      ...moduli,
      orientationDeg,
      isSymmetric: Math.abs(inertia.Ixy) < 1e-6,
      axes: {
        local: { x: 'B (width) direction', y: 'D (length) direction' },
        global: { x: 'B (width) direction', y: 'D (length) direction' }, // no plan rotation modeled yet
      },
    };
  }

  // ---------------------------------------------------- bar clearance

  /** Clear (surface-to-surface) distance between every pair of bars in the
   *  resolved layout, in mm. O(n²) — fine at real column bar counts (a few
   *  dozen at most). Flags pairs under the code's minimum clear spacing
   *  (reuses Calc.minClearSpacingMm so the "minimum" definition has exactly
   *  one source of truth across the app). */
  function barToBarClearance(column, project) {
    const Calc = global.App.Calc;
    const { bars } = Geometry.resolveBars(column);
    const pairs = [];
    let minClearance = Infinity;

    for (let i = 0; i < bars.length; i++) {
      for (let j = i + 1; j < bars.length; j++) {
        const a = bars[i], b = bars[j];
        const centerDist = Geometry.dist(a, b);
        const clear = centerDist - (a.diameter + b.diameter) / 2;
        const configuredAggregate = project && project.maxAggregateSizeMm != null
          ? Number(project.maxAggregateSizeMm)
          : (global.App.state && global.App.state.project && Number(global.App.state.project.maxAggregateSizeMm)) || 20;
        const minRequired = Calc ? Calc.minClearSpacingMm(a.diameter, b.diameter, configuredAggregate) : Math.max(a.diameter, b.diameter, configuredAggregate + 5);
        if (clear < minRequired) {
          pairs.push({
            barA: { groupIndex: a.groupIndex, indexInGroup: a.indexInGroup, diameter: a.diameter },
            barB: { groupIndex: b.groupIndex, indexInGroup: b.indexInGroup, diameter: b.diameter },
            clear, minRequired,
          });
        }
        if (clear < minClearance) minClearance = clear;
      }
    }
    return { minClearance: bars.length > 1 ? minClearance : null, violations: pairs, barCount: bars.length };
  }

  /** Distance from each bar's surface to the outer concrete face, in mm —
   *  the actual as-placed clear cover, vs. the nominal clearCover input.
   *  Flags bars sitting shallower than nominal cover (can happen after a
   *  manual drag, or a clamped groupDepth() on a very small section —
   *  same clamp geometry.js already tracks via groupDepthInfo). */
  function barToBoundaryClearance(column) {
    const outline = Geometry.buildOutline(column);
    const { bars } = Geometry.resolveBars(column);
    const nominalCover = column.geometry.clearCover || 40;

    const results = bars.map((bar) => {
      const nearest = outline.isCircle
        ? Geometry.nearestPointOnCircle(bar, outline.circle.cx, outline.circle.cy, outline.circle.r)
        : Geometry.nearestPointOnPolygon(bar, outline.vertices);
      const centerToFace = Geometry.dist(bar, nearest);
      const clearCoverActual = centerToFace - bar.diameter / 2;
      return {
        groupIndex: bar.groupIndex, indexInGroup: bar.indexInGroup, diameter: bar.diameter,
        clearCoverActual, deficient: clearCoverActual < nominalCover - 1,
      };
    });

    return {
      nominalCover,
      minActualCover: results.length ? Math.min(...results.map((r) => r.clearCoverActual)) : null,
      deficientCount: results.filter((r) => r.deficient).length,
      bars: results,
    };
  }

  /** Composite congestion read: combines steel % (from Calc), the worst
   *  bar-to-bar clearance shortfall, and cover deficiencies into one
   *  buildability rating. This is a constructability signal, distinct from
   *  Calc.runSafetyChecks()'s code-compliance checks — a section can pass
   *  every code minimum and still be nearly impossible to pour concrete
   *  through if bars are packed too tight, which is what this flags. */
  function congestionRating(column) {
    const Calc = global.App.Calc;
    const steelPercent = Calc ? Calc.steelPercent(column) : null;
    const clearance = barToBarClearance(column);
    const cover = barToBoundaryClearance(column);

    let level = 'clear';
    const reasons = [];
    if (clearance.violations.length > 0) {
      level = 'congested';
      reasons.push(`${clearance.violations.length} bar pair(s) below minimum clear spacing`);
    }
    if (cover.deficientCount > 0) {
      level = 'congested';
      reasons.push(`${cover.deficientCount} bar(s) with less than nominal cover`);
    }
    if (level === 'clear' && steelPercent !== null && steelPercent > 3) {
      level = 'tight';
      reasons.push(`steel ratio ${steelPercent.toFixed(2)}% — placement and vibration access gets tight above ~3%`);
    }

    return { level, steelPercent, minBarClearance: clearance.minClearance, minActualCover: cover.minActualCover, reasons };
  }

  global.App = global.App || {};
  global.App.SectionProperties = {
    polygonCentroidExact, sectionInertia, radiiOfGyration, sectionModuli,
    principalOrientationDeg, sectionGeometry,
    barToBarClearance, barToBoundaryClearance, congestionRating,
  };
})(window);
