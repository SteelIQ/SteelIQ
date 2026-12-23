/** Load take-down table for the Building Modeler. Recalculate is explicit so results never change silently. */
(function (global) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ORDER = { footing: 0, column: 1, beam: 2 };
  let lastResult = null;

  function table(model, res) {
    const byId = new Map((model.physicalElements || []).map((e) => [e.id, e]));
    const rows = Object.entries(res.byElement).filter(([, r]) => ORDER[r.type] !== undefined)
      .sort((a, b) => ORDER[a[1].type] - ORDER[b[1].type] || String(a[0]).localeCompare(String(b[0])));
    const name = (id) => { const e = byId.get(id); return esc(e ? e.name : id); };
    const body = rows.map(([id, r]) => `<tr><td>${name(id)}</td><td>${esc(r.type)}</td>
      <td class="num">${r.factoredKN.toFixed(1)}</td><td class="num">${r.serviceKN ? r.serviceKN.toFixed(1) : '—'}</td>
      <td class="takedown-src">${r.sources.map((s) => `${esc(s.kind)} ${name(s.from)} ${s.value} ${esc(s.unit)}`).join('; ')}</td></tr>`).join('');
    return rows.length ? `<table class="takedown-table"><thead><tr><th>Element</th><th>Type</th><th>Factored kN</th><th>Service kN</th><th>Sources</th></tr></thead><tbody>${body}</tbody></table>`
      : '<p>No columns, beams or footings found.</p>';
  }

  function render() {
    const root = document.getElementById('takedown-root'); if (!root) return;
    const model = global.App.state && global.App.state.buildingModel;
    if (!lastResult && model && global.App.LoadTakedown) { try { lastResult = global.App.LoadTakedown.compute(model); lastResult.preview = true; } catch (e) { lastResult = null; } }
    const warn = lastResult ? lastResult.warnings : [];
    root.innerHTML = `<div class="building-control-group"><span class="building-control-label">LOAD TAKE-DOWN</span>
      <button type="button" class="btn btn-primary" id="takedown-run">Recalculate from building</button>
      <button type="button" class="btn" id="takedown-apply" title="Adds a 'From building' load case to column types and footings, then you must re-run their designs">Apply to column &amp; footing designs</button>
      <p class="takedown-help"><b>Recalculate</b> refreshes the table and saves it on each element. <b>Apply</b> adds a "From building" load case: open <b>Column</b> &rarr; select the column &rarr; <b>Loads</b>, or <b>Footing</b> &rarr; select the footing &rarr; load cases.</p>
      <p class="takedown-note">${esc(lastResult ? lastResult.method : 'Screening only: simply-supported beams, pin-ended columns, factored loads. Results are stored as a separate read-only case on each element.')}</p>
      ${warn.length ? `<ul class="takedown-warn">${warn.map((w) => `<li>${esc(w.message)}</li>`).join('')}</ul>` : ''}
      ${lastResult && model ? table(model, lastResult) : '<p class="takedown-note">Nothing to show yet — add columns, beams, slabs and footings to the building model.</p>'}</div>`;
    const btn = document.getElementById('takedown-run');
    const ap = document.getElementById('takedown-apply');
    if (ap) ap.onclick = () => {
      const st = global.App.state; lastResult = global.App.LoadTakedown.applyToDesigns(st);
      const a = lastResult.applied; lastResult.warnings = lastResult.warnings.concat(a.skipped.map((m) => ({ message: m })));
      lastResult.method += ` Applied to ${a.columns} column type(s) and ${a.footings} footing(s) — re-run their designs.`;
      if (st._scheduleSave) st._scheduleSave(); global.App.bus && global.App.bus.emit('state:changed'); render();
    };
    if (btn) btn.onclick = () => {
      const m = global.App.state.buildingModel;
      lastResult = global.App.LoadTakedown.apply(m);
      if (global.App.state._scheduleSave) global.App.state._scheduleSave();
      render();
    };
  }
  global.App = global.App || {};
  global.App.LoadTakedownPanel = { render };
})(window);
