/**
 * StairDesignPanel — "Load & Design" tab (the staircase counterpart of the
 * column module's Load Analysis tab): per-flight load take-down, loading /
 * shear / bending-moment diagrams drawn from the exact statics in
 * StairLoads, and the full limit-state design record from StairDesign.
 */
(function (global) {
  'use strict';
  const state = global.App.state;
  const bus = global.App.bus;
  const U = global.App.StairUI;
  const { escapeHtml, fmt, badgeClass } = U;
  const root = () => document.getElementById('stair-design-body');
  let activeFlight = 0;

  const f1 = (n) => (Math.round(n * 10) / 10).toString();

  function diagram(title, L, series, opts) {
    const W = 680, H = opts.height || 170, pl = 46, pr = 24, pt = 22, pb = 26;
    const P = global.App.StairDrawing.palette();
    const X = (s) => pl + (s / L) * (W - pl - pr);
    const vals = series.map((p) => p.v);
    const vmax = Math.max(...vals, 1e-9), vmin = Math.min(...vals, 0);
    const span = (vmax - vmin) || 1;
    const Y = (v) => pt + (1 - (v - vmin) / span) * (H - pt - pb);
    const y0 = Y(0);
    let d = `M ${f1(X(series[0].s))} ${f1(y0)} `;
    series.forEach((p) => { d += `L ${f1(X(p.s))} ${f1(Y(p.v))} `; });
    d += `L ${f1(X(series[series.length - 1].s))} ${f1(y0)} Z`;
    let marks = '';
    (opts.marks || []).forEach((m) => {
      marks += `<circle cx="${f1(X(m.s))}" cy="${f1(Y(m.v))}" r="3.5" fill="${P.accent}"/><text x="${f1(X(m.s) + 6)}" y="${f1(Y(m.v) - 6)}" fill="${P.text}" font-size="11" font-family="monospace">${escapeHtml(m.label)}</text>`;
    });
    return `<div class="stair-diagram"><div class="stair-diagram-title">${escapeHtml(title)}</div>
      <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
        <line x1="${pl}" y1="${f1(y0)}" x2="${W - pr}" y2="${f1(y0)}" stroke="${P.muted}" stroke-width="1"/>
        <path d="${d}" fill="${opts.color}" fill-opacity="0.22" stroke="${opts.color}" stroke-width="1.8" stroke-linejoin="round"/>
        ${marks}
        <text x="${pl}" y="${H - 8}" fill="${P.muted}" font-size="10" font-family="monospace">0</text>
        <text x="${W - pr}" y="${H - 8}" fill="${P.muted}" font-size="10" font-family="monospace" text-anchor="end">${Math.round(L)} mm</text>
        <text x="6" y="${f1(y0 + 3)}" fill="${P.muted}" font-size="10" font-family="monospace">0</text>
        <text x="6" y="${pt + 4}" fill="${P.muted}" font-size="10" font-family="monospace">${opts.unit}</text>
      </svg></div>`;
  }

  function loadingDiagram(L, zones) {
    const W = 680, H = 110, pl = 46, pr = 24;
    const P = global.App.StairDrawing.palette();
    const X = (s) => pl + (s / L) * (W - pl - pr);
    const qmax = Math.max(...zones.map((z) => z.factored), 1);
    let out = '';
    zones.forEach((z) => {
      const h = 14 + 46 * (z.factored / qmax);
      out += `<rect x="${f1(X(z.s0))}" y="${f1(76 - h)}" width="${f1(X(z.s1) - X(z.s0))}" height="${f1(h)}" fill="${P.dim}" fill-opacity="0.22" stroke="${P.dim}" stroke-width="1.3"/>
        <text x="${f1((X(z.s0) + X(z.s1)) / 2)}" y="${f1(76 - h - 5)}" fill="${P.text}" font-size="11" font-family="monospace" text-anchor="middle">${fmt(z.factored)} kN/m</text>`;
    });
    out += `<line x1="${pl}" y1="80" x2="${W - pr}" y2="80" stroke="${P.muted}" stroke-width="2"/>
      <polygon points="${pl},82 ${pl - 7},96 ${pl + 7},96" fill="none" stroke="${P.muted}"/><circle cx="${W - pr}" cy="89" r="6" fill="none" stroke="${P.muted}"/>`;
    return `<div class="stair-diagram"><div class="stair-diagram-title">Factored loading — 1 m strip (kN per m of horizontal length)</div><svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${out}</svg></div>`;
  }

  function row(label, value, note) {
    return `<tr><td>${label}</td><td><strong>${value}</strong></td><td class="text-muted">${note || ''}</td></tr>`;
  }
  const pf = (ok) => `<span class="badge ${ok ? 'badge-ok' : 'badge-danger'}">${ok ? 'OK' : 'FAIL'}</span>`;

  function render() {
    const el = root();
    if (!el) return;
    const st = state.getSelectedStair();
    if (!st) { el.innerHTML = '<div class="panel-empty" style="padding:40px;">Select a staircase to see its load analysis and design.</div>'; return; }
    const s = global.App.StairCalc.summary(st);
    if (activeFlight >= s.flights.length) activeFlight = 0;
    const fl = s.flights[activeFlight];
    const { f, loads: ld, design: d } = fl;
    const A = global.App.StairDesign;
    const P = global.App.StairDrawing.palette();
    const cond = global.App.STAIR_SPAN_CONDITIONS[st.materials.spanCondition];

    const sfd = ld.factored.samples.map((p) => ({ s: p.s, v: p.V }));
    const bmd = ld.factored.samples.map((p) => ({ s: p.s, v: p.M }));

    el.innerHTML = `
      <div class="calc-header"><h3>${escapeHtml(st.name)} <span class="text-muted" style="font-weight:400;">— Load analysis &amp; limit-state design</span></h3></div>
      <div class="stair-tabbar">${s.flights.map((x, i) => `<button data-flight="${i}" class="${i === activeFlight ? 'active' : ''}">${x.f.label} · ${x.f.n}R · L ${fmt(x.f.L, 0)} mm</button>`).join('')}</div>

      <div class="calc-section"><h4>Load Take-down — ${f.label} <span class="text-muted" style="font-weight:400;text-transform:none;letter-spacing:0;">(kN/m² on plan, ${escapeHtml(ld.factors.label)})</span></h4>
        <table class="calc-table"><thead><tr><th>Zone</th><th>Length</th><th>Self-wt</th><th>Steps</th><th>Finish</th><th>Extra</th><th>Dead</th><th>Live</th><th>Factored</th></tr></thead><tbody>
        ${ld.zones.map((z) => `<tr><td>${z.label}</td><td>${fmt(z.length, 0)} mm</td><td>${fmt(z.selfWeight)}</td><td>${fmt(z.stepsWeight)}</td><td>${fmt(z.finish)}</td><td>${fmt(z.extraDead)}</td><td>${fmt(z.dead)}</td><td>${fmt(z.live)}</td><td><strong>${fmt(z.factored)}</strong></td></tr>`).join('')}</tbody></table>
        <div class="field-hint">Waist self-weight = γc·D/cosθ = ${fmt(st.materials.unitWeight)}×${fmt(f.D / 1000, 3)}/${fmt(global.App.StairGeometry.compute(st).cosT, 3)}; steps = γc·R/2. Total factored load on the strip ${fmt(ld.factored.total)} kN/m.</div></div>

      ${loadingDiagram(f.L, ld.zones)}
      ${diagram('Shear force diagram (kN/m width)', f.L, sfd, { color: P.accent, unit: 'V', marks: [{ s: 0, v: ld.factored.RA, label: `RA ${fmt(ld.factored.RA)}` }, { s: f.L, v: -ld.factored.RB, label: `RB ${fmt(ld.factored.RB)}` }] })}
      ${diagram('Bending moment diagram (kN·m/m width, sagging)', f.L, bmd, { color: P.dim, unit: 'M', marks: [{ s: ld.factored.sAtMmax, v: ld.factored.Mmax, label: `Mmax ${fmt(ld.factored.Mmax)} @ ${Math.round(ld.factored.sAtMmax)} mm` }] })}

      <div class="calc-section"><h4>Flexure — bottom steel</h4>
        <table class="calc-table"><tbody>
        ${row('Effective span', `${fmt(d.Leff, 0)} mm`, `lesser of c/c ${fmt(f.L, 0)} mm and clear + d (Cl 22.2)`)}
        ${row('Maximum moment (statics)', `${fmt(ld.factored.Mmax)} kN·m/m`, `at ${Math.round(ld.factored.sAtMmax)} mm from the first support`)}
        ${row('Design moment Mu', `${fmt(d.Mu_sag)} kN·m/m`, `${cond.label}: ×${cond.momentFactor}`)}
        ${row('Effective depth d', `${fmt(d.d, 0)} mm`, `D ${f.D} − cover ${st.materials.clearCover} − φ/2`)}
        ${row('Limiting moment Mu,lim', `${fmt(d.flexure.MuLimKnm)} kN·m/m`, `xu,max/d = ${d.flexure.xuMaxRatio} (${st.materials.steelGrade})`)}
        ${row('Ast calculated / minimum', `${fmt(d.flexure.astCalc, 0)} / ${fmt(d.flexure.astMin, 0)} mm²/m`, '0.12 % of b·D (Cl 26.5.2.1)')}
        ${row('Ast required → provided', `${fmt(d.main.astReq, 0)} → ${fmt(d.main.astProv, 0)} mm²/m`, `T${d.main.dia} @ ${d.main.spacing} mm (max ${fmt(d.main.maxSpacing, 0)})`)}
        ${row('Section check', pf(d.flexure.sectionOk && d.main.astProv >= d.main.astReq - 1e-6), '')}
        </tbody></table></div>

      <div class="calc-section"><h4>Shear</h4>
        <table class="calc-table"><tbody>
        ${row('Design shear Vu', `${fmt(d.Vu)} kN/m`, `at d from the support face (${Math.round(d.critDist)} mm from c/c)`)}
        ${row('τv = Vu / (b·d)', `${fmt(d.shear.tauV, 3)} N/mm²`, '')}
        ${row('τc (Table 19) × k', `${fmt(d.shear.tauC, 3)} × ${fmt(d.shear.k, 2)} = ${fmt(d.shear.kTauC, 3)} N/mm²`, `pt = ${fmt(100 * d.main.astProv / (1000 * d.d), 2)} %, k from Cl 40.2.1.1`)}
        ${row('τc,max (Table 20)', `${fmt(d.shear.tauCmax, 2)} N/mm²`, '')}
        ${row('Shear check', pf(d.shear.ok && d.shear.okMax), 'slabs carry no shear reinforcement')}
        </tbody></table></div>

      <div class="calc-section"><h4>Deflection &amp; anchorage</h4>
        <table class="calc-table"><tbody>
        ${row('Span / effective depth', `${fmt(d.deflection.actual, 1)}`, '')}
        ${row('Allowable = basic × kt', `${d.deflection.basic} × ${fmt(d.deflection.kt, 2)} = ${fmt(d.deflection.allowed, 1)}`, `fs = ${fmt(d.deflection.fs, 0)} N/mm², pt = ${fmt(d.deflection.pt, 2)} %`)}
        ${row('Deflection check', pf(d.deflection.ok), 'Cl 23.2.1')}
        ${row('Development length Ld', `${fmt(d.anchorageA.Ld, 0)} mm`, 'tension, deformed bars')}
        ${row('Anchorage at support A / B', `${fmt(Math.min(d.anchorageA.available, 99999), 0)} / ${fmt(Math.min(d.anchorageB.available, 99999), 0)} mm`, '1.3·M1/V + Lo (Cl 26.2.3.3)')}
        ${row('Anchorage check', pf(d.anchorageA.ok && d.anchorageB.ok), st.materials.spanCondition === 'simply' ? '' : 'continuous supports: informational')}
        </tbody></table></div>

      <div class="calc-section"><h4>Top &amp; distribution steel</h4>
        <table class="calc-table"><tbody>
        ${row('Support (hogging) moment', `${fmt(d.Mu_hog)} kN·m/m`, cond.hogFactor ? 'continuous: 0.8 × simple-span moment' : 'simply supported: nominal steel only')}
        ${row('Top steel req → prov', `${fmt(d.top.astReq, 0)} → ${fmt(d.top.astProv, 0)} mm²/m`, `T${d.top.dia} @ ${d.top.spacing}, extent ${fmt(d.top.extent, 0)} mm (${fmt(d.top.extentFactor, 2)}×L)`)}
        ${row('Distribution req → prov', `${fmt(d.dist.astReq, 0)} → ${fmt(d.dist.astProv, 0)} mm²/m`, `T${d.dist.dia} @ ${d.dist.spacing} (max ${fmt(d.dist.maxSpacing, 0)})`)}
        </tbody></table></div>

      <div class="calc-section"><h4>Support reactions — ${f.label}</h4>
        <table class="calc-table"><thead><tr><th></th><th>Service (kN/m)</th><th>Factored (kN/m)</th></tr></thead><tbody>
        <tr><td>Support A (s = 0)</td><td>${fmt(fl.reactions.serviceA)}</td><td>${fmt(fl.reactions.factoredA)}</td></tr>
        <tr><td>Support B (s = L)</td><td>${fmt(fl.reactions.serviceB)}</td><td>${fmt(fl.reactions.factoredB)}</td></tr></tbody></table></div>

      <div class="calc-section"><h4>Design checks — ${f.label}</h4><ul class="check-list">
        ${d.checks.map((c) => `<li class="check-item"><span class="badge ${badgeClass(c.level)}">${c.level}</span><span>${escapeHtml(c.message)}</span></li>`).join('')}</ul>
        <div class="field-hint">${escapeHtml(s.disclosure)}</div></div>`;

    el.querySelectorAll('[data-flight]').forEach((b) => b.addEventListener('click', () => { activeFlight = Number(b.dataset.flight); render(); }));
  }

  function init() {
    ['state:changed', 'state:loaded', 'stair:selected', 'theme:changed', 'module:changed'].forEach((ev) => bus.on(ev, () => { if (U.stageVisible('stair-design-stage')) render(); }));
    render();
  }
  global.App = global.App || {};
  global.App.StairDesignPanel = { init, render };
})(window);
