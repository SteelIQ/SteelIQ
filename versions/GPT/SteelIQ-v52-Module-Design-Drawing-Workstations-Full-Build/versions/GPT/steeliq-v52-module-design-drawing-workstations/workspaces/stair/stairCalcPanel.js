/**
 * StairCalcPanel — "Calculations" tab: stat cards, safety checks, geometry,
 * per-flight design summary, steel takeoff by mark and project totals.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;
  const U = global.App.StairUI;
  const { escapeHtml, fmt, badgeClass, statusLabel, statCard } = U;
  const root = () => document.getElementById('stair-calc-body');

  function projectSection() {
    if (!state.stairs.length) return '';
    const t = global.App.StairCalc.projectTotals(state.stairs, state.project);
    const cur = state.project.currency;
    return `<div class="calc-section"><h4>Project Summary — all staircases</h4>
      <table class="calc-table"><thead><tr><th>Stair</th><th>Type</th><th>Qty</th><th>Concrete</th><th>Steel</th><th>Formwork</th><th>Total conc.</th><th>Total steel</th><th></th></tr></thead><tbody>
      ${t.rows.map((r) => `<tr><td>${escapeHtml(r.name)}</td><td>${escapeHtml(r.type)}</td><td>${r.quantity}</td><td>${fmt(r.concreteM3, 3)} m³</td><td>${fmt(r.steelKg, 1)} kg</td><td>${fmt(r.formworkM2, 1)} m²</td><td>${fmt(r.totalConcreteM3, 2)} m³</td><td>${fmt(r.totalSteelKg, 0)} kg</td><td><span class="badge ${badgeClass(r.status)}">${statusLabel(r.status)}</span></td></tr>`).join('')}
      <tr class="calc-table-total"><td colspan="6">Project totals</td><td>${fmt(t.totalConcreteM3, 2)} m³</td><td>${fmt(t.totalSteelKg, 0)} kg</td><td></td></tr></tbody></table>
      <div class="field-hint">Formwork ${fmt(t.totalFormworkM2, 1)} m² · steel ${cur}${fmt(t.steelCost, 0)} · concrete ${cur}${fmt(t.concreteCost, 0)} · estimated total <strong>${cur}${fmt(t.totalCost, 0)}</strong></div></div>`;
  }

  function render() {
    const el = root();
    if (!el) return;
    const st = state.getSelectedStair();
    if (!st) { el.innerHTML = `<div class="panel-empty" style="padding:40px;">Select a staircase to see its calculations.</div>${projectSection()}`; return; }
    const s = global.App.StairCalc.summary(st);
    const g = s.geo;
    el.innerHTML = `
      <div class="calc-header"><h3>${escapeHtml(st.name)} <span class="text-muted" style="font-weight:400;">— ${global.App.StairTypes[st.type].label}, ${st.quantity} nos in building</span></h3>
        <span class="badge ${badgeClass(s.status)}">${statusLabel(s.status)}</span></div>
      <div class="calc-grid">
        ${statCard('Concrete', `${fmt(s.concreteM3, 3)} m³`, `per staircase · × ${s.qty} = ${fmt(s.totalConcreteM3, 2)} m³`)}
        ${statCard('Steel', `${fmt(s.steelKg, 1)} kg`, `per staircase · × ${s.qty} = ${fmt(s.totalSteelKg, 0)} kg`)}
        ${statCard('Steel / concrete', `${fmt(s.steelPerM3, 0)} kg/m³`, 'reinforcement intensity')}
        ${statCard('Formwork', `${fmt(s.formworkM2, 1)} m²`, 'soffit + sides + risers')}
        ${statCard('Risers', `${g.N} × ${fmt(g.R, 1)}`, `tread ${g.T} · ${fmt(g.thetaDeg, 1)}° · 2R+T ${fmt(g.twoRplusT, 0)}`)}
        ${statCard('Flights', `${g.flights.length}`, g.flights.map((f) => `${f.label}: ${f.n}R · L ${fmt(f.L, 0)}`).join(' · '))}
      </div>

      <div class="calc-section"><h4>Safety Checks <span class="text-muted" style="font-weight:400;text-transform:none;letter-spacing:0;">— ${escapeHtml(st.designCode)}</span></h4>
        <ul class="check-list">${s.checks.map((c) => `<li class="check-item"><span class="badge ${badgeClass(c.level)}">${c.level}</span><span>${escapeHtml(c.message)}</span></li>`).join('')}</ul></div>

      <div class="calc-section"><h4>Flight Design Summary</h4>
        <table class="calc-table"><thead><tr><th>Flight</th><th>L c/c</th><th>d</th><th>Mu</th><th>Ast req</th><th>Main</th><th>τv / kτc</th><th>L/d (allow)</th><th></th></tr></thead><tbody>
        ${s.flights.map(({ f, design: d }) => { const ok = d.flexure.sectionOk && d.shear.ok && d.deflection.ok && d.main.astProv >= d.main.astReq - 1e-6; return `<tr>
          <td>${f.label}</td><td>${fmt(f.L, 0)}</td><td>${fmt(d.d, 0)}</td><td>${fmt(d.Mu_sag)} kN·m/m</td><td>${fmt(d.main.astReq, 0)}</td>
          <td>T${d.main.dia}@${d.main.spacing}</td><td>${fmt(d.shear.tauV)} / ${fmt(d.shear.kTauC)}</td><td>${fmt(d.deflection.actual, 1)} (${fmt(d.deflection.allowed, 1)})</td>
          <td><span class="badge ${ok ? 'badge-ok' : 'badge-danger'}">${ok ? 'OK' : 'FAIL'}</span></td></tr>`; }).join('')}</tbody></table>
        <div class="field-hint">${escapeHtml(s.disclosure)}</div></div>

      <div class="calc-section"><h4>Steel Take-off by Mark</h4>
        <table class="calc-table"><thead><tr><th>Mark</th><th>Member</th><th>Description</th><th>Dia</th><th>Nos</th><th>Cut length</th><th>Total</th></tr></thead><tbody>
        ${s.bbsRows.map((r) => `<tr><td>${r.mark}</td><td>${r.member}</td><td>${escapeHtml(r.description)}</td><td>T${r.diameter}</td><td>${r.nos}</td><td>${r.cuttingLengthMm} mm</td><td>${fmt(r.totalKg)} kg</td></tr>`).join('')}
        <tr class="calc-table-total"><td colspan="6">Total per staircase</td><td>${fmt(s.steelKg)} kg</td></tr>
        <tr class="calc-table-total"><td colspan="6">Total × ${s.qty} in building</td><td>${fmt(s.totalSteelKg, 1)} kg</td></tr></tbody></table>
        <div class="field-hint">Main ${fmt(s.steelByKind.main, 1)} kg · distribution ${fmt(s.steelByKind.dist, 1)} kg · top ${fmt(s.steelByKind.top, 1)} kg · top distribution ${fmt(s.steelByKind.topDist, 1)} kg</div></div>

      <div class="calc-section"><h4>Support Reactions (per metre width)</h4>
        <table class="calc-table"><thead><tr><th>Flight</th><th>Service A</th><th>Service B</th><th>Factored A</th><th>Factored B</th><th>Total service</th></tr></thead><tbody>
        ${s.flights.map(({ f, reactions: r }) => `<tr><td>${f.label}</td><td>${fmt(r.serviceA)} kN/m</td><td>${fmt(r.serviceB)} kN/m</td><td>${fmt(r.factoredA)} kN/m</td><td>${fmt(r.factoredB)} kN/m</td><td>${fmt(r.totalServiceKn, 1)} kN</td></tr>`).join('')}</tbody></table>
        <div class="field-hint">Use these line loads when designing the supporting beams / walls (A = first support, B = last support of each flight).</div></div>
      ${projectSection()}`;
  }

  function init() {
    ['state:changed', 'state:loaded', 'stair:selected', 'module:changed'].forEach((ev) => bus.on(ev, () => { if (U.stageVisible('stair-calc-stage')) render(); }));
    render();
  }
  global.App = global.App || {};
  global.App.StairCalcPanel = { init, render };
})(window);
