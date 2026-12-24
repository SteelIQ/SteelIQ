/** Load take-down table for the Building Modeler. Recalculate is explicit so results never change silently. */
(function (global) {
  'use strict';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ORDER = { footing: 0, column: 1, beam: 2 };
  let lastResult = null;
  let lastModelRef = null;
  let lastBulkReport = null;

  function table(model, res) {
    const byId = new Map((model.physicalElements || []).map((e) => [e.id, e]));
    const rows = Object.entries(res.byElement).filter(([, r]) => ORDER[r.type] !== undefined)
      .sort((a, b) => ORDER[a[1].type] - ORDER[b[1].type] || String(a[0]).localeCompare(String(b[0])));
    const name = (id) => { const e = byId.get(id); return esc(e ? e.name : id); };
    const body = rows.map(([id, r]) => `<tr><td>${name(id)}</td><td>${esc(r.type)}</td>
      <td class="num">${r.factoredKN.toFixed(1)}</td><td class="num">${r.serviceKN ? r.serviceKN.toFixed(1) : '—'}</td>
      <td class="takedown-src">${r.sources.map((s) => `${esc(s.kind)} ${name(s.from)} ${s.value} ${esc(s.unit)}`).join('; ')}</td></tr>`).join('');
    return rows.length ? `<div class="takedown-table-wrap"><table class="takedown-table"><thead><tr><th>Element</th><th>Type</th><th>Factored kN</th><th>Service kN</th><th>Sources</th></tr></thead><tbody>${body}</tbody></table></div>`
      : '<p>No columns, beams or footings found.</p>';
  }

  let lastRevision = -1;

  function render() {
    const root = document.getElementById('takedown-root'); if (!root) return;
    const appState = global.App.state;
    const model = appState && appState.buildingModel;
    if (!model) { root.innerHTML = '<div class="building-data-empty large">No building model is loaded.</div>'; return; }
    if (!lastResult || lastModelRef !== model || lastRevision !== Number(model.revision || 0)) {
      try { lastResult = global.App.LoadTakedown.compute(model); lastResult.preview = true; lastModelRef = model; lastRevision = Number(model.revision || 0); }
      catch (error) { lastResult = null; }
    }
    const result = lastResult;
    const warnings = result ? result.warnings || [] : [];
    const rows = result ? Object.values(result.byElement || {}) : [];
    const totalFactored = rows.reduce((sum, row) => sum + (Number(row.factoredKN) || 0), 0);
    const totalService = rows.reduce((sum, row) => sum + (Number(row.serviceKN) || 0), 0);
    const columns = rows.filter((row) => row.type === 'column').length;
    const beams = rows.filter((row) => row.type === 'beam').length;
    const foundations = rows.filter((row) => row.type === 'footing').length;
    const slabSummary = global.App.BulkSlabAnalysis ? global.App.BulkSlabAnalysis.summary(appState) : { total: 0, current: 0, missing: 0, stale: 0, unlinked: 0 };
    const stateBadge = document.getElementById('takedown-state');
    if (stateBadge) { stateBadge.textContent = result && !result.preview ? 'Recalculated' : 'Preview only'; stateBadge.className = result && !result.preview ? 'badge-ok' : 'badge-neutral'; }
    root.innerHTML = `<div class="takedown-workspace">
      <section class="takedown-action-row">
        <div><strong>GRAVITY LOAD TRANSFER</strong><span>Recalculate after geometry, section, load or connectivity changes.</span></div>
        <div class="takedown-actions">
          <button type="button" class="btn" id="takedown-analyze-slabs">Analyze all physical slabs (${slabSummary.total})</button>
          <button type="button" class="btn" id="takedown-analyze-stale-slabs" data-only-stale="true">Analyze missing / stale (${slabSummary.missing + slabSummary.stale})</button>
          <button type="button" class="btn btn-primary" id="takedown-run">Recalculate from building</button>
          <button type="button" class="btn" id="takedown-apply" title="Adds a From building load case to linked column types and footings; re-run member design afterwards">Apply to column &amp; footing designs</button>
        </div>
      </section>
      <section class="takedown-metrics" aria-label="Load take-down summary">
        <div class="takedown-metric"><span>Factored load total</span><strong>${totalFactored.toFixed(1)} <small>kN</small></strong></div>
        <div class="takedown-metric"><span>Service load total</span><strong>${totalService.toFixed(1)} <small>kN</small></strong></div>
        <div class="takedown-metric"><span>Columns with results</span><strong>${columns}</strong></div>
        <div class="takedown-metric"><span>Beams / foundations</span><strong>${beams} / ${foundations}</strong></div>
      </section>
      <section class="takedown-slab-readiness">
        <div><strong>PHYSICAL SLAB ANALYSIS</strong><span>${slabSummary.current} current · ${slabSummary.missing} missing · ${slabSummary.stale} stale · ${slabSummary.unlinked} unlinked</span></div>
        <small>Each physical panel is analysed with its own dimensions, instance loads, reinforcement and resolved supporting beam IDs. Results are stored per physical slab.</small>
      </section>
      ${lastBulkReport ? `<section class="takedown-bulk-report"><strong>Last bulk analysis</strong><span>${lastBulkReport.analyzed} analyzed · ${lastBulkReport.alreadyCurrent} already current · ${lastBulkReport.skipped} skipped · ${lastBulkReport.failed} failed</span><small>${lastBulkReport.statusCounts['checks-failed'] || 0} with failed checks · ${lastBulkReport.statusCounts['review-required'] || 0} requiring engineering review · ${lastBulkReport.unsupportedEdges} unsupported loaded edges · ${lastBulkReport.openingPanels} panels with openings</small>${lastBulkReport.failures.length ? `<ul>${lastBulkReport.failures.slice(0, 12).map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul>` : ''}${lastBulkReport.skippedItems.length ? `<details><summary>${lastBulkReport.skippedItems.length} skipped physical slabs</summary><ul>${lastBulkReport.skippedItems.slice(0, 20).map((item) => `<li>${esc(item.message)}</li>`).join('')}</ul></details>` : ''}</section>` : ''}
      <section class="takedown-result-card">
        <div class="takedown-section-heading"><div><h3>Element load-transfer schedule</h3><p>Factored and service axial load values with the contributing source path.</p></div><span class="badge-neutral">${rows.length} result rows</span></div>
        ${result ? table(model, result) : '<div class="building-data-empty">Load calculation could not be completed.</div>'}
      </section>
      ${warnings.length ? `<section class="takedown-warning-card"><div class="takedown-section-heading"><div><h3>Review required</h3><p>These issues prevent complete or verified load transfer.</p></div><span class="badge-warn">${warnings.length} warnings</span></div><ul class="takedown-warn">${warnings.map((warning) => `<li>${esc(warning.message)}</li>`).join('')}</ul></section>` : '<div class="takedown-clear-note">No load-path warnings were reported by this screening calculation.</div>'}
      <div class="takedown-method-note"><strong>Method and scope</strong><span>${esc(result ? result.method : 'Screening calculation unavailable.')} This is a simplified gravity-load take-down using the current model connectivity; it is not a global structural analysis and does not calculate frame stiffness, lateral load distribution, dynamic effects or design actions for every element family.</span></div>
    </div>`;
    const bulkButtons = [document.getElementById('takedown-analyze-slabs'), document.getElementById('takedown-analyze-stale-slabs')].filter(Boolean);
    bulkButtons.forEach((bulkButton) => { bulkButton.onclick = (event) => {
      try {
        if (!global.App.BulkSlabAnalysis) throw new Error('Bulk slab analysis is not loaded.');
        const analyzeStaleOnly = event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.onlyStale === 'true';
        lastBulkReport = global.App.BulkSlabAnalysis.run(appState, { onlyStale: analyzeStaleOnly });
        // Slab result storage does not mutate physical geometry/model.revision, but
        // it changes the inputs consumed by Load Take-down. Invalidate the cached
        // preview explicitly so the next render sees the newly stored per-panel loads.
        lastResult = null;
        lastModelRef = null;
        lastRevision = -1;
        if (appState._scheduleSave) appState._scheduleSave();
        global.App.bus && global.App.bus.emit('state:changed', appState.snapshot());
        global.App.Toast.show(`Physical slab analysis: ${lastBulkReport.analyzed} analyzed, ${lastBulkReport.skipped} skipped, ${lastBulkReport.failed} failed. Review each design status before transferring loads.`, lastBulkReport.failed ? { danger: true } : undefined);
        render();
      } catch (error) {
        global.App.Toast.show(error.message || 'Bulk slab analysis failed.', { danger: true });
      }
    }; });
    const btn = document.getElementById('takedown-run');
    const applyButton = document.getElementById('takedown-apply');
    if (applyButton) applyButton.onclick = () => {
      const st = global.App.state;
      lastResult = global.App.LoadTakedown.applyToDesigns(st);
      const applied = lastResult.applied;
      lastResult.warnings = lastResult.warnings.concat(applied.skipped.map((message) => ({ message })));
      lastResult.preview = false;
      lastResult.method += ` Applied to ${applied.columns} column type(s) and ${applied.footings} footing(s) — re-run their designs.`;
      lastModelRef = st.buildingModel;
      lastRevision = Number(st.buildingModel.revision || 0);
      if (st._scheduleSave) st._scheduleSave();
      global.App.bus && global.App.bus.emit('state:changed');
      render();
    };
    if (btn) btn.onclick = () => {
      lastResult = global.App.LoadTakedown.apply(model);
      lastResult.preview = false;
      lastModelRef = model;
      lastRevision = Number(model.revision || 0);
      if (appState._scheduleSave) appState._scheduleSave();
      render();
    };
  }

  global.App = global.App || {};
  global.App.LoadTakedownPanel = { render, lastBulkReport: () => lastBulkReport };
})(window);
