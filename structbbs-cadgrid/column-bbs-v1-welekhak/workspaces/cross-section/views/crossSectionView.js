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
 *
 * -------------------------------------------------------------------
 * VISUAL UPGRADE (this revision): concrete hatch fill, rounded tie
 * corners with a drawn hook tail, hook-style cross-tie ends, a full
 * per-gap bar-spacing dimension chain, and a cover leader — all built
 * from data this module already had (or that Geometry/SectionProperties
 * already compute).
 *
 * TIE-AUTHORING SCHEMA (this revision): every tie now carries its own
 * real hook data (see column.js) — `hooks[].angle`, `.side`, `.length`
 * — plus, for a cross-tie, an explicit `path[]` of the bars it runs
 * through. This view draws exactly that data; `pickHookEdgeIndex()`
 * below is the one remaining heuristic, and it only decides WHICH EDGE
 * of a main hoop carries the drawn hook tail (a main hoop's path is
 * implicitly the whole perimeter — there's no stored "which corner" to
 * read instead). Everything about the hook itself (angle, which side it
 * bends toward, its length, cross-tie end order) is real per-tie data.
 */
(function (global) {
  'use strict';

  const Geometry = global.App.Geometry;
  const DevLap = global.App.DevLap;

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

  // ------------------------------------------------------- vector micro-helpers
  // (px space) — kept tiny and local; this file has no other geometry math
  // beyond what Geometry already exports, so these stay private to drawing
  // concerns only (corner rounding, hook stub direction).

  function vsub(a, b) { return { x: a.x - b.x, y: a.y - b.y }; }
  function vadd(a, b) { return { x: a.x + b.x, y: a.y + b.y }; }
  function vscale(a, s) { return { x: a.x * s, y: a.y * s }; }
  function vlen(a) { return Math.hypot(a.x, a.y) || 1; }
  function vnorm(a) { const l = vlen(a); return { x: a.x / l, y: a.y / l }; }
  function vdist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  /**
   * A polygon path (px space, already-converted points) with every corner
   * softened by a quadratic-bezier "corner cut" of radius rPx — visually
   * a rounded corner, without needing true arc-sweep direction (which
   * would have to know convex vs. concave per corner for L/T shapes).
   * This is what makes the tie ring read as bent rebar instead of a
   * machined steel frame.
   */
  function roundedPolyPathPx(pointsPx, rPx) {
    const n = pointsPx.length;
    if (n < 3) return '';
    let d = '';
    for (let i = 0; i < n; i++) {
      const prev = pointsPx[(i - 1 + n) % n];
      const cur = pointsPx[i];
      const next = pointsPx[(i + 1) % n];
      const toPrev = vnorm(vsub(prev, cur));
      const toNext = vnorm(vsub(next, cur));
      const rr = Math.max(0, Math.min(rPx, vdist(prev, cur) * 0.4, vdist(cur, next) * 0.4));
      const p1 = vadd(cur, vscale(toPrev, rr));
      const p2 = vadd(cur, vscale(toNext, rr));
      d += (i === 0 ? `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} ` : `L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} `);
      d += `Q ${cur.x.toFixed(2)} ${cur.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} `;
    }
    return d + 'Z';
  }

  /** Pick which edge gets the drawn hook tail: the longest edge, so the
   *  hook sits on a real, visually stable face rather than an arbitrary
   *  short one. Placeholder heuristic — swap for a real hookCorner field
   *  once the tie-authoring schema lands (see file header). */
  function pickHookEdgeIndex(verticesMm) {
    const n = verticesMm.length;
    let bestIdx = 0, bestLen = -1;
    for (let i = 0; i < n; i++) {
      const a = verticesMm[i], b = verticesMm[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len > bestLen) { bestLen = len; bestIdx = i; }
    }
    return bestIdx;
  }

  /** Short bent hook tail at the MIDPOINT of a ring edge (deliberately not
   *  a corner — corners are already busy with bar-mark leaders/badges, and
   *  real detailing usually laps a tie's free ends away from a corner
   *  anyway, not through it). A small kink along the edge, then a kick
   *  at the given hook angle — outward (away from the section centroid)
   *  by default, or inward when `inward` is true (the tie's real
   *  `hooks[0].side === 'inward'`). Drawn ON TOP of the closed ring (so
   *  the ring stays a simple closed path) — a purely additive glyph, not
   *  a literal open/closed polygon edit. */
  function addTieHookAtEdgeMid(group, verticesPx, edgeIdx, hookAngleDeg, tailLenPx, strokeAttrs, centroidPx, inward) {
    const n = verticesPx.length;
    const a = verticesPx[edgeIdx];
    const b = verticesPx[(edgeIdx + 1) % n];
    const mid = vscale(vadd(a, b), 0.5);
    const edgeDir = vnorm(vsub(b, a));
    const radial = vnorm(vsub(mid, centroidPx));
    const facing = inward ? vscale(radial, -1) : radial;
    const rad = ((180 - hookAngleDeg) * Math.PI) / 180;
    const kick = {
      x: edgeDir.x * Math.cos(rad) - facing.x * Math.sin(rad),
      y: edgeDir.y * Math.cos(rad) - facing.y * Math.sin(rad),
    };
    const start = vadd(mid, vscale(edgeDir, tailLenPx * 0.7));
    const tip = vadd(start, vscale(vnorm(kick), tailLenPx));
    group.appendChild(svg('path', Object.assign({
      d: `M ${mid.x.toFixed(2)} ${mid.y.toFixed(2)} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} L ${tip.x.toFixed(2)} ${tip.y.toFixed(2)}`,
      fill: 'none',
    }, strokeAttrs)));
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

  /** Small in-line dimension between two adjacent points (px), used for
   *  the per-gap bar-spacing chain — arrows + a label sitting just off the
   *  midpoint, offset perpendicular to the gap so it never overlaps the
   *  bars themselves. */
  function addGapDim(group, p1, p2, label, offsetPx) {
    const dir = vnorm(vsub(p2, p1));
    const perp = { x: -dir.y, y: dir.x };
    const o1 = vadd(p1, vscale(perp, offsetPx));
    const o2 = vadd(p2, vscale(perp, offsetPx));
    const g = svg('g', {});
    g.appendChild(svg('line', { x1: o1.x, y1: o1.y, x2: o2.x, y2: o2.y, stroke: 'var(--annotate)', 'stroke-width': 0.75 }));
    [[p1, o1], [p2, o2]].forEach(([p, o]) => {
      g.appendChild(svg('line', { x1: p.x, y1: p.y, x2: o.x, y2: o.y, stroke: 'var(--annotate)', 'stroke-width': 0.5, 'stroke-dasharray': '2 2' }));
    });
    const mid = vadd(o1, vscale(vsub(o2, o1), 0.5));
    const t = svg('text', {
      x: mid.x, y: mid.y - 3, fill: 'var(--annotate)', 'font-size': 9, 'text-anchor': 'middle', 'font-family': 'var(--font-mono)',
    });
    t.textContent = label;
    g.appendChild(t);
    group.appendChild(g);
  }

  function addCentroid(group, cx, cy) {
    const g = svg('g', { stroke: 'var(--danger)', 'stroke-width': 1 });
    g.appendChild(svg('line', { x1: cx - 7, y1: cy, x2: cx + 7, y2: cy }));
    g.appendChild(svg('line', { x1: cx, y1: cy - 7, x2: cx, y2: cy + 7 }));
    group.appendChild(g);
  }

  // -------------------------------------------------------------- defs / fills

  /** Concrete-in-section hatch + per-diameter bar gradients, scoped to a
   *  unique id prefix per drawing (multiple cross-sections can be on one
   *  page — e.g. the column list, or a PDF sheet — so ids must not
   *  collide). Returns the ids to fill with. */
  function buildDefs(svgRoot, idPrefix, diametersPresent) {
    const defs = svg('defs', {});

    const hatchId = `${idPrefix}-hatch`;
    const pattern = svg('pattern', {
      id: hatchId, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)',
    });
    pattern.appendChild(svg('rect', { width: 6, height: 6, fill: 'var(--bg-panel-alt)' }));
    pattern.appendChild(svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'var(--border)', 'stroke-width': 1, opacity: 0.55 }));
    defs.appendChild(pattern);

    const gradientIds = {};
    diametersPresent.forEach((d) => {
      const key = nearestBarColorKey(d);
      if (gradientIds[key]) return;
      const gid = `${idPrefix}-bar-${key}`;
      gradientIds[key] = gid;
      const grad = svg('radialGradient', { id: gid, cx: '35%', cy: '35%', r: '75%' });
      const stop1 = svg('stop', { offset: '0%' }); stop1.setAttribute('stop-color', 'white'); stop1.setAttribute('stop-opacity', '0.55');
      const stop2 = svg('stop', { offset: '35%' }); stop2.setAttribute('stop-color', `var(--bar-${key})`); stop2.setAttribute('stop-opacity', '1');
      const stop3 = svg('stop', { offset: '100%' }); stop3.setAttribute('stop-color', 'black'); stop3.setAttribute('stop-opacity', '0.28');
      [stop1, stop2, stop3].forEach((s) => grad.appendChild(s));
      defs.appendChild(grad);
    });

    svgRoot.appendChild(defs);
    return { hatchId, gradientIds };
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

    const { outline, bars, edgeMap } = Geometry.resolveBars(col);
    const centroid = Geometry.polygonCentroid(outline.vertices);
    const cover = col.geometry.clearCover || 40;
    if (global.App.ColumnModel && global.App.ColumnModel.normalizeTies) global.App.ColumnModel.normalizeTies(col);
    const ties = Array.isArray(col.ties) ? col.ties : [];
    const mainTie = ties.find((t) => t.role === 'main');
    const tieDia = (mainTie && mainTie.diameter) || 8;

    const bbox = boundsOf(outline.vertices);
    const svgW = (bbox.w * MM_TO_PX) + 240;
    const svgH = (bbox.h * MM_TO_PX) + 220;
    const svgRoot = svg('svg', { width: svgW, height: svgH, style: 'overflow:visible;' });

    const idPrefix = `xs-${col.id}`;
    const diametersPresent = bars.map((b) => b.diameter);
    if (tieDia) diametersPresent.push(tieDia);
    const { hatchId, gradientIds } = buildDefs(svgRoot, idPrefix, diametersPresent);

    const group = svg('g', { transform: 'translate(40,40)' });

    // --- Concrete outline (hatched section-cut fill) + cover line ------
    if (outline.isCircle) {
      const r = outline.circle.r;
      circleAt(group, r, r, r, { fill: `url(#${hatchId})`, stroke: 'var(--text-primary)', 'stroke-width': 2.5 });
      circleAt(group, r, r, Math.max(0, r - cover), { fill: 'none', stroke: 'var(--annotate)', 'stroke-width': 1, 'stroke-dasharray': '4 3' });
    } else {
      group.appendChild(poly(outline.vertices, { fill: `url(#${hatchId})`, stroke: 'var(--text-primary)', 'stroke-width': 2.5 }));
      group.appendChild(poly(Geometry.offsetPolygon(outline.vertices, Geometry.safeDepth(outline, cover)), { fill: 'none', stroke: 'var(--annotate)', 'stroke-width': 1, 'stroke-dasharray': '4 3' }));
    }

    // --- Ties: every main perimeter hoop + every cross-tie -------------
    // Each tie is now a standalone object with its own diameter and real
    // hook data (angle / side / length), so nothing here is a drawing
    // heuristic anymore except which EDGE a main hoop's hook tail sits
    // on (pickHookEdgeIndex — a main hoop has no stored "which corner",
    // its path is implicitly the whole perimeter). A cross-tie whose
    // path no longer resolves (stale anchor — group deleted or shrank)
    // is skipped here too, silently in THIS view since calc.js's check
    // list is where that warning belongs, not a drawing error.
    //
    // Corners are rounded (real ties bend around a finite radius, they
    // don't mitre like a machined frame).
    const centroidPx = { x: centroid.x * MM_TO_PX, y: centroid.y * MM_TO_PX };

    ties.forEach((tie) => {
      const tieDiaThis = tie.diameter || 8;
      const tieStroke = { fill: 'none', stroke: 'var(--text-muted)', 'stroke-width': 1.6 };

      if (tie.role === 'main') {
        const hook = (tie.hooks && tie.hooks[0]) || { angle: 135, side: 'outward' };
        const hookLenMm = DevLap ? DevLap.effectiveHookLength(hook, tieDiaThis) : tieDiaThis * 10;
        const hookLenPx = Math.max(7, hookLenMm * MM_TO_PX);
        const bendRadiusPx = Math.max(3, tieDiaThis * 2 * MM_TO_PX); // ~2x tie dia, standard minimum bend
        const inward = hook.side === 'inward';

        if (outline.isCircle) {
          const r = outline.circle.r;
          const ringR = Math.max(0, r - cover - tieDiaThis / 2);
          circleAt(group, r, r, ringR, tieStroke);
          // Hook tail on a circular tie: a short radial kick near the top
          // of the ring, drawn directly (no polygon edge to hang it off).
          // `inward` flips the kick to point toward the centroid instead
          // of away from it.
          const hookBase = { x: r * MM_TO_PX, y: (r - ringR) * MM_TO_PX };
          const kickSign = inward ? -1 : 1;
          const tip = { x: hookBase.x + hookLenPx * 0.85, y: hookBase.y + kickSign * hookLenPx * 0.5 };
          group.appendChild(svg('line', { x1: hookBase.x, y1: hookBase.y, x2: tip.x, y2: tip.y, stroke: 'var(--text-muted)', 'stroke-width': 1.6 }));
        } else {
          const ringVerticesMm = Geometry.offsetPolygon(outline.vertices, Geometry.safeDepth(outline, cover + tieDiaThis / 2));
          const ringVerticesPx = ringVerticesMm.map((v) => ({ x: v.x * MM_TO_PX, y: v.y * MM_TO_PX }));
          const path = roundedPolyPathPx(ringVerticesPx, bendRadiusPx);
          group.appendChild(svg('path', Object.assign({ d: path }, tieStroke)));
          const hookEdgeIdx = pickHookEdgeIndex(ringVerticesMm);
          addTieHookAtEdgeMid(group, ringVerticesPx, hookEdgeIdx, hook.angle || 135, hookLenPx, { stroke: 'var(--text-muted)', 'stroke-width': 1.6 }, centroidPx, inward);
        }
      } else if (tie.role === 'cross') {
        const { points } = Geometry.resolveTiePath(bars, tie.path);
        if (points.length < 2) return; // stale or under-specified — calc.js's check list already flags it

        const pxPts = points.map((p) => ({ x: p.x * MM_TO_PX, y: p.y * MM_TO_PX }));
        for (let i = 0; i < pxPts.length - 1; i++) {
          group.appendChild(svg('line', {
            x1: pxPts[i].x, y1: pxPts[i].y, x2: pxPts[i + 1].x, y2: pxPts[i + 1].y,
            stroke: 'var(--warning)', 'stroke-width': 1.5, 'stroke-dasharray': '3 2',
          }));
        }

        // Hook stubs at the two open ends only (A = first point, B =
        // last point) — real per-end angle/side, not an alternating
        // heuristic. `side` is 'left'/'right' of the leg's own A->B
        // direction of travel.
        const hookA = (tie.hooks || []).find((h) => h.end === 'A') || { angle: 135, side: 'left' };
        const hookB = (tie.hooks || []).find((h) => h.end === 'B') || { angle: 90, side: 'right' };
        const endDefs = [
          { pt: pxPts[0], along: vnorm(vsub(pxPts[0], pxPts[1])), hook: hookA },
          { pt: pxPts[pxPts.length - 1], along: vnorm(vsub(pxPts[pxPts.length - 1], pxPts[pxPts.length - 2])), hook: hookB },
        ];
        endDefs.forEach(({ pt, along, hook }) => {
          const hookLenMm = DevLap ? DevLap.effectiveHookLength(hook, tieDiaThis) : tieDiaThis * 10;
          const stubLenPx = Math.max(5, hookLenMm * MM_TO_PX * 0.6);
          const perp = { x: -along.y, y: along.x };
          const sideSign = hook.side === 'right' ? -1 : 1; // 'left' is the default sign
          const rad = ((180 - (hook.angle || 90)) * Math.PI) / 180;
          const kick = {
            x: along.x * Math.cos(rad) - (sideSign * perp.x) * Math.sin(rad),
            y: along.y * Math.cos(rad) - (sideSign * perp.y) * Math.sin(rad),
          };
          const tip = vadd(pt, vscale(vnorm(kick), stubLenPx));
          group.appendChild(svg('line', { x1: pt.x, y1: pt.y, x2: tip.x, y2: tip.y, stroke: 'var(--warning)', 'stroke-width': 1.5 }));
        });
      }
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

    // --- Bars (radial gradient fill for a subtle rolled-steel look) -----
    const barsLayer = svg('g', { id: 'bars-layer' });
    bars.forEach((bar) => {
      const key = `${bar.groupId}:${bar.indexInGroup}`;
      const px = bar.x * MM_TO_PX, py = bar.y * MM_TO_PX;
      const r = Math.max(2.4, (bar.diameter / 2) * MM_TO_PX);
      const colorKey = nearestBarColorKey(bar.diameter);
      const isSelected = interactive && key === selectedBarKey;
      const fillUrl = gradientIds[colorKey] ? `url(#${gradientIds[colorKey]})` : `var(--bar-${colorKey})`;

      const wrap = svg('g', { 'data-bar-key': key, style: interactive ? 'cursor:grab;' : '' });
      wrap.appendChild(svg('circle', { cx: px, cy: py, r: r + 5, fill: 'transparent' }));
      wrap.appendChild(svg('circle', {
        cx: px, cy: py, r,
        fill: fillUrl,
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

    // --- Bar-spacing dimension chain: every gap, not just the first -----
    // Uses Geometry.resolveBars()'s already-computed spacingToNext for
    // every consecutive pair in a group — a real compound dimension line
    // along each row/ring, not a single sampled label.
    const byGroupForDims = {};
    bars.forEach((b) => { (byGroupForDims[b.groupId] = byGroupForDims[b.groupId] || []).push(b); });
    Object.values(byGroupForDims).forEach((groupBars) => {
      groupBars.sort((a, b) => a.indexInGroup - b.indexInGroup);
      groupBars.forEach((bar, i) => {
        const nextBar = groupBars[i + 1];
        if (!nextBar || bar.spacingToNext == null) return;
        const p1 = { x: bar.x * MM_TO_PX, y: bar.y * MM_TO_PX };
        const p2 = { x: nextBar.x * MM_TO_PX, y: nextBar.y * MM_TO_PX };
        // offset the dimension line outward, away from the section
        // centroid, so it never crosses into the concrete/bars
        const away = vnorm(vsub(vadd(p1, p2), { x: (centroid.x * MM_TO_PX) * 2, y: (centroid.y * MM_TO_PX) * 2 }));
        addGapDim(group, p1, p2, `${bar.spacingToNext}`, 17 * Math.sign(away.x + away.y || 1));
      });
    });

    // --- Cover leader: nominal cover called out at one bar, so the ------
    // dashed cover line above has an actual number attached to it, not
    // just an implied gap.
    if (bars.length) {
      const refBar = bars[0];
      const nearest = outline.isCircle
        ? Geometry.nearestPointOnCircle(refBar, outline.circle.cx, outline.circle.cy, outline.circle.r)
        : Geometry.nearestPointOnPolygon(refBar, outline.vertices);
      const p1 = { x: nearest.x * MM_TO_PX, y: nearest.y * MM_TO_PX };
      const p2 = { x: refBar.x * MM_TO_PX, y: refBar.y * MM_TO_PX };
      const g = svg('g', {});
      g.appendChild(svg('line', { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '2 2' }));
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const t = svg('text', { x: mid.x + 8, y: mid.y - 4, fill: 'var(--accent)', 'font-size': 9.5, 'font-family': 'var(--font-mono)' });
      t.textContent = `cover ${cover}mm`;
      g.appendChild(t);
      group.appendChild(g);
    }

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