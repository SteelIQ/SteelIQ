/**
 * LoadAnalysisView — workspaces/load-analysis/views/loadAnalysisView.js
 * -----------------------------------------------------------------------
 * Pure drawing, same contract as views/crossSectionView.js: given a column
 * plus one factored combination, returns a detached <svg>. No state
 * reads/writes, no pan/zoom, no drag — loadAnalysisPanel.js (the
 * orchestrator) owns picking which combination to show and re-calling
 * build() when the person changes it.
 *
 * Two panels side by side, matching the reference layout:
 *   LEFT  — schematic elevation: support symbols (fixed/pinned/free per
 *           column.member's restraint types), the column shaft, a P
 *           arrow, curved Mx/My glyphs, and the L / effective-length
 *           annotation.
 *   RIGHT — the actual cross-section outline with an indicative combined-
 *           stress reading at each corner of its bounding box.
 *
 * STRESS DISCLOSURE (read before trusting these numbers as a design
 * check): the right-hand panel's σ values are a simple elastic combined-
 * stress estimate — σ = Pu/A ± Mux·y/Ix ± Muy·x/Iy at the bounding-box
 * corners — for quick visual intuition about which corner is most
 * compressed/tensioned. It is NOT the actual LSM code check; the real
 * pass/fail lives in Interaction.biaxialCheck() (Phase D) and is shown in
 * the stat cards and checks list next to this drawing, not in this
 * picture. Mixing those two up is an easy mistake, so this view labels
 * itself "indicative" rather than "capacity."
 *
 * This is deliberately a schematic, not a to-scale CAD drawing (unlike
 * crossSectionView.js) — there is no meaningful single mm-to-px scale for
 * "clear height" and "section depth" to share in one elevation, so pan/
 * zoom via libs/cadViewport.js isn't wired in here. If that's wanted
 * later (e.g. a multi-storey elevation), it's a straightforward addition
 * on top of this file's build() output, same as canvas.js layers
 * interaction onto crossSectionView.js's output today.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;

  function svg(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach((k) => el.setAttribute(k, attrs[k]));
    return el;
  }

  function text(x, y, str, attrs) {
    const t = svg('text', Object.assign({ x, y, 'font-family': 'var(--font-mono)' }, attrs));
    t.textContent = str;
    return t;
  }

  function restraintGlyph(x, y, w, restraintType, atTop) {
    const g = svg('g', {});
    const dir = atTop ? -1 : 1;
    if (restraintType === 'fixed') {
      g.appendChild(svg('line', { x1: x - w / 2, y1: y, x2: x + w / 2, y2: y, stroke: 'var(--text-secondary)', 'stroke-width': 2 }));
      for (let i = -3; i <= 3; i++) {
        const hx = x + i * (w / 7);
        g.appendChild(svg('line', { x1: hx, y1: y, x2: hx - 5, y2: y + 8 * dir, stroke: 'var(--text-muted)', 'stroke-width': 1 }));
      }
    } else if (restraintType === 'pinned') {
      const s = 9;
      g.appendChild(svg('polygon', { points: `${x},${y} ${x - s},${y + s * dir} ${x + s},${y + s * dir}`, fill: 'none', stroke: 'var(--text-secondary)', 'stroke-width': 1.6 }));
      g.appendChild(svg('line', { x1: x - w / 2, y1: y + s * dir, x2: x + w / 2, y2: y + s * dir, stroke: 'var(--text-muted)', 'stroke-width': 1 }));
    } else if (restraintType === 'sway-fixed') {
      g.appendChild(svg('line', { x1: x - w / 2, y1: y, x2: x + w / 2, y2: y, stroke: 'var(--text-secondary)', 'stroke-width': 2, 'stroke-dasharray': '5 3' }));
      g.appendChild(text(x, y + 14 * dir, '⇄ sway', { 'font-size': 8, fill: 'var(--text-muted)', 'text-anchor': 'middle' }));
    } else {
      g.appendChild(text(x, y + 12 * dir, 'free', { 'font-size': 8, fill: 'var(--text-muted)', 'text-anchor': 'middle' }));
    }
    return g;
  }

  function arrow(x1, y1, x2, y2, attrs) {
    const g = svg('g', {});
    g.appendChild(svg('line', Object.assign({ x1, y1, x2, y2 }, attrs)));
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 7;
    [angle - 0.5, angle + 0.5].forEach((a) => {
      g.appendChild(svg('line', Object.assign({
        x1: x2, y1: y2, x2: x2 - headLen * Math.cos(a), y2: y2 - headLen * Math.sin(a),
      }, attrs)));
    });
    return g;
  }

  function curvedMomentGlyph(cx, cy, r, label, color) {
    const g = svg('g', {});
    g.appendChild(svg('path', {
      d: `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy}`,
      fill: 'none', stroke: color, 'stroke-width': 1.6,
    }));
    g.appendChild(svg('polygon', {
      points: `${cx + r},${cy} ${cx + r - 5},${cy - 6} ${cx + r + 5},${cy - 4}`,
      fill: color,
    }));
    g.appendChild(text(cx, cy + r + 13, label, { 'font-size': 9.5, fill: color, 'text-anchor': 'middle', 'font-weight': 700 }));
    return g;
  }

  // ---------------------------------------------------------- elevation panel

  function buildElevation(col, combo, memberSummary, panelW, panelH) {
    const g = svg('g', {});
    const shaftH = panelH - 90;
    const shaftTop = 40, shaftBottom = shaftTop + shaftH;
    const shaftW = 46;
    const cx = panelW / 2;

    g.appendChild(text(cx, 18, 'LOAD DIAGRAM', { 'font-size': 10, fill: 'var(--text-muted)', 'text-anchor': 'middle', 'letter-spacing': '0.06em' }));

    // supports
    g.appendChild(restraintGlyph(cx, shaftTop, shaftW + 16, col.member.topRestraintX, true));
    g.appendChild(restraintGlyph(cx, shaftBottom, shaftW + 16, col.member.bottomRestraintX, false));

    // shaft
    g.appendChild(svg('rect', {
      x: cx - shaftW / 2, y: shaftTop, width: shaftW, height: shaftH,
      fill: 'var(--bg-panel-alt)', stroke: 'var(--text-primary)', 'stroke-width': 1.6,
    }));

    // P arrow into the top
    g.appendChild(arrow(cx, shaftTop - 26, cx, shaftTop - 2, { stroke: 'var(--danger)', 'stroke-width': 2 }));
    g.appendChild(text(cx + 10, shaftTop - 14, `P = ${(combo.Pu / 1000).toFixed(0)} kN`, { 'font-size': 10, fill: 'var(--danger)', 'font-weight': 700 }));

    // Mx / My curved glyphs at mid-height
    const midY = shaftTop + shaftH * 0.38;
    g.appendChild(curvedMomentGlyph(cx - shaftW / 2 - 26, midY, 14, `Mx=${(combo.Mux / 1e6).toFixed(1)} kNm`, 'var(--annotate)'));
    g.appendChild(curvedMomentGlyph(cx + shaftW / 2 + 26, midY + 34, 14, `My=${(combo.Muy / 1e6).toFixed(1)} kNm`, 'var(--accent)'));

    // L / effective length dimension line, left side
    const dimX = cx - shaftW / 2 - 60;
    g.appendChild(svg('line', { x1: dimX, y1: shaftTop, x2: dimX, y2: shaftBottom, stroke: 'var(--text-muted)', 'stroke-width': 1 }));
    [shaftTop, shaftBottom].forEach((y) => g.appendChild(svg('line', { x1: dimX - 4, y1: y, x2: dimX + 4, y2: y, stroke: 'var(--text-muted)', 'stroke-width': 1 })));
    g.appendChild(text(dimX - 8, shaftTop + shaftH / 2, `L = ${Math.round(col.member.unsupportedLengthX)} mm`, { 'font-size': 9, fill: 'var(--text-muted)', 'text-anchor': 'end', transform: `rotate(-90 ${dimX - 8} ${shaftTop + shaftH / 2})` }));

    // bottom label: restraint condition + slenderness
    const restraintLabel = `${col.member.bottomRestraintX} – ${col.member.topRestraintX}`;
    g.appendChild(text(cx, shaftBottom + 46, restraintLabel, { 'font-size': 9.5, fill: 'var(--text-secondary)', 'text-anchor': 'middle' }));
    g.appendChild(text(cx, shaftBottom + 58, `k = ${memberSummary.x.k.toFixed(2)}  ·  slenderness ${memberSummary.x.slenderness.toFixed(1)} (${memberSummary.x.slenderness > 12 ? 'slender' : 'short'})`, { 'font-size': 8.5, fill: 'var(--text-muted)', 'text-anchor': 'middle' }));

    return g;
  }

  // --------------------------------------------------------- stress panel

  function buildStressPanel(col, combo, sectionGeo, panelW, panelH) {
    const g = svg('g', {});
    g.appendChild(text(panelW / 2, 18, 'CROSS-SECTION STRESS (indicative)', { 'font-size': 10, fill: 'var(--text-muted)', 'text-anchor': 'middle', 'letter-spacing': '0.04em' }));

    const outline = Geometry.buildOutline(col);
    const xs = outline.vertices.map((v) => v.x), ys = outline.vertices.map((v) => v.y);
    const w0 = Math.max(...xs) - Math.min(...xs), h0 = Math.max(...ys) - Math.min(...ys);
    const boxW = panelW * 0.5, boxH = panelH * 0.42;
    const scale = Math.min(boxW / w0, boxH / h0);
    const drawW = w0 * scale, drawH = h0 * scale;
    const ox = (panelW - drawW) / 2, oy = 60;
    const minX = Math.min(...xs), minY = Math.min(...ys);

    const pts = outline.vertices.map((v) => `${ox + (v.x - minX) * scale},${oy + (v.y - minY) * scale}`).join(' ');
    g.appendChild(svg('polygon', { points: pts, fill: 'var(--bg-panel-alt)', stroke: 'var(--text-primary)', 'stroke-width': 1.6 }));

    // Indicative combined stress at the four bounding-box corners.
    // sigma = Pu/A + Mux*(y-yc)/Ix + Muy*(x-xc)/Iy — see module header.
    const A = sectionGeo.area, Ix = sectionGeo.Ix, Iy = sectionGeo.Iy;
    const cxSec = sectionGeo.centroid.x, cySec = sectionGeo.centroid.y;
    const corners = [
      { x: Math.min(...xs), y: Math.min(...ys), label: 'top-left' },
      { x: Math.max(...xs), y: Math.min(...ys), label: 'top-right' },
      { x: Math.min(...xs), y: Math.max(...ys), label: 'bottom-left' },
      { x: Math.max(...xs), y: Math.max(...ys), label: 'bottom-right' },
    ];
    const sigmas = corners.map((c) => {
      const sigma = combo.Pu / A + (combo.Mux * (c.y - cySec)) / Ix + (combo.Muy * (c.x - cxSec)) / Iy;
      return { ...c, sigma };
    });
    const sigmaMax = Math.max(...sigmas.map((s) => s.sigma));
    const sigmaMin = Math.min(...sigmas.map((s) => s.sigma));

    sigmas.forEach((s) => {
      const px = ox + (s.x - minX) * scale, py = oy + (s.y - minY) * scale;
      const isMax = s.sigma === sigmaMax;
      g.appendChild(svg('circle', { cx: px, cy: py, r: 3, fill: isMax ? 'var(--danger)' : 'var(--annotate)' }));
    });

    g.appendChild(text(ox + drawW + 10, oy + 8, `σmax ${sigmaMax.toFixed(2)} MPa`, { 'font-size': 10, fill: 'var(--danger)', 'font-weight': 700 }));
    g.appendChild(text(ox + drawW + 10, oy + 22, `σmin ${sigmaMin.toFixed(2)} MPa`, { 'font-size': 10, fill: 'var(--annotate)', 'font-weight': 700 }));

    const allCompression = sigmaMin >= 0;
    g.appendChild(text(panelW / 2, oy + drawH + 30, allCompression ? 'entire section in compression' : 'section has a tension zone', { 'font-size': 9, fill: 'var(--text-muted)', 'text-anchor': 'middle' }));

    return g;
  }

  // --------------------------------------------------------------- build

  /**
   * opts.combo: { label, Pu, Mux, Muy, Vux, Vuy, Tu } — one factored
   * combination, as produced by App.Loads.allCombinations().results[i].
   * opts.memberSummary: App.MemberConditions.memberSummary(col) result.
   */
  function build(col, opts) {
    opts = opts || {};
    const combo = opts.combo;
    const memberSummary = opts.memberSummary || global.App.MemberConditions.memberSummary(col);
    const sectionGeo = global.App.SectionProperties.sectionGeometry(col);

    const panelW = 340, panelH = 340, gap = 20;
    const totalW = panelW * 2 + gap, totalH = panelH;
    const svgRoot = svg('svg', { width: totalW, height: totalH, style: 'overflow:visible;' });

    const left = svg('g', { transform: 'translate(0,0)' });
    left.appendChild(buildElevation(col, combo, memberSummary, panelW, panelH));
    svgRoot.appendChild(left);

    const divider = svg('line', { x1: panelW + gap / 2, y1: 10, x2: panelW + gap / 2, y2: totalH - 10, stroke: 'var(--border)', 'stroke-width': 1 });
    svgRoot.appendChild(divider);

    const right = svg('g', { transform: `translate(${panelW + gap},0)` });
    right.appendChild(buildStressPanel(col, combo, sectionGeo, panelW, panelH));
    svgRoot.appendChild(right);

    return { svgRoot, widthPx: totalW, heightPx: totalH };
  }

  global.App = global.App || {};
  global.App.Views = global.App.Views || {};
  global.App.Views.LoadAnalysis = { build };
})(window);
