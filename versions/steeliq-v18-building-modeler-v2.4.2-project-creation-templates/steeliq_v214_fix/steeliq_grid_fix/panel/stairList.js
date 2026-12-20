/**
 * StairList — left panel in Staircase mode: search, add, select, rename
 * (double-click), duplicate, delete. Mirrors panel/columnList.js.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const { escapeHtml } = global.App.StairUI;

  const listEl = () => document.getElementById('stair-list');
  const emptyEl = () => document.getElementById('stair-list-empty');

  function icon(name) {
    const icons = {
      copy: '<path d="M8 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M4 9H3a1 1 0 0 0-1 1v9a2 2 0 0 0 2 2h9a1 1 0 0 0 1-1v-1"/>',
      trash: '<path d="M3 6h18"/><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"/><path d="M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  }

  function render() {
    const ul = listEl();
    if (!ul) return;
    const stairs = state.getFilteredStairs();
    ul.innerHTML = '';
    emptyEl().style.display = stairs.length ? 'none' : 'block';
    stairs.forEach((st) => {
      let status = 'ok';
      try { status = global.App.StairCalc.summary(st).status; } catch (e) { status = 'warning'; }
      const li = document.createElement('li');
      li.className = 'column-item' + (st.id === state.selectedStairId ? ' selected' : '');
      li.dataset.id = st.id;
      li.innerHTML = `
        <span class="swatch" style="background:${st.swatch}"></span>
        <div class="ci-main">
          <input class="ci-name" value="${escapeHtml(st.name)}" readonly spellcheck="false" />
          <div class="ci-meta"><span class="stair-status-dot ${status}" title="${status}"></span>${global.App.StairTypes[st.type].label} · ${escapeHtml(st.story || 'No story set')}</div>
        </div>
        <span class="ci-qty" title="Quantity in building">×${st.quantity}</span>
        <div class="ci-actions">
          <button class="ci-action-btn" data-action="duplicate" title="Duplicate">${icon('copy')}</button>
          <button class="ci-action-btn danger" data-action="delete" title="Delete">${icon('trash')}</button>
        </div>`;
      ul.appendChild(li);
    });
  }

  function onClick(e) {
    const item = e.target.closest('.column-item');
    if (!item) return;
    const id = item.dataset.id;
    const btn = e.target.closest('[data-action]');
    if (btn) {
      if (btn.dataset.action === 'duplicate') {
        const c = state.duplicateStair(id);
        if (c) global.App.Toast.show(`Duplicated as ${c.name}`);
      } else {
        const st = state.getStair(id);
        if (st && confirm(`Delete staircase "${st.name}"? Ctrl+Z will restore it.`)) {
          state.deleteStair(id);
          global.App.Toast.show(`Deleted ${st.name}`, { danger: true });
        }
      }
      return;
    }
    state.selectStair(id);
  }

  function init() {
    const ul = listEl();
    ul.addEventListener('click', onClick);
    ul.addEventListener('dblclick', (e) => {
      const input = e.target.closest('.ci-name');
      if (!input) return;
      input.removeAttribute('readonly'); input.focus(); input.select();
    });
    ul.addEventListener('focusout', (e) => {
      const input = e.target.closest('.ci-name');
      if (!input) return;
      const id = input.closest('.column-item').dataset.id;
      const v = input.value.trim();
      input.setAttribute('readonly', 'true');
      if (!v) { render(); return; }
      state.updateStair(id, { name: v });
    });
    ul.addEventListener('keydown', (e) => { if (e.target.classList.contains('ci-name') && e.key === 'Enter') e.target.blur(); });

    let t = null;
    document.getElementById('stair-search').addEventListener('input', (e) => {
      const v = e.target.value; clearTimeout(t); t = setTimeout(() => state.setStairSearch(v), 120);
    });
    document.getElementById('btn-add-stair').addEventListener('click', () => {
      const st = state.addStair();
      global.App.Toast.show(`Added ${st.name}`);
    });

    ['state:changed', 'state:loaded', 'stair:selected', 'stair:search', 'module:changed'].forEach((ev) => bus.on(ev, render));
    render();
  }

  global.App = global.App || {};
  global.App.StairList = { init, render };
})(window);
