/**
 * StairGeometry — pure math, mm units, no DOM
 * -----------------------------------------------------------------------
 * Turns a stair's input geometry into everything the rest of the module
 * reads: riser/tread/slope, a list of FLIGHTS (each with its landing
 * portions), the closed concrete section of each flight, bar centerline
 * paths, plan placement of every flight (for the plan view and 3D), and
 * plan polygons for landings.
 *
 * FLIGHT-LOCAL COORDINATES (used everywhere in this file)
 *   s  = horizontal distance along the span, 0 at the first support
 *        (centerline) to L at the last support.
 *   z  = height above the TOP of the bottom landing/floor of this flight.
 *   t  = lateral position across the flight width, 0..W.
 * A flight with n risers has n-1 treads; the first riser stands at s = lb,
 * the last riser at s = lb + (n-1)·T. The waist slab's top surface (the
 * "pitch line") runs through the nosings: z_p(s) = R + (s - lb)·tanθ.
 * The soffit is that line dropped by D/cosθ (D = waist thickness measured
 * perpendicular to the slope).
 */
(function (global) {
  'use strict';

  const DEG = 180 / Math.PI;

  // ------------------------------------------------------------------
  // layout
  // ------------------------------------------------------------------

  function riserCount(g) {
    return Math.max(2, Math.round(g.floorHeight / Math.max(g.riserTarget, 50)));
  }

  /** Splits N risers and chooses landing lengths per flight. */
  function layoutFlights(stair, N) {
    const g = stair.geometry;
    const W = g.stairWidth;
    if (stair.type === 'straight') {
      return [{ n: N, lb: g.bottomLandingLength, lt: g.topLandingLength }];
    }
    let n1;
    if (g.splitMode === 'manual') n1 = Math.round(g.risersFlight1);
    else n1 = Math.ceil(N / 2);
    const lo = N >= 4 ? 2 : 1, hi = N >= 4 ? N - 2 : N - 1;
    n1 = Math.min(Math.max(n1, lo), Math.max(lo, hi));
    const n2 = N - n1;
    const Lm = stair.type === 'quarter' ? W : g.midLandingLength;
    return [
      { n: n1, lb: g.bottomLandingLength, lt: Lm },
      { n: n2, lb: stair.type === 'quarter' ? W : Lm, lt: g.topLandingLength },
    ];
  }

  function compute(stair) {
    const g = stair.geometry;
    const N = riserCount(g);
    const R = g.floorHeight / N;
    const T = Math.max(g.tread, 100);
    const theta = Math.atan2(R, T);
    const cosT = Math.cos(theta), sinT = Math.sin(theta), tanT = Math.tan(theta);
    const W = g.stairWidth;
    const D = g.waistThickness;
    const Dl = g.landingThickness || D;
    const my = (stair.type !== 'straight' && g.turn === 'right') ? -1 : 1;

    const specs = layoutFlights(stair, N);
    let baseZ = 0;
    const flights = specs.map((sp, i) => {
      const run = (sp.n - 1) * T;
      const f = {
        index: i, label: `F${i + 1}`, n: sp.n, lb: Math.max(0, sp.lb), lt: Math.max(0, sp.lt),
        run, rise: sp.n * R, baseZ, D, Dl, W,
      };
      f.L = f.lb + f.run + f.lt;
      baseZ += f.rise;
      return f;
    });

    // Plan placement (before the optional right-turn mirror)
    if (stair.type === 'straight') {
      flights[0].origin = { x: 0, y: 0 }; flights[0].dir = { x: 1, y: 0 }; flights[0].lat = { x: 0, y: 1 };
    } else if (stair.type === 'dogleg') {
      const f1 = flights[0], f2 = flights[1];
      f1.origin = { x: 0, y: 0 }; f1.dir = { x: 1, y: 0 }; f1.lat = { x: 0, y: 1 };
      f2.origin = { x: f1.L, y: W + g.wellGap }; f2.dir = { x: -1, y: 0 }; f2.lat = { x: 0, y: 1 };
    } else {
      const f1 = flights[0], f2 = flights[1];
      f1.origin = { x: 0, y: 0 }; f1.dir = { x: 1, y: 0 }; f1.lat = { x: 0, y: 1 };
      f2.origin = { x: f1.lb + f1.run, y: 0 }; f2.dir = { x: 0, y: 1 }; f2.lat = { x: 1, y: 0 };
    }

    const geo = {
      N, R, T, theta, thetaDeg: theta * DEG, cosT, sinT, tanT, W, D, Dl, my,
      floorHeight: g.floorHeight, flights, type: stair.type,
      twoRplusT: 2 * R + T,
      wellGap: stair.type === 'dogleg' ? g.wellGap : 0,
    };

    geo.planBounds = planBounds(geo);
    return geo;
  }

  // ------------------------------------------------------------------
  // plan placement
  // ------------------------------------------------------------------

  /** Flight-local (s, t) → plan (x, y), honoring the right-turn mirror. */
  function planPoint(geo, f, s, t) {
    return {
      x: f.origin.x + s * f.dir.x + t * f.lat.x,
      y: geo.my * (f.origin.y + s * f.dir.y + t * f.lat.y),
    };
  }

  function flightPlanRect(geo, f, s0, s1) {
    return [
      planPoint(geo, f, s0, 0), planPoint(geo, f, s1, 0),
      planPoint(geo, f, s1, f.W), planPoint(geo, f, s0, f.W),
    ];
  }

  function planBounds(geo) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    geo.flights.forEach((f) => {
      flightPlanRect(geo, f, 0, f.L).forEach((p) => {
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      });
    });
    return { minX, minY, maxX, maxY };
  }

  /** Plan polygons for the landing slabs (flight-local zones + mid landing
   *  + the well gap of a dog-leg). Used by the plan view and the 3D view. */
  function landingPolygons(stair, geo) {
    const out = [];
    const f1 = geo.flights[0];
    if (f1.lb > 0) out.push({ kind: 'bottom', flight: 0, z: f1.baseZ, poly: flightPlanRect(geo, f1, 0, f1.lb) });
    const last = geo.flights[geo.flights.length - 1];
    if (last.lt > 0) out.push({ kind: 'top', flight: last.index, z: last.baseZ + last.rise, poly: flightPlanRect(geo, last, last.L - last.lt, last.L) });
    if (stair.type === 'dogleg') {
      const a = geo.flights[0], W = geo.W, gap = geo.wellGap;
      const xn = a.lb + a.run, xe = a.L, z = a.baseZ + a.rise;
      const y0 = 0, y1 = 2 * W + gap;
      out.push({
        kind: 'mid', z,
        poly: [{ x: xn, y: geo.my * y0 }, { x: xe, y: geo.my * y0 }, { x: xe, y: geo.my * y1 }, { x: xn, y: geo.my * y1 }],
      });
    } else if (stair.type === 'quarter') {
      const a = geo.flights[0], W = geo.W;
      const xn = a.lb + a.run, xe = a.L, z = a.baseZ + a.rise;
      out.push({
        kind: 'mid', z,
        poly: [{ x: xn, y: 0 }, { x: xe, y: 0 }, { x: xe, y: geo.my * W }, { x: xn, y: geo.my * W }],
      });
    }
    return out;
  }

  // ------------------------------------------------------------------
  // section (flight-local s,z)
  // ------------------------------------------------------------------

  /** Soffit centerline-free polyline of a flight, clipped to [0, L]. */
  function soffitPoints(geo, f) {
    const { R, tanT, cosT } = geo;
    const zIncl0 = R - f.D / cosT;                  // soffit height at s = lb
    const zS = (s) => zIncl0 + (s - f.lb) * tanT;
    const zBot = -f.Dl, zTop = f.rise - f.Dl;
    const sB = f.lb + (zBot - zIncl0) / tanT;
    const sT = f.lb + (zTop - zIncl0) / tanT;
    const pts = [];
    if (sB > 0) { pts.push({ s: 0, z: zBot }); pts.push({ s: sB, z: zBot }); }
    else pts.push({ s: 0, z: zS(0) });
    if (sT < f.L) { pts.push({ s: sT, z: zTop }); pts.push({ s: f.L, z: zTop }); }
    else pts.push({ s: f.L, z: zS(f.L) });
    return pts;
  }

  /** Top-surface profile (steps included), left to right. */
  function topPoints(geo, f) {
    const { R, T } = geo;
    const pts = [{ s: 0, z: 0 }];
    if (f.lb > 0) pts.push({ s: f.lb, z: 0 });
    for (let k = 0; k < f.n; k++) {
      const s = f.lb + k * T;
      pts.push({ s, z: k * R });       // foot of riser k
      pts.push({ s, z: (k + 1) * R }); // top of riser k (nosing)
      if (k < f.n - 1) pts.push({ s: s + T, z: (k + 1) * R });
    }
    if (f.lt > 0) pts.push({ s: f.L, z: f.rise });
    return pts;
  }

  function polygonArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      a += p.s * q.z - q.s * p.z;
    }
    return Math.abs(a) / 2;
  }

  function polylineLength(pts) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].s - pts[i - 1].s, pts[i].z - pts[i - 1].z);
    return L;
  }

  /** Concrete body of the inclined/stepped flight only. Landings are
   *  modelled as separate slabs so they are not duplicated in 3D. */
  function flightBodyProfile(geo, f) {
    const start = Number(f.lb) || 0;
    const end = start + Number(f.run || 0);
    const top = topPoints(geo, f).filter((point) => point.s >= start - 1e-6 && point.s <= end + 1e-6)
      .map((point) => ({ s: point.s, z: point.z }));
    if (!top.length || Math.abs(top[0].s - start) > 1e-6) top.unshift({ s: start, z: 0 });
    if (Math.abs(top[top.length - 1].s - end) > 1e-6) top.push({ s: end, z: f.rise });
    const soffitStart = geo.R - f.D / geo.cosT;
    const bottomStart = { s: start, z: soffitStart };
    const bottomEnd = { s: end, z: soffitStart + f.run * geo.tanT };
    const raw = top.concat([bottomEnd, bottomStart]);
    const poly = raw.filter((point, index) => index === 0 || Math.abs(point.s - raw[index - 1].s) > 1e-6 || Math.abs(point.z - raw[index - 1].z) > 1e-6);
    if (poly.length > 1 && Math.abs(poly[0].s - poly[poly.length - 1].s) < 1e-6 && Math.abs(poly[0].z - poly[poly.length - 1].z) < 1e-6) poly.pop();
    return { top, soffit: [bottomStart, bottomEnd], poly, areaMm2: polygonArea(poly), soffitLengthMm: polylineLength([bottomStart, bottomEnd]) };
  }

  function planPolygonArea(points) {
    let twice = 0;
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i], b = points[(i + 1) % points.length];
      twice += Number(a.x) * Number(b.y) - Number(b.x) * Number(a.y);
    }
    return Math.abs(twice) / 2;
  }

  function planPolygonPerimeter(points) {
    return points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length];
      return sum + Math.hypot(Number(next.x) - Number(point.x), Number(next.y) - Number(point.y));
    }, 0);
  }

  /** Closed concrete section of one flight including landing zones (legacy
   *  section view and reinforcement calculations). */
  function sectionProfile(geo, f) {
    const top = topPoints(geo, f);
    const soffit = soffitPoints(geo, f);
    const raw = top.concat(soffit.slice().reverse());
    // drop consecutive duplicates (e.g. a first riser standing exactly at the support)
    const poly = raw.filter((p, i) => i === 0 || Math.abs(p.s - raw[i - 1].s) > 1e-6 || Math.abs(p.z - raw[i - 1].z) > 1e-6);
    if (poly.length > 1 && Math.abs(poly[0].s - poly[poly.length - 1].s) < 1e-6 && Math.abs(poly[0].z - poly[poly.length - 1].z) < 1e-6) poly.pop();
    return { top, soffit, poly, areaMm2: polygonArea(poly), soffitLengthMm: polylineLength(soffit) };
  }

  // ------------------------------------------------------------------
  // bar centerline paths
  // ------------------------------------------------------------------

  /** Centerline of a bar that follows the slab, in flight-local (s,z),
   *  clipped to [0, L]. `face` = 'bottom' (offset up from the soffit) or
   *  'top' (offset down from the pitch line). off = cover + dia/2. */
  function barPath(geo, f, face, off) {
    const { R, tanT, cosT } = geo;
    let zIncl0, zBotLevel, zTopLevel;
    if (face === 'bottom') {
      zIncl0 = R - (f.D - off) / cosT;
      zBotLevel = -f.Dl + off;
      zTopLevel = f.rise - f.Dl + off;
    } else {
      zIncl0 = R - off / cosT;
      zBotLevel = -off;
      zTopLevel = f.rise - off;
    }
    const zI = (s) => zIncl0 + (s - f.lb) * tanT;
    const sB = f.lb + (zBotLevel - zIncl0) / tanT;
    const sT = f.lb + (zTopLevel - zIncl0) / tanT;
    const pts = [];
    if (sB > 0) { pts.push({ s: 0, z: zBotLevel }); pts.push({ s: sB, z: zBotLevel }); }
    else pts.push({ s: 0, z: zI(0) });
    if (sT < f.L) { pts.push({ s: sT, z: zTopLevel }); pts.push({ s: f.L, z: zTopLevel }); }
    else pts.push({ s: f.L, z: zI(f.L) });
    return pts;
  }

  /** Clips a left-to-right polyline to s ∈ [s0, s1], interpolating the cut. */
  function clipPolylineS(pts, s0, s1) {
    const out = [];
    const interp = (a, b, s) => {
      const t = (s - a.s) / ((b.s - a.s) || 1e-9);
      return { s, z: a.z + t * (b.z - a.z) };
    };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (b.s <= s0 || a.s >= s1) continue;
      const pa = a.s < s0 ? interp(a, b, s0) : a;
      const pb = b.s > s1 ? interp(a, b, s1) : b;
      if (!out.length) out.push({ s: pa.s, z: pa.z });
      else if (Math.abs(out[out.length - 1].s - pa.s) > 1e-6 || Math.abs(out[out.length - 1].z - pa.z) > 1e-6) out.push({ s: pa.s, z: pa.z });
      out.push({ s: pb.s, z: pb.z });
    }
    return out;
  }

  /** Deflection angles (deg) at every interior vertex of a polyline. */
  function bendAngles(pts) {
    const out = [];
    for (let i = 1; i < pts.length - 1; i++) {
      const a1 = Math.atan2(pts[i].z - pts[i - 1].z, pts[i].s - pts[i - 1].s);
      const a2 = Math.atan2(pts[i + 1].z - pts[i].z, pts[i + 1].s - pts[i].s);
      let d = Math.abs(a2 - a1) * DEG;
      if (d > 180) d = 360 - d;
      if (d > 0.5) out.push(d);
    }
    return out;
  }

  /** Point + unit normal (pointing to the slab's top side) at distance d
   *  along a polyline — used to place distribution bars in the section. */
  function pointAtDistance(pts, d) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.hypot(pts[i].s - pts[i - 1].s, pts[i].z - pts[i - 1].z);
      if (acc + seg >= d - 1e-9 && seg > 0) {
        const t = (d - acc) / seg;
        const tx = (pts[i].s - pts[i - 1].s) / seg, tz = (pts[i].z - pts[i - 1].z) / seg;
        return {
          s: pts[i - 1].s + t * (pts[i].s - pts[i - 1].s),
          z: pts[i - 1].z + t * (pts[i].z - pts[i - 1].z),
          nx: -tz, nz: tx,
        };
      }
      acc += seg;
    }
    const last = pts[pts.length - 1];
    return { s: last.s, z: last.z, nx: 0, nz: 1 };
  }

  global.App = global.App || {};
  global.App.StairGeometry = {
    riserCount, layoutFlights, compute, planPoint, flightPlanRect, landingPolygons,
    soffitPoints, topPoints, sectionProfile, flightBodyProfile, planPolygonArea, planPolygonPerimeter, barPath, clipPolylineS, bendAngles,
    pointAtDistance, polylineLength, polygonArea,
  };
})(window);
