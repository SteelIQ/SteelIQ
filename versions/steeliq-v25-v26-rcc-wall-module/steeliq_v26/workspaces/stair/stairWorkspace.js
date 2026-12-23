/**
 * StairWorkspace — tab strip for the Staircase module. Shows exactly one
 * stage at a time, shows the workstation bar only on the Drawing tab (like
 * the column module's Cross-Section tab) and asks that tab to render.
 */
(function (global) {
  'use strict';

  const STAGES = {
    draw: 'stair-draw-stage', calc: 'stair-calc-stage', design: 'stair-design-stage',
    bbs: 'stair-bbs-stage', report: 'stair-report-stage', '3d': 'stair-3d-stage',
  };
  let active = 'draw';

  function show(tab) {
    active = tab;
    document.querySelectorAll('[data-stair-tab]').forEach((t) => t.classList.toggle('active', t.dataset.stairTab === tab));
    Object.keys(STAGES).forEach((k) => { const el = document.getElementById(STAGES[k]); if (el) el.style.display = k === tab ? '' : 'none'; });
    const ws = document.getElementById('stair-workstations');
    if (ws) ws.hidden = tab !== 'draw';
    const A = global.App;
    if (tab === 'draw') A.StairCanvas.render({ fit: true });
    if (tab === 'calc') A.StairCalcPanel.render();
    if (tab === 'design') A.StairDesignPanel.render();
    if (tab === 'bbs') A.StairBbsPanel.render();
    if (tab === 'report') A.StairReportPanel.render();
    if (tab === '3d') A.StairThreeD.render();
  }

  function init() {
    document.querySelectorAll('[data-stair-tab]').forEach((t) => t.addEventListener('click', () => show(t.dataset.stairTab)));
    show('draw');
  }

  global.App = global.App || {};
  global.App.StairWorkspace = { init, show, current: () => active };
})(window);
