/**
 * StairDrawing — pure SVG builders for the staircase drawing workspace
 * -----------------------------------------------------------------------
 * build(stair, opts) → { svg, width, height } — a complete, self-contained
 * SVG string with every colour resolved to a literal, so the same string
 * is shown live, exported as SVG, rasterised to PNG and placed in the PDF.
 *
 *   section view  one flight along its span: concrete (steps + waist),
 *                 supports, main / top bars as real centerline paths,
 *                 distribution bars as cut circles, dimensions, bar marks
 *   plan view     all flights + landings, step lines, direction arrows,
 *                 landing hatch, main-bar layout, width/length dimensions
 */
(function (global) {
  'use strict';

  const G = () => global.App.StairGeometry;
  const esc = global.App.StairUI.escapeHtml;
  const cssVar = global.App.StairUI.cssVar;

  function palette() {
    const dia = (n) => cssVar('--bar-' + n, '#8d8f93');
    const near = (d) => {
      const known = [8, 10, 12, 16, 20, 25, 32, 40];
      return dia(known.reduce((b, k) => (Math.abs(k - d) < Math.abs(b - d) ? k : b), known[0]));
    };
    return {
      bg: cssVar('--bg-canvas', '#0F1216'),
      concrete: cssVar('--bg-panel-alt', '#1F242C'),
      concreteStroke: cssVar('--text-secondary', '#9AA3B2'),
      text: cssVar('--text-primary', '#E7EAEE'),
      muted: cssVar('--text-secondary', '#9AA3B2'),
      dim: cssVar('--annotate', '#34D6C4'),
      accent: cssVar('--accent', '#FF6A3D'),
      support: cssVar('--border-strong', '#363D49'),
      grid: cssVar('--border', '#262B34'),
      bar: near,
    };
  }

  const f1 = (n) => (Math.round(n * 10) / 10).toString();

  // ---------- small SVG helpers ----------
  function line(x1, y1, x2, y2, stroke, w, extra) {
    return `<line x1="${f1(x1)}" y1="${f1(y1)}" x2="${f1(x2)}" y2="${f1(y2)}" stroke="${stroke}" stroke-width="${w}" ${extra || ''}/>`;
  }
  function text(x, y, t, fill, size, anchor, extra) {
    return `<text x="${f1(x)}" y="${f1(y)}" fill="${fill}" font-size="${size || 11}" font-family="JetBrains Mono, Consolas, monospace" text-anchor="${anchor || 'start'}" ${extra || ''}>${esc(t)}</text>`;
  }
  function poly(points, stroke, w, fill, extra) {
    return `<polyline points="${points.map((p) => `${f1(p.x)},${f1(p.y)}`).join(' ')}" fill="${fill || 'none'}" stroke="${stroke}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round" ${extra || ''}/>`;
  }
  function hdim(P, xa, xb, y, label, ext) {
    const c = P.dim;
    return line(xa, y, xb, y, c, 1)
      + line(xa, y - 5, xa, y + 5, c, 1) + line(xb, y - 5, xb, y + 5, c, 1)
      + (ext ? line(xa, ext, xa, y, c, 0.6, 'stroke-dasharray="2 3"') + line(xb, ext, xb, y, c, 0.6, 'stroke-dasharray="2 3"') : '')
      + text((xa + xb) / 2, y - 5, label, c, 10.5, 'middle');
  }
  function vdim(P, x, ya, yb, label) {
    const c = P.dim;
    return line(x, ya, x, yb, c, 1) + line(x - 5, ya, x + 5, ya, c, 1) + line(x - 5, yb, x + 5, yb, c, 1)
      + text(x + 7, (ya + yb) / 2 + 4, label, c, 10.5, 'start');
  }

  function markOf(summary, f, kind) {
    const r = summary.bbsRows.find((x) => x.member === f.label && x.kind === kind);
    return r ? r.mark : '';
  }

  // ---------- section ----------
  function buildSection(stair, summary, fl, o, P) {
    const geo = summary.geo, f = fl.f, d = fl.design, g = stair.geometry, m = stair.materials, det = stair.detailing;
    const k = Math.max(0.09, Math.min(0.35, 860 / (f.L + g.bearing)));
    const padL = 90, padR = 190, padT = 70, padB = 130;
    const sMin = -g.bearing / 2 - 80, sMax = f.L + g.bearing / 2 + 80;
    const zMin = -f.Dl - 330, zMax = f.rise + 60;
    const W = (sMax - sMin) * k + padL + padR, H = (zMax - zMin) * k + padT + padB;
    const X = (s) => padL + (s - sMin) * k;
    const Y = (z) => padT + (zMax - z) * k;
    const pt = (p) => ({ x: X(p.s), y: Y(p.z) });
    let out = '';

    out += text(padL, 26, `SECTION — ${stair.name} · ${f.label}`, P.text, 14, 'start', 'font-weight="700"');
    out += text(padL, 44, `${f.n} risers × ${f1(geo.R)} mm · ${f.n - 1} treads × ${geo.T} mm · waist ${f.D} mm · ${f1(geo.thetaDeg)}° · ${global.App.STAIR_SPAN_CONDITIONS[m.spanCondition].label.toLowerCase()}`, P.muted, 10.5);

    // supports (hatched blocks behind the slab)
    const supRect = (s0, z0, z1) => `<rect x="${f1(X(s0))}" y="${f1(Y(z1))}" width="${f1(g.bearing * k)}" height="${f1((z1 - z0) * k)}" fill="url(#stairHatch)" stroke="${P.support}" stroke-width="1"/>`;
    out += supRect(-g.bearing / 2, -f.Dl - 250, 0);
    out += supRect(f.L - g.bearing / 2, f.rise - f.Dl - 250, f.rise);

    // concrete
    const sec = fl.profile;
    out += `<polygon points="${sec.poly.map((p) => `${f1(X(p.s))},${f1(Y(p.z))}`).join(' ')}" fill="${P.concrete}" fill-opacity="0.92" stroke="${P.concreteStroke}" stroke-width="1.4" stroke-linejoin="round"/>`;

    const cover = m.clearCover;
    const mainDia = d.main.dia, topDia = d.top.dia, distDia = d.dist.dia;

    // main bars
    if (o.showMain) {
      const path = G().barPath(geo, f, 'bottom', cover + mainDia / 2);
      const ext = Math.max(0, g.bearing / 2 - cover);
      const pts = path.map((p) => ({ s: p.s, z: p.z }));
      const u0 = unit(pts[0], pts[1]), u1 = unit(pts[pts.length - 2], pts[pts.length - 1]);
      pts[0] = { s: pts[0].s - u0.s * (ext / Math.abs(u0.s)), z: pts[0].z - u0.z * (ext / Math.abs(u0.s)) };
      pts[pts.length - 1] = { s: pts[pts.length - 1].s + u1.s * (ext / Math.abs(u1.s)), z: pts[pts.length - 1].z + u1.z * (ext / Math.abs(u1.s)) };
      if (det.endAnchorage === 'bend90') {
        const tail = global.App.DevLap.hookExtension(mainDia, 90, stair.designCode);
        pts.unshift({ s: pts[0].s, z: pts[0].z + tail });
        pts.push({ s: pts[pts.length - 1].s, z: pts[pts.length - 1].z + tail });
      }
      out += poly(pts.map(pt), P.bar(mainDia), Math.max(2, mainDia * k * 1.6));
      if (o.showMarks) {
        const mid = G().pointAtDistance(path, G().polylineLength(path) * 0.5);
        const a = { x: X(mid.s), y: Y(mid.z) }, b = { x: a.x + 40, y: a.y + 70 };
        out += line(a.x, a.y, b.x, b.y, P.dim, 0.8) + text(b.x + 3, b.y + 12, `${markOf(summary, f, 'main')} · ${fl.bars[0].nos}T${mainDia} @ ${d.main.spacing} c/c`, P.bar(mainDia), 10.5, 'start', 'font-weight="700"');
      }
    }

    // distribution bars (cut) along the main bar line
    if (o.showDist) {
      const path = G().barPath(geo, f, 'bottom', cover + mainDia + distDia / 2);
      const dev = G().polylineLength(path);
      const r = Math.max(distDia * k / 2, 1.7);
      let circles = '';
      for (let x = 0; x <= dev + 1e-6; x += d.dist.spacing) {
        const p = G().pointAtDistance(path, Math.min(x, dev));
        circles += `<circle cx="${f1(X(p.s))}" cy="${f1(Y(p.z))}" r="${f1(r)}" fill="${P.bar(distDia)}"/>`;
      }
      out += circles;
      if (o.showMarks) {
        const p = G().pointAtDistance(path, dev * 0.22);
        const a = { x: X(p.s), y: Y(p.z) }, b = { x: a.x - 55, y: a.y + 62 };
        out += line(a.x, a.y, b.x, b.y, P.dim, 0.8) + text(b.x - 3, b.y + 12, `${markOf(summary, f, 'dist')} · T${distDia} @ ${d.dist.spacing}`, P.bar(distDia), 10.5, 'end');
      }
    }

    // top bars at both supports
    if (o.showTop) {
      const path = G().barPath(geo, f, 'top', cover + topDia / 2);
      const extent = Math.min(d.top.extent, f.L / 2);
      const embed = Math.max(0, g.bearing / 2 - cover), leg = Math.max(0, f.D - 2 * cover);
      const mk = (clip, atStart) => {
        const pts = clip.map((p) => ({ s: p.s, z: p.z }));
        if (atStart) { pts.unshift({ s: -embed, z: pts[0].z }); if (det.topBarEnd === 'bend90') pts.unshift({ s: -embed, z: pts[0].z - leg }); }
        else { pts.push({ s: f.L + embed, z: pts[pts.length - 1].z }); if (det.topBarEnd === 'bend90') pts.push({ s: f.L + embed, z: pts[pts.length - 1].z - leg }); }
        return poly(pts.map(pt), P.bar(topDia), Math.max(2, topDia * k * 1.6));
      };
      const cA = G().clipPolylineS(path, 0, extent), cB = G().clipPolylineS(path, f.L - extent, f.L);
      if (cA.length > 1) out += mk(cA, true);
      if (cB.length > 1) out += mk(cB, false);
      if (o.showMarks && cA.length > 1) {
        const a = pt(cA[Math.min(1, cA.length - 1)]);
        out += line(a.x, a.y, a.x + 25, a.y - 40, P.dim, 0.8) + text(a.x + 28, a.y - 44, `${markOf(summary, f, 'top')} · T${topDia} @ ${d.top.spacing} (L=${Math.round(extent)})`, P.bar(topDia), 10.5, 'start', 'font-weight="700"');
      }
      if (det_includeTopDist(det) && o.showDist) {
        const dp = G().barPath(geo, f, 'top', cover + topDia + distDia / 2);
        let cs = '';
        [G().clipPolylineS(dp, 0, extent), G().clipPolylineS(dp, f.L - extent, f.L)].forEach((c) => {
          if (c.length < 2) return;
          const L2 = G().polylineLength(c);
          for (let x = 0; x <= L2 + 1e-6; x += d.dist.spacing) {
            const p = G().pointAtDistance(c, Math.min(x, L2));
            cs += `<circle cx="${f1(X(p.s))}" cy="${f1(Y(p.z))}" r="${f1(Math.max(distDia * k / 2, 1.5))}" fill="${P.bar(distDia)}" fill-opacity="0.9"/>`;
          }
        });
        out += cs;
      }
    }

    // dimensions
    if (o.showDims) {
      const yb = Y(zMin) - 20;
      out += hdim(P, X(0), X(f.L), yb + 30, `L = ${Math.round(f.L)} (c/c)`);
      let sx = 0;
      const segs = [];
      if (f.lb > 0) segs.push(['landing', f.lb]);
      segs.push(['going', f.run]);
      if (f.lt > 0) segs.push(['landing', f.lt]);
      segs.forEach(([nm, len]) => { out += hdim(P, X(sx), X(sx + len), yb + 60, `${Math.round(len)}`); sx += len; });
      out += vdim(P, X(f.L) + g.bearing * k / 2 + 32, Y(0), Y(f.rise), `rise ${Math.round(f.rise)}`);
      // riser / tread on the first full step
      const s1 = f.lb + geo.T;
      out += hdim(P, X(f.lb), X(s1), Y(geo.R) - 16, `T ${geo.T}`);
      out += vdim(P, X(s1) + 10, Y(geo.R), Y(2 * geo.R), `R ${f1(geo.R)}`);
      // waist thickness (perpendicular) at mid-slope
      const sm = f.lb + f.run * 0.5;
      const zTop = geo.R + (sm - f.lb) * geo.tanT;
      const a = { x: X(sm), y: Y(zTop) };
      const b = { x: a.x + geo.sinT * f.D * k, y: a.y + geo.cosT * f.D * k };
      out += line(a.x, a.y, b.x, b.y, P.dim, 1.1) + text(b.x + 6, b.y + 14, `D ${f.D}`, P.dim, 10.5);
    }

    const defs = `<defs><pattern id="stairHatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${P.support}" stroke-width="2"/></pattern></defs>`;
    return { svg: defs + out, width: W, height: H };
  }
  const det_includeTopDist = (det) => !!det.includeTopDistribution;
  function unit(a, b) {
    const l = Math.hypot(b.s - a.s, b.z - a.z) || 1;
    return { s: (b.s - a.s) / l, z: (b.z - a.z) / l };
  }

  // ---------- plan ----------
  function buildPlan(stair, summary, o, P) {
    const geo = summary.geo, g = stair.geometry;
    const b = geo.planBounds;
    const spanX = b.maxX - b.minX, spanY = b.maxY - b.minY;
    const k = Math.max(0.09, Math.min(0.3, 860 / Math.max(spanX, spanY * 1.4)));
    const padL = 90, padR = 120, padT = 70, padB = 80;
    const W = spanX * k + padL + padR, H = spanY * k + padT + padB;
    const X = (x) => padL + (x - b.minX) * k;
    const Y = (y) => padT + (b.maxY - y) * k;
    const P2 = (p) => ({ x: X(p.x), y: Y(p.y) });
    let out = '';
    out += text(padL, 26, `PLAN — ${stair.name} · ${global.App.StairTypes[stair.type].label}`, P.text, 14, 'start', 'font-weight="700"');
    out += text(padL, 44, `${geo.N} risers total · width ${g.stairWidth} mm · ${geo.flights.map((f) => `${f.label}: ${f.n}R`).join(' · ')}`, P.muted, 10.5);

    // landings first (hatched), then flights on top
    G().landingPolygons(stair, geo).forEach((lp) => {
      out += `<polygon points="${lp.poly.map((p) => { const q = P2(p); return `${f1(q.x)},${f1(q.y)}`; }).join(' ')}" fill="url(#planHatch)" stroke="${P.concreteStroke}" stroke-width="1" stroke-dasharray="4 3"/>`;
    });
    geo.flights.forEach((f) => {
      const rect = G().flightPlanRect(geo, f, 0, f.L).map(P2);
      out += `<polygon points="${rect.map((p) => `${f1(p.x)},${f1(p.y)}`).join(' ')}" fill="${P.concrete}" fill-opacity="0.35" stroke="${P.concreteStroke}" stroke-width="1.4"/>`;
      // step lines
      for (let i = 0; i < f.n; i++) {
        const s = f.lb + i * geo.T;
        const p0 = P2(G().planPoint(geo, f, s, 0)), p1 = P2(G().planPoint(geo, f, s, f.W));
        out += line(p0.x, p0.y, p1.x, p1.y, P.concreteStroke, 0.9);
      }
      // main bars
      if (o.showMain) {
        const sp = summary.flights[f.index].design.main.spacing, dia = summary.flights[f.index].design.main.dia;
        const nb = global.App.StairCalc.barCount(f.W, stair.materials.sideCover, sp);
        const span = (nb - 1) * sp, t0 = (f.W - span) / 2;
        for (let i = 0; i < nb; i++) {
          const t = t0 + i * sp;
          const a = P2(G().planPoint(geo, f, 0, t)), c = P2(G().planPoint(geo, f, f.L, t));
          out += line(a.x, a.y, c.x, c.y, P.bar(dia), 1.1, 'stroke-opacity="0.85"');
        }
      }
      // supports (thick lines)
      [0, f.L].forEach((s) => {
        const a = P2(G().planPoint(geo, f, s, -40)), c = P2(G().planPoint(geo, f, s, f.W + 40));
        out += line(a.x, a.y, c.x, c.y, P.accent, 3);
      });
      // arrow + labels
      const a = P2(G().planPoint(geo, f, f.lb + geo.T * 0.8, f.W / 2)), c = P2(G().planPoint(geo, f, f.lb + f.run - geo.T * 0.6, f.W / 2));
      out += line(a.x, a.y, c.x, c.y, P.dim, 1.6);
      const ang = Math.atan2(c.y - a.y, c.x - a.x);
      const hx = (da) => `${f1(c.x - 11 * Math.cos(ang + da))},${f1(c.y - 11 * Math.sin(ang + da))}`;
      out += `<polygon points="${f1(c.x)},${f1(c.y)} ${hx(0.4)} ${hx(-0.4)}" fill="${P.dim}"/>`;
      const mid = P2(G().planPoint(geo, f, f.lb + f.run / 2, f.W / 2));
      out += text(mid.x, mid.y - 8, `${f.label} · UP (${f.n}R)`, P.dim, 11, 'middle', 'font-weight="700"');
    });

    // dims: stair width on flight 1, overall extents
    if (o.showDims) {
      const f = geo.flights[0];
      const a = P2(G().planPoint(geo, f, 0, 0)), c = P2(G().planPoint(geo, f, 0, f.W));
      out += `<g>${line(a.x - 14, a.y, a.x - 14, c.y, P.dim, 1)}${line(a.x - 19, a.y, a.x - 9, a.y, P.dim, 1)}${line(a.x - 19, c.y, a.x - 9, c.y, P.dim, 1)}${text(a.x - 22, (a.y + c.y) / 2 + 4, `W ${g.stairWidth}`, P.dim, 10.5, 'end')}</g>`;
      out += hdim(P, X(b.minX), X(b.maxX), Y(b.minY) + 40, `${Math.round(spanX)} overall`);
      out += vdim(P, X(b.maxX) + 28, Y(b.maxY), Y(b.minY), `${Math.round(spanY)}`);
    }
    const defs = `<defs><pattern id="planHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="${P.support}" stroke-width="1.4"/></pattern></defs>`;
    return { svg: defs + out, width: W, height: H };
  }

  /** opts: view 'section'|'plan'|'both', flight (index), showDims, showMarks, showMain, showDist, showTop */
  function build(stair, opts) {
    const o = Object.assign({ view: 'section', flight: 0, showDims: true, showMarks: true, showMain: true, showDist: true, showTop: true }, opts || {});
    const P = palette();
    const summary = global.App.StairCalc.summary(stair);
    const fi = Math.min(Math.max(0, o.flight), summary.flights.length - 1);
    const parts = [];
    if (o.view === 'section' || o.view === 'both') parts.push(buildSection(stair, summary, summary.flights[fi], o, P));
    if (o.view === 'plan' || o.view === 'both') parts.push(buildPlan(stair, summary, o, P));
    let y = 0, width = 0, body = '';
    parts.forEach((p) => {
      body += `<g transform="translate(0,${f1(y)})">${p.svg}</g>`;
      y += p.height + 10; width = Math.max(width, p.width);
    });
    const height = Math.max(40, y - 10);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${f1(width)}" height="${f1(height)}" viewBox="0 0 ${f1(width)} ${f1(height)}"><rect width="100%" height="100%" fill="${P.bg}"/>${body}</svg>`;
    return { svg, width, height, summary };
  }

  global.App = global.App || {};
  global.App.StairDrawing = { build, palette };
})(window);
