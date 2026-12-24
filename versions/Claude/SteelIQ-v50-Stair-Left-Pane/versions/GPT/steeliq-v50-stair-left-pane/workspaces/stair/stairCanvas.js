/**
 * StairCanvas — Drawing workspace orchestrator (pan / zoom / view toggles /
 * mark legend / SVG + PNG export). The drawing itself comes from
 * StairDrawing.build(); this file only owns interaction and chrome.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const { escapeHtml, stageVisible, triggerDownload } = global.App.StairUI;

  const view = { mode: 'sheet', flight: 0, showDims: true, showMarks: true, showMain: true, showDist: true, showTop: true, bg: 'transparent' };
  try { view.bg = localStorage.getItem('steeliq.stairSheetBg') || view.bg; } catch (e) { /* storage blocked */ }
  const cam = { scale: 1, x: 0, y: 0 };
  let content = { width: 0, height: 0 };
  let lastKey = '';

  const drawOpts = (extra) => Object.assign({}, view, { view: view.mode }, extra || {});

  const stage = () => document.getElementById('stair-draw-stage');
  const vp = () => document.getElementById('stair-viewport');

  function applyCam() {
    const el = vp();
    if (el) el.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.scale})`;
    // CAD grid follows pan and zoom: minor 100 mm, major 500 mm (0.2 px per mm)
    const bg = document.getElementById('stair-grid');
    if (!bg) return;
    let minor = 20 * cam.scale;
    while (minor < 8) minor *= 5;
    const major = minor * 5, c = 'rgba(128,140,160,';
    const g = (deg, a) => `linear-gradient(${deg}deg, ${c}${a}) 1px, transparent 1px)`;
    bg.style.backgroundImage = [g(90, .28), g(180, .28), g(90, .12), g(180, .12)].join(',');
    bg.style.backgroundSize = [major, major, minor, minor].map((v) => `${v}px ${v}px`).join(',');
    bg.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
  }

  function fit() {
    const st = stage();
    if (!st || !content.width) return;
    const w = st.clientWidth, h = st.clientHeight;
    const s = Math.min((w - 40) / content.width, (h - 40) / content.height, 1.6);
    cam.scale = Math.max(0.1, s);
    cam.x = (w - content.width * cam.scale) / 2;
    cam.y = Math.max(10, (h - content.height * cam.scale) / 2);
    applyCam();
  }

  function zoomAt(factor, cx, cy) {
    const st = stage();
    const rect = st.getBoundingClientRect();
    const px = cx == null ? rect.width / 2 : cx - rect.left;
    const py = cy == null ? rect.height / 2 : cy - rect.top;
    const next = Math.min(8, Math.max(0.1, cam.scale * factor));
    cam.x = px - (px - cam.x) * (next / cam.scale);
    cam.y = py - (py - cam.y) * (next / cam.scale);
    cam.scale = next;
    applyCam();
  }

  function legendHtml(summary) {
    const rows = summary.bbsRows.map((r) => `<tr><td><span class="stair-swatch" style="background:${global.App.StairDrawing.palette().bar(r.diameter)}"></span>${r.mark}</td><td>${r.member}</td><td>T${r.diameter}</td><td>${r.nos}</td></tr>`).join('');
    return `<table class="stair-legend-table"><thead><tr><th>Mark</th><th>Flt</th><th>Dia</th><th>Nos</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  function syncDock(stair) {
    const sel = document.getElementById('sv-flight');
    const n = global.App.StairGeometry.compute(stair).flights.length;
    const row = document.getElementById('sv-flight-row');
    const keep = view.flight;
    sel.innerHTML = Array.from({ length: n }, (_, i) => `<option value="${i}">Flight ${i + 1}</option>`).join('');
    view.flight = Math.min(keep, n - 1);
    sel.value = String(view.flight);
    row.style.display = (n > 1 && view.mode === 'section') ? '' : 'none';
    document.querySelectorAll('#stair-view-dock [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view.mode));
  }

  function render(opts = {}) {
    const host = vp();
    if (!host || !stageVisible('stair-draw-stage')) return;
    const st = state.getSelectedStair();
    const empty = document.getElementById('stair-empty');
    if (!st) {
      host.innerHTML = ''; empty.style.display = 'flex';
      document.getElementById('stair-mark-legend').innerHTML = '';
      return;
    }
    empty.style.display = 'none';
    global.App.StairModel.normalizeStair(st);
    syncDock(st);
    let r;
    try { r = global.App.StairDrawing.build(st, drawOpts()); } catch (e) { console.error(e); host.innerHTML = '<div class="panel-empty">Drawing failed — see console.</div>'; return; }
    host.innerHTML = r.svg;
    content = { width: r.width, height: r.height };
    document.getElementById('stair-mark-legend').innerHTML = legendHtml(r.summary);
    const key = `${st.id}|${view.mode}|${view.flight}`;
    if (opts.fit || key !== lastKey) fit();
    lastKey = key;
    applyCam();
  }

  // ---- export ----
  function currentSvg() {
    const st = state.getSelectedStair();
    if (!st) return null;
    return { stair: st, r: global.App.StairDrawing.build(st, drawOpts({ exporting: true })) };
  }

  /** Rasterise a drawing to a PNG data URL (used by the PDF as well). */
  function getPngDataUrl(stair, opts, scale) {
    const r = global.App.StairDrawing.build(stair, drawOpts(Object.assign({ exporting: true }, opts)));
    const k = scale || 2;
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml;charset=utf-8' }));
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = Math.ceil(r.width * k); c.height = Math.ceil(r.height * k);
        const ctx = c.getContext('2d');
        ctx.setTransform(k, 0, 0, k, 0, 0);
        ctx.drawImage(img, 0, 0, r.width, r.height);
        URL.revokeObjectURL(url);
        resolve({ dataUrl: c.toDataURL('image/png'), widthPx: c.width, heightPx: c.height });
      };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  }

  function exportSvg() {
    const c = currentSvg();
    if (!c) return;
    triggerDownload(`${c.stair.name}_${view.mode}.svg`, c.r.svg, 'image/svg+xml');
  }
  function exportPng() {
    const st = state.getSelectedStair();
    if (!st) return;
    getPngDataUrl(st, {}, 2).then((img) => {
      fetch(img.dataUrl).then((r) => r.blob()).then((b) => triggerDownload(`${st.name}_${view.mode}.png`, b));
    }).catch(() => global.App.Toast.show('PNG export failed', { danger: true }));
  }

  function init() {
    const st = stage();
    // pan
    let drag = null;
    st.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.placement-tools-dock, .canvas-hud, .mark-legend-dock')) return;
      drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y };
      vp().classList.add('panning');
      st.setPointerCapture(e.pointerId);
    });
    st.addEventListener('pointermove', (e) => {
      if (!drag) return;
      cam.x = drag.cx + e.clientX - drag.x; cam.y = drag.cy + e.clientY - drag.y; applyCam();
    });
    const end = () => { drag = null; vp().classList.remove('panning'); };
    st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
    st.addEventListener('wheel', (e) => {
      if (e.target.closest('.placement-tools-dock, .mark-legend-dock')) return;
      e.preventDefault();
      zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
    }, { passive: false });

    document.getElementById('sv-zoom-in').addEventListener('click', () => zoomAt(1.25));
    document.getElementById('sv-zoom-out').addEventListener('click', () => zoomAt(0.8));
    document.getElementById('sv-zoom-reset').addEventListener('click', () => fit());
    document.getElementById('sv-export-svg').addEventListener('click', exportSvg);
    document.getElementById('sv-export-png').addEventListener('click', exportPng);

    document.querySelectorAll('#stair-view-dock [data-view]').forEach((b) => b.addEventListener('click', () => { view.mode = b.dataset.view; render({ fit: true }); }));
    const bgSelect = document.getElementById('sv-bg');
    bgSelect.value = view.bg;
    bgSelect.addEventListener('change', () => {
      view.bg = bgSelect.value;
      try { localStorage.setItem('steeliq.stairSheetBg', view.bg); } catch (e) { /* storage blocked */ }
      render();
    });
    document.getElementById('sv-flight').addEventListener('change', (e) => { view.flight = Number(e.target.value); render({ fit: true }); });
    [['sv-dims', 'showDims'], ['sv-marks', 'showMarks'], ['sv-main', 'showMain'], ['sv-dist', 'showDist'], ['sv-top', 'showTop']].forEach(([id, key]) => {
      document.getElementById(id).addEventListener('change', (e) => { view[key] = e.target.checked; render(); });
    });

    ['state:changed', 'state:loaded', 'stair:selected', 'theme:changed', 'module:changed'].forEach((ev) => bus.on(ev, () => render()));
    global.addEventListener('resize', () => { if (stageVisible('stair-draw-stage')) fit(); });
  }

  global.App = global.App || {};
  global.App.StairCanvas = { init, render, fit, getPngDataUrl };
})(window);
