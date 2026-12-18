/**
 * Price Library workspace
 * ---------------------------------------------------------------------
 * Edits a local rate book and creates immutable project estimate
 * snapshots. This workspace deliberately does not invent market prices.
 */
(function (global) {
  'use strict';

  const PriceLibrary = global.App.PriceLibrary;
  const state = global.App.state;
  const bus = global.App.bus;
  let selectedItemId = null;
  let searchTerm = '';
  let categoryFilter = 'all';
  let showArchived = false;
  let showNewItem = false;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function money(value, currency) {
    return `${currency === 'INR' || !currency ? '₹' : currency + ' '}${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  function itemRate(item) { return PriceLibrary.currentRate(item); }
  function currentItem() { return PriceLibrary.getItem(selectedItemId) || PriceLibrary.listItems({ includeArchived: showArchived })[0] || null; }

  function render() {
    const root = document.getElementById('pricing-body');
    if (!root) return;
    const items = PriceLibrary.listItems({ includeArchived: showArchived, category: categoryFilter === 'all' ? null : categoryFilter, search: searchTerm });
    const item = currentItem();
    if (item && !selectedItemId) selectedItemId = item.id;
    const totals = global.App.Calc.projectTotals(state.columns, state.project);
    const estimate = PriceLibrary.estimateQuantities(totals.steelByGrade, totals.concreteByGrade, state.project);
    const lastSnapshot = (state.project.priceSnapshots || [])[0] || null;

    root.innerHTML = `
      <div class="module-page">
        <header class="module-heading">
          <div><div class="eyebrow">PROJECT COMMERCIAL DATA</div><h2>Price Library</h2><p>Maintain your own dated material, labour and equipment rates. SteelIQ does not fetch or assume live market prices.</p></div>
          <div class="module-actions"><button class="btn" id="price-snapshot">Save estimate snapshot</button></div>
        </header>

        <div class="module-metrics">
          <div class="metric-card"><span>Rate items</span><strong>${PriceLibrary.listItems({ includeArchived: true }).length}</strong><small>catalogue records</small></div>
          <div class="metric-card"><span>Current estimate</span><strong>${money(estimate.totalCost, estimate.currency)}</strong><small>${estimate.isComplete ? 'all required rates found' : `${estimate.missingRates.length} rate(s) missing`}</small></div>
          <div class="metric-card"><span>Rate history</span><strong>${PriceLibrary.listItems({ includeArchived: true }).reduce((n, x) => n + x.rateHistory.length, 0)}</strong><small>dated rate entries</small></div>
          <div class="metric-card"><span>Last snapshot</span><strong>${lastSnapshot ? esc(lastSnapshot.asOfDate) : '—'}</strong><small>${lastSnapshot ? money(lastSnapshot.totalCost, lastSnapshot.currency) : 'not saved yet'}</small></div>
        </div>

        <div class="module-grid pricing-grid">
          <section class="module-card rate-list-card">
            <div class="module-card-head"><div><h3>Rate catalogue</h3><p>Click an item to view its history and add a new rate.</p></div><label class="module-check"><input id="price-show-archived" type="checkbox" ${showArchived ? 'checked' : ''}> Show archived</label></div>
            <div class="module-filters">
              <input id="price-search" type="search" placeholder="Search items or codes…" value="${esc(searchTerm)}">
              <select id="price-category"><option value="all">All categories</option>${Object.keys(PriceLibrary.CATEGORY_LABELS).map((k) => `<option value="${k}" ${categoryFilter === k ? 'selected' : ''}>${PriceLibrary.CATEGORY_LABELS[k]}</option>`).join('')}</select>
            </div>
            <div class="module-table-wrap"><table class="module-table"><thead><tr><th>Item</th><th>Category</th><th>Unit</th><th>Current rate</th><th>Valid from</th><th></th></tr></thead><tbody>
              ${items.length ? items.map((entry) => {
                const rate = itemRate(entry);
                return `<tr class="${entry.id === (item && item.id) ? 'selected-row' : ''} ${entry.archived ? 'archived-row' : ''}">
                  <td><button class="table-link" data-select-item="${esc(entry.id)}"><strong>${esc(entry.name)}</strong><small class="mono">${esc(entry.code)}</small></button></td>
                  <td>${esc(PriceLibrary.CATEGORY_LABELS[entry.category] || entry.category)}</td><td>${esc(entry.unit)}</td>
                  <td class="mono">${rate ? money(PriceLibrary.fromMinorUnits(rate.amountMinorUnits), rate.currency) : '<span class="muted-text">Not set</span>'}</td>
                  <td class="mono">${rate ? esc(rate.effectiveFrom) : '—'}</td>
                  <td><button class="mini-action" data-archive-item="${esc(entry.id)}" data-archive-state="${entry.archived ? '0' : '1'}">${entry.archived ? 'Restore' : 'Archive'}</button></td>
                </tr>`;
              }).join('') : '<tr><td colspan="6" class="empty-cell">No rate items match this filter.</td></tr>'}
            </tbody></table></div>
            <div class="module-footnote">Rate amounts are saved as integer paise. The latest rate effective on or before today is treated as current.</div>
          </section>

          <aside class="module-card rate-editor-card">
            <div class="module-card-head"><div><h3>${showNewItem ? 'Create item & rate' : 'Add a rate'}</h3><p>${showNewItem ? 'Create a custom catalogue item and its first rate.' : 'Each update appends a dated record; previous rates remain in history.'}</p></div><button class="mini-action" id="price-toggle-new">${showNewItem ? 'Choose existing' : '+ New item'}</button></div>
            <form id="price-rate-form" class="module-form">
              ${showNewItem ? `
                <div class="field"><label for="price-new-name">Item name</label><input id="price-new-name" required placeholder="e.g. TMT steel cutting labour"></div>
                <div class="field-row"><div class="field"><label for="price-new-category">Category</label><select id="price-new-category">${Object.keys(PriceLibrary.CATEGORY_LABELS).map((k) => `<option value="${k}">${PriceLibrary.CATEGORY_LABELS[k]}</option>`).join('')}</select></div><div class="field"><label for="price-new-unit">Unit</label><input id="price-new-unit" required placeholder="kg, m³, day"></div></div>
                <div class="field"><label for="price-new-code">Item code <span class="muted-text">(optional)</span></label><input id="price-new-code" placeholder="Auto-generated from name"></div>
              ` : `
                <div class="field"><label for="price-item-select">Catalogue item</label><select id="price-item-select">${PriceLibrary.listItems({ includeArchived: true }).map((entry) => `<option value="${esc(entry.id)}" ${item && entry.id === item.id ? 'selected' : ''}>${esc(entry.name)} · ${esc(entry.unit)}${entry.archived ? ' · archived' : ''}</option>`).join('')}</select></div>
                ${item ? `<div class="selected-item-note"><strong>${esc(item.code)}</strong><span>${esc(item.group || PriceLibrary.CATEGORY_LABELS[item.category])} · ${esc(item.unit)}${item.archived ? ' · archived — restore before adding a rate' : ''}</span></div>` : '<div class="notice">Create a catalogue item before entering a rate.</div>'}
              `}
              <div class="field"><label for="price-amount">Rate (₹ per ${showNewItem ? 'selected unit' : esc(item ? item.unit : 'unit')})</label><input id="price-amount" type="number" min="0" step="0.01" required placeholder="Enter your rate"></div>
              <div class="field-row"><div class="field"><label for="price-effective">Effective from</label><input id="price-effective" type="date" value="${PriceLibrary.todayISO()}" required></div><div class="field"><label for="price-tax">Tax (%)</label><input id="price-tax" type="number" min="0" max="100" step="0.01" value="0"></div></div>
              <div class="field"><label for="price-source">Source / Supplier</label><input id="price-source" placeholder="Supplier, quotation, schedule of rates…"></div>
              <div class="field"><label for="price-location">Market / Location</label><input id="price-location" placeholder="City, district or project location"></div>
              <div class="field"><label for="price-notes">Notes</label><textarea id="price-notes" rows="2" placeholder="Grade, brand, delivery terms, quote reference…"></textarea></div>
              <div class="field"><label for="price-tax-treatment">Tax treatment</label><select id="price-tax-treatment"><option value="exclusive">Rate excludes tax</option><option value="inclusive">Rate includes tax</option></select></div>
              <button class="btn btn-primary btn-block" type="submit" ${!showNewItem && (!item || item.archived) ? 'disabled' : ''}>Save dated rate</button>
            </form>
            <div id="price-editor-message" class="module-inline-message" aria-live="polite"></div>
          </aside>
        </div>

        <section class="module-card history-card">
          <div class="module-card-head"><div><h3>Rate history${item ? ` — ${esc(item.name)}` : ''}</h3><p>Historical entries are retained after a rate update or item archive.</p></div></div>
          ${item && item.rateHistory.length ? `<div class="module-table-wrap"><table class="module-table"><thead><tr><th>Effective from</th><th>Rate</th><th>Market</th><th>Source</th><th>Tax</th><th>Recorded</th></tr></thead><tbody>${item.rateHistory.slice().sort((a,b) => b.effectiveFrom.localeCompare(a.effectiveFrom)).map((r) => `<tr><td class="mono">${esc(r.effectiveFrom)}</td><td class="mono">${money(PriceLibrary.fromMinorUnits(r.amountMinorUnits), r.currency)} / ${esc(item.unit)}</td><td>${esc(r.location || '—')}</td><td>${esc(r.source || '—')}</td><td>${(r.taxBasisPoints || 0) / 100}% ${r.taxTreatment === 'inclusive' ? 'incl.' : 'excl.'}</td><td class="mono">${esc((r.createdAt || '').slice(0,10) || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-cell">No rate history for this item yet. Add the first dated rate above.</div>'}
        </section>

        <section class="module-card estimate-card">
          <div class="module-card-head"><div><h3>Current project estimate</h3><p>Uses calculated column reinforcement weights and concrete volumes with the matching grade-specific rate.</p></div><strong class="estimate-total">${money(estimate.totalCost, estimate.currency)}</strong></div>
          ${estimate.lines.length ? `<div class="module-table-wrap"><table class="module-table"><thead><tr><th>Description</th><th>Quantity</th><th>Unit rate</th><th>Amount</th><th>Rate source</th></tr></thead><tbody>${estimate.lines.map((line) => `<tr><td>${esc(line.description)}</td><td class="mono">${Number(line.quantity).toLocaleString('en-IN',{maximumFractionDigits:2})} ${esc(line.unit)}</td><td class="mono">${money(line.unitRate, estimate.currency)}</td><td class="mono">${money(line.cost, estimate.currency)}</td><td>${esc(line.source || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty-cell">No priced column quantities yet. Enter the grade-specific reinforcement and concrete rates in the catalogue.</div>'}
          ${estimate.missingRates.length ? `<div class="module-warning"><strong>Missing rates:</strong> ${estimate.missingRates.map((m) => `${esc(m.description)} (${esc(m.unit)})`).join(' · ')}</div>` : '<div class="module-success">All grade-specific rates needed for the current column estimate are available.</div>'}
          <div class="module-footnote">${esc(estimate.note)}</div>
        </section>
      </div>`;

    bindEvents();
  }

  function bindEvents() {
    const root = document.getElementById('pricing-body');
    const search = root.querySelector('#price-search');
    search.addEventListener('change', () => { searchTerm = search.value.trim(); render(); });
    search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { searchTerm = search.value.trim(); render(); } });
    root.querySelector('#price-category').addEventListener('change', (e) => { categoryFilter = e.target.value; render(); });
    root.querySelector('#price-show-archived').addEventListener('change', (e) => { showArchived = e.target.checked; render(); });
    root.querySelectorAll('[data-select-item]').forEach((button) => button.addEventListener('click', () => { selectedItemId = button.dataset.selectItem; showNewItem = false; render(); }));
    root.querySelectorAll('[data-archive-item]').forEach((button) => button.addEventListener('click', () => {
      PriceLibrary.setArchived(button.dataset.archiveItem, button.dataset.archiveState === '1');
      render();
    }));
    const select = root.querySelector('#price-item-select');
    if (select) select.addEventListener('change', () => { selectedItemId = select.value; render(); });
    root.querySelector('#price-toggle-new').addEventListener('click', () => { showNewItem = !showNewItem; render(); });
    root.querySelector('#price-rate-form').addEventListener('submit', (event) => {
      event.preventDefault();
      try {
        let itemId = selectedItemId;
        if (showNewItem) {
          const item = PriceLibrary.addItem({
            name: root.querySelector('#price-new-name').value,
            category: root.querySelector('#price-new-category').value,
            unit: root.querySelector('#price-new-unit').value,
            code: root.querySelector('#price-new-code').value,
          });
          itemId = item.id;
          selectedItemId = item.id;
        } else if (root.querySelector('#price-item-select')) {
          itemId = root.querySelector('#price-item-select').value;
          selectedItemId = itemId;
        }
        PriceLibrary.addRate(itemId, {
          amount: root.querySelector('#price-amount').value,
          effectiveFrom: root.querySelector('#price-effective').value,
          source: root.querySelector('#price-source').value,
          location: root.querySelector('#price-location').value,
          taxPercent: root.querySelector('#price-tax').value,
          taxTreatment: root.querySelector('#price-tax-treatment').value,
          notes: root.querySelector('#price-notes').value,
        });
        showNewItem = false;
        global.App.Toast.show('Rate saved to Price Library');
        render();
      } catch (error) {
        const message = root.querySelector('#price-editor-message');
        if (message) message.textContent = error.message;
      }
    });
    root.querySelector('#price-snapshot').addEventListener('click', () => {
      const snapshot = PriceLibrary.saveProjectSnapshot(state.columns, state);
      global.App.Toast.show(`Estimate snapshot saved · ${money(snapshot.totalCost, snapshot.currency)}`);
      render();
    });
  }

  function init() {
    bus.on('state:loaded', render);
    bus.on('state:changed', render);
    bus.on('pricing:snapshot-saved', render);
    render();
  }

  global.App = global.App || {};
  global.App.PricingPanel = { init, render };
})(window);
