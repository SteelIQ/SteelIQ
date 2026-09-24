/**
 * Canvas — workspaces/cross-section/canvas.js
 * -----------------------------------------------------------------------
 * Orchestrator for the Cross-Section workspace: owns pan/zoom, the drag/
 * hover/select interaction on bars, the Placement Tools (mirror/rotate/
 * reset/snap toggles), export, and keeping the CAD grid (libs/cadGrid.js
 * + libs/cadViewport.js) in sync with the camera. The actual drawing —
 * what a column's cross-section looks like — lives in
 * views/crossSectionView.js; this file never builds SVG geometry itself,
 * it calls that view and wires interaction onto what it returns.
 *
 * Phase 4 gave every bar a correct *automatic* position. Phase 5 lets the
 * engineer grab any bar and drag it, with:
 *   - snap-to-perimeter (default on): the bar is constrained to its own
 *     group's rebar ring (cover + tie + bar radius from the face) —
 *     physically what a real cage allows — via Geometry.snapToRing.
 *   - grid snap (optional): rounds the committed position to 5mm.
 *   - symmetric drag (optional): moving one bar also moves its
 *     index-mirrored partner in the same group (i ↔ count-1-i) reflected
 *     across the vertical centerline, so symmetric layouts stay symmetric.
 *   - whole-layout Mirror / Rotate / Reset-to-auto, which bake the
 *     column's *current* effective positions (auto or already-hand-
 *     placed) through a transform and store the result as manual
 *     overrides on every group.
 *
 * A drag never touches App.state until pointerup — intermediate frames
 * are drawn by directly moving the affected <circle> elements, and the
 * single committed position is what goes through state.updateColumn
 * (one undo step per drag, not one per pixel).
 *
 * CAD grid: this stage still owns its own pan/zoom of #canvas-viewport
 * (that hasn't changed) — App.CadGrid runs in 'grid-only' mode purely as
 * a background layer that's told the current camera via
 * App.CadGrid.updateView(scale, panX, panY, originX, originY) every time
 * it changes. The origin is placed at the bottom-left of whatever column
 * is currently drawn, so the column sits in the positive-X/positive-Y
 * quadrant — i.e. up and to the right of the origin marker — matching
 * standard engineering-drawing convention (cadViewport.js's own
 * screenToWorld already treats "up" as positive Y; this just decides
 * *where* that origin sits on screen).
 */
(function (global) {
  'use strict';

  /** Canonical longitudinal bar groups (live references, not copies). */
  function barGroups(col) {
    if (!col) return [];
    if (Array.isArray(col.longitudinalBars) && col.longitudinalBars.length) return col.longitudinalBars;
    return col.bars || [];
  }
  function persistBars(col) {
    const groups = barGroups(col);
    state.updateColumn(col.id, { longitudinalBars: groups, bars: groups });
  }


  const state = global.App.state;
  const bus = global.App.bus;
  const Geometry = global.App.Geometry;
  const View = global.App.Views.CrossSection;
  const MM_TO_PX = View.MM_TO_PX;
  const nearestBarColorKey = View.nearestBarColorKey;

  const stage = () => document.getElementById('canvas-stage');
  const viewport = () => document.getElementById('canvas-viewport');
  const emptyEl = () => document.getElementById('canvas-empty');
  const tooltipEl = () => document.getElementById('bar-tooltip');

  let scale = 1, panX = 60, panY = 40;
  let selectedBarKey = null;
  let crossTiePick = null; // { colId, anchorA: {groupId, indexInGroup} | null } while "+ Cross-Tie" pick mode is active
  let dragState = null;
  let drawState = null; // { colId, points: [{x,y}] } while drawing/redrawing a custom outline
  let lastContentHeightPx = 0; // bottom of the currently-drawn column, in local (unscaled) px — used to anchor the grid origin

  const toolState = { snapPerimeter: true, gridSnap: false, symmetricDrag: false, ortho: false };

  // ---------------------------------------------------------------- pan/zoom

  function applyTransform() {
    viewport().style.transform = `translate(${panX}px, ${panY}px) scale(${scale})`;
    syncGrid();
  }

  function zoomBy(factor, center) {
    const newScale = Math.max(0.2, Math.min(5, scale * factor));
    if (center) {
      panX = center.x - ((center.x - panX) * (newScale / scale));
      panY = center.y - ((center.y - panY) * (newScale / scale));
    }
    scale = newScale;
    applyTransform();
  }

  function resetView() { scale = 1; panX = 60; panY = 40; applyTransform(); }

  /** Pushes the current camera + a content-anchored origin into the CAD
   *  grid (libs/cadGrid.js -> libs/cadViewport.js, 'grid-only' mode). The
   *  origin sits at the bottom-left of the drawn column (local px, before
   *  scale/pan) so the column occupies the positive quadrant — up and to
   *  the right of the origin marker. */
  function syncGrid() {
    if (!global.App.CadGrid) return;
    const originLocalX = 40; // matches the view's <g transform="translate(40,40)"> left margin
    const originLocalY = 40 + lastContentHeightPx; // bottom edge of the concrete outline
    global.App.CadGrid.updateView(scale, panX, panY, originLocalX, originLocalY);
  }

  function initPanZoom() {
    const stageEl = stage();
    let panning = false, lastX = 0, lastY = 0, movedSinceDown = false;

    stageEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = stageEl.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.1 : 0.9, { x: e.clientX - rect.left, y: e.clientY - rect.top });
    }, { passive: false });

    stageEl.addEventListener('pointerdown', (e) => {
      // Bar drags stopPropagation() before this ever fires — see wireBarInteraction().
      if (e.target.closest('.hud-btn') || e.target.closest('.mark-legend-dock') || e.target.closest('.placement-tools-dock')) return;
      panning = true; movedSinceDown = false; lastX = e.clientX; lastY = e.clientY;
      viewport().classList.add('panning');
    });
    window.addEventListener('pointermove', (e) => {
      if (!panning) return;
      if (Math.abs(e.clientX - lastX) > 2 || Math.abs(e.clientY - lastY) > 2) movedSinceDown = true;
      panX += (e.clientX - lastX); panY += (e.clientY - lastY);
      lastX = e.clientX; lastY = e.clientY;
      applyTransform();
    });
    window.addEventListener('pointerup', (e) => {
      const wasPanning = panning;
      panning = false;
      viewport().classList.remove('panning');
      if (wasPanning && !movedSinceDown && !e.target.closest('[data-bar-key]')) {
        if (drawState) {
          handleDrawClick(e);
        } else {
          selectedBarKey = null;
          render();
        }
      }
    });
    stageEl.addEventListener('dblclick', (e) => { if (drawState) finishDrawing(); });
    stageEl.addEventListener('pointermove', (e) => {
      if (!drawState) return;
      updateRubberBand(applySnapAndOrtho(screenToMm(e.clientX, e.clientY), drawState.points));
    });

    // Live world-coordinate readout in the CAD grid's HUD, following the
    // same up-is-positive / origin-at-column-base convention as syncGrid().
    stageEl.addEventListener('pointermove', (e) => {
      if (!global.App.CadGrid) return;
      const rect = stageEl.getBoundingClientRect();
      global.App.CadGrid.setCursor(global.App.CadGrid.screenToWorld(e.clientX - rect.left, e.clientY - rect.top));
    });
    stageEl.addEventListener('pointerleave', () => { if (global.App.CadGrid) global.App.CadGrid.clearCursor(); });

    document.getElementById('hud-zoom-in').addEventListener('click', () => zoomBy(1.2));
    document.getElementById('hud-zoom-out').addEventListener('click', () => zoomBy(0.83));
    document.getElementById('hud-zoom-reset').addEventListener('click', resetView);
    document.getElementById('hud-export-svg').addEventListener('click', () => exportDrawing('svg'));
    document.getElementById('hud-export-png').addEventListener('click', () => exportDrawing('png'));
  }

  // ------------------------------------------------------------ custom draw

  /** Screen (client) coords -> mm, inverting the pan/zoom transform AND
   *  the view's own internal <g transform="translate(40,40)"> margin —
   *  same MM_TO_PX scale crossSectionView.js draws with, so a placed
   *  point lines up exactly under the cursor. */
  function screenToMm(clientX, clientY) {
    const rect = stage().getBoundingClientRect();
    const localPxX = (clientX - rect.left - panX) / scale - 40;
    const localPxY = (clientY - rect.top - panY) / scale - 40;
    return { x: localPxX / MM_TO_PX, y: localPxY / MM_TO_PX };
  }

  const DRAW_GRID_MM = 25;
  const CLOSE_SNAP_PX = 12; // screen px, so the close-snap radius feels the same at any zoom

  /** Applies grid snap, ortho constraint (relative to the last placed
   *  point), and end-point snap (to close the shape by clicking back on
   *  the first point) — in that order, so ortho constrains the grid-
   *  snapped point and close-snap can still override both if the cursor
   *  is genuinely back near the start. */
  function applySnapAndOrtho(pt, points) {
    let { x, y } = pt;
    if (toolState.gridSnap) {
      x = Math.round(x / DRAW_GRID_MM) * DRAW_GRID_MM;
      y = Math.round(y / DRAW_GRID_MM) * DRAW_GRID_MM;
    }
    if (toolState.ortho && points.length > 0) {
      const last = points[points.length - 1];
      if (Math.abs(x - last.x) > Math.abs(y - last.y)) y = last.y; else x = last.x;
    }
    if (points.length >= 3) {
      const first = points[0];
      const distPx = Math.hypot(x - first.x, y - first.y) * MM_TO_PX * scale;
      if (distPx < CLOSE_SNAP_PX) return { x: first.x, y: first.y, closesShape: true };
    }
    return { x, y };
  }

  function startDrawMode(col) {
    if (crossTiePick) { crossTiePick = null; updateCrossTieButtonState(); }
    drawState = { colId: col.id, points: [] };
    updateDrawButtonState();
    global.App.Toast.show('Click to place points. Double-click or Enter to finish, Backspace to undo, Esc to cancel.');
    render();
  }

  function cancelDrawMode(silent) {
    drawState = null;
    updateDrawButtonState();
    if (!silent) global.App.Toast.show('Drawing cancelled');
    render();
  }

  function handleDrawClick(e) {
    const col = state.getSelected();
    if (!col || !drawState || drawState.colId !== col.id) { drawState = null; return; }
    const pt = applySnapAndOrtho(screenToMm(e.clientX, e.clientY), drawState.points);
    if (pt.closesShape) { finishDrawing(); return; }
    drawState.points.push({ x: pt.x, y: pt.y });
    render();
  }

  function finishDrawing() {
    const col = state.getSelected();
    if (!col || !drawState || drawState.colId !== col.id) { drawState = null; return; }
    const pts = drawState.points;
    const check = global.App.Geometry.isValidSimplePolygon(pts);
    if (!check.valid) {
      global.App.Toast.show(`Can't close shape: ${check.reason}`, { danger: true });
      return; // stay in draw mode so mistakes can be undone/fixed, not lost
    }
    col.geometry.vertices = pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
    // The outline just changed shape — any hand-placed bar could now sit
    // outside it or overlap an edge. Same policy already used for bar
    // count/diameter/placement edits: fall back to auto layout.
    barGroups(col).forEach((g) => { g.manualPositions = null; if (g.position) g.position.manualPositions = null; });
    state.updateColumn(col.id, { geometry: col.geometry, longitudinalBars: barGroups(col) });
    drawState = null;
    updateDrawButtonState();
    global.App.Toast.show('Custom outline updated');
    render();
  }

  function undoLastPoint() {
    if (!drawState || !drawState.points.length) return;
    drawState.points.pop();
    render();
  }

  function updateDrawButtonState() {
    const btn = document.getElementById('pt-draw-outline');
    if (!btn) return;
    const active = !!drawState;
    btn.classList.toggle('active', active);
    btn.textContent = active ? 'Finish / Esc to cancel' : 'Draw / Redraw Outline';
  }

  /** Cheap live preview: called on every pointermove while drawing, so it
   *  directly repositions two persistent elements rather than rebuilding
   *  the whole SVG (which render() does, and which would be wasteful at
   *  mousemove frequency for a column with many bars). */
  function updateRubberBand(pt) {
    const line = document.getElementById('draw-rubberband');
    const ghost = document.getElementById('draw-ghost-point');
    if (!line || !ghost || !drawState || !drawState.points.length) return;
    const last = drawState.points[drawState.points.length - 1];
    line.setAttribute('x1', last.x * MM_TO_PX); line.setAttribute('y1', last.y * MM_TO_PX);
    line.setAttribute('x2', pt.x * MM_TO_PX); line.setAttribute('y2', pt.y * MM_TO_PX);
    line.setAttribute('display', '');
    ghost.setAttribute('cx', pt.x * MM_TO_PX); ghost.setAttribute('cy', pt.y * MM_TO_PX);
    ghost.setAttribute('r', pt.closesShape ? 6 : 3.5);
    ghost.setAttribute('fill', pt.closesShape ? 'var(--success)' : 'var(--bg-panel)');
    ghost.setAttribute('display', '');
  }

  /** Draws the in-progress outline (committed segments, point markers,
   *  and the rubber-band/ghost placeholders updateRubberBand() will move)
   *  into the SAME <g transform="translate(40,40)"> the base column
   *  drawing uses, so mm coordinates line up exactly. */
  function renderDrawOverlay(svgRoot) {
    const g = svgRoot.querySelector('g');
    if (!g || !drawState) return;
    const ns = 'http://www.w3.org/2000/svg';
    const el = (tag, attrs) => {
      const node = document.createElementNS(ns, tag);
      Object.keys(attrs).forEach((k) => node.setAttribute(k, attrs[k]));
      return node;
    };
    const pts = drawState.points;
    for (let i = 0; i < pts.length - 1; i++) {
      g.appendChild(el('line', { x1: pts[i].x * MM_TO_PX, y1: pts[i].y * MM_TO_PX, x2: pts[i + 1].x * MM_TO_PX, y2: pts[i + 1].y * MM_TO_PX, stroke: 'var(--accent)', 'stroke-width': 1.6 }));
    }
    pts.forEach((p, i) => {
      g.appendChild(el('circle', {
        cx: p.x * MM_TO_PX, cy: p.y * MM_TO_PX, r: i === 0 ? 5 : 3.5,
        fill: i === 0 ? 'var(--accent)' : 'var(--bg-panel)', stroke: 'var(--accent)', 'stroke-width': 1.5,
      }));
    });
    const rubberband = el('line', { x1: 0, y1: 0, x2: 0, y2: 0, stroke: 'var(--accent)', 'stroke-width': 1, 'stroke-dasharray': '4 3', display: 'none' });
    rubberband.id = 'draw-rubberband';
    g.appendChild(rubberband);
    const ghost = el('circle', { cx: 0, cy: 0, r: 3.5, fill: 'var(--bg-panel)', stroke: 'var(--accent)', 'stroke-width': 1.5, display: 'none' });
    ghost.id = 'draw-ghost-point';
    g.appendChild(ghost);
  }

  // ------------------------------------------------------------------ render

  function render() {
    const col = state.getSelected();
    viewport().innerHTML = '';
    if (!col) {
      emptyEl().style.display = 'flex';
      lastContentHeightPx = 0;
      syncGrid();
      return;
    }
    emptyEl().style.display = 'none';

    const { svgRoot, bars, heightPx } = View.build(col, {
      interactive: true,
      selectedBarKey,
      onBarElement: (wrap, bar) => wireBarInteraction(wrap, col, bar),
    });
    viewport().appendChild(svgRoot);
    if (drawState && drawState.colId === col.id) renderDrawOverlay(svgRoot);
    renderMarkLegend(col, bars);

    // Content's own bounding box (without the view's outer margin/legend
    // padding) is what the grid origin should track — recover it from the
    // outline the view already computed, rather than recomputing here.
    const outline = Geometry.buildOutline(col);
    const bbox = View.boundsOf(outline.vertices);
    lastContentHeightPx = bbox.h * MM_TO_PX;
    syncGrid();

    const drawBtn = document.getElementById('pt-draw-outline');
    if (drawBtn) drawBtn.style.display = col.type === 'custom' ? '' : 'none';
  }

  // ------------------------------------------------------------- bar drag

  function wireBarInteraction(wrap, col, bar) {
    wrap.addEventListener('pointerenter', (e) => { if (!dragState) showTooltip(e, bar); });
    wrap.addEventListener('pointermove', (e) => { if (!dragState) moveTooltip(e); });
    wrap.addEventListener('pointerleave', () => { if (!dragState) hideTooltip(); });
    wrap.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); // never let this bubble to the pan handler
      startBarDrag(e, col, bar);
    });
  }

  function startBarDrag(e, col, bar) {
    const group = barGroups(col).find((g) => g.id === bar.groupId);
    if (!group) return;
    const outline = Geometry.buildOutline(col);
    const edgeMap = Geometry.classifyEdges(outline.vertices);
    const positions = Geometry.groupPositions(col, outline, edgeMap, group);
    const depth = Geometry.groupDepth(col, group);

    dragState = {
      col, group,
      barIndex: bar.indexInGroup,
      key: `${bar.groupId}:${bar.indexInGroup}`,
      startClientX: e.clientX, startClientY: e.clientY,
      startX: positions[bar.indexInGroup].x, startY: positions[bar.indexInGroup].y,
      positions,
      insetShape: Geometry.insetShapeForGroup(outline, depth),
      centroid: Geometry.polygonCentroid(outline.vertices),
      moved: false,
    };
    hideTooltip();
    window.addEventListener('pointermove', onBarDragMove);
    window.addEventListener('pointerup', onBarDragEnd);
  }

  function onBarDragMove(e) {
    if (!dragState) return;
    const dxScreen = e.clientX - dragState.startClientX;
    const dyScreen = e.clientY - dragState.startClientY;
    if (!dragState.moved && (Math.abs(dxScreen) > 3 || Math.abs(dyScreen) > 3)) dragState.moved = true;
    if (!dragState.moved) return;

    const dxMm = dxScreen / (scale * MM_TO_PX);
    const dyMm = dyScreen / (scale * MM_TO_PX);
    let newX = dragState.startX + dxMm;
    let newY = dragState.startY + dyMm;

    if (toolState.snapPerimeter) {
      const snapped = Geometry.snapToRing({ x: newX, y: newY }, dragState.insetShape);
      newX = snapped.x; newY = snapped.y;
    }
    if (toolState.gridSnap) { newX = Math.round(newX / 5) * 5; newY = Math.round(newY / 5) * 5; }

    dragState.positions[dragState.barIndex] = { x: newX, y: newY };

    const movedIdxs = [dragState.barIndex];
    if (toolState.symmetricDrag) {
      const n = dragState.positions.length;
      const partner = n - 1 - dragState.barIndex;
      if (partner !== dragState.barIndex) {
        dragState.positions[partner] = { x: 2 * dragState.centroid.x - newX, y: newY };
        movedIdxs.push(partner);
      }
    }
    liveUpdateBarPositions(dragState.group.id, movedIdxs, dragState.positions);
  }

  function liveUpdateBarPositions(groupId, indices, positions) {
    indices.forEach((idx) => {
      const el = viewport().querySelector(`[data-bar-key="${groupId}:${idx}"]`);
      if (!el) return;
      const px = positions[idx].x * MM_TO_PX, py = positions[idx].y * MM_TO_PX;
      el.querySelectorAll('circle').forEach((c) => { c.setAttribute('cx', px); c.setAttribute('cy', py); });
    });
  }

  function onBarDragEnd() {
    window.removeEventListener('pointermove', onBarDragMove);
    window.removeEventListener('pointerup', onBarDragEnd);
    if (!dragState) return;
    const { col, group, moved, key, positions } = dragState;

    if (moved) {
      if (!group.position) group.position = { cover: null, manualPositions: null };
      group.position.manualPositions = positions.map((p) => ({ x: round1(p.x), y: round1(p.y) }));
      persistBars(col);
      global.App.Toast.show('Bar position updated');
    } else if (crossTiePick && crossTiePick.colId === col.id) {
      handleCrossTiePickClick(col, { groupId: group.id, indexInGroup: dragState.barIndex });
    } else {
      selectedBarKey = (selectedBarKey === key ? null : key);
      render();
    }
    dragState = null;
  }

  // ------------------------------------------------------- cross-tie picking

  /** "+ Cross-Tie" mode: click any number of bars to build a path, then
   *  press Enter to finish (min. 2 bars), or click back on the very
   *  first bar you picked to CLOSE the tie into a loop (it wraps back
   *  onto its own starting bar — `closed: true` — and finishes
   *  immediately, no Enter needed). Esc cancels the whole pick.
   *
   *  Two ways into this mode:
   *   - `crossTiePick.targetTieId === null` — building a brand new
   *     standalone tie (path buffered locally, only committed on
   *     finish/close, via the Properties Panel's "+ Cross-Tie" button
   *     or the dock's own button).
   *   - `crossTiePick.targetTieId` set — appending picked bars directly
   *     onto an ALREADY-EXISTING tie's path (the Properties Panel's
   *     "📍 Pick on Diagram" button next to "+ Add Bar to Path"); each
   *     click commits immediately to that tie so the Properties panel
   *     re-render shows it live, and Enter/Esc just leave pick mode. */
  function handleCrossTiePickClick(col, anchor) {
    const targetTie = crossTiePick.targetTieId ? col.ties.find((t) => t.id === crossTiePick.targetTieId) : null;
    const existingPath = targetTie ? targetTie.path : crossTiePick.path;

    if (existingPath.some((a) => sameAnchor(a, anchor))) {
      // Clicking the FIRST bar again closes the loop instead of just
      // being rejected as a duplicate — this is the "close on start"
      // gesture. Clicking any OTHER already-picked bar is still invalid
      // (a tie can't pass through the same bar twice).
      if (sameAnchor(existingPath[0], anchor) && existingPath.length >= 2) {
        if (targetTie) {
          targetTie.closed = true;
          state.updateColumn(col.id, { ties: col.ties });
          global.App.Toast.show('Tie closed onto its starting bar');
        } else {
          finalizeNewCrossTie(col, crossTiePick.path, true);
        }
        crossTiePick = null;
        updateCrossTieButtonState();
        render();
        return;
      }
      global.App.Toast.show('A tie can\'t pass through the same bar twice.', { danger: true });
      return;
    }

    if (targetTie) {
      targetTie.path.push(anchor);
      state.updateColumn(col.id, { ties: col.ties });
      global.App.Toast.show(`Bar added to path (${targetTie.path.length} so far) — click another, click the first bar to close the loop, or press Enter to finish.`);
      render();
    } else {
      crossTiePick.path.push(anchor);
      global.App.Toast.show(crossTiePick.path.length === 1
        ? 'Click the next bar to connect'
        : `${crossTiePick.path.length} bars picked — click another, click the first bar again to close the loop, or press Enter to finish.`);
      updateCrossTieButtonState();
    }
  }

  /** Commits a brand-new cross-tie from the buffered pick path, guarding
   *  against an exact duplicate of an existing simple 2-bar tie (a
   *  longer/closed custom path is always allowed — there's no single
   *  "the pair" to compare against). */
  function finalizeNewCrossTie(col, path, closed) {
    if (path.length < 2) return;
    global.App.ColumnModel.normalizeTies(col);
    if (!closed && path.length === 2) {
      const [a, b] = path;
      const duplicate = col.ties.some((t) => t.role === 'cross' && !t.closed && t.path && t.path.length === 2
        && ((sameAnchor(t.path[0], a) && sameAnchor(t.path[1], b)) || (sameAnchor(t.path[0], b) && sameAnchor(t.path[1], a))));
      if (duplicate) {
        global.App.Toast.show('A cross-tie already connects these two bars.', { danger: true });
        return;
      }
    }
    col.ties.push(global.App.ColumnModel.defaultCrossTiePath(path, closed));
    state.updateColumn(col.id, { ties: col.ties });
    global.App.Toast.show(closed ? 'Closed cross-tie added' : 'Cross-tie added');
  }

  function finishCrossTiePick(col) {
    if (!crossTiePick) return;
    if (!crossTiePick.targetTieId) {
      if (crossTiePick.path.length >= 2) finalizeNewCrossTie(col, crossTiePick.path, false);
      else global.App.Toast.show('Pick at least 2 bars for a cross-tie.', { danger: true });
    }
    crossTiePick = null;
    updateCrossTieButtonState();
    render();
  }

  function sameAnchor(x, y) { return x && y && x.groupId === y.groupId && x.indexInGroup === y.indexInGroup; }

  function toggleCrossTiePickMode(col) {
    if (drawState) { global.App.Toast.show('Finish or cancel drawing the outline first.', { danger: true }); return; }
    if (crossTiePick && crossTiePick.colId === col.id) {
      crossTiePick = null;
      global.App.Toast.show('Cross-tie picking cancelled');
    } else {
      crossTiePick = { colId: col.id, targetTieId: null, path: [] };
      global.App.Toast.show('Click bars to build a tie path — Enter to finish, or click the 1st bar again to close the loop');
    }
    updateCrossTieButtonState();
  }

  function updateCrossTieButtonState() {
    const btn = document.getElementById('pt-add-crosstie');
    if (!btn) return;
    const active = !!crossTiePick;
    btn.classList.toggle('active', active);
    if (!active) { btn.textContent = '+ Cross-Tie (pick bars)'; return; }
    const n = crossTiePick.targetTieId
      ? (col_getTiePathLength(crossTiePick) || 0)
      : crossTiePick.path.length;
    btn.textContent = n === 0
      ? 'Click 1st bar… (Esc to cancel)'
      : `${n} picked… Enter to finish, click 1st bar to close (Esc to cancel)`;
  }

  /** crossTiePick.targetTieId mode doesn't buffer its own path — the path
   *  lives on the real tie object, which this dock button has no direct
   *  handle to (only the column does). Best-effort length read for the
   *  button label; falls back to 0 rather than throwing if state isn't
   *  reachable at the moment this is called. */
  function col_getTiePathLength(pick) {
    const col = state.getSelected && state.getSelected();
    if (!col || col.id !== pick.colId) return 0;
    const tie = (col.ties || []).find((t) => t.id === pick.targetTieId);
    return tie ? tie.path.length : 0;
  }

  function round1(v) { return Math.round(v * 10) / 10; }

  // ---------------------------------------------------- whole-layout tools

  /** Applies transformFn(point, centroid) to every group's current
   *  effective positions and bakes the result as each group's manual
   *  override — this is how Mirror/Rotate work on top of a mix of
   *  auto-placed and already hand-placed groups. */
  function transformWholeLayout(col, transformFn) {
    const outline = Geometry.buildOutline(col);
    const edgeMap = Geometry.classifyEdges(outline.vertices);
    const centroid = Geometry.polygonCentroid(outline.vertices);
    barGroups(col).forEach((group) => {
      const positions = Geometry.groupPositions(col, outline, edgeMap, group);
      if (!group.position) group.position = { cover: null, manualPositions: null };
      group.position.manualPositions = positions.map((p) => {
        const t = transformFn(p, centroid);
        return { x: round1(t.x), y: round1(t.y) };
      });
    });
    persistBars(col);
  }

  function mirrorHorizontal(col) { // flip left-right across the vertical centerline
    transformWholeLayout(col, (p, c) => ({ x: 2 * c.x - p.x, y: p.y }));
  }
  function mirrorVertical(col) { // flip top-bottom across the horizontal centerline
    transformWholeLayout(col, (p, c) => ({ x: p.x, y: 2 * c.y - p.y }));
  }
  function rotate90(col, dir) { // dir: 1 = CW, -1 = CCW (screen coords, y-down)
    transformWholeLayout(col, (p, c) => {
      const dx = p.x - c.x, dy = p.y - c.y;
      return dir > 0 ? { x: c.x - dy, y: c.y + dx } : { x: c.x + dy, y: c.y - dx };
    });
  }
  function resetLayout(col) {
    barGroups(col).forEach((g) => { g.manualPositions = null; if (g.position) g.position.manualPositions = null; });
    persistBars(col);
  }

  function initPlacementTools() {
    const withSelected = (fn) => () => {
      const col = state.getSelected();
      if (!col) { global.App.Toast.show('Select a column first', { danger: true }); return; }
      fn(col);
    };

    document.getElementById('pt-mirror-h').addEventListener('click', withSelected((col) => {
      mirrorHorizontal(col); global.App.Toast.show('Mirrored left/right');
    }));
    document.getElementById('pt-mirror-v').addEventListener('click', withSelected((col) => {
      mirrorVertical(col); global.App.Toast.show('Mirrored top/bottom');
    }));
    document.getElementById('pt-rotate-cw').addEventListener('click', withSelected((col) => {
      warnIfAsymmetricRotate(col);
      rotate90(col, 1); global.App.Toast.show('Rotated 90° clockwise');
    }));
    document.getElementById('pt-rotate-ccw').addEventListener('click', withSelected((col) => {
      warnIfAsymmetricRotate(col);
      rotate90(col, -1); global.App.Toast.show('Rotated 90° counter-clockwise');
    }));
    document.getElementById('pt-reset').addEventListener('click', withSelected((col) => {
      resetLayout(col); global.App.Toast.show('Layout reset to automatic placement');
    }));
    const crossTieBtn = document.getElementById('pt-add-crosstie');
    if (crossTieBtn) crossTieBtn.addEventListener('click', withSelected((col) => toggleCrossTiePickMode(col)));
    const drawBtn = document.getElementById('pt-draw-outline');
    if (drawBtn) drawBtn.addEventListener('click', withSelected((col) => {
      if (drawState && drawState.colId === col.id) cancelDrawMode();
      else startDrawMode(col);
    }));
    const orthoCheckbox = document.getElementById('pt-ortho');
    if (orthoCheckbox) orthoCheckbox.addEventListener('change', () => { toolState.ortho = orthoCheckbox.checked; });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (crossTiePick) { crossTiePick = null; updateCrossTieButtonState(); global.App.Toast.show('Cross-tie picking cancelled'); }
        if (drawState) cancelDrawMode();
      } else if (crossTiePick && e.key === 'Enter') {
        withSelected((col) => finishCrossTiePick(col))();
      } else if (drawState && e.key === 'Enter') {
        finishDrawing();
      } else if (drawState && e.key === 'Backspace') {
        e.preventDefault();
        undoLastPoint();
      }
    });

    document.getElementById('pt-snap-perimeter').addEventListener('change', (e) => { toolState.snapPerimeter = e.target.checked; });
    document.getElementById('pt-grid-snap').addEventListener('change', (e) => { toolState.gridSnap = e.target.checked; });
    document.getElementById('pt-symmetric-drag').addEventListener('change', (e) => { toolState.symmetricDrag = e.target.checked; });
  }

  function warnIfAsymmetricRotate(col) {
    if (col.type === 'rectangle' || col.type === 'lshape' || col.type === 'tshape') {
      global.App.Toast.show('Note: this rotates the bar layout only — the concrete outline itself is not rotated.');
    }
  }

  // ---------------------------------------------------------------- tooltip

  function showTooltip(e, bar) {
    const tip = tooltipEl();
    tip.innerHTML = `<strong>Mark ${bar.markNumber}</strong> — Ø${bar.diameter}mm<br>${bar.placement} · bar ${bar.indexInGroup + 1} of ${bar.countInGroup}${bar.spacingToNext ? `<br>spacing → next: ${bar.spacingToNext}mm` : ''}${bar.manual ? '<br><em>hand-placed</em>' : ''}<br><span class="text-muted">drag to reposition</span>`;
    tip.style.display = 'block';
    moveTooltip(e);
  }
  function moveTooltip(e) {
    const tip = tooltipEl();
    const stageRect = stage().getBoundingClientRect();
    tip.style.left = (e.clientX - stageRect.left + 14) + 'px';
    tip.style.top = (e.clientY - stageRect.top + 14) + 'px';
  }
  function hideTooltip() { tooltipEl().style.display = 'none'; }

  // ------------------------------------------------------------- mark legend

  function renderMarkLegend(col, bars) {
    const el = document.getElementById('mark-legend');
    const byGroup = {};
    bars.forEach((b) => { (byGroup[b.groupId] = byGroup[b.groupId] || []).push(b); });
    const rows = col.bars.map((g) => {
      const groupBars = byGroup[g.id] || [];
      const mark = groupBars[0] ? groupBars[0].markNumber : '—';
      const manual = groupBars[0] && groupBars[0].manual;
      return `<tr>
        <td>${mark}</td>
        <td><span class="swatch" style="background:var(--bar-${nearestBarColorKey(g.diameter)});display:inline-block;"></span> T${g.diameter}</td>
        <td>${groupBars.length}</td>
        <td>${g.placement}${manual ? ' <span class="badge badge-neutral" style="margin-left:3px;">hand</span>' : ''}</td>
      </tr>`;
    }).join('');
    el.innerHTML = `
      <table class="mark-table">
        <thead><tr><th>Mark</th><th>Dia</th><th>Nos</th><th>Placement</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  // ---------------------------------------------------------------- export

  function resolvedCssVars() {
    const cs = getComputedStyle(document.documentElement);
    const BAR_COLOR_KEYS = [8, 10, 12, 16, 20, 25, 32, 40];
    const names = [
      '--bg-panel-alt', '--bg-panel', '--bg-canvas', '--text-primary', '--text-secondary',
      '--text-muted', '--annotate', '--danger', '--accent', '--warning',
      ...BAR_COLOR_KEYS.map((k) => `--bar-${k}`),
    ];
    const map = {};
    names.forEach((n) => { map[n] = cs.getPropertyValue(n).trim(); });
    return map;
  }

  function serializeSvgElement(svgEl) {
    if (!svgEl) return null;
    const clone = svgEl.cloneNode(true);
    const varMap = resolvedCssVars();
    clone.querySelectorAll('*').forEach((node) => {
      ['fill', 'stroke'].forEach((attr) => {
        const val = node.getAttribute(attr);
        if (val && val.startsWith('var(')) {
          const name = val.slice(4, -1).trim();
          node.setAttribute(attr, varMap[name] || '#888');
        }
      });
    });
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('x', -40);
    bgRect.setAttribute('y', -40);
    bgRect.setAttribute('width', clone.getAttribute('width'));
    bgRect.setAttribute('height', clone.getAttribute('height'));
    bgRect.setAttribute('fill', varMap['--bg-canvas']);
    clone.insertBefore(bgRect, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  }

  /** Rasterizes any (live or detached) <svg> element to a PNG data URL.
   *  Promise-based so the Phase 8 PDF export can await one per column
   *  without touching the live canvas or the user's current selection. */
  function svgElementToPngDataUrl(svgEl, scaleFactor) {
    return new Promise((resolve, reject) => {
      const svgString = serializeSvgElement(svgEl);
      if (!svgString) { reject(new Error('No SVG to rasterize')); return; }
      const w = parseFloat(svgEl.getAttribute('width'));
      const h = parseFloat(svgEl.getAttribute('height'));
      const factor = scaleFactor || 2;
      const img = new Image();
      const url = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml' }));
      img.onload = () => {
        const canvasEl = document.createElement('canvas');
        canvasEl.width = w * factor; canvasEl.height = h * factor;
        const ctx = canvasEl.getContext('2d');
        ctx.scale(factor, factor);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: canvasEl.toDataURL('image/png'), widthPx: w, heightPx: h });
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('SVG rasterization failed')); };
      img.src = url;
    });
  }

  /** Renders an ARBITRARY column (not necessarily the one currently
   *  selected/shown on the live canvas) to a PNG data URL — this is what
   *  the Phase 8 PDF report calls once per column to get its drawing,
   *  without disturbing the user's current view or selection. Calls the
   *  view directly with interactive:false — no drag/hover wiring needed
   *  on a detached, one-shot export image. */
  function getColumnPngDataUrl(col, scaleFactor) {
    const { svgRoot } = View.build(col, { interactive: false });
    return svgElementToPngDataUrl(svgRoot, scaleFactor);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function exportDrawing(kind) {
    const col = state.getSelected();
    if (!col) { global.App.Toast.show('Select a column first', { danger: true }); return; }
    const svgString = serializeSvgElement(viewport().querySelector('svg'));
    if (!svgString) return;
    const safeName = `${col.name}_cross_section`.replace(/[^a-z0-9\-_]+/gi, '_');

    if (kind === 'svg') {
      downloadBlob(new Blob([svgString], { type: 'image/svg+xml' }), `${safeName}.svg`);
      global.App.Toast.show('Exported as SVG');
      return;
    }

    const svgEl = viewport().querySelector('svg');
    const w = parseFloat(svgEl.getAttribute('width'));
    const h = parseFloat(svgEl.getAttribute('height'));
    const scaleFactor = 2;
    const img = new Image();
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvasEl = document.createElement('canvas');
      canvasEl.width = w * scaleFactor; canvasEl.height = h * scaleFactor;
      const ctx = canvasEl.getContext('2d');
      ctx.scale(scaleFactor, scaleFactor);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      canvasEl.toBlob((blob) => {
        downloadBlob(blob, `${safeName}.png`);
        global.App.Toast.show('Exported as PNG');
      }, 'image/png');
    };
    img.onerror = () => global.App.Toast.show('PNG export failed — try SVG export instead', { danger: true });
    img.src = url;
  }

  // -------------------------------------------------------------------- init

  /** Enters pick mode targeted at APPENDING to an already-existing tie's
   *  path — called from the Properties Panel's "📍 Pick on Diagram"
   *  button (next to "+ Add Bar to Path"). Switches to the Cross-Section
   *  tab first if it isn't already active, since picking happens on the
   *  canvas. Each bar clicked while this is active is committed straight
   *  onto the real tie (see handleCrossTiePickClick) rather than buffered
   *  — Enter or Esc just leave pick mode afterward. */
  function startCrossTiePathPick(colId, tieId) {
    const tab = document.querySelector('.ws-tab[data-tab="cross-section"]');
    if (tab && !tab.classList.contains('active')) tab.click();
    if (drawState) { global.App.Toast.show('Finish or cancel drawing the outline first.', { danger: true }); return; }
    crossTiePick = { colId, targetTieId: tieId, path: [] };
    global.App.Toast.show('Click bars on the diagram to add to this tie\'s path — click the first bar to close the loop, Enter/Esc when done');
    updateCrossTieButtonState();
    render();
  }

  function init() {
    if (global.App.CadGrid) global.App.CadGrid.init();
    initPanZoom();
    initPlacementTools();
    applyTransform();
    bus.on('state:selected', () => { crossTiePick = null; drawState = null; render(); });
    bus.on('state:changed', render);
    bus.on('state:loaded', render);
    render();
  }

  global.App = global.App || {};
  global.App.Canvas = { init, render, getColumnPngDataUrl, startCrossTiePathPick };
})(window);