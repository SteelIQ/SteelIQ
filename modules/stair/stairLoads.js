/**
 * StairLoads — load take-down and statics for one flight (pure functions)
 * -----------------------------------------------------------------------
 * A flight is designed as a 1 m wide strip spanning between its two
 * supports, carrying (a) the sloping waist + steps and (b) the landing
 * strips that span with it. The load is therefore PIECEWISE-UNIFORM along
 * the horizontal span, and the strip is analysed exactly (reactions, shear
 * and moment diagrams, maximum moment at the zero-shear point) instead of
 * assuming a single wL²/8 — a flight with a heavy landing on one side
 * does not peak at midspan.
 *
 *   sloping zone:  γc·D/cosθ  (waist, per m of plan)  +  γc·R/2 (steps)
 *   landing zone:  γc·Dl
 *   both:          + finish + extra dead (dead)   |  live load (kN/m² plan)
 */
(function (global) {
  'use strict';

  /** Partial factors (dead, live) per design-code family. IS 456 / IS
   *  13920 use 1.5 on both; the others use their own ULS combination for
   *  gravity loads. */
  function loadFactors(designCode) {
    const c = String(designCode || '');
    if (c.includes('ACI')) return { dead: 1.2, live: 1.6, label: '1.2 D + 1.6 L' };
    if (c.includes('Eurocode')) return { dead: 1.35, live: 1.5, label: '1.35 G + 1.5 Q' };
    if (c.includes('BS')) return { dead: 1.4, live: 1.6, label: '1.4 G + 1.6 Q' };
    return { dead: 1.5, live: 1.5, label: '1.5 (D + L)' };
  }

  /** Piecewise-uniform load zones for one flight, kN per m of horizontal
   *  length on a 1 m wide strip (numerically = kN/m² on plan). */
  function flightZones(stair, geo, f) {
    const gamma = stair.materials.unitWeight;
    const finish = stair.loads.finishLoad, extra = stair.loads.extraDead, live = stair.loads.liveLoad;
    const fac = loadFactors(stair.designCode);

    const waist = gamma * (f.D / 1000) / geo.cosT;
    const steps = gamma * 0.5 * (geo.R / 1000);
    const landing = gamma * (f.Dl / 1000);

    const mk = (kind, label, s0, s1, selfWeight, stepsW) => {
      const dead = selfWeight + stepsW + finish + extra;
      return {
        kind, label, s0, s1, length: s1 - s0,
        selfWeight, stepsWeight: stepsW, finish, extraDead: extra, dead, live,
        service: dead + live,
        factored: fac.dead * dead + fac.live * live,
      };
    };

    const zones = [];
    if (f.lb > 0) zones.push(mk('landing', 'Bottom landing', 0, f.lb, landing, 0));
    zones.push(mk('flight', 'Flight (waist + steps)', f.lb, f.lb + f.run, waist, steps));
    if (f.lt > 0) zones.push(mk('landing', 'Top landing', f.lb + f.run, f.L, landing, 0));
    return { zones, factors: fac, waistSelf: waist, stepSelf: steps, landingSelf: landing };
  }

  /** Exact statics of a simply-supported strip under piecewise-uniform
   *  load. `key` selects which zone intensity to use ('factored' or
   *  'service'). Returns reactions (kN/m width), diagrams and maxima. */
  function analyze(zones, L, key) {
    const mm = 1e-3; // zone lengths are mm → m
    const Lm = L * mm;
    let total = 0, momA = 0;
    zones.forEach((z) => {
      const len = z.length * mm, q = z[key];
      const mid = ((z.s0 + z.s1) / 2) * mm;
      total += q * len;
      momA += q * len * mid;
    });
    const RB = Lm > 0 ? momA / Lm : 0;
    const RA = total - RB;

    // cumulative load and first moment of load up to s (all in m / kN)
    function stateAt(sMm) {
      const s = sMm * mm;
      let load = 0, moment = 0;
      zones.forEach((z) => {
        const a = z.s0 * mm, b = Math.min(z.s1 * mm, s);
        if (b <= a) return;
        const q = z[key];
        load += q * (b - a);
        moment += q * (b - a) * (s - (a + b) / 2);
      });
      return { V: RA - load, M: RA * s - moment };
    }

    // exact maximum: zero-shear point inside whichever zone V changes sign
    let Mmax = 0, sAtMmax = 0;
    const consider = (sMm) => {
      const st = stateAt(sMm);
      if (st.M > Mmax) { Mmax = st.M; sAtMmax = sMm; }
    };
    consider(0); consider(L);
    zones.forEach((z) => {
      consider(z.s0); consider(z.s1);
      const vA = stateAt(z.s0).V;
      const q = z[key];
      if (q > 0) {
        const sStar = z.s0 + (vA / q) * 1000;
        if (sStar > z.s0 && sStar < z.s1) consider(sStar);
      }
    });

    const samples = [];
    const nSamp = 80;
    const pts = new Set([0, L]);
    zones.forEach((z) => { pts.add(z.s0); pts.add(z.s1); });
    for (let i = 0; i <= nSamp; i++) pts.add(L * i / nSamp);
    pts.add(sAtMmax);
    Array.from(pts).sort((a, b) => a - b).forEach((s) => {
      const st = stateAt(s);
      samples.push({ s, V: st.V, M: st.M });
    });

    return {
      RA, RB, total, Mmax, sAtMmax,
      Vmax: Math.max(Math.abs(RA), Math.abs(RB)),
      samples, shearAt: (sMm) => stateAt(sMm).V, momentAt: (sMm) => stateAt(sMm).M,
    };
  }

  /** Full load result for a flight: zones + factored and service analyses. */
  function flightLoadResult(stair, geo, f) {
    const zr = flightZones(stair, geo, f);
    const factored = analyze(zr.zones, f.L, 'factored');
    const service = analyze(zr.zones, f.L, 'service');
    const totalFactoredKnPerM = factored.total;
    return {
      zones: zr.zones, factors: zr.factors,
      waistSelf: zr.waistSelf, stepSelf: zr.stepSelf, landingSelf: zr.landingSelf,
      factored, service, totalFactoredKnPerM,
      averageFactored: f.L > 0 ? factored.total / (f.L / 1000) : 0,
    };
  }

  global.App = global.App || {};
  global.App.StairLoads = { loadFactors, flightZones, analyze, flightLoadResult };
})(window);
