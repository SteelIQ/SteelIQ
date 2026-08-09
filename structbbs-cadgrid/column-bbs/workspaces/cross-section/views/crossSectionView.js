/**
 * CrossSectionView — workspaces/cross-section/views/crossSectionView.js
 * -----------------------------------------------------------------------
 * Pure drawing: given a column, returns a complete detached <svg> of its
 * cross-section (concrete outline, cover/tie lines, every bar at true
 * scale and diameter-color, dimension lines, centroid, spacing callouts,
 * bar-mark leaders). No pan/zoom, no drag state, no App.state writes —
 * this file only knows how to turn column data into pixels.
 *
 * That separation is what makes it reusable for three different callers
 * with three different needs, all already in the app:
 *   - the live interactive canvas       (workspaces/cross-section/canvas.js)
 *   - a detached static image for PDF   (Calc export via Canvas.getColumnPngDataUrl)
 *   - the HUD's direct SVG/PNG export   (same build(), interactive:false)
 *
 * Interactivity is deliberately NOT built in here. A caller that wants
 * bars to be draggable/hoverable passes `onBarElement(wrapEl, bar)` in
 * opts — this view calls that once per bar right after building its
 * DOM group, and the caller (the orchestrator, which owns drag state)
 * attaches whatever listeners it wants. The view itself never attaches
 * an event listener, so a future view (elevation, a rebar detail zoom,
 * a print-only view) can reuse every drawing helper below without
 * inheriting this view's specific interaction model.
 *
 * Add a new view by creating a sibling file here (e.g. elevationView.js)
 * exposing its own `App.Views.<Name>.build(col, opts)` — it does not
 * need to touch this file or canvas.js's pan/zoom/HUD code at all.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;

  // 1mm = 0.42px before user zoom — big enough that 8-40mm bars stay
  // legible. Exported so the orchestrator (canvas.js) and the CAD grid
  // sync use the exact same mm-to-px scale as this drawing.
  const MM_TO_PX = 0.42;

  const BAR_COLOR_KEYS = [8, 10, 12, 16, 20, 25, 32, 40];
  function nearestBarColorKey(d) {
    return BAR_COLOR_KEYS.reduce((best, k) => Math.abs(k - d) < Math.abs(best - d) ? k : best, BAR_COLOR_KEYS[0]);
  }

  // -------------------------------------------------------------- svg helpers

  function svg(tag, attrs) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach((k) => el.setAttribute(k, attrs[k]));
    return el;
  }

  function poly(vertices, attrs) {
    const pts = vertices.map((v) => `${(v.x * MM_TO_PX).toFixed(2)},${(v.y * MM_TO_PX).toFixed(2)}`).join(' ');
    return svg('polygon', Object.assign({ points: pts }, attrs));
  }

  function boundsOf(vertices) {
    const xs = vertices.map((v) => v.x), ys = vertices.map((v) => v.y);
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }

  function circleAt(group, cx, cy, r, attrs) {
    group.appendChild(svg('circle', Object.assign({ cx: cx * MM_TO_PX, cy: cy * MM_TO_PX, r: r * MM_TO_PX }, attrs)));
  }

  function addDim(group, x, y, length, text, vertical) {
    const g = svg('g', {});
    const a1 = vertical ? { x1: x - 4, y1: y, x2: x + 4, y2: y } : { x1: x, y1: y - 4, x2: x, y2: y + 4 };
    const a2 = vertical ? { x1: x - 4, y1: y + length, x2: x + 4, y2: y + length } : { x1: x + length, y1: y - 4, x2: x + length, y2: y + 4 };
    const main = vertical ? { x1: x, y1: y, x2: x, y2: y + length } : { x1: x, y1: y, x2: x + length, y2: y };
    [main, a1, a2].forEach((l) => g.appendChild(svg('line', Object.assign(l, { stroke: 'var(--annotate)', 'stroke-width': 1 }))));
    const t = svg('text', vertical
      ? { x: x + 10, y: y + length / 2, fill: 'var(--annotate)', 'font-size': 11, 'font-family': 'var(--font-mono)' }
      : { x: x + length / 2, y: y + 14, fill: 'var(--annotate)', 'font-size': 11, 'text-anchor': 'middle', 'font-family': 'var(--font-mono)' });
    t.textContent = text;
    g.appendChild(t);
    group.appendChild(g);
  }

  function addCentroid(group, cx, cy) {
    const g = svg('g', { stroke: 'var(--danger)', 'stroke-width': 1 });
    g.appendChild(svg('line', { x1: cx - 7, y1: cy, x2: cx + 7, y2: cy }));
    g.appendChild(svg('line', { x1: cx, y1: cy - 7, x2: cx, y2: cy + 7 }));
    group.appendChild(g);
  }

  // ------------------------------------------------------------------- build

  /**
   * Build a complete <svg> for a column.
   * opts:
   *   interactive     (bool, default true) — show selection ring / manual-
   *                   override tick styling; false for exports (no editing
   *                   history to flag on a static image).
   *   selectedBarKey  (string|null) — "<groupId>:<indexInGroup>" of the
   *                   currently-selected bar, drawn with an accent ring.
   *   onBarElement    (fn(wrapEl, bar)) — called once per bar right after
   *                   its <g> is built; the orchestrator uses this to wire
   *                   drag/hover listeners without this view knowing they
   *                   exist.
   * Returns { svgRoot, bars, widthPx, heightPx }.
   */
  function build(col, opts) {
    opts = opts || {};
    const interactive = opts.interactive !== false;
    const selectedBarKey = opts.selectedBarKey || null;
    const onBarElement = typeof opts.onBarElement === 'function' ? opts.onBarElement : null;

    const { outline, bars } = Geometry.resolveBars(col);
    const centroid = Geometry.polygonCentroid(outline.vertices);
    const cover = col.geometry.clearCover || 40;
    if (global.App.ColumnModel && global.App.ColumnModel.normalizeTies) global.App.ColumnModel.normalizeTies(col);
    const ties = Array.isArray(col.ties) ? col.ties : [];
    const mainConfig = ties.find((c) => (c.legs || []).some((l) => l.role === 'main'));
    const tieDia = (mainConfig && mainConfig.diameter) || 8;

    const bbox = boundsOf(outline.vertices);
    const svgW = (bbox.w * MM_TO_PX) + 240;
    const svgH = (bbox.h * MM_TO_PX) + 220;
    const svgRoot = svg('svg', { width: svgW, height: svgH, style: 'overflow:visible;' });
    const group = svg('g', { transform: 'translate(40,40)' });

    // --- Concrete outline + cover line ----------------------------------
    if (outline.isCircle) {
      const r = outline.circle.r;
      circleAt(group, r, r, r, { fill: 'var(--bg-panel-alt)', stroke: 'var(--text-primary)', 'stroke-width': 2 });
      circleAt(group, r, r, Math.max(0, r - cover), { fill: 'none', stroke: 'var(--annotate)', 'stroke-width': 1, 'stroke-dasharray': '4 3' });
    } else {
      group.appendChild(poly(outline.vertices, { fill: 'var(--bg-panel-alt)', stroke: 'var(--text-primary)', 'stroke-width': 2 }));
      group.appendChild(poly(Geometry.offsetPolygon(outline.vertices, Geometry.safeDepth(outline, cover)), { fill: 'none', stroke: 'var(--annotate)', 'stroke-width': 1, 'stroke-dasharray': '4 3' }));
    }

    // --- Tie legs: every main perimeter hoop + every cross-tie ---------
    // Each config can have its own diameter, so the "tie line" thickness/
    // depth is per-leg, not a single fixed value like before. A cross-tie
    // whose anchor bar no longer resolves (stale reference — calc.js
    // already surfaces this as a check) is skipped here too, silently in
    // THIS view since the check list is where it belongs, not a drawing
    // error.
    ties.forEach((config) => {
      const legDia = config.diameter || 8;
      (config.legs || []).forEach((leg) => {
        if (leg.role === 'main') {
          if (outline.isCircle) {
            const r = outline.circle.r;
            circleAt(group, r, r, Math.max(0, r - cover - legDia / 2), { fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.2 });
          } else {
            group.appendChild(poly(Geometry.offsetPolygon(outline.vertices, Geometry.safeDepth(outline, cover + legDia / 2)), { fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.2 }));
          }
        } else if (leg.role === 'cross') {
          const a = Geometry.resolveTieAnchor(bars, leg.anchorA);
          const b = Geometry.resolveTieAnchor(bars, leg.anchorB);
          if (!a || !b) return; // stale — skip drawing, calc.js's check list already flags it
          const x1 = a.x * MM_TO_PX, y1 = a.y * MM_TO_PX, x2 = b.x * MM_TO_PX, y2 = b.y * MM_TO_PX;
          group.appendChild(svg('line', {
            x1, y1, x2, y2, stroke: 'var(--warning)', 'stroke-width': 1.4, 'stroke-dasharray': '3 2',
          }));
          // small perpendicular hook ticks at each end, standard cross-
          // tie drafting convention
          const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
          const px = -dy / len, py = dx / len; // perpendicular unit vector
          [[x1, y1], [x2, y2]].forEach(([hx, hy]) => {
            group.appendChild(svg('line', { x1: hx - px * 4, y1: hy - py * 4, x2: hx + px * 4, y2: hy + py * 4, stroke: 'var(--warning)', 'stroke-width': 1.4 }));
          });
        }
      });
    });

    // --- Overall dimensions --------------------------------------------
    if (outline.isCircle) {
      addDim(group, 0, bbox.h * MM_TO_PX + 26, bbox.w * MM_TO_PX, `⌀ ${col.geometry.diameter} mm`);
    } else {
      addDim(group, 0, bbox.h * MM_TO_PX + 26, bbox.w * MM_TO_PX, `${Math.round(bbox.w)} mm`);
      addDim(group, bbox.w * MM_TO_PX + 26, 0, bbox.h * MM_TO_PX, `${Math.round(bbox.h)} mm`, true);
    }

    // --- Centroid --------------------------------------------------------
    addCentroid(group, centroid.x * MM_TO_PX, centroid.y * MM_TO_PX);

    // --- Bars -------------------------------------------------------------
    const barsLayer = svg('g', { id: 'bars-layer' });
    bars.forEach((bar) => {
      const key = `${bar.groupId}:${bar.indexInGroup}`;
      const px = bar.x * MM_TO_PX, py = bar.y * MM_TO_PX;
      const r = Math.max(2.4, (bar.diameter / 2) * MM_TO_PX);
      const colorKey = nearestBarColorKey(bar.diameter);
      const isSelected = interactive && key === selectedBarKey;

      const wrap = svg('g', { 'data-bar-key': key, style: interactive ? 'cursor:grab;' : '' });
      wrap.appendChild(svg('circle', { cx: px, cy: py, r: r + 5, fill: 'transparent' }));
      wrap.appendChild(svg('circle', {
        cx: px, cy: py, r,
        fill: `var(--bar-${colorKey})`,
        stroke: isSelected ? 'var(--accent)' : 'var(--bg-canvas)',
        'stroke-width': isSelected ? 2.5 : 1,
      }));
      if (isSelected) {
        wrap.appendChild(svg('circle', { cx: px, cy: py, r: r + 4, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '3 2' }));
      }
      if (bar.manual && interactive) {
        // small square tick = "hand-placed, not auto" — same honesty pattern
        // used elsewhere in the app for what's automatic vs overridden.
        // Only shown on the live canvas — a static export image doesn't
        // need to flag editing history.
        wrap.appendChild(svg('rect', { x: px - r - 6, y: py - r - 6, width: 4, height: 4, fill: 'var(--warning)' }));
      }
      if (onBarElement) onBarElement(wrap, bar);
      barsLayer.appendChild(wrap);
    });
    group.appendChild(barsLayer);

    // --- Spacing annotation (first gap per group, to avoid clutter) -----
    const seenGroup = new Set();
    bars.forEach((bar) => {
      if (bar.spacingToNext == null || seenGroup.has(bar.groupId)) return;
      seenGroup.add(bar.groupId);
      const groupBars = bars.filter((b) => b.groupId === bar.groupId);
      const nextBar = groupBars[bar.indexInGroup + 1];
      if (!nextBar) return;
      const mx = ((bar.x + nextBar.x) / 2) * MM_TO_PX;
      const my = ((bar.y + nextBar.y) / 2) * MM_TO_PX;
      const t = svg('text', { x: mx, y: my - 6, 'font-size': 9.5, fill: 'var(--annotate)', 'text-anchor': 'middle', 'font-family': 'var(--font-mono)' });
      t.textContent = `${bar.spacingToNext}`;
      group.appendChild(t);
    });

    // --- Bar-mark leader lines + badges (first bar of each group) -------
    const markedGroups = new Set();
    bars.forEach((bar) => {
      if (markedGroups.has(bar.groupId)) return;
      markedGroups.add(bar.groupId);
      const dx = bar.x - centroid.x, dy = bar.y - centroid.y;
      const len = Math.hypot(dx, dy) || 1;
      const dir = { x: dx / len, y: dy / len };
      const barR = Math.max(2.4, (bar.diameter / 2) * MM_TO_PX);
      const startX = bar.x * MM_TO_PX + dir.x * barR;
      const startY = bar.y * MM_TO_PX + dir.y * barR;
      const endX = startX + dir.x * 20;
      const endY = startY + dir.y * 20;

      group.appendChild(svg('line', { x1: startX, y1: startY, x2: endX, y2: endY, stroke: 'var(--annotate)', 'stroke-width': 1 }));
      group.appendChild(svg('circle', { cx: endX, cy: endY, r: 9, fill: 'var(--bg-panel)', stroke: 'var(--annotate)', 'stroke-width': 1.2 }));
      const markText = svg('text', { x: endX, y: endY + 3.5, 'font-size': 10, fill: 'var(--annotate)', 'text-anchor': 'middle', 'font-weight': 700, 'font-family': 'var(--font-mono)' });
      markText.textContent = bar.markNumber;
      group.appendChild(markText);
    });

    // --- Title ------------------------------------------------------------
    const title = svg('text', { x: 0, y: -18, fill: 'var(--text-primary)', 'font-size': 14, 'font-weight': 700, 'font-family': 'var(--font-mono)' });
    title.textContent = `${col.name} — ${global.App.ColumnTypes[col.type].label} cross-section`;
    group.appendChild(title);

    svgRoot.appendChild(group);
    return { svgRoot, bars, widthPx: svgW, heightPx: svgH };
  }

  global.App = global.App || {};
  global.App.Views = global.App.Views || {};
  global.App.Views.CrossSection = { build, MM_TO_PX, nearestBarColorKey, boundsOf };
})(window);
