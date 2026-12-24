/**
 * StairSheet — one drawing sheet: plan of all flights + a reinforced section of every flight.
 * Wraps StairDrawing.build(); opts.view === 'sheet' is drawn here. Model units are mm.
 */
(function (global) {
  'use strict';
  const App = global.App;
  const LIGHT = { ink: '#14171c', dim: '#3d5a80', main: '#c62828', dist: '#1565c0', top: '#2e7d32', land: 'rgba(128,140,160,.14)', hatch: '#8b939c' };
  const DARK = { ink: '#e7eaee', dim: '#8ab8ea', main: '#ff6b6b', dist: '#5aa9ff', top: '#66d17a', land: 'rgba(128,140,160,.18)', hatch: '#7d8794' };
  const C = Object.assign({}, LIGHT);
  const isDark = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 128; };
  const K = 0.2; // px per mm, shared by plan and sections
  const r1 = (n) => Math.round(n * 10) / 10;
  const esc = (v) => App.StairUI.escapeHtml(v);

  const line = (a, b, w, c, extra) => `<line x1="${r1(a.x)}" y1="${r1(a.y)}" x2="${r1(b.x)}" y2="${r1(b.y)}" stroke="${c || C.ink}" stroke-width="${w || 1}" ${extra || ''}/>`;
  const path = (pts, w, c, fill, close) => `<path d="M${pts.map((p) => `${r1(p.x)} ${r1(p.y)}`).join('L')}${close ? 'Z' : ''}" fill="${fill || 'none'}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/>`;
  const txt = (p, t, size, anchor, c, extra) => `<text x="${r1(p.x)}" y="${r1(p.y)}" font-size="${size || 11}" text-anchor="${anchor || 'middle'}" fill="${c || C.ink}" ${extra || ''}>${esc(t)}</text>`;

  /** Aligned dimension with 45° ticks; off = offset vector in px. */
  function dim(a, b, off, label) {
    const p = { x: a.x + off.x, y: a.y + off.y }, q = { x: b.x + off.x, y: b.y + off.y };
    let ang = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
    if (ang >= 90) ang -= 180; else if (ang < -90) ang += 180;
    const tick = (c) => line({ x: c.x - 3.5, y: c.y + 3.5 }, { x: c.x + 3.5, y: c.y - 3.5 }, 1.4, C.dim);
    const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    return line(a, p, 0.5, C.dim) + line(b, q, 0.5, C.dim) + line(p, q, 0.8, C.dim) + tick(p) + tick(q)
      + `<g transform="translate(${r1(m.x)} ${r1(m.y)}) rotate(${r1(ang)})">${txt({ x: 0, y: -4 }, label, 10.5, 'middle', C.dim)}</g>`;
  }

  function plan(stair, geo) {
    const G = App.StairGeometry, b = geo.planBounds, pad = 90;
    const P = (p) => ({ x: pad + (p.x - b.minX) * K, y: pad + (b.maxY - p.y) * K });
    let s = '';
    G.landingPolygons(stair, geo).forEach((l) => { s += path(l.poly.map(P), 1.4, C.ink, C.land, true); });
    let riser = 1;
    geo.flights.forEach((f, i) => {
      const at = (u, t) => P(G.planPoint(geo, f, u, t));
      const end = f.lb + f.run;
      s += path([at(f.lb, 0), at(end, 0), at(end, f.W), at(f.lb, f.W)], 1.6, C.ink, 'none', true);
      for (let k = 0; k < f.n; k++) {
        const u = f.lb + k * geo.T;
        s += line(at(u, 0), at(u, f.W), 0.9);
        s += txt(at(u + geo.T / 2, f.W * 0.22), riser++, 9);
      }
      // UP arrow along the walking line
      const a = at(f.lb, f.W / 2), z = at(end, f.W / 2);
      const n = Math.hypot(z.x - a.x, z.y - a.y) || 1, ux = (z.x - a.x) / n, uy = (z.y - a.y) / n;
      s += `<circle cx="${r1(a.x)}" cy="${r1(a.y)}" r="3" fill="${C.ink}"/>` + line(a, z, 1.2)
        + path([z, { x: z.x - 11 * ux - 4 * uy, y: z.y - 11 * uy + 4 * ux }, { x: z.x - 11 * ux + 4 * uy, y: z.y - 11 * uy - 4 * ux }], 1, C.ink, C.ink, true)
        + txt({ x: a.x + 16 * ux, y: a.y + 16 * uy - 5 }, 'UP', 11);
      // dimensions on the outer edge
      const t = i === 0 ? 0 : f.W;
      const o = at(f.lb, t), q = at(f.lb, f.W - t);
      const len = Math.hypot(o.x - q.x, o.y - q.y) || 1;
      const off = { x: (o.x - q.x) / len * 30, y: (o.y - q.y) / len * 30 };
      if (f.lb > 0 && !(i > 0 && geo.type === 'dogleg')) s += dim(at(0, t), at(f.lb, t), off, Math.round(f.lb));
      s += dim(at(f.lb, t), at(end, t), off, `${f.n - 1} T × ${geo.T} = ${Math.round(f.run)}`);
      if (f.lt > 0) s += dim(at(end, t), at(f.L, t), off, Math.round(f.lt));
      if (i === 0) s += dim(at(0, 0), at(0, f.W), { x: -34, y: 0 }, `${f.W} wide`);
      // section mark
      const m = at(f.lb + f.run / 2, f.W * 0.75);
      s += txt(m, `Flight ${i + 1}  (section ${i + 1}-${i + 1})`, 11, 'middle', C.ink, 'font-weight="700"');
    });
    return { svg: s, w: (b.maxX - b.minX) * K + pad * 2, h: (b.maxY - b.minY) * K + pad * 2 };
  }

  function section(stair, summary, fl, i) {
    const G = App.StairGeometry, geo = summary.geo, f = fl.f, d = fl.design, m = stair.materials;
    const bw = stair.geometry.bearing, depth = 250;
    const x0 = 110, yTop = 70;
    const X = (u) => x0 + (u + bw / 2) * K, Y = (z) => yTop + (f.rise - z) * K;
    const P = (p) => ({ x: X(p.s), y: Y(p.z) });
    const rect = (u, z) => path([{ s: u - bw / 2, z }, { s: u + bw / 2, z }, { s: u + bw / 2, z: z - depth }, { s: u - bw / 2, z: z - depth }].map(P), 1.2, C.ink, 'url(#ssBrick)', true);
    const prof = G.sectionProfile(geo, f);
    const zL = prof.soffit[0].z, zR = prof.soffit[prof.soffit.length - 1].z;
    let s = rect(0, zL) + rect(f.L, zR);

    // concrete: cut outline over RC hatch, extended across each support
    const soffit = prof.soffit.slice().reverse();
    const outline = [{ s: -bw / 2, z: 0 }].concat(prof.top, [{ s: f.L + bw / 2, z: f.rise }, { s: f.L + bw / 2, z: zR }], soffit, [{ s: -bw / 2, z: soffit[soffit.length - 1].z }]);
    s += path(outline.map(P), 2, C.ink, 'url(#ssConc)', true);

    // reinforcement
    const offM = m.clearCover + d.main.dia / 2;
    s += path(G.barPath(geo, f, 'bottom', offM).map(P), 2.8, C.main);
    const top = G.barPath(geo, f, 'top', m.clearCover + d.top.dia / 2), ext = Math.min(d.top.extent, f.L / 2);
    s += path(G.clipPolylineS(top, 0, ext).map(P), 2.4, C.top) + path(G.clipPolylineS(top, f.L - ext, f.L).map(P), 2.4, C.top);
    const dp = G.barPath(geo, f, 'bottom', m.clearCover + d.main.dia + d.dist.dia / 2);
    let next = d.dist.spacing / 2;
    for (let k = 1; k < dp.length; k++) {
      const a = dp[k - 1], b = dp[k], L = Math.hypot(b.s - a.s, b.z - a.z);
      for (; next <= L; next += d.dist.spacing) {
        const p = P({ s: a.s + (b.s - a.s) * next / L, z: a.z + (b.z - a.z) * next / L });
        s += `<circle cx="${r1(p.x)}" cy="${r1(p.y)}" r="2.6" fill="${C.dist}"/>`;
      }
      next -= L;
    }

    // levels
    const level = (u, z, lvl) => { const p = P({ s: u, z }); return line(p, { x: p.x, y: p.y - 26 }, 0.6) + path([{ x: p.x, y: p.y - 14 }, { x: p.x - 6, y: p.y - 24 }, { x: p.x + 6, y: p.y - 24 }], 1, C.ink, C.ink, true) + txt({ x: p.x, y: p.y - 30 }, `FFL ${lvl >= 0 ? '+' : ''}${(lvl / 1000).toFixed(3)}`, 10); };
    s += level(-bw / 2 - 150, 0, f.baseZ) + level(f.L, f.rise, f.baseZ + f.rise);

    // dimensions
    const base = Y(Math.min(zL, zR - f.rise) - depth) + 14, at = (u) => ({ x: X(u), y: base });
    const down = { x: 0, y: 12 };
    if (f.lb > 0) s += dim(at(0), at(f.lb), down, Math.round(f.lb));
    s += dim(at(f.lb), at(f.lb + f.run), down, `${f.n - 1} × ${geo.T} = ${Math.round(f.run)}`);
    if (f.lt > 0) s += dim(at(f.lb + f.run), at(f.L), down, Math.round(f.lt));
    s += dim(at(0), at(f.L), { x: 0, y: 40 }, `${Math.round(f.L)} (c/c supports)`);
    s += dim({ x: X(-bw / 2), y: Y(0) }, { x: X(-bw / 2), y: Y(f.rise) }, { x: -42, y: 0 }, `${f.n} R × ${r1(geo.R)} = ${Math.round(f.rise)}`);
    const u = f.lb + f.run * 0.55, z = geo.R - f.D / geo.cosT + (u - f.lb) * geo.tanT;
    s += dim(P({ s: u, z }), P({ s: u - f.D * geo.sinT, z: z + f.D * geo.cosT }), { x: 0, y: 0 }, `waist ${f.D}`);

    // bar callouts
    const mark = (kind) => (summary.bbsRows.find((r) => r.member === f.label && r.kind === kind) || {}).mark || '';
    let y = base + 76;
    [['main', d.main, C.main, 'main, bottom'], ['dist', d.dist, C.dist, 'distribution'], ['top', d.top, C.top, `top at supports, ${Math.round(ext)} long`]].forEach(([kind, bar, c, note]) => {
      s += line({ x: x0, y: y - 4 }, { x: x0 + 26, y: y - 4 }, 3, c) + txt({ x: x0 + 34, y }, `${mark(kind)}  T${bar.dia} @ ${Math.round(bar.spacing)} c/c  (${note})`, 11, 'start');
      y += 17;
    });
    s += txt({ x: x0, y: y + 14 }, `SECTION ${i + 1}-${i + 1}  (FLIGHT ${i + 1})`, 13, 'start', C.ink, 'font-weight="700"');
    return { svg: s, w: X(f.L + bw / 2) + 50, h: y + 34 };
  }

  function sheet(stair, opts) {
    const bg = opts.bg || 'transparent';
    // transparent follows the app theme on screen; exports use dark ink so they read on paper
    const dark = bg === 'black' || (bg === 'transparent' && !opts.exporting && isDark(App.StairUI.cssVar('--bg-canvas', '#0F1216')));
    Object.assign(C, dark ? DARK : LIGHT);
    const paper = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : 'none';
    const summary = App.StairCalc.summary(stair), geo = summary.geo, m = stair.materials;
    const pl = plan(stair, geo);
    const secs = summary.flights.map((fl, i) => section(stair, summary, fl, i));
    const rowW = secs.reduce((a, s) => a + s.w, 0), width = Math.max(rowW, pl.w, 900) + 40;
    const planY = 30, secY = planY + pl.h + 40, height = secY + Math.max(...secs.map((s) => s.h)) + 90;
    let x = (width - rowW) / 2, body = `<g transform="translate(${r1((width - pl.w) / 2)} ${planY})">${pl.svg}</g>`;
    body += txt({ x: width / 2, y: planY + pl.h }, 'PLAN', 13, 'middle', C.ink, 'font-weight="700"');
    secs.forEach((s) => { body += `<g transform="translate(${r1(x)} ${r1(secY)})">${s.svg}</g>`; x += s.w; });
    const note = `${stair.name}   |   Concrete ${m.concreteGrade || '-'}, steel ${m.steelGrade || '-'}, clear cover ${m.clearCover} mm   |   All dimensions in mm, levels in m   |   Do not scale`;
    body += line({ x: 20, y: height - 52 }, { x: width - 20, y: height - 52 }, 1) + txt({ x: width / 2, y: height - 30 }, note, 11.5);
    const defs = `<defs><pattern id="ssConc" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M4 7l5 1-3 4zM17 18l5-2-1 5z" fill="none" stroke="${C.hatch}" stroke-width=".7"/><g fill="${C.hatch}"><circle cx="17" cy="5" r=".8"/><circle cx="11" cy="19" r=".8"/><circle cx="23" cy="11" r=".6"/><circle cx="3" cy="23" r=".6"/></g></pattern><pattern id="ssBrick" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" stroke="${C.hatch}" stroke-width="1"/></pattern></defs>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}" viewBox="0 0 ${Math.ceil(width)} ${Math.ceil(height)}" font-family="Arial, Helvetica, sans-serif">${defs}<rect width="100%" height="100%" fill="${paper}"/><rect x="10" y="10" width="${Math.ceil(width) - 20}" height="${Math.ceil(height) - 20}" fill="none" stroke="${C.ink}" stroke-width="1.5"/>${body}</svg>`;
    return { svg, width: Math.ceil(width), height: Math.ceil(height), summary };
  }

  const original = App.StairDrawing.build;
  App.StairDrawing.build = (stair, opts) => ((opts || {}).view === 'sheet' ? sheet(stair, opts) : original(stair, opts));
})(window);
