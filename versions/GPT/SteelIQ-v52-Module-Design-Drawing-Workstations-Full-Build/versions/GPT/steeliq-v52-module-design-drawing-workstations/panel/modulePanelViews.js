/**
 * ModulePanelViews — Design / Drawing views for the left module panel.
 *
 * Design retains each module's existing schedule list and search/add controls.
 * Drawing collects the module's already-wired drawing/placement controls in a
 * compact command-style toolbox. Nodes are moved, never cloned, so all existing
 * event handlers and element IDs remain authoritative.
 */
(function (global) {
  'use strict';

  const CONFIG = {
    column: {
      modeClass: 'col-only', title: 'Column Schedule',
      tools: [{ selector: '#canvas-stage > .placement-tools-dock', title: 'PLACEMENT TOOLS', kind: 'dock' }],
    },
    stair: {
      modeClass: 'stair-only', title: 'Staircase Schedule',
      tools: [{ selector: '#stair-view-dock', title: 'DRAWING VIEW', kind: 'dock' }],
    },
    beam: {
      modeClass: 'beam-only', title: 'Beam Schedule',
      tools: [{ selector: '.beam-drawing-toolbar .beam-drawing-actions', title: 'DRAWING CONTROLS', kind: 'controls' }],
    },
    footing: {
      modeClass: 'footing-only', title: 'Footing Schedule',
      tools: [
        { selector: '.footing-drawing-viewtabs', title: 'DRAWING VIEWS', kind: 'views' },
        { selector: '.footing-drawing-toolbar .footing-drawing-actions', title: 'CAD TOOLS & EXPORT', kind: 'controls' },
      ],
    },
    slab: {
      modeClass: 'slab-only', title: 'Slab Schedule',
      tools: [
        { selector: '.slab-drawing-viewtabs', title: 'DRAWING VIEWS', kind: 'views' },
        { selector: '.slab-drawing-toolbar .slab-drawing-actions', title: 'CAD TOOLS & EXPORT', kind: 'controls' },
      ],
    },
    wall: {
      modeClass: 'wall-only', title: 'RCC Wall Schedule',
      tools: [
        { selector: '.wall-drawing-viewtabs', title: 'DRAWING VIEWS', kind: 'views' },
        { selector: '.wall-drawing-toolbar .wall-drawing-actions', title: 'CAD TOOLS & EXPORT', kind: 'controls' },
      ],
    },
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const panel = () => document.getElementById('panel-left');
  const activeViews = {};
  let initialized = false;

  function createViewSwitch(moduleId, config) {
    const switcher = document.createElement('div');
    switcher.className = `module-view-switch ${config.modeClass}`;
    switcher.dataset.moduleViewSwitch = moduleId;
    switcher.id = `${moduleId}-module-view-switch`;
    switcher.setAttribute('role', 'tablist');
    switcher.setAttribute('aria-label', `${config.title} panel view`);
    switcher.innerHTML = `
      <button type="button" role="tab" data-module-view="design" aria-controls="${moduleId}-left-design-view" aria-selected="true" class="active">Design</button>
      <button type="button" role="tab" data-module-view="drawing" aria-controls="${moduleId}-left-drawing-view" aria-selected="false">Drawing</button>`;
    return switcher;
  }

  function createPanelView(moduleId, config, view) {
    const section = document.createElement('section');
    section.className = `module-panel-view ${config.modeClass} module-panel-view-${view}`;
    section.id = `${moduleId}-left-${view}-view`;
    section.dataset.modulePanelView = moduleId;
    section.dataset.view = view;
    section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-labelledby', `${moduleId}-module-view-switch`);
    section.hidden = view !== 'design';
    if (view === 'drawing') {
      section.innerHTML = `<div class="module-drawing-tools-host" data-module-drawing-host="${moduleId}"></div>`;
    }
    return section;
  }

  function createCommandCard(title, kind) {
    const card = document.createElement('section');
    card.className = `module-drawing-command module-drawing-command-${kind}`;
    const heading = document.createElement('div');
    heading.className = 'module-drawing-command-heading';
    heading.textContent = title;
    card.appendChild(heading);
    return card;
  }

  function mountDrawingTools(moduleId, config, drawingView) {
    const host = $('[data-module-drawing-host]', drawingView);
    if (!host) return [];
    const mounted = [];

    config.tools.forEach((tool) => {
      const node = $(tool.selector);
      if (!node || host.contains(node)) return;
      const card = createCommandCard(tool.title, tool.kind);
      card.appendChild(node);
      host.appendChild(card);
      mounted.push({ selector: tool.selector, id: node.id || null, parent: card.className });
    });

    if (!mounted.length) {
      const note = document.createElement('p');
      note.className = 'module-drawing-empty';
      note.textContent = 'Drawing controls will appear here for this module.';
      host.appendChild(note);
    }
    return mounted;
  }

  function setView(moduleId, view, persist = true) {
    const config = CONFIG[moduleId];
    if (!config) return;
    const safeView = view === 'drawing' ? 'drawing' : 'design';
    activeViews[moduleId] = safeView;

    const switcher = $(`[data-module-view-switch="${moduleId}"]`, panel());
    const views = $$(`[data-module-panel-view="${moduleId}"]`, panel());
    if (switcher) {
      $$('[data-module-view]', switcher).forEach((button) => {
        const active = button.dataset.moduleView === safeView;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', active ? 'true' : 'false');
        button.tabIndex = active ? 0 : -1;
      });
    }
    views.forEach((viewPanel) => {
      viewPanel.hidden = viewPanel.dataset.view !== safeView;
    });
    if (persist && global.App && global.App.Storage) {
      global.App.Storage.set(`modulePanelView:${moduleId}`, safeView);
    }
  }

  function buildModule(moduleId, config) {
    const left = panel();
    if (!left) return null;
    const header = $(`#panel-left > .panel-header.${config.modeClass}`);
    if (!header) return null;

    const contentNodes = Array.from(left.children).filter((node) =>
      node.classList && node.classList.contains(config.modeClass) &&
      (node.classList.contains('search-row') || node.classList.contains('panel-body'))
    );

    const switcher = createViewSwitch(moduleId, config);
    const designView = createPanelView(moduleId, config, 'design');
    const drawingView = createPanelView(moduleId, config, 'drawing');
    header.insertAdjacentElement('afterend', switcher);
    switcher.insertAdjacentElement('afterend', designView);
    designView.insertAdjacentElement('afterend', drawingView);
    contentNodes.forEach((node) => designView.appendChild(node));

    const mounted = mountDrawingTools(moduleId, config, drawingView);
    const saved = global.App && global.App.Storage
      ? global.App.Storage.get(`modulePanelView:${moduleId}`, 'design')
      : 'design';
    setView(moduleId, saved, false);
    return { moduleId, mounted };
  }

  function init() {
    if (initialized) return;
    initialized = true;
    const left = panel();
    if (!left) return;

    const results = {};
    Object.entries(CONFIG).forEach(([moduleId, config]) => {
      results[moduleId] = buildModule(moduleId, config);
    });

    left.addEventListener('click', (event) => {
      const button = event.target.closest('[data-module-view]');
      if (!button || !left.contains(button)) return;
      const switcher = button.closest('[data-module-view-switch]');
      if (!switcher) return;
      setView(switcher.dataset.moduleViewSwitch, button.dataset.moduleView);
    });

    global.App = global.App || {};
    global.App.ModulePanelViews = {
      init, setView,
      current: (moduleId) => activeViews[moduleId] || 'design',
      mounted: results,
    };
  }

  global.App = global.App || {};
  global.App.ModulePanelViews = { init, setView, current: (moduleId) => activeViews[moduleId] || 'design' };
})(window);
