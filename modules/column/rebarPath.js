/**
 * RebarPath — fabrication geometry for one column
 * -----------------------------------------------------------------------
 * The column keeps TWO stores, on purpose:
 *
 *   1. The schedule (column.bars / column.ties) — what you edit.
 *      Diameter, count, spacing, hook angle, which bars a cross-tie
 *      grabs, and the end condition of a longitudinal bar. This is the
 *      improved form of the old parametric model. It is NOT the shape.
 *
 *   2. column.rebar3d — a high-detail 3D centerline for every bar,
 *      tie, and cross-tie. Each piece is an exact list of line and arc
 *      segments (the bend pin is a real radius, the hook is a real arc
 *      plus a straight tail) AND a dense XYZ polyline sampled from
 *      those segments. Cutting length is the length of that path.
 *      The 3D view, the cross-section, and the BBS all read this.
 *      Nothing here is a "2d per corner" deduction or a hook glyph
 *      pasted onto a sharp rectangle.
 *
 * Axes: x,y are the plan millimetres Geometry already uses. z is up
 * from the base of the member. A tie lives in a plane of constant z.
 *
 * Bend radius is the IS 2502 minimum internal radius (2φ mild, 3φ for
 * the HYSD grades this app actually offers) plus φ/2 to reach the
 * centerline. A 135° tie hook then adds the IS 13920 straight
 * extension beyond the bend — max(10φ, 75 mm) — as its own segment,
 * not as a lump that replaces the arc.
 */
(function (global) {
  'use strict';

  const VERSION = 1;
  const CHORD_TOL_MM = 0.15;
  const STRAIGHT_STEP_MM = 25;

  function dist3(a, b) {
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function mul3(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross3(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function len3(a) { return Math.hypot(a[0], a[1], a[2]); }
  function norm3(a) {
    const l = len3(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // Plan helpers. "Left" is the positive-turn side in THIS coordinate
  // system (y grows downward on the drawing, and a rectangle wound
  // (0,0)→(L,0)→(L,W)→(0,W) has its interior on the left of each edge).
  function left2(d) { return { x: -d.y, y: d.x }; }
  function right2(d) { return { x: d.y, y: -d.x }; }
  function rot2(v, ang) {
    const l = left2(v);
    const c = Math.cos(ang), s = Math.sin(ang);
    return { x: v.x * c + l.x * s, y: v.y * c + l.y * s };
  }
  function turn2(vin, vout) {
    return Math.atan2(vin.x * vout.y - vin.y * vout.x, vin.x * vout.x + vin.y * vout.y);
  }

  function hashString(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }

  function sourceKey(column) {
    return hashString(JSON.stringify({
      v: VERSION,
      type: column.type,
      geometry: column.geometry,
      bars: column.bars,
      ties: column.ties,
      steelGrade: column.steelGrade,
      concreteGrade: column.concreteGrade,
      designCode: column.designCode,
    }));
  }

  // ---------------------------------------------------------------- segments

  function pushLine(segs, a, b) {
    const len = dist3(a, b);
    if (len < 0.05) return;
    segs.push({ t: 'L', a: [a[0], a[1], a[2]], b: [b[0], b[1], b[2]], len });
  }

  /** Plan arc. `sweep` is signed radians; positive sweeps toward `left2`
   *  (into the core on a normally wound section). `from` is the start
   *  point. The centerline radius is |from − center|. */
  function pushPlanArc(segs, center, from, sweep, z) {
    const vx = from.x - center.x, vy = from.y - center.y;
    const r = Math.hypot(vx, vy);
    if (r < 0.05 || Math.abs(sweep) < 1e-4) return;
    const ux = [vx / r, vy / r, 0];
    const uy = [-vy / r, vx / r, 0];
    segs.push({
      t: 'A', c: [center.x, center.y, z], n: [0, 0, sweep >= 0 ? 1 : -1],
      ux, uy, r, a0: 0, sweep, len: Math.abs(r * sweep),
    });
  }

  function pointOnArc(seg, theta) {
    const ct = Math.cos(theta), st = Math.sin(theta);
    const { c, ux, uy, r } = seg;
    return [
      c[0] + r * (ct * ux[0] + st * uy[0]),
      c[1] + r * (ct * ux[1] + st * uy[1]),
      c[2] + r * (ct * ux[2] + st * uy[2]),
    ];
  }

  function arcSteps(radius, sweepAbs) {
    if (sweepAbs < 1e-6 || radius < 1e-6) return 1;
    // Chord error ≈ r (1 − cos(dθ/2)) ≤ CHORD_TOL, and never coarser than 4°.
    const maxD = 2 * Math.acos(clamp(1 - CHORD_TOL_MM / radius, -1, 1));
    const dTheta = Math.min(maxD || (4 * Math.PI / 180), 4 * Math.PI / 180);
    return Math.max(2, Math.ceil(sweepAbs / dTheta));
  }

  function sampleSegments(segments) {
    const pts = [];
    function pushPt(p) {
      const q = [
        Math.round(p[0] * 20) / 20,
        Math.round(p[1] * 20) / 20,
        Math.round(p[2] * 20) / 20,
      ];
      const last = pts[pts.length - 1];
      if (last && dist3(last, q) < 0.04) return;
      pts.push(q);
    }
    segments.forEach((seg) => {
      if (seg.t === 'L') {
        const n = Math.max(1, Math.ceil(seg.len / STRAIGHT_STEP_MM));
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          pushPt([
            seg.a[0] + (seg.b[0] - seg.a[0]) * t,
            seg.a[1] + (seg.b[1] - seg.a[1]) * t,
            seg.a[2] + (seg.b[2] - seg.a[2]) * t,
          ]);
        }
      } else {
        const steps = arcSteps(seg.r, Math.abs(seg.sweep));
        for (let i = 0; i <= steps; i++) pushPt(pointOnArc(seg, seg.a0 + seg.sweep * (i / steps)));
      }
    });
    return pts;
  }

  function finishPiece(spec, segments, bends, hooks) {
    const lengthMm = segments.reduce((s, seg) => s + seg.len, 0);
    const straightMm = segments.filter((s) => s.t === 'L').reduce((s, seg) => s + seg.len, 0);
    const arcMm = lengthMm - straightMm;
    return Object.assign({}, spec, {
      segments, bends, hooks,
      xyz: sampleSegments(segments),
      lengthMm, straightMm, arcMm,
    });
  }

  // ------------------------------------------------------- bend / hook sizes

  function bendRadii(dia, steelGrade, factorOverride) {
    const DevLap = global.App.DevLap;
    const fy = (DevLap.FY_BY_GRADE && DevLap.FY_BY_GRADE[steelGrade]) || 500;
    const factor = factorOverride || (fy <= 250 ? 2 : 3);
    const internal = factor * dia;
    return { factor, internal, centerline: internal + dia / 2 };
  }

  // --------------------------------------------------------------- stations
  // One list, used by the path, the BBS count, and the 3D view. Ties sit
  // on the end-zone spacing inside each end zone and on the middle
  // spacing between them. The first and last ties are on the member
  // (z = 0 and z = height). No "+1 closing tie", no 80-tie drawing cap.

  function tieStations(height, cfg) {
    const H = Math.max(0, Number(height) || 0);
    const sEnd = Math.max(25, cfg.spacingEnd || 100);
    const sMid = Math.max(25, cfg.spacingMiddle || 150);
    const endZone = Math.min(Math.max(0, cfg.endZoneLength || 0), H / 2);
    const pts = [];
    function add(z) {
      const v = Math.round(Math.max(0, Math.min(H, z)) * 10) / 10;
      if (!pts.some((p) => Math.abs(p - v) < 0.5)) pts.push(v);
    }
    if (H <= 0) return [0];
    if (endZone * 2 >= H - 1) {
      for (let z = 0; z < H - 1e-6; z += sEnd) add(z);
      add(H);
      return pts.sort((a, b) => a - b);
    }
    for (let z = 0; z <= endZone + 1e-6; z += sEnd) add(z);
    for (let z = H; z >= H - endZone - 1e-6; z -= sEnd) add(z);
    for (let z = endZone; z <= H - endZone + 1e-6; z += sMid) add(z);
    add(0);
    add(H);
    return pts.sort((a, b) => a - b);
  }

  // ------------------------------------------------------- inside-section

  function pointInOutline(outline, p, margin) {
    if (outline.isCircle) {
      const c = outline.circle;
      return Math.hypot(p.x - c.cx, p.y - c.cy) <= c.r - margin;
    }
    const vs = outline.vertices;
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i].x, yi = vs[i].y, xj = vs[j].x, yj = vs[j].y;
      const hit = ((yi > p.y) !== (yj > p.y)) && (p.x < (xj - xi) * (p.y - yi) / ((yj - yi) || 1e-12) + xi);
      if (hit) inside = !inside;
    }
    if (!inside) return false;
    // Margin: reject points that are within `margin` of an edge, so a
    // hook tail stops inside the concrete rather than kissing the face.
    if (margin <= 0) return true;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i], b = vs[(i + 1) % vs.length];
      const abx = b.x - a.x, aby = b.y - a.y;
      const len2 = abx * abx + aby * aby || 1;
      let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
      t = clamp(t, 0, 1);
      const dx = p.x - (a.x + abx * t), dy = p.y - (a.y + aby * t);
      if (dx * dx + dy * dy < margin * margin) return false;
    }
    return true;
  }

  /** Shorten a tail so its tip stays inside the concrete. Returns the
   *  tip actually used, and whether it had to be cut. */
  function clipTip(outline, from, tip) {
    if (pointInOutline(outline, tip, 5)) return { tip, clipped: false };
    let lo = 0, hi = 1, best = from;
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      const p = { x: from.x + (tip.x - from.x) * mid, y: from.y + (tip.y - from.y) * mid };
      if (pointInOutline(outline, p, 5)) { best = p; lo = mid; }
      else hi = mid;
    }
    return { tip: best, clipped: true };
  }

  // ------------------------------------------------------- hoop (polygon)

  function hoopCenterline(column, outline, tieDia) {
    const Geometry = global.App.Geometry;
    const cover = column.geometry.clearCover || 40;
    const depth = Geometry.safeDepth(outline, cover + tieDia / 2);
    if (outline.isCircle) {
      const r = Math.max(0, outline.circle.r - depth);
      return { circular: true, cx: outline.circle.cx, cy: outline.circle.cy, r };
    }
    return { circular: false, vertices: Geometry.offsetPolygon(outline.vertices, depth) };
  }

  function buildPolygonHoop(vertices, z, hookCorner, hookAngleDeg, rNom, tailLen, outline) {
    const n = vertices.length;
    const dirs = [];
    const lens = [];
    for (let i = 0; i < n; i++) {
      const a = vertices[i], b = vertices[(i + 1) % n];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      dirs.push({ x: dx / len, y: dy / len });
      lens.push(Math.hypot(dx, dy));
    }
    function turnAt(i) {
      return turn2(dirs[(i - 1 + n) % n], dirs[i]);
    }
    const hc = ((hookCorner % n) + n) % n;
    const hookAng = clamp(hookAngleDeg, 1, 179) * Math.PI / 180;
    const info = [];
    for (let i = 0; i < n; i++) {
      const turn = turnAt(i);
      const isHook = i === hc;
      info.push({ turn, isHook, sweep: isHook ? hookAng : Math.abs(turn), r: rNom });
    }
    // Shrink radii until both setbacks on every edge fit on that edge.
    for (let pass = 0; pass < 6; pass++) {
      let ok = true;
      for (let e = 0; e < n; e++) {
        const a = info[e], b = info[(e + 1) % n];
        const sa = a.r * Math.tan(Math.min(a.sweep, Math.PI * 0.49) / 2);
        const sb = b.r * Math.tan(Math.min(b.sweep, Math.PI * 0.49) / 2);
        const need = sa + sb;
        if (need > lens[e] * 0.92 && need > 1) {
          const scale = (lens[e] * 0.92) / need;
          a.r *= scale;
          b.r *= scale;
          ok = false;
        }
      }
      if (ok) break;
    }

    const sign0 = Math.sign(info[hc].turn) || 1;
    const segs = [];
    const bends = [];
    const hooks = [];
    let clipped = false;

    function setbackOf(i) {
      return info[i].r * Math.tan(Math.min(info[i].sweep, Math.PI * 0.49) / 2);
    }

    // Start hook: tail → arc → tangent on the outgoing edge of hc.
    const rH = info[hc].r;
    const sH = setbackOf(hc);
    const vH = vertices[hc];
    const dirOut = dirs[hc];
    const Tstart = { x: vH.x + dirOut.x * sH, y: vH.y + dirOut.y * sH };
    const sideS = sign0 >= 0 ? left2(dirOut) : right2(dirOut);
    const Cs = { x: Tstart.x + sideS.x * rH, y: Tstart.y + sideS.y * rH };
    const vTs = { x: Tstart.x - Cs.x, y: Tstart.y - Cs.y };
    const v0s = rot2(vTs, -sign0 * hookAng);
    const arcStart = { x: Cs.x + v0s.x, y: Cs.y + v0s.y };
    const tailVelS = rot2(dirOut, -sign0 * hookAng);
    const rawTipS = { x: arcStart.x - tailVelS.x * tailLen, y: arcStart.y - tailVelS.y * tailLen };
    const clipS = clipTip(outline, arcStart, rawTipS);
    clipped = clipped || clipS.clipped;
    pushLine(segs, [clipS.tip.x, clipS.tip.y, z], [arcStart.x, arcStart.y, z]);
    pushPlanArc(segs, Cs, arcStart, sign0 * hookAng, z);
    const startArcLen = Math.abs(rH * hookAng);
    const startTailLen = Math.hypot(clipS.tip.x - arcStart.x, clipS.tip.y - arcStart.y);
    hooks.push({ angleDeg: hookAngleDeg, tailMm: startTailLen, arcMm: startArcLen, clipped: clipS.clipped });
    bends.push({
      angleDeg: hookAngleDeg, radiusMm: rH, kind: 'hook',
      deductionMm: global.App.DevLap.bendDeductionExact(rH, hookAngleDeg),
    });

    let current = [Tstart.x, Tstart.y, z];

    for (let step = 1; step <= n - 1; step++) {
      const v = (hc + step) % n;
      const inDir = dirs[(v - 1 + n) % n];
      const outDir = dirs[v];
      const sv = setbackOf(v);
      const Tin = { x: vertices[v].x - inDir.x * sv, y: vertices[v].y - inDir.y * sv };
      pushLine(segs, current, [Tin.x, Tin.y, z]);
      const turn = info[v].turn;
      const sweep = turn; // signed: positive = left = into the core on a normal corner
      const side = sweep >= 0 ? left2(inDir) : right2(inDir);
      const r = info[v].r;
      const C = { x: Tin.x + side.x * r, y: Tin.y + side.y * r };
      pushPlanArc(segs, C, Tin, sweep, z);
      const Tout = { x: vertices[v].x + outDir.x * sv, y: vertices[v].y + outDir.y * sv };
      bends.push({
        angleDeg: Math.abs(turn) * 180 / Math.PI, radiusMm: r, kind: 'corner',
        deductionMm: global.App.DevLap.bendDeductionExact(r, Math.abs(turn) * 180 / Math.PI),
      });
      current = [Tout.x, Tout.y, z];
    }

    // End hook on the incoming edge of hc.
    const dirIn = dirs[(hc - 1 + n) % n];
    const Tend = { x: vH.x - dirIn.x * sH, y: vH.y - dirIn.y * sH };
    pushLine(segs, current, [Tend.x, Tend.y, z]);
    const sideE = sign0 >= 0 ? left2(dirIn) : right2(dirIn);
    const Ce = { x: Tend.x + sideE.x * rH, y: Tend.y + sideE.y * rH };
    pushPlanArc(segs, Ce, Tend, sign0 * hookAng, z);
    const vTe = { x: Tend.x - Ce.x, y: Tend.y - Ce.y };
    const v1e = rot2(vTe, sign0 * hookAng);
    const arcEnd = { x: Ce.x + v1e.x, y: Ce.y + v1e.y };
    const tailVelE = rot2(dirIn, sign0 * hookAng);
    const rawTipE = { x: arcEnd.x + tailVelE.x * tailLen, y: arcEnd.y + tailVelE.y * tailLen };
    const clipE = clipTip(outline, arcEnd, rawTipE);
    clipped = clipped || clipE.clipped;
    pushLine(segs, [arcEnd.x, arcEnd.y, z], [clipE.tip.x, clipE.tip.y, z]);
    const endTailLen = Math.hypot(clipE.tip.x - arcEnd.x, clipE.tip.y - arcEnd.y);
    hooks.push({ angleDeg: hookAngleDeg, tailMm: endTailLen, arcMm: startArcLen, clipped: clipE.clipped });
    bends.push({
      angleDeg: hookAngleDeg, radiusMm: rH, kind: 'hook',
      deductionMm: global.App.DevLap.bendDeductionExact(rH, hookAngleDeg),
    });

    return { segs, bends, hooks, clipped };
  }

  function buildCircularHoop(cx, cy, R, z, hookAngleDeg, rBend, tailLen, outline) {
    const hookAng = clamp(hookAngleDeg, 1, 179) * Math.PI / 180;
    const a0 = -Math.PI / 2; // top of the ring
    const ringPt = { x: cx + R * Math.cos(a0), y: cy + R * Math.sin(a0) };
    // Tangent for increasing angle. left2(tangent) points inward
    // (verified for this parametrization), so a positive turn hooks
    // into the core — same rule as a polygon corner.
    const tangent = { x: -Math.sin(a0), y: Math.cos(a0) };
    const sign = 1;
    const segs = [];
    const bends = [];
    const hooks = [];
    let clipped = false;

    // Start hook onto the ring tangent, then a full 360° of the ring,
    // then the second hook off it. The ring is the centerline; the
    // hooks are extra steel, not a lump added to the circumference.
    const sH = rBend * Math.tan(Math.min(hookAng, Math.PI * 0.49) / 2);
    // The hook's leg-side tangent sits ON the ring point. The setback
    // of a hook is along the tangent, but the ring itself is not
    // shortened — both hooks share this one station.
    const T = ringPt;
    const side = left2(tangent);
    const C = { x: T.x + side.x * rBend, y: T.y + side.y * rBend };
    const vT = { x: T.x - C.x, y: T.y - C.y };
    const v0 = rot2(vT, -sign * hookAng);
    const arcStart = { x: C.x + v0.x, y: C.y + v0.y };
    const tailVel = rot2(tangent, -sign * hookAng);
    const rawTip = { x: arcStart.x - tailVel.x * tailLen, y: arcStart.y - tailVel.y * tailLen };
    const clipS = clipTip(outline, arcStart, rawTip);
    clipped = clipped || clipS.clipped;
    pushLine(segs, [clipS.tip.x, clipS.tip.y, z], [arcStart.x, arcStart.y, z]);
    pushPlanArc(segs, C, arcStart, sign * hookAng, z);

    // Full ring. Represented as one arc whose start vector is the
    // radius at a0 and whose sweep is +2π (math CCW, which matches
    // increasing `a` and the tangent above).
    segs.push({
      t: 'A',
      c: [cx, cy, z],
      n: [0, 0, 1],
      ux: [Math.cos(a0), Math.sin(a0), 0],
      uy: [-Math.sin(a0), Math.cos(a0), 0],
      r: R, a0: 0, sweep: Math.PI * 2, len: Math.PI * 2 * R,
    });

    // Second hook, leaving along the same tangent (the ring has come
    // full circle) and turning inward the other way so the two tails
    // don't lie on top of each other: turn sign −1.
    const side2 = right2(tangent);
    const C2 = { x: T.x + side2.x * rBend, y: T.y + side2.y * rBend };
    pushPlanArc(segs, C2, T, -hookAng, z);
    const vT2 = { x: T.x - C2.x, y: T.y - C2.y };
    const v1 = rot2(vT2, -hookAng);
    const arcEnd = { x: C2.x + v1.x, y: C2.y + v1.y };
    const tailVel2 = rot2(tangent, -hookAng);
    const rawTip2 = { x: arcEnd.x + tailVel2.x * tailLen, y: arcEnd.y + tailVel2.y * tailLen };
    const clipE = clipTip(outline, arcEnd, rawTip2);
    clipped = clipped || clipE.clipped;
    pushLine(segs, [arcEnd.x, arcEnd.y, z], [clipE.tip.x, clipE.tip.y, z]);

    const arcHook = Math.abs(rBend * hookAng);
    hooks.push(
      { angleDeg: hookAngleDeg, tailMm: Math.hypot(clipS.tip.x - arcStart.x, clipS.tip.y - arcStart.y), arcMm: arcHook, clipped: clipS.clipped },
      { angleDeg: hookAngleDeg, tailMm: Math.hypot(clipE.tip.x - arcEnd.x, clipE.tip.y - arcEnd.y), arcMm: arcHook, clipped: clipE.clipped },
    );
    bends.push(
      { angleDeg: hookAngleDeg, radiusMm: rBend, kind: 'hook', deductionMm: global.App.DevLap.bendDeductionExact(rBend, hookAngleDeg) },
      { angleDeg: 360, radiusMm: R, kind: 'ring', deductionMm: 0 },
      { angleDeg: hookAngleDeg, radiusMm: rBend, kind: 'hook', deductionMm: global.App.DevLap.bendDeductionExact(rBend, hookAngleDeg) },
    );
    // sH is unused for the ring (the hook doesn't eat the circumference)
    // but kept so a future overlap detail has the tangent length.
    void sH;
    return { segs, bends, hooks, clipped };
  }

  // --------------------------------------------------------------- cross-tie

  function buildCrossTie(barA, barB, centroid, z, hookAngleDeg, rCode, tailLen, tieDia, outline) {
    const dx = barB.x - barA.x, dy = barB.y - barA.y;
    const Lc = Math.hypot(dx, dy);
    if (Lc < 1) return null;
    const d = { x: dx / Lc, y: dy / Lc };
    const mid = { x: (barA.x + barB.x) / 2, y: (barA.y + barB.y) / 2 };
    const toC = { x: centroid.x - mid.x, y: centroid.y - mid.y };
    const lft = left2(d);
    const sign = (lft.x * toC.x + lft.y * toC.y) >= 0 ? 1 : -1;
    const sideDir = sign > 0 ? lft : right2(d);
    const hookAng = clamp(hookAngleDeg, 1, 179) * Math.PI / 180;

    function endRadius(bar) {
      // The tie has to get around the longitudinal bar, and it also
      // can't be bent tighter than the IS 2502 pin.
      const aroundBar = (bar.diameter / 2) + (tieDia / 2);
      return Math.max(rCode, aroundBar);
    }
    const rA = endRadius(barA);
    const rB = endRadius(barB);
    // Tangent points: arc centered on the bar, straight leg parallel
    // to A→B on the core side. Straight length equals the centre
    // distance — the old "span + two lump hooks" double-counted the
    // steel that is actually the arc wrapped around each bar.
    const TA = { x: barA.x - sideDir.x * rA, y: barA.y - sideDir.y * rA };
    const TB = { x: barB.x - sideDir.x * rB, y: barB.y - sideDir.y * rB };

    const segs = [];
    const bends = [];
    const hooks = [];
    let clipped = false;

    function hookStart(bar, T, r) {
      const C = { x: bar.x, y: bar.y };
      const vT = { x: T.x - C.x, y: T.y - C.y };
      const v0 = rot2(vT, -sign * hookAng);
      const arcStart = { x: C.x + v0.x, y: C.y + v0.y };
      const tailVel = rot2(d, -sign * hookAng);
      const raw = { x: arcStart.x - tailVel.x * tailLen, y: arcStart.y - tailVel.y * tailLen };
      const clip = clipTip(outline, arcStart, raw);
      clipped = clipped || clip.clipped;
      pushLine(segs, [clip.tip.x, clip.tip.y, z], [arcStart.x, arcStart.y, z]);
      pushPlanArc(segs, C, arcStart, sign * hookAng, z);
      hooks.push({
        angleDeg: hookAngleDeg,
        tailMm: Math.hypot(clip.tip.x - arcStart.x, clip.tip.y - arcStart.y),
        arcMm: Math.abs(r * hookAng), clipped: clip.clipped,
      });
      bends.push({
        angleDeg: hookAngleDeg, radiusMm: r, kind: 'hook',
        deductionMm: global.App.DevLap.bendDeductionExact(r, hookAngleDeg),
      });
    }
    function hookEnd(bar, T, r) {
      const C = { x: bar.x, y: bar.y };
      pushPlanArc(segs, C, T, sign * hookAng, z);
      const vT = { x: T.x - C.x, y: T.y - C.y };
      const v1 = rot2(vT, sign * hookAng);
      const arcEnd = { x: C.x + v1.x, y: C.y + v1.y };
      const tailVel = rot2(d, sign * hookAng);
      const raw = { x: arcEnd.x + tailVel.x * tailLen, y: arcEnd.y + tailVel.y * tailLen };
      const clip = clipTip(outline, arcEnd, raw);
      clipped = clipped || clip.clipped;
      pushLine(segs, [arcEnd.x, arcEnd.y, z], [clip.tip.x, clip.tip.y, z]);
      hooks.push({
        angleDeg: hookAngleDeg,
        tailMm: Math.hypot(clip.tip.x - arcEnd.x, clip.tip.y - arcEnd.y),
        arcMm: Math.abs(r * hookAng), clipped: clip.clipped,
      });
      bends.push({
        angleDeg: hookAngleDeg, radiusMm: r, kind: 'hook',
        deductionMm: global.App.DevLap.bendDeductionExact(r, hookAngleDeg),
      });
    }

    hookStart(barA, TA, rA);
    pushLine(segs, [TA.x, TA.y, z], [TB.x, TB.y, z]);
    hookEnd(barB, TB, rB);
    return { segs, bends, hooks, clipped, spanMm: Lc };
  }

  // --------------------------------------------------------- longitudinal

  /** Fillet where `inDir` arrives at `vertex` and leaves along `outDir`.
   *  Returns the tangent points and appends the arc. The sign of the
   *  rotation is chosen so the arc ends on `tout`, not the long way. */
  function fillet3(segs, inDir, vertex, outDir, radius, bends, kind) {
    const cosA = clamp(dot3(inDir, outDir), -1, 1);
    const angle = Math.acos(cosA);
    if (angle < 1e-3 || radius < 0.5) {
      return { tin: vertex.slice(), tout: vertex.slice() };
    }
    const setback = radius * Math.tan(angle / 2);
    const tin = sub3(vertex, mul3(inDir, setback));
    const tout = add3(vertex, mul3(outDir, setback));
    let axis = cross3(inDir, outDir);
    const al = len3(axis);
    if (al < 1e-8) return { tin: vertex.slice(), tout: vertex.slice() };
    axis = mul3(axis, 1 / al);
    const towardOut = cross3(axis, inDir);
    const N = mul3(norm3(towardOut), -1);
    const C = add3(tin, mul3(N, radius));
    const v0 = sub3(tin, C);
    // Rotate v0 about `axis` by +angle and by −angle; keep the end that
    // actually lands on tout. (The algebraic "inside" normal is easy to
    // flip; the endpoint check is not.)
    function rodrigues(v, ax, ang) {
      const c = Math.cos(ang), s = Math.sin(ang);
      const kxv = cross3(ax, v);
      const adot = dot3(ax, v);
      return [
        v[0] * c + kxv[0] * s + ax[0] * adot * (1 - c),
        v[1] * c + kxv[1] * s + ax[1] * adot * (1 - c),
        v[2] * c + kxv[2] * s + ax[2] * adot * (1 - c),
      ];
    }
    const endPos = add3(C, rodrigues(v0, axis, angle));
    const endNeg = add3(C, rodrigues(v0, axis, -angle));
    const sweep = dist3(endPos, tout) <= dist3(endNeg, tout) ? angle : -angle;
    const ux = norm3(v0);
    let uy = cross3(axis, ux);
    // point = C + r (cos θ ux + sin θ uy), θ from 0 to sweep, and a
    // positive sweep must move toward the chosen end.
    if (sweep < 0) {
      uy = mul3(uy, -1);
      // flipping uy flips the sign of sin, so we store a positive sweep
      // in the flipped frame... keep sweep signed and uy = axis × ux
      // which matches right-hand about axis. Then sweep is the chosen one.
    }
    uy = cross3(axis, ux);
    const r = len3(v0);
    segs.push({
      t: 'A', c: C.slice(), n: axis.slice(), ux, uy, r,
      a0: 0, sweep, len: Math.abs(r * sweep),
    });
    bends.push({
      angleDeg: angle * 180 / Math.PI,
      radiusMm: radius,
      kind,
      deductionMm: global.App.DevLap.bendDeductionExact(radius, angle * 180 / Math.PI),
    });
    return { tin, tout };
  }

  function buildLongitudinal(bar, column, centroid, outline) {
    const DevLap = global.App.DevLap;
    const dia = bar.diameter;
    const H = column.geometry.floorHeight || column.geometry.height || 0;
    const lap = DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'tension');
    const ends = bar.ends || {};
    const top = ends.top || 'lap-crank';
    const slope = ends.crankSlope || 6;
    const offset = ends.crankOffset || dia;
    const radii = bendRadii(dia, column.steelGrade, null);
    const r = radii.centerline;

    let dx = bar.x - centroid.x, dy = bar.y - centroid.y;
    let dlen = Math.hypot(dx, dy);
    if (dlen < 1) { dx = 1; dy = 0; dlen = 1; }
    const ux = dx / dlen, uy = dy / dlen;

    const segs = [];
    const bends = [];
    const hooks = [];
    const x = bar.x, y = bar.y;

    // Optional bottom hook (footing dowel). Default is a plain start
    // at z = 0 — a story bar, not a foundation bar.
    let zShaft = 0;
    const bottom = ends.bottom || 'straight';
    if (bottom === 'hook90' || bottom === 'hook135') {
      const angDeg = bottom === 'hook135' ? 135 : 90;
      const sweep = angDeg * Math.PI / 180;
      const tail = DevLap.hookExtension(dia, angDeg, column.designCode);
      const setback = r * Math.tan(sweep / 2);
      zShaft = setback;
      // Bend from a horizontal outward tail up into +Z.
      const T = [x, y, setback];
      const inHoriz = [-ux, -uy, 0]; // arriving from outside, heading inward, then up
      // Center of the  bend: the bar turns from inHoriz to +Z.
      const up = [0, 0, 1];
      // Build the hook as a fillet whose "vertex" is the sharp corner
      // at (x - ux*setback, y - uy*setback, 0) — easier to just place
      // the arc from a known start.
      const side = [-uy, ux, 0]; // a horizontal normal; the bend plane is radial-vertical
      void side;
      const C = [x - ux * r, y - uy * r, setback];
      // At T, radius vector is +outward * r = (ux, uy, 0) * r if C is inward of T.
      // Check: T - C = (ux*r, uy*r, 0). Velocity +Z should be a left/right
      // turn in the radial plane. We'll emit the arc and a tail along -outward? 
      // Travel: tail (out at z≈0) → arc → up.
      // Start point of the arc is C + rodrigues(T-C, axis, -sweep).
      const axis = norm3(cross3(inHoriz, up)); // cross(-radial, up)
      const vT = sub3(T, C);
      function rodrigues(v, ax, ang) {
        const c = Math.cos(ang), s = Math.sin(ang);
        const kxv = cross3(ax, v);
        const adot = dot3(ax, v);
        return [
          v[0] * c + kxv[0] * s + ax[0] * adot * (1 - c),
          v[1] * c + kxv[1] * s + ax[1] * adot * (1 - c),
          v[2] * c + kxv[2] * s + ax[2] * adot * (1 - c),
        ];
      }
      const vStart = rodrigues(vT, axis, -sweep);
      const arcStart = add3(C, vStart);
      // If that didn't land near z=0, flip the axis.
      const alt = rodrigues(vT, mul3(axis, -1), -sweep);
      const useFlip = Math.abs(add3(C, alt)[2]) < Math.abs(arcStart[2]);
      const ax = useFlip ? mul3(axis, -1) : axis;
      const start = useFlip ? add3(C, alt) : arcStart;
      const tailDir = norm3(sub3(start, C));
      // tangent at start, pointing back along the tail (opposite travel)
      const travel = norm3(cross3(ax, sub3(start, C)));
      // travel should point from start toward T. If not, flip.
      const towardT = sub3(T, start);
      const vel = dot3(travel, towardT) >= 0 ? travel : mul3(travel, -1);
      const rawTip = sub3(start, mul3(vel, tail));
      const clip = clipTip(outline, { x: start[0], y: start[1] }, { x: rawTip[0], y: rawTip[1] });
      const tip = [clip.tip.x, clip.tip.y, start[2]];
      pushLine(segs, tip, start);
      const uxA = norm3(sub3(start, C));
      const uyA = cross3(ax, uxA);
      segs.push({
        t: 'A', c: C, n: ax, ux: uxA, uy: uyA, r,
        a0: 0, sweep: sweep, len: Math.abs(r * sweep),
      });
      hooks.push({ angleDeg: angDeg, tailMm: dist3(tip, start), arcMm: Math.abs(r * sweep), clipped: clip.clipped });
      bends.push({ angleDeg: angDeg, radiusMm: r, kind: 'hook', deductionMm: DevLap.bendDeductionExact(r, angDeg) });
      void tailDir;
    }

    if (top === 'straight') {
      pushLine(segs, [x, y, zShaft], [x, y, H]);
    } else if (top === 'lap') {
      pushLine(segs, [x, y, zShaft], [x, y, H + lap]);
    } else {
      // 1:6 crank at the top so this bar can sit beside the bar of the
      // lift above, then a straight tension lap. Offset is radially
      // outward from the section centroid (one bar diameter, unless
      // the group overrides it).
      let useOffset = offset;
      let useRise = slope * useOffset;
      if (H - useRise < zShaft + 20) {
        useRise = Math.max(10, (H - zShaft) * 0.5);
        useOffset = useRise / slope;
      }
      const z1 = H - useRise;
      const P1 = [x, y, z1];
      const P2 = [x + ux * useOffset, y + uy * useOffset, H];
      const P3 = [x + ux * useOffset, y + uy * useOffset, H + lap];
      const inDir = [0, 0, 1];
      const slopeDir = norm3(sub3(P2, P1));
      const up = [0, 0, 1];
      const f1 = fillet3(segs, inDir, P1, slopeDir, r, bends, 'crank');
      pushLine(segs, [x, y, zShaft], f1.tin);
      // fillet3 already appended the arc — but it appends BEFORE we
      // want the line if we call it first. Rebuild order properly:
      // I called fillet3 before the line. Fix by constructing fillets
      // without appending, then emitting in order. See below — this
      // branch is replaced by an ordered emit. (The arc is already in
      // `segs` in the wrong place if zShaft line isn't first.)
      void f1; void P3; void up;
    }

    return { segs, bends, hooks, lapMm: lap, top, radii };
  }

  // The crank branch above appended the arc too early. Build the
  // longitudinal piece in strict travel order here instead, and keep
  // buildLongitudinal as the dispatcher only for the bottom hook +
  // shaft choice. Re-done cleanly:

  function buildLongitudinalOrdered(bar, column, centroid, outline) {
    const DevLap = global.App.DevLap;
    const dia = bar.diameter;
    const H = column.geometry.floorHeight || column.geometry.height || 0;
    const lap = DevLap.lapLength(dia, column.steelGrade, column.concreteGrade, 'tension');
    const ends = bar.ends || {};
    const top = ends.top || 'lap-crank';
    const slope = ends.crankSlope || 6;
    const offset = ends.crankOffset || dia;
    const radii = bendRadii(dia, column.steelGrade, null);
    const r = radii.centerline;
    let dx = bar.x - centroid.x, dy = bar.y - centroid.y;
    let dlen = Math.hypot(dx, dy);
    if (dlen < 1) { dx = 1; dy = 0; dlen = 1; }
    const ux = dx / dlen, uy = dy / dlen;
    const x = bar.x, y = bar.y;

    const segs = [];
    const bends = [];
    const hooks = [];

    // Collect the shaft's first point. A bottom hook, if any, is
    // emitted before it and the shaft starts at z = setback.
    let z0 = 0;
    const bottom = ends.bottom || 'straight';
    let bottomHook = null;
    if (bottom === 'hook90' || bottom === 'hook135') {
      const angDeg = bottom === 'hook135' ? 135 : 90;
      const sweep = angDeg * Math.PI / 180;
      const tail = DevLap.hookExtension(dia, angDeg, column.designCode);
      z0 = r * Math.tan(Math.min(sweep, Math.PI * 0.49) / 2);
      const T = [x, y, z0];
      const C = [x - ux * r, y - uy * r, z0];
      const axisGuess = norm3(cross3([-ux, -uy, 0], [0, 0, 1]));
      function rodrigues(v, ax, ang) {
        const c = Math.cos(ang), s = Math.sin(ang);
        const kxv = cross3(ax, v);
        const adot = dot3(ax, v);
        return [
          v[0] * c + kxv[0] * s + ax[0] * adot * (1 - c),
          v[1] * c + kxv[1] * s + ax[1] * adot * (1 - c),
          v[2] * c + kxv[2] * s + ax[2] * adot * (1 - c),
        ];
      }
      const vT = sub3(T, C);
      let best = null;
      [1, -1].forEach((s) => {
        const ax = mul3(axisGuess, s);
        const start = add3(C, rodrigues(vT, ax, -sweep));
        const score = Math.abs(start[2]); // tail end of the arc should sit near z = 0
        if (!best || score < best.score) best = { ax, start, score };
      });
      const travel = norm3(cross3(best.ax, sub3(best.start, C)));
      const vel = dot3(travel, sub3(T, best.start)) >= 0 ? travel : mul3(travel, -1);
      const rawTip = sub3(best.start, mul3(vel, tail));
      const clip = clipTip(outline, { x: best.start[0], y: best.start[1] }, { x: rawTip[0], y: rawTip[1] });
      bottomHook = {
        tip: [clip.tip.x, clip.tip.y, best.start[2]],
        start: best.start, C, ax: best.ax, sweep, r, angDeg, clipped: clip.clipped,
      };
    }

    if (bottomHook) {
      const h = bottomHook;
      pushLine(segs, h.tip, h.start);
      const uxA = norm3(sub3(h.start, h.C));
      const uyA = cross3(h.ax, uxA);
      segs.push({
        t: 'A', c: h.C.slice(), n: h.ax.slice(), ux: uxA, uy: uyA, r: h.r,
        a0: 0, sweep: h.sweep, len: Math.abs(h.r * h.sweep),
      });
      hooks.push({ angleDeg: h.angDeg, tailMm: dist3(h.tip, h.start), arcMm: Math.abs(h.r * h.sweep), clipped: h.clipped });
      bends.push({ angleDeg: h.angDeg, radiusMm: h.r, kind: 'hook', deductionMm: DevLap.bendDeductionExact(h.r, h.angDeg) });
    }

    if (top === 'straight' || H <= z0 + 1) {
      pushLine(segs, [x, y, z0], [x, y, Math.max(H, z0)]);
    } else if (top === 'lap') {
      pushLine(segs, [x, y, z0], [x, y, H + lap]);
    } else {
      let useOffset = offset;
      let useRise = slope * useOffset;
      if (H - useRise < z0 + 20) {
        useRise = Math.max(10, (H - z0) * 0.5);
        useOffset = useRise / slope;
      }
      const P1 = [x, y, H - useRise];
      const P2 = [x + ux * useOffset, y + uy * useOffset, H];
      const P3 = [x + ux * useOffset, y + uy * useOffset, H + lap];
      const slopeDir = norm3(sub3(P2, P1));
      const up = [0, 0, 1];
      // Compute both fillets first (they append arcs). To keep travel
      // order, build them into scratch arrays and then stitch.
      const scratch1 = [];
      const scratch2 = [];
      const f1 = fillet3(scratch1, up, P1, slopeDir, r, bends, 'crank');
      const f2 = fillet3(scratch2, slopeDir, P2, up, r, bends, 'crank');
      pushLine(segs, [x, y, z0], f1.tin);
      scratch1.forEach((s) => segs.push(s));
      pushLine(segs, f1.tout, f2.tin);
      scratch2.forEach((s) => segs.push(s));
      pushLine(segs, f2.tout, P3);
    }

    return { segs, bends, hooks, lapMm: lap, top, radii };
  }

  // --------------------------------------------------------------- assemble

  function polygonCentroid(vertices) {
    let x = 0, y = 0;
    vertices.forEach((v) => { x += v.x; y += v.y; });
    return { x: x / vertices.length, y: y / vertices.length };
  }

  function build(column) {
    const Geometry = global.App.Geometry;
    const DevLap = global.App.DevLap;
    const ColumnModel = global.App.ColumnModel;
    ColumnModel.normalizeReinforcement(column);

    const warnings = [];
    const pieces = [];
    const outline = Geometry.buildOutline(column);
    const centroid = outline.isCircle
      ? { x: outline.circle.cx, y: outline.circle.cy }
      : polygonCentroid(outline.vertices);
    const resolved = Geometry.resolveBars(column);
    const height = column.geometry.height || 0;

    resolved.bars.forEach((bar) => {
      const group = column.bars.find((g) => g.id === bar.groupId);
      const built = buildLongitudinalOrdered(group ? Object.assign({}, group, { x: bar.x, y: bar.y, diameter: bar.diameter }) : bar, column, centroid, outline);
      // buildLongitudinalOrdered reads bar.x/y/diameter/ends. The group
      // object doesn't have x,y — we passed a merged object. Good.
      pieces.push(finishPiece({
        id: `long:${bar.groupId}:${bar.indexInGroup}`,
        kind: 'longitudinal',
        groupId: bar.groupId,
        indexInGroup: bar.indexInGroup,
        diameter: bar.diameter,
        markNumber: bar.markNumber,
        endTop: built.top,
        lapMm: Math.round(built.lapMm),
      }, built.segs, built.bends, built.hooks));
    });

    column.ties.forEach((config, configIndex) => {
      const tieDia = config.diameter || 8;
      const hookAngle = config.hook || 135;
      const radii = bendRadii(tieDia, column.steelGrade, config.bend && config.bend.internalRadiusFactor);
      const tail = DevLap.hookExtension(tieDia, hookAngle, column.designCode);
      const stations = tieStations(height, config);
      const ring = hoopCenterline(column, outline, tieDia);

      (config.legs || []).forEach((leg) => {
        if (leg.role === 'main') {
          const asCircle = !!(ring.circular || (leg.shape === 'circular' && !outline.isCircle && !ring.circular));
          let circle = null;
          if (ring.circular) circle = ring;
          else if (leg.shape === 'circular') {
            const c = polygonCentroid(ring.vertices);
            let rad = Infinity;
            const vs = ring.vertices;
            for (let i = 0; i < vs.length; i++) {
              const a = vs[i], b = vs[(i + 1) % vs.length];
              const abx = b.x - a.x, aby = b.y - a.y;
              const len = Math.hypot(abx, aby) || 1;
              const dist = Math.abs((c.x - a.x) * aby - (c.y - a.y) * abx) / len;
              rad = Math.min(rad, dist);
            }
            circle = { cx: c.x, cy: c.y, r: Math.max(0, rad) };
          }
          stations.forEach((z, si) => {
            const built = (asCircle || ring.circular)
              ? buildCircularHoop(circle.cx, circle.cy, circle.r, z, hookAngle, radii.centerline, tail, outline)
              : buildPolygonHoop(ring.vertices, z, leg.hookCorner || 0, hookAngle, radii.centerline, tail, outline);
            if (built.clipped) warnings.push(`A ${hookAngle}° hook tail on the main tie was shortened so it stays inside the concrete.`);
            pieces.push(finishPiece({
              id: `tie:${config.id}:${leg.id}:${si}`,
              kind: 'tie',
              configId: config.id,
              configIndex,
              legId: leg.id,
              station: z,
              diameter: tieDia,
              hookAngle,
              bend: radii,
              shape: (asCircle || ring.circular) ? 'circular' : 'polygon',
            }, built.segs, built.bends, built.hooks));
          });
        } else if (leg.role === 'cross') {
          const a = Geometry.resolveTieAnchor(resolved.bars, leg.anchorA);
          const b = Geometry.resolveTieAnchor(resolved.bars, leg.anchorB);
          if (!a || !b) {
            warnings.push(`Cross-tie leg (configuration ${configIndex + 1}) references a bar that no longer exists — no path was generated. Re-pick its two bars.`);
            return;
          }
          stations.forEach((z, si) => {
            const built = buildCrossTie(a, b, centroid, z, hookAngle, radii.centerline, tail, tieDia, outline);
            if (!built) return;
            if (built.clipped) warnings.push(`A cross-tie hook tail was shortened so it stays inside the concrete.`);
            pieces.push(finishPiece({
              id: `cross:${config.id}:${leg.id}:${si}`,
              kind: 'cross-tie',
              configId: config.id,
              configIndex,
              legId: leg.id,
              station: z,
              diameter: tieDia,
              hookAngle,
              bend: radii,
              spanMm: built.spanMm,
              shape: 'cross',
            }, built.segs, built.bends, built.hooks));
          });
        }
      });
    });

    // De-duplicate identical warnings (one per station would flood the UI).
    const uniqueWarnings = [];
    warnings.forEach((w) => { if (!uniqueWarnings.includes(w)) uniqueWarnings.push(w); });

    return {
      version: VERSION,
      units: 'mm',
      axis: 'x,y plan mm (same as the cross-section); z up from the base',
      chordTolMm: CHORD_TOL_MM,
      sourceKey: sourceKey(column),
      generatedAt: Date.now(),
      pieces,
      warnings: uniqueWarnings,
    };
  }

  function ensure(column) {
    const ColumnModel = global.App.ColumnModel;
    if (ColumnModel && ColumnModel.normalizeReinforcement) ColumnModel.normalizeReinforcement(column);
    const key = sourceKey(column);
    if (column.rebar3d && column.rebar3d.version === VERSION && column.rebar3d.sourceKey === key) {
      return column.rebar3d;
    }
    column.rebar3d = build(column);
    return column.rebar3d;
  }

  // Silence the unused first-draft builder (kept out of the export).
  void buildLongitudinal;

  global.App = global.App || {};
  global.App.RebarPath = {
    VERSION, CHORD_TOL_MM, tieStations, bendRadii, sourceKey, build, ensure, sampleSegments,
  };
})(window);
