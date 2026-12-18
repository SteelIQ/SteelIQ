/**
 * main.js
 * -----------------------------------------------------------------------
 * Boot sequence. Order matters only in that state must load before UI
 * modules render against it. Every module below is independent and
 * listens to App.bus — this file's only job is "load, then wire".
 */
(function () {
  'use strict';

  function wireWorkspaceTabs() {
    const stages = {
      'cross-section': document.getElementById('canvas-stage'),
      'calculations': document.getElementById('calc-stage'),
      'load-analysis': document.getElementById('load-analysis-stage'),
      'bbs': document.getElementById('bbs-stage'),
      'report': document.getElementById('report-stage'),
      '3d-view': document.getElementById('threeD-stage'),
      'pricing': document.getElementById('pricing-stage'),
      'standards': document.getElementById('standards-stage'),
      'staircase': document.getElementById('staircase-stage'),
    };
    const globalPanels = ['panel-left', 'panel-right', 'resizer-left', 'resizer-right'].map((id) => document.getElementById(id));
    const csWorkstations = document.getElementById('cs-workstations');

    function setCrossSectionChrome(isCs) {
      if (csWorkstations) csWorkstations.hidden = !isCs;
    }

    function setGlobalWorkspaceChrome(isGlobalWorkspace) {
      globalPanels.forEach((node) => { if (node) node.style.display = isGlobalWorkspace ? 'none' : ''; });
    }

    document.querySelectorAll('.ws-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        if (tab.dataset.locked) {
          App.Toast.show(`${tab.textContent.trim()} arrives in ${tab.dataset.locked}`);
          return;
        }
        document.querySelectorAll('.ws-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        Object.keys(stages).forEach((key) => {
          if (stages[key]) stages[key].style.display = (key === tab.dataset.tab) ? '' : 'none';
        });
        const globalWorkspace = tab.dataset.tab === 'pricing' || tab.dataset.tab === 'standards' || tab.dataset.tab === 'staircase';
        setCrossSectionChrome(tab.dataset.tab === 'cross-section');
        setGlobalWorkspaceChrome(globalWorkspace);
        if (tab.dataset.tab === 'calculations') App.CalcPanel.render();
        if (tab.dataset.tab === 'load-analysis') App.LoadAnalysisPanel.render();
        if (tab.dataset.tab === 'bbs') App.BbsPanel.render();
        if (tab.dataset.tab === 'report') App.ReportPanel.render();
        if (tab.dataset.tab === '3d-view') App.ThreeDView.render();
        if (tab.dataset.tab === 'pricing') App.PricingPanel.render();
        if (tab.dataset.tab === 'standards') App.StandardsPanel.render();
        if (tab.dataset.tab === 'staircase') App.StaircasePanel.render();
      });
    });

    // Initial state: Cross-Section is the default active tab
    setCrossSectionChrome(true);
    setGlobalWorkspaceChrome(false);
  }

  function renderRoadmap() {
    const phases = [
      { title: 'Architecture & folder structure', desc: 'core/, models/, ui/ — modular, dependency-free, offline.', state: 'done' },
      { title: 'Modern UI & layout', desc: 'Toolbar, nav rail, resizable panels, status bar, dark/light.', state: 'done' },
      { title: 'Project / column management', desc: 'CRUD, quantity, search, duplicate, undo/redo, autosave, JSON import/export.', state: 'done' },
      { title: 'SVG cross-section visualization engine', desc: 'Real bar placement geometry, mark leaders, spacing/dimension callouts, hover/selection, SVG/PNG export.', state: 'done' },
      { title: 'Reinforcement placement system', desc: 'Drag/drop, snap-to-ring, grid snap, symmetric drag, mirror/rotate/reset — overriding Phase 4\'s automatic placement.', state: 'done' },
      { title: 'Structural calculation engine', desc: 'Gross/steel area, steel %, spacing checks, concrete/steel volumes and weights, safety checks, project totals — per selected design code.', state: 'done' },
      { title: 'Development length, lap length, anchorage, BBS', desc: 'Ld/lap per IS 456 bond-stress method, hook length, bend deduction, real BBS cutting length, IS 13920 no-lap zone.', state: 'done' },
      { title: 'PDF & Excel export', desc: 'Themed per-column PDF pages (drawing, tables, checks) + full project summary; one Excel sheet per column + a summary sheet.', state: 'done' },
      { title: 'Final polish, testing, optimization', desc: 'Fixed a real inset-geometry inversion bug, input validation clamps, an in-repo Node test suite, accessibility labels, search debounce.', state: 'done' },
      { title: 'Load Analysis engine (Phases A–E)', desc: 'Section properties (centroid/I/Z/orientation), member conditions (K-factors, slenderness), load combinations, P-M interaction and shear/tie checks.', state: 'done' },
      { title: 'Price Library', desc: 'Dated local material, labour and equipment rates, grade-specific cost estimates, and immutable project rate snapshots.', state: 'done' },
      { title: 'IS Codes & Design Standards', desc: 'Central standard catalogue, clause coverage, corrected IS 456 column screening, and explicit partial/not-implemented indicators.', state: 'done' },
      { title: 'Staircase Design', desc: 'Stair arrangement library, parametric geometry, preliminary gravity actions, reinforcement schedule, BBS, quantities and developed SVG cross-section. Advanced curved/continuous/global analysis remains outside the current verified scope.', state: 'done' },
    ];
    const el = document.getElementById('roadmap-list');
    el.innerHTML = phases.map((p, i) => `
      <div class="roadmap-item ${p.state === 'done' ? 'done' : p.state === 'next' ? 'current' : ''}">
        <div class="roadmap-check">${p.state === 'done' ? checkIcon() : (i + 1)}</div>
        <div class="roadmap-text"><strong>Phase ${i + 1}: ${p.title}</strong><span>${p.desc}</span></div>
      </div>
    `).join('');
  }

  function checkIcon() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>';
  }

  document.addEventListener('DOMContentLoaded', () => {
    App.Theme.init();
    App.state.load();

    App.Panels.init();
    App.ColumnList.init();
    App.PropertiesPanel.init();
    App.Toolbar.init();
    App.StatusBar.init();
    App.Canvas.init();
    App.CalcPanel.init();
    App.LoadAnalysisPanel.init();
    App.BbsPanel.init();
    App.ReportPanel.init();
    App.ThreeDView.init();
    App.PricingPanel.init();
    App.StandardsPanel.init();
    App.StaircasePanel.init();

    wireWorkspaceTabs();
    document.querySelectorAll('[data-workspace="staircase"]').forEach((button) => button.addEventListener('click', () => {
      const tab = document.querySelector('.ws-tab[data-tab="staircase"]');
      if (tab) tab.click();
    }));
    renderRoadmap();

    App.Toast.show('Project loaded — autosaving to this browser');
  });
})();