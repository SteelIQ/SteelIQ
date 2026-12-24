/** FootingSheet — plan with bottom mat, section X-X and bar table for isolated footings. Units: mm. */
(function (global) {
  'use strict';
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LIGHT = { ink: '#14171c', dim: '#3d5a80', x: '#c62828', y: '#1565c0', st: '#2e7d32', hatch: '#8b939c' };
  const DARK = { ink: '#e7eaee', dim: '#8ab8ea', x: '#ff6b6b', y: '#5aa9ff', st: '#66d17a', hatch: '#7d8794' };
  let C = LIGHT;

  const path = (pts, w, c, fill, close, extra) => `<path d="M${pts.map((p) => p.join(' ')).join('L')}${close ? 'Z' : ''}" fill="${fill || 'none'}" stroke="${c}" stroke-width="${w}" ${extra || ''}/>`;
  const txt = (x, y, t, size, anchor, c, bold) => `<text x="${x}" y="${y}" font-size="${size || 68}" text-anchor="${anchor || 'middle'}" fill="${c || C.ink}" ${bold ? 'font-weight="700"' : ''}>${esc(t)}</text>`;
  const rect = (x, y, w, h, fill, sw, c) => path([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], sw || 10, c || C.ink, fill, true);
  const dot = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const tick = (x, y) => path([[x - 28, y + 28], [x + 28, y - 28]], 10, C.dim);
  const hdim = (a, b, y, from, label) => path([[a, from], [a, y + 40]], 4, C.dim) + path([[b, from], [b, y + 40]], 4, C.dim) + path([[a, y], [b, y]], 6, C.dim) + tick(a, y) + tick(b, y) + txt((a + b) / 2, y - 26, label, 68, 'middle', C.dim);
  const vdim = (a, b, x, from, label) => path([[from, a], [x + 40, a]], 4, C.dim) + path([[from, b], [x + 40, b]], 4, C.dim) + path([[x, a], [x, b]], 6, C.dim) + tick(x, a) + tick(x, b)
    + `<g transform="translate(${x - 26} ${(a + b) / 2}) rotate(-90)">${txt(0, 0, label, 68, 'middle', C.dim)}</g>`;

  const supports = (f) => !!f && String(f.profileType || 'isolated').startsWith('isolated');

  function build(f, res, opts) {
    const select = global.document && document.getElementById('footing-sheet-bg');
    const bg = (opts && opts.bg) || (select && select.value) || 'transparent';
    let themeDark = false;
    if (!(opts && opts.exporting) && global.getComputedStyle && global.document) {
      const hex = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim().replace('#', ''), 16);
      themeDark = Number.isFinite(hex) && (((hex >> 16) & 255) + ((hex >> 8) & 255) + (hex & 255)) / 3 < 128;
    }
    C = bg === 'black' || (bg === 'transparent' && themeDark) ? DARK : LIGHT;

    const g = f.geometry || {}, type = f.profileType || 'isolated-rectangular';
    const B = num(g.widthX, 1800), L = num(g.widthY, 2400), D = num(g.thickness, 500);
    const cx = num(g.columnX, 300), cy = num(g.columnY, 450), ex = num(g.columnOffsetX, 0), ey = num(g.columnOffsetY, 0);
    const cover = num(f.detailing && f.detailing.clearCover, 50);
    const rows = global.App.FootingBBS.build(f).rows;
    const bx = rows.find((r) => r.mark === 'F01'), by = rows.find((r) => r.mark === 'F02'), dw = rows.find((r) => r.mark === 'F05');
    const tag = (r) => `${r.mark}: ${r.quantity}-T${r.diameter} @ ${Math.round(r.spacing)} c/c`;

    // ---- plan ----
    const px = 800, py = 650, ox = px + B / 2, oy = py + L / 2;
    let s = rect(px, py, B, L, 'url(#fsConc)', 16);
    if (type === 'isolated-sloped') {
      const tw = Math.min(B, num(g.topWidthX, 600)), tl = Math.min(L, num(g.topWidthY, 600));
      const inner = [[ox - tw / 2, oy - tl / 2], [ox + tw / 2, oy - tl / 2], [ox + tw / 2, oy + tl / 2], [ox - tw / 2, oy + tl / 2]];
      s += path(inner, 7, C.ink, 'none', true);
      [[px, py], [px + B, py], [px + B, py + L], [px, py + L]].forEach((p, i) => { s += path([p, inner[i]], 7, C.ink); });
    }
    if (type === 'isolated-stepped') {
      const sw = Math.min(B, num(g.stepWidthX, 1500)), sl = Math.min(L, num(g.stepWidthY, 1500));
      s += rect(ox - sw / 2, oy - sl / 2, sw, sl, 'none', 8);
    }
    for (let i = 0; i < bx.quantity; i++) { const y = py + L - cover - i * bx.spacing; s += path([[px + cover, y], [px + B - cover, y]], bx.diameter, C.x); }
    for (let i = 0; i < by.quantity; i++) { const x = px + cover + i * by.spacing; s += path([[x, py + cover], [x, py + L - cover]], by.diameter, C.y); }
    s += rect(ox + ex - cx / 2, oy - ey - cy / 2, cx, cy, 'url(#fsHatch)', 18);
    s += path([[px - 220, oy], [px + B + 220, oy]], 6, C.dim, 'none', false, 'stroke-dasharray="90 30 20 30"');
    s += txt(px - 270, oy + 30, 'X', 100, 'middle', C.ink, true) + txt(px + B + 270, oy + 30, 'X', 100, 'middle', C.ink, true);
    s += hdim(px, px + B, py + L + 260, py + L, `B = ${B}`) + vdim(py, py + L, px - 450, px, `L = ${L}`);
    s += txt(ox, py - 250, tag(bx), 68, 'middle', C.x) + txt(ox, py - 140, tag(by), 68, 'middle', C.y);
    s += txt(ox, py + L + 520, `PLAN (bottom reinforcement), column ${cx} × ${cy}`, 90, 'middle', C.ink, true);

    // ---- section X-X ----
    const sx = px + B + 1300, mid = sx + B / 2, base = py + Math.max(L, D + 1500), top = base - D;
    const embed = num(f.soil && f.soil.embedmentDepth, num(g.embedmentDepth, 1500) / 1000) * 1000;
    const edge = type === 'isolated-sloped' ? Math.min(D, num(g.edgeThickness, 250)) : D;
    let outline = [[sx, base], [sx + B, base], [sx + B, top], [sx, top]];
    if (type === 'isolated-sloped') {
      const tw = Math.min(B, num(g.topWidthX, 600));
      outline = [[sx, base], [sx + B, base], [sx + B, base - edge], [mid + tw / 2, top], [mid - tw / 2, top], [sx, base - edge]];
    }
    if (type === 'isolated-stepped') {
      const sw = Math.min(B, num(g.stepWidthX, 1500)), t = Math.min(D, num(g.stepThickness, 250));
      outline = [[sx, base], [sx + B, base], [sx + B, top + t], [mid + sw / 2, top + t], [mid + sw / 2, top], [mid - sw / 2, top], [mid - sw / 2, top + t], [sx, top + t]];
    }
    s += path(outline, 18, C.ink, 'url(#fsConc)', true);
    s += rect(sx - 100, base, B + 200, 100, 'url(#fsHatch)', 6) + txt(sx + B + 130, base + 90, 'PCC 100', 60, 'start');
    const cl = mid + ex - cx / 2, colTop = top - 800;
    s += path([[cl, top], [cl, colTop], [cl + cx * 0.4, colTop], [cl + cx * 0.5, colTop - 70], [cl + cx * 0.6, colTop + 70], [cl + cx * 0.7, colTop], [cl + cx, colTop], [cl + cx, top]], 14, C.ink);
    const yx = base - cover - bx.diameter / 2, hook = Math.min(bx.hookAllowance, Math.max(0, edge - 2 * cover - bx.diameter));
    s += path([[sx + cover, yx - hook], [sx + cover, yx], [sx + B - cover, yx], [sx + B - cover, yx - hook]], Math.max(14, bx.diameter), C.x);
    const yy = yx - (bx.diameter + by.diameter) / 2;
    for (let i = 0; i < by.quantity; i++) s += dot(sx + cover + i * by.spacing, yy, Math.max(11, by.diameter / 2 + 3), C.y);
    if (dw) {
      const low = yy - by.diameter, inset = cover + dw.diameter;
      [[cl + inset, -1], [cl + cx - inset, 1]].forEach(([x, dir]) => { s += path([[x + dir * 250, low], [x, low], [x, colTop + 40]], Math.max(14, dw.diameter), C.st); });
      s += txt(cl + cx + 80, colTop + 200, `${dw.mark}: ${dw.quantity}-T${dw.diameter} starters`, 68, 'start', C.st);
    }
    const ground = base - embed;
    s += path([[sx - 500, ground], [cl, ground]], 8, C.ink) + path([[cl + cx, ground], [sx + B + 500, ground]], 8, C.ink) + txt(sx - 500, ground - 35, 'G.L.', 68, 'start');
    s += hdim(sx, sx + B, base + 360, base + 100, `B = ${B}`) + vdim(top, base, sx - 250, sx, `D = ${D}`) + vdim(ground, base, sx - 560, sx, `depth ${Math.round(embed)}`);
    if (edge < D) s += vdim(base - edge, base, sx + B + 560, sx + B, `edge ${edge}`);
    s += txt(mid, base + 620, `SECTION X-X, clear cover ${cover}`, 90, 'middle', C.ink, true);

    // ---- bar table ----
    const tableY = Math.max(py + L + 520, base + 620) + 260, cols = [800, 1300, 2900, 3500, 4100, 4900];
    let y = tableY;
    [['Mark', 'Description', 'Dia', 'Nos', 'Cut length', 'Weight kg']].concat(rows.map((r) => [r.mark, r.label, r.diameter, r.quantity, Math.round(r.cutLength), r.weight.toFixed(1)])).forEach((r, i) => {
      r.forEach((v, k) => { s += txt(cols[k], y, v, 70, 'start', C.ink, i === 0); });
      s += path([[800, y + 40], [5500, y + 40]], 4, C.hatch);
      y += 120;
    });
    s += txt(800, y + 80, 'Cut lengths are preliminary. Verify hooks, anchorage and starter lengths before construction. All dimensions in mm.', 62, 'start');

    const W = Math.round(Math.max(sx + B + 900, 5900)), H = Math.round(y + 250);
    s = txt(300, 220, `${f.name}: ISOLATED FOOTING, ${f.materials.concreteGrade} / ${f.materials.steelGrade}`, 120, 'start', C.ink, true) + s;
    const paper = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : 'none';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 0.1}" height="${H * 0.1}" viewBox="0 0 ${W} ${H}" font-family="Arial,Helvetica,sans-serif"><defs><pattern id="fsConc" width="150" height="150" patternUnits="userSpaceOnUse"><path d="M25 40l28 8-18 22zM100 105l30-10-6 28z" fill="none" stroke="${C.hatch}" stroke-width="3"/><circle cx="105" cy="30" r="5" fill="${C.hatch}"/><circle cx="55" cy="120" r="4" fill="${C.hatch}"/></pattern><pattern id="fsHatch" width="60" height="60" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V60" stroke="${C.hatch}" stroke-width="7"/></pattern></defs><rect width="${W}" height="${H}" fill="${paper}"/>${s}</svg>`;
  }

  global.App = global.App || {};
  global.App.FootingSheet = { build, supports };
})(window);
