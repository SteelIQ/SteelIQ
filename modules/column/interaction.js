/**
 * Interaction — Load Analysis Phase D: Column Design (part 2 of 3)
 * -----------------------------------------------------------------------
 * Pure functions, no DOM. Items 7–9: uniaxial interaction, biaxial
 * interaction, reinforcement adequacy.
 *
 * METHOD — this is a genuine strain-compatibility P-M interaction diagram
 * (IS 456 Annex E stress/strain assumptions), not a lookup against SP16
 * design charts. That's a deliberate choice: SP16's charts are built for
 * a handful of standard rectangular/circular cases at fixed d'/D ratios —
 * this app supports L/T/polygon/custom sections with arbitrary bar
 * layouts, so there's no chart to look up. Instead, every cross-section
 * shape already reduces to a polygon (Geometry.buildOutline), so this
 * module integrates the ACTUAL concrete stress block and ACTUAL bar
 * positions numerically, using a polygon scanline (the same even-odd
 * rule used to fill any simple polygon) to get the width at every depth.
 * That generalizes correctly to L/T columns without a separate formula
 * per shape — which a chart-lookup approach could not do.
 *
 * KNOWN LIMITATION, stated plainly: IS 456 Annex E's strain profile for
 * xu ≥ D has a documented discontinuity at xu = D itself (the assumed
 * strain at the least-compressed edge jumps from 0 to 0.0035·(3/7) as xu
 * crosses D from below) — this is a real, textbook-documented quirk of
 * the code's own simplified provisions, not a bug introduced here. It
 * means the numerically-integrated curve does not converge exactly to
 * the Cl. 39.6 closed-form Puz as xu → ∞; it gets close but not exact.
 * Puz itself is always taken from the Cl. 39.6 closed form directly
 * (pureAxialCapacity below), never read off the numerical curve, which
 * is the correct way to use it per the code.
 *
 * STEEL MODEL: simplified elastic–0.87fy bilinear (same 0.87fy design
 * stress devlap.js already uses for development length), not the full
 * strain-hardening curve Annex E tabulates for Fe415/500/500D — that
 * curve only matters in a ~0.002–0.004 strain sliver most bars won't sit
 * in for a well-proportioned column, and using the same 0.87fy convention
 * everywhere in this app is more consistent than introducing a second,
 * more detailed steel law in just one module.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;
  const ES = 2.0e5; // steel modulus, N/mm²

  // ------------------------------------------------------- material laws

  /** IS 456 Cl. 38.1 design stress-strain for concrete (partial safety
   *  factor already folded in: 0.67fck/1.5 = 0.446fck plateau). */
  function concreteStress(strain, fck) {
    if (strain <= 0) return 0;
    const e0 = 0.002;
    if (strain < e0) {
      const r = strain / e0;
      return 0.446 * fck * (2 * r - r * r);
    }
    return 0.446 * fck;
  }

  /** Simplified bilinear steel design stress (see module header). */
  function steelStress(strain, fy) {
    const sign = strain < 0 ? -1 : 1;
    const eps = Math.abs(strain);
    const yieldStress = 0.87 * fy;
    const yieldStrain = yieldStress / ES;
    return sign * Math.min(ES * eps, yieldStress);
  }

  // ------------------------------------------------------- strain profile

  /** Strain at distance `xi` from the highly-compressed edge, for a
   *  section of total depth `D` and neutral-axis depth `xu` (both from
   *  the same compressed edge). See module header for the xu≥D case. */
  function strainAtDepth(xi, xu, D) {
    if (xu <= 0) return 0;
    if (xu < D) return 0.0035 * (xu - xi) / xu;
    const epsMin = 0.0035 - 0.002 * (D / xu);
    return 0.0035 + (epsMin - 0.0035) * (xi / D);
  }

  // --------------------------------------------------------- polygon scan

  /** Even-odd scanline intervals of a simple polygon at height y — the
   *  standard polygon-fill algorithm. Works for any simple polygon
   *  (convex or concave), so it handles rect/square/circle-as-48gon/
   *  polygon/L/T/custom outlines with the same code. */
  function scanlineIntervals(vertices, y) {
    const xs = [];
    const n = vertices.length;
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((p, q) => p - q);
    const intervals = [];
    for (let i = 0; i + 1 < xs.length; i += 2) intervals.push([xs[i], xs[i + 1]]);
    return intervals;
  }

  function intervalsWidth(intervals) {
    return intervals.reduce((sum, [a, b]) => sum + (b - a), 0);
  }

  /** Mirror a polygon's y-coordinates about its own vertical midline —
   *  used to build the "compression face on the other side" curve for
   *  asymmetric (L/T) sections, by reusing the same integration code. */
  function mirrorVertices(vertices, minY, maxY) {
    return vertices.map((v) => ({ x: v.x, y: minY + maxY - v.y }));
  }

  // ------------------------------------------------- pure axial capacity

  /** IS 456 Cl. 39.6 closed-form pure axial capacity — the authoritative
   *  Puz, used directly (not read off the numerical curve; see header). */
  function pureAxialCapacity(column) {
    const Calc = global.App.Calc;
    const fck = Number(String(column.concreteGrade).replace(/[^0-9]/g, '')) || 25;
    const FY_BY_GRADE = global.App.DevLap.FY_BY_GRADE;
    const fy = FY_BY_GRADE[column.steelGrade] || 500;
    const Ag = Geometry.grossAreaMm2(column);
    const Asc = Calc.steelAreaMm2(column);
    const Ac = Ag - Asc;
    return 0.45 * fck * Ac + 0.75 * fy * Asc;
  }

  // -------------------------------------------------- interaction curve

  const STRIPS = 200;

  /** One (Pu, Mu) point at a given neutral-axis depth xu, for bending
   *  about `axis`, with the compression face on the max-y side of the
   *  (possibly mirrored) outline. Mu is taken about the section's true
   *  centroid (Phase A), so it's directly comparable to the Mux/Muy this
   *  app already works in. */
  function evaluateAtXu(column, axis, xu, mirrored) {
    const SectionProperties = global.App.SectionProperties;
    const fck = Number(String(column.concreteGrade).replace(/[^0-9]/g, '')) || 25;
    const FY_BY_GRADE = global.App.DevLap.FY_BY_GRADE;
    const fy = FY_BY_GRADE[column.steelGrade] || 500;

    let outline = Geometry.buildOutline(column);
    const vertices = outline.vertices; // circle case already comes as a 48-gon vertex list from buildOutline
    const ys = vertices.map((v) => v.y);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const D = axis === 'x' ? (maxY - minY) : (Math.max(...vertices.map(v=>v.x)) - Math.min(...vertices.map(v=>v.x)));

    // For axis 'y' bending, integrate along x instead of y — swap
    // coordinates so the rest of the routine can stay written "along y".
    const pts = axis === 'x' ? vertices : vertices.map((v) => ({ x: v.y, y: v.x }));
    const pMinY = Math.min(...pts.map((p) => p.y)), pMaxY = Math.max(...pts.map((p) => p.y));
    const workVerts = mirrored ? mirrorVertices(pts, pMinY, pMaxY) : pts;

    const centroid = SectionProperties.sectionInertia(column).centroid;
    const centroidAlongDepth = axis === 'x' ? centroid.y : centroid.x;
    // If mirrored, the centroid coordinate must be mirrored too, to stay
    // consistent with workVerts' coordinate system.
    const centroidDepth = mirrored ? (pMinY + pMaxY - centroidAlongDepth) : centroidAlongDepth;

    let Pu = 0, Mu = 0; // Mu taken about the centroid, in the (possibly swapped/mirrored) depth coordinate
    const dxi = D / STRIPS;
    for (let i = 0; i < STRIPS; i++) {
      const xiMid = (i + 0.5) * dxi;
      const yLevel = pMaxY - xiMid; // compression face at pMaxY, integrating inward
      const strain = strainAtDepth(xiMid, xu, D);
      const stress = concreteStress(strain, fck);
      const w = intervalsWidth(scanlineIntervals(workVerts, yLevel));
      const force = stress * w * dxi;
      Pu += force;
      Mu += force * (yLevel - centroidDepth);
    }

    // Bars: subtract the concrete that would have occupied the bar area
    // (already counted in the strip integration above) and add the
    // actual steel force instead.
    const { bars } = Geometry.resolveBars(column);
    bars.forEach((bar) => {
      const barPosAlongDepth = axis === 'x' ? bar.y : bar.x;
      const yBar = mirrored ? (pMinY + pMaxY - barPosAlongDepth) : barPosAlongDepth;
      const xi = pMaxY - yBar;
      const strain = strainAtDepth(xi, xu, D);
      const area = Math.PI * bar.diameter * bar.diameter / 4;
      const concreteAtBar = concreteStress(strain, fck);
      const steelAtBar = steelStress(strain, fy);
      const netForce = (steelAtBar - concreteAtBar) * area;
      Pu += netForce;
      Mu += netForce * (yBar - centroidDepth);
    });

    return { xu, Pu, Mu: Math.abs(Mu) };
  }
  // (placeGroupBars reference above is dead code from an earlier draft —
  // circles' 48-gon vertices already come straight from buildOutline, no
  // special-casing needed. Left the branch out of the hot path on purpose.)
  function require_polyfill(outline) { return outline.vertices; }

  /** Full interaction curve for one axis, one compression-face assignment.
   *  xu sweeps from a small fraction of D to well past D (covering both
   *  the xu<D "beam-like" regime and the xu≥D Annex E regime), producing
   *  points sorted by increasing Pu for later interpolation. */
  function buildCurve(column, axis, mirrored) {
    const outline = Geometry.buildOutline(column);
    const vertices = outline.vertices;
    const extent = axis === 'x'
      ? Math.max(...vertices.map((v) => v.y)) - Math.min(...vertices.map((v) => v.y))
      : Math.max(...vertices.map((v) => v.x)) - Math.min(...vertices.map((v) => v.x));

    const xuValues = [];
    const nPoints = 60;
    for (let i = 0; i < nPoints; i++) {
      // log-ish spacing so the practically-important xu ≈ 0.2D–2D range
      // gets most of the resolution, while still covering out to ~15D.
      const t = i / (nPoints - 1);
      xuValues.push(extent * (0.05 + 15 * Math.pow(t, 2.2)));
    }
    const points = xuValues.map((xu) => evaluateAtXu(column, axis, xu, mirrored));
    points.sort((a, b) => a.Pu - b.Pu);
    return points;
  }

  const _curveCache = new WeakMap();
  function cachedCurve(column, axis, mirrored) {
    const key = `${axis}|${mirrored}|${JSON.stringify(column.geometry)}|${JSON.stringify(column.bars)}|${column.concreteGrade}|${column.steelGrade}`;
    let forColumn = _curveCache.get(column);
    if (!forColumn) { forColumn = {}; _curveCache.set(column, forColumn); }
    if (forColumn.key !== key) {
      forColumn.key = key;
      forColumn.curves = {};
    }
    const cacheKey = `${axis}|${mirrored}`;
    if (!forColumn.curves[cacheKey]) forColumn.curves[cacheKey] = buildCurve(column, axis, mirrored);
    return forColumn.curves[cacheKey];
  }

  /** Moment capacity at a given axial load, for one axis — linear
   *  interpolation against whichever of the two compression-face curves
   *  matches the actual sign of the demand moment (only matters for
   *  asymmetric L/T sections; identical for symmetric ones). Clamps Pu to
   *  the curve's own range rather than extrapolating blindly. */
  function uniaxialCapacity(column, axis, Pu, momentSign) {
    const mirrored = momentSign < 0;
    const curve = cachedCurve(column, axis, mirrored);
    const clampedPu = Math.max(curve[0].Pu, Math.min(curve[curve.length - 1].Pu, Pu));
    let lo = curve[0], hi = curve[curve.length - 1];
    for (let i = 0; i < curve.length - 1; i++) {
      if (curve[i].Pu <= clampedPu && curve[i + 1].Pu >= clampedPu) { lo = curve[i]; hi = curve[i + 1]; break; }
    }
    const t = hi.Pu === lo.Pu ? 0 : (clampedPu - lo.Pu) / (hi.Pu - lo.Pu);
    const Mu1 = lo.Mu + t * (hi.Mu - lo.Mu);
    return { Mu1, clamped: clampedPu !== Pu, curveRange: { min: curve[0].Pu, max: curve[curve.length - 1].Pu } };
  }

  // -------------------------------------------------------- item 8: biaxial

  /** IS 456 Cl. 39.6 αn — interpolated 1.0 (Pu/Puz≤0.2) to 2.0 (Pu/Puz≥0.8). */
  function alphaN(Pu, Puz) {
    const ratio = Puz > 0 ? Pu / Puz : 0;
    if (ratio <= 0.2) return 1.0;
    if (ratio >= 0.8) return 2.0;
    return 1.0 + (ratio - 0.2) * (2.0 - 1.0) / (0.8 - 0.2);
  }

  /** Full biaxial check for one factored combination. */
  function biaxialCheck(column, Pu, Mux, Muy) {
    const Puz = pureAxialCapacity(column);
    const ux = uniaxialCapacity(column, 'x', Pu, Mux);
    const uy = uniaxialCapacity(column, 'y', Pu, Muy);
    const an = alphaN(Pu, Puz);
    const ratio = Math.pow(Math.abs(Mux) / Math.max(ux.Mu1, 1e-6), an) + Math.pow(Math.abs(Muy) / Math.max(uy.Mu1, 1e-6), an);
    return {
      Puz, alphaN: an, Mux1: ux.Mu1, Muy1: uy.Mu1,
      utilizationRatio: ratio, adequate: ratio <= 1.0,
      clampedX: ux.clamped, clampedY: uy.clamped,
    };
  }

  // --------------------------------------------------- item 9: adequacy

  /** Reinforcement adequacy across every load combination — the worst
   *  (highest-ratio) combo governs. Uses ColumnDesign.designChecks() for
   *  the already-slenderness-amplified Mux/Muy (M2, not the raw combo
   *  moment) — reinforcement has to satisfy the amplified demand. */
  function reinforcementAdequacy(column) {
    const ColumnDesign = global.App.ColumnDesign;
    const checks = ColumnDesign.designChecks(column);
    const evaluated = checks.results.map((r) => {
      const check = biaxialCheck(column, r.Pu, r.x.M2 * Math.sign(r.x.M1 || 1), r.y.M2 * Math.sign(r.y.M1 || 1));
      return { label: r.label, Pu: r.Pu, Mux: r.x.M2, Muy: r.y.M2, ...check };
    });
    const governing = evaluated.reduce((worst, e) => (e.utilizationRatio > worst.utilizationRatio ? e : worst), evaluated[0]);
    return { adequate: governing ? governing.adequate : true, governing, all: evaluated };
  }

  /** Coarse required-steel estimate: binary-searches a uniform bar-area
   *  scale factor (applied via √k diameter scaling, on a CLONE — never
   *  mutates the real column) until the governing utilization ratio hits
   *  1.0. A genuinely useful "you need roughly this much more steel"
   *  number, not a substitute for re-detailing bar layout by hand. */
  function requiredSteelScaleFactor(column) {
    const ColumnModel = global.App.ColumnModel;
    function utilizationForScale(k) {
      const clone = ColumnModel.cloneColumn(column);
      clone.bars.forEach((g) => { g.diameter = g.diameter * Math.sqrt(k); });
      return reinforcementAdequacy(clone).governing.utilizationRatio;
    }
    const current = utilizationForScale(1);
    if (current <= 1.0) return { scaleFactor: 1.0, currentRatio: current, alreadyAdequate: true, feasible: true };

    const hiBound = 4.0; // search up to 4x steel area (~2x bar diameter)
    const utilAtBound = utilizationForScale(hiBound);
    if (utilAtBound > 1.0) {
      // Steel alone can't get there within a practical range — very likely
      // means the CONCRETE section is undersized for this demand, not just
      // under-reinforced. Say so plainly rather than returning hiBound as
      // if it were a working answer.
      return {
        scaleFactor: null, currentRatio: current, alreadyAdequate: false, feasible: false,
        utilizationAtMaxSearchedSteel: utilAtBound,
        message: `Even at ${hiBound}× the current steel area, the utilization ratio is still ${utilAtBound.toFixed(2)} — increasing longitudinal steel alone cannot make this section adequate. The concrete section itself likely needs to be enlarged (or the demand reduced), not just the reinforcement.`,
      };
    }

    let lo = 1.0, hi = hiBound;
    for (let i = 0; i < 25; i++) {
      const mid = (lo + hi) / 2;
      if (utilizationForScale(mid) > 1.0) lo = mid; else hi = mid;
    }
    return { scaleFactor: hi, currentRatio: current, alreadyAdequate: false, feasible: true };
  }

  global.App = global.App || {};
  global.App.Interaction = {
    concreteStress, steelStress, strainAtDepth, scanlineIntervals,
    pureAxialCapacity, buildCurve, uniaxialCapacity, alphaN, biaxialCheck,
    reinforcementAdequacy, requiredSteelScaleFactor,
  };
})(window);
