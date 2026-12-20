/* Detailed SVG beam response diagrams: axes, ordinates, extrema, stations and result tables. */
(function (global) {
  'use strict';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (v, d = 2) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 });

  function chart(samples, key, label, unit, options = {}) {
    if (!samples || !samples.length) return '<div class="beam-property-note">Run analysis to generate this diagram.</div>';
    const W = 960, H = 310, left = 78, right = 35, top = 48, bottom = 58;
    const plotW = W - left - right, plotH = H - top - bottom;
    const vals = samples.map(s => Number(s[key]) || 0), min = Math.min(0, ...vals), max = Math.max(0, ...vals);
    const range = Math.max(1e-9, max - min), span = Math.max(1, Number(samples[samples.length - 1].x) || 1);
    const x = v => left + (Number(v) / span) * plotW;
    const y = v => top + (max - Number(v)) / range * plotH;
    const zeroY = y(0);
    const points = samples.map(s => `${x(s.x).toFixed(2)},${y(s[key]).toFixed(2)}`);
    const areaPath = `M${x(samples[0].x)} ${zeroY}L${points.join(' L')}L${x(samples[samples.length - 1].x)} ${zeroY}Z`;
    const linePath = `M${points.join(' L')}`;
    const peak = samples.reduce((a, b) => Math.abs(Number(b[key]) || 0) > Math.abs(Number(a[key]) || 0) ? b : a, samples[0]);
    const low = samples.reduce((a, b) => Number(b[key]) < Number(a[key]) ? b : a, samples[0]);
    const high = samples.reduce((a, b) => Number(b[key]) > Number(a[key]) ? b : a, samples[0]);
    const color = options.color || (key === 'shear' ? '#2563eb' : key === 'moment' ? '#0f9488' : '#8b5cf6');
    const decimals = options.decimals == null ? 2 : options.decimals;
    let grid = '', yLabels = '';
    for (let i = 0; i <= 4; i++) {
      const value = max - range * i / 4, yy = top + plotH * i / 4;
      grid += `<path d="M${left} ${yy}H${W - right}" stroke="#cbd5e1" stroke-width="1" stroke-dasharray="4 5"/>`;
      yLabels += `<text x="${left - 12}" y="${yy + 4}" text-anchor="end" font-size="11" fill="#64748b">${fmt(value, decimals)}</text>`;
    }
    let xTicks = '';
    for (let i = 0; i <= 4; i++) {
      const xx = left + plotW * i / 4, xv = span * i / 4;
      xTicks += `<path d="M${xx} ${top}V${H - bottom}" stroke="#cbd5e1" stroke-opacity=".35" stroke-dasharray="3 7"/><text x="${xx}" y="${H - bottom + 23}" text-anchor="middle" font-size="11" fill="#64748b">${fmt(xv, 0)}</text>`;
    }
    const marker = (s, name, color2) => `<circle cx="${x(s.x)}" cy="${y(s[key])}" r="5" fill="${color2}" stroke="#fff" stroke-width="2"/><path d="M${x(s.x)} ${y(s[key]) - 7}V${Math.max(20, y(s[key]) - 30)}" stroke="${color2}" stroke-width="1.2"/><text x="${Math.min(W - right - 8, Math.max(left + 8, x(s.x)))}" y="${Math.max(16, y(s[key]) - 35)}" text-anchor="middle" font-size="10" font-weight="700" fill="${color2}">${name} ${fmt(s[key], decimals)} @ ${fmt(s.x, 0)}</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} in ${unit}"><rect width="${W}" height="${H}" rx="9" fill="#fff"/>${grid}${xTicks}<path d="M${left} ${top}V${H - bottom}H${W - right}" fill="none" stroke="#475569" stroke-width="1.5"/><path d="M${left} ${zeroY}H${W - right}" stroke="#64748b" stroke-width="1.4"/><path d="${areaPath}" fill="${color}" fill-opacity=".14"/><path d="${linePath}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>${yLabels}${marker(high, 'MAX', '#0f766e')}${low[key] !== high[key] ? marker(low, 'MIN', '#b45309') : ''}<text x="${left}" y="25" fill="#172033" font-size="15" font-weight="700">${esc(label)} · ${esc(unit)}</text><text x="${W - right}" y="25" text-anchor="end" fill="#64748b" font-size="11">Service load response · ${samples.length} stations</text><text x="${W / 2}" y="${H - 8}" text-anchor="middle" fill="#475569" font-size="11">Distance from beam start (mm)</text></svg>`;
  }

  function render(result) {
    const sum = document.getElementById('beam-analysis-summary'), sfd = document.getElementById('beam-sfd-chart'), bmd = document.getElementById('beam-bmd-chart'), def = document.getElementById('beam-deflection-chart'), rx = document.getElementById('beam-reactions-table'), combos = document.getElementById('beam-analysis-combinations');
    if (!result) {
      if (sum) sum.innerHTML = '<div class="beam-property-note">No analysis results yet. Define load cases and support conditions, then run analysis.</div>';
      [sfd, bmd, def, rx, combos].forEach(x => { if (x) x.innerHTML = ''; }); return;
    }
    const vals = [
      ['Maximum positive moment', result.envelope.maxPositiveMoment.value.toFixed(2), 'kN·m', `${result.envelope.maxPositiveMoment.combo} · x=${fmt(result.envelope.maxPositiveMoment.x, 0)} mm`],
      ['Maximum negative moment', result.envelope.maxNegativeMoment.value.toFixed(2), 'kN·m', `${result.envelope.maxNegativeMoment.combo} · x=${fmt(result.envelope.maxNegativeMoment.x, 0)} mm`],
      ['Maximum shear', result.envelope.maxShear.value.toFixed(2), 'kN', `${result.envelope.maxShear.combo} · x=${fmt(result.envelope.maxShear.x, 0)} mm`],
      ['Service deflection', result.service.maxDeflection.value.toFixed(2), 'mm', `at ${fmt(result.service.maxDeflection.x, 0)} mm`]
    ];
    if (sum) sum.innerHTML = vals.map(v => `<div class="beam-metric"><small>${esc(v[0])}</small><strong>${v[1]} <small>${v[2]}</small></strong><span>${esc(v[3] || '')}</span></div>`).join('');
    if (sfd) sfd.innerHTML = chart(result.service.samples, 'shear', 'SHEAR FORCE DIAGRAM', 'kN', { color: '#2563eb' });
    if (bmd) bmd.innerHTML = chart(result.service.samples, 'moment', 'BENDING MOMENT DIAGRAM', 'kN·m', { color: '#0f9488' });
    if (def) def.innerHTML = chart(result.service.samples, 'deflection', 'DEFLECTED SHAPE', 'mm', { color: '#8b5cf6', decimals: 3 });
    if (rx) {
      const nodes = result.service.nodes || [];
      rx.innerHTML = `<table class="beam-table"><thead><tr><th>Station</th><th>Restraint / DOF</th><th class="num">Reaction</th><th>Unit</th></tr></thead><tbody>${result.service.reactions.map((r, i) => {
        const node = Math.floor(r.dof / 2), position = nodes[node] == null ? 0 : nodes[node];
        const isVertical = r.dof % 2 === 0;
        return `<tr><td>${fmt(position, 0)} mm</td><td>R${i + 1} · ${isVertical ? 'Vertical restraint' : 'Rotational restraint'}</td><td class="num">${(r.value / (isVertical ? 1000 : 1e6)).toFixed(3)}</td><td>${isVertical ? 'kN' : 'kN·m'}</td></tr>`;
      }).join('')}</tbody></table><p class="beam-property-note">Reactions are recovered at constrained beam degrees of freedom. Vertical reactions are reported in kN and restraint moments in kN·m; signs follow the solver coordinate convention.</p>`;
    }
    if (combos) combos.innerHTML = `<p class="beam-property-note">Combination source: ${esc(result.combinationSource || 'Configured design-code combination table')}. Diagrams show the unfactored service-load response; factored combination maxima are reported separately below.</p><div class="beam-table-wrap"><table class="beam-table"><thead><tr><th>Combination</th><th class="num">Max +M (kN·m)</th><th class="num">Max −M (kN·m)</th><th class="num">Max |V| (kN)</th><th class="num">Positive M station</th><th class="num">Max shear station</th></tr></thead><tbody>${result.combinations.map(c => `<tr><td>${esc(c.label)}</td><td class="num">${c.result.positiveMoment.moment.toFixed(3)}</td><td class="num">${c.result.negativeMoment.moment.toFixed(3)}</td><td class="num">${Math.abs(c.result.maxShear.shear).toFixed(3)}</td><td class="num">${fmt(c.result.positiveMoment.x, 0)} mm</td><td class="num">${fmt(c.result.maxShear.x, 0)} mm</td></tr>`).join('')}</tbody></table></div>`;
  }
  global.App = global.App || {};
  global.App.BeamAnalysisPanel = { render, chart };
})(window);
