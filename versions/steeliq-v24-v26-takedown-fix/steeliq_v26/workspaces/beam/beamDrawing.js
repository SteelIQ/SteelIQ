/* Beam CAD elevation, support/load diagrams and cross-section SVG renderer.
 * Geometry is authored in millimetres and displayed through the shared CAD viewport.
 */
(function (global) {
  'use strict';

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
  const fmt = (v, dp = 1) => n(v).toLocaleString('en-IN', { maximumFractionDigits: dp, minimumFractionDigits: 0 });

  let cad = null;
  let lastContentKey = '';
  let gridVisible = true;
  let axesVisible = false;

  function ensureCad() {
    const stage = document.getElementById('beam-drawing-host');
    if (!stage || !global.App.CadViewport) return null;
    if (cad) return cad;
    cad = global.App.CadViewport.create({
      id: 'beam-elevation-cad', stage, mode: 'full', mmToPx: 0.1,
      autoSpacing: true, majorTargetPx: 110, minorTargetPx: 22,
      minScale: 0.08, maxScale: 24, zoomStep: 1.15,
      initialScale: 1, initialPanX: 40, initialPanY: 30,
      showAxes: axesVisible, showMiniAxes: true, showCursorCoord: true,
      showScaleBar: true, showCrosshair: false, enableOriginDrag: false,
      hud: { autoCreate: false, autoCreateSettings: false }
    });
    if (cad) {
      cad.init();
      const overlay = cad.getOverlayEl(), content = cad.getViewportEl();
      if (overlay) { overlay.style.zIndex = '0'; overlay.style.pointerEvents = 'none'; }
      if (content) content.style.zIndex = '1';
    }
    return cad;
  }

  function sectionSvg(beam) {
    const p = beam.geometry.sectionParameters || {}, type = beam.profileType || 'rectangular';
    const el = { profileType: type, sectionParameters: p, width: n(p.flangeWidth || p.width || p.webWidth, 230), depth: n(p.depth, 450) };
    const outline = global.App.StructuralTypes.beamOutline(el);
    if (!outline.length) return '<div class="beam-property-note">Invalid section outline. Check flange and web dimensions.</div>';
    const maxX = Math.max(...outline.map(q => q[0])), minX = Math.min(...outline.map(q => q[0]));
    const maxY = Math.max(...outline.map(q => q[1])), minY = Math.min(...outline.map(q => q[1]));
    const scale = Math.min(190 / Math.max(1, maxX - minX), 175 / Math.max(1, maxY - minY));
    const midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
    const sx = x => 190 + (x - midX) * scale, sy = z => 108 - (z - midY) * scale;
    const pts = outline.map(q => `${sx(q[0])},${sy(q[1])}`).join(' ');
    const D = n(p.depth, 450), bf = n(p.flangeWidth || p.width || p.webWidth, 230), bw = n(p.webWidth || p.width, 230);
    const cover = n(beam.materials && beam.materials.clearCover, 30), st = beam.reinforcement && beam.reinforcement.stirrups || {};
    const stDia = n(st.diameter, 8), linkInset = cover + stDia / 2;
    let webCentre = type === 'l-beam' ? -bf / 2 + bw / 2 : 0;
    const left = webCentre - bw / 2 + linkInset, right = webCentre + bw / 2 - linkInset;
    const bottom = -D / 2 + linkInset, top = D / 2 - linkInset;
    const linkPath = `M${sx(left)} ${sy(bottom)}L${sx(right)} ${sy(bottom)}L${sx(right)} ${sy(top)}L${sx(left)} ${sy(top)}Z`;
    const r = beam.reinforcement || {}, bottomSpec = r.bottom || {}, topSpec = r.top || {};
    function barRow(spec, z) {
      const count = Math.max(0, Math.min(10, Math.round(n(spec.count, 2)))), dia = n(spec.diameter, 16), radius = Math.max(2.8, Math.min(6, dia * scale / 2));
      if (!count) return '';
      const l = left + linkInset * .35, rr = right - linkInset * .35;
      const xs = count === 1 ? [webCentre] : Array.from({ length: count }, (_, i) => l + (rr - l) * i / (count - 1));
      return xs.map(x => `<circle cx="${sx(x)}" cy="${sy(z)}" r="${radius}" fill="#d97757" stroke="#713f32" stroke-width=".8"/>`).join('');
    }
    const bd = n(bottomSpec.diameter, 16), td = n(topSpec.diameter, 12);
    const bars = barRow(bottomSpec, -D / 2 + cover + stDia + bd / 2) + barRow(topSpec, D / 2 - cover - stDia - td / 2);
    const side = r.sideFace || {}; let sideBars = '';
    if (side.enabled) {
      const spacing = Math.max(50, n(side.spacing, 200)), dia = n(side.diameter, 10), count = Math.max(0, Math.min(12, Math.ceil((D - 2 * cover) / spacing) - 1));
      for (let i = 1; i <= count; i++) {
        const z = -D / 2 + cover + (D - 2 * cover) * i / (count + 1), rad = Math.max(2.4, Math.min(5, dia * scale / 2));
        sideBars += `<circle cx="${sx(left + linkInset * .5)}" cy="${sy(z)}" r="${rad}" fill="#e5a84c" stroke="#854d0e" stroke-width=".7"/><circle cx="${sx(right - linkInset * .5)}" cy="${sy(z)}" r="${rad}" fill="#e5a84c" stroke="#854d0e" stroke-width=".7"/>`;
      }
    }
    const linkDetails = `${Math.max(2, n(st.legs, 2))} leg · ${stDia} mm @ ${n(st.supportSpacing, 100)}/${n(st.midSpacing, 150)} mm`;
    return `<svg viewBox="0 0 380 270" role="img" aria-label="Beam cross section with reinforcement"><defs><pattern id="beamConcreteHatch" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M0 8L8 0" stroke="#9ca3af" stroke-opacity=".18" stroke-width=".7"/></pattern></defs><polygon points="${pts}" fill="#9ca3af" fill-opacity=".18" stroke="#334155" stroke-width="2"/><polygon points="${pts}" fill="url(#beamConcreteHatch)" stroke="none"/><path d="${linkPath}" fill="none" stroke="#16859a" stroke-width="${Math.max(1.5, 2.6 * scale)}"/><g>${bars}${sideBars}</g><text x="190" y="226" text-anchor="middle" fill="#263445" font-size="9">Bottom ${n(bottomSpec.count, 2)}T${bd} · Top ${n(topSpec.count, 2)}T${td}</text><text x="190" y="241" text-anchor="middle" fill="#16859a" font-size="8.5">Links: ${esc(linkDetails)}</text><text x="190" y="256" text-anchor="middle" fill="#263445" font-size="9">${esc(type)} · ${D} mm deep · ${bw} mm web</text></svg>`;
  }

  function svgText(x, y, text, size = 110, color = '#253246', anchor = 'start', weight = 400) {
    return `<text x="${x}" y="${y}" fill="${color}" font-family="Inter,Arial,sans-serif" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${esc(text)}</text>`;
  }
  function dimLine(x1, x2, y, label) {
    return `<path d="M${x1} ${y - 65}V${y + 65} M${x2} ${y - 65}V${y + 65} M${x1} ${y}H${x2} M${x1 + 55} ${y - 35}l-55 35 55 35 M${x2 - 55} ${y - 35}l55 35 -55 35" fill="none" stroke="#0f766e" stroke-width="9"/>${svgText((x1 + x2) / 2, y - 35, label, 110, '#0f766e', 'middle', 700)}`;
  }
  function supportSymbol(x, base, kind, label) {
    const y = base + 90;
    if (kind === 'fixed') return `<path d="M${x} ${base - 10}V${base + 360} M${x - 100} ${base + 20}l100 100m-100 0l100 100m-100 0l100 100" fill="none" stroke="#334155" stroke-width="12"/>${svgText(x, y + 470, label, 90, '#475569', 'middle', 600)}`;
    const roller = kind === 'roller';
    return `<path d="M${x} ${base + 10}l-160 235h320Z" fill="#dbeafe" stroke="#334155" stroke-width="10"/><path d="M${x - 205} ${base + 250}H${x + 205}" stroke="#334155" stroke-width="10"/>${roller ? `<circle cx="${x - 85}" cy="${base + 285}" r="28" fill="#f8fafc" stroke="#334155" stroke-width="8"/><circle cx="${x + 85}" cy="${base + 285}" r="28" fill="#f8fafc" stroke="#334155" stroke-width="8"/>` : ''}${svgText(x, y + 420, label, 90, '#475569', 'middle', 600)}`;
  }
  function plotPanel(samples, key, title, unit, x0, x1, baseline, plotHeight, mode) {
    const valid = (samples || []).filter(s => Number.isFinite(Number(s.x)) && Number.isFinite(Number(s[key])));
    if (valid.length < 2) return '';
    const values = valid.map(s => n(s[key]));
    const maxAbs = Math.max(1e-9, ...values.map(Math.abs));
    const yScale = plotHeight / 2 / maxAbs;
    const xmax = Math.max(1, n(valid[valid.length - 1].x));
    const x = v => x0 + (n(v) / xmax) * (x1 - x0);
    const y = v => baseline + (mode === 'sagging-down' ? 1 : -1) * n(v) * yScale;
    const pts = valid.map(s => `${x(s.x).toFixed(1)},${y(s[key]).toFixed(1)}`);
    const area = `M${x0} ${baseline}L${pts.join(' L')}L${x1} ${baseline}Z`;
    const peak = valid.reduce((a, b) => Math.abs(n(b[key])) > Math.abs(n(a[key])) ? b : a, valid[0]);
    const minVal = Math.min(...values), maxVal = Math.max(...values);
    const labelX = Math.max(x0 + 850, Math.min(x1 - 850, x(peak.x)));
    const labelY = Math.max(baseline - plotHeight / 2 + 65, Math.min(baseline + plotHeight / 2 - 45, y(peak[key]) - 45));
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const yy = baseline - plotHeight / 2 + i * plotHeight / 4;
      grid += `<path d="M${x0} ${yy}H${x1}" stroke="#94a3b8" stroke-opacity="${i === 2 ? .82 : .28}" stroke-width="7" ${i === 2 ? '' : 'stroke-dasharray="22 26"'}/>`;
    }
    for (let i = 0; i <= 4; i++) {
      const xx = x0 + (x1 - x0) * i / 4;
      grid += `<path d="M${xx} ${baseline - plotHeight / 2}V${baseline + plotHeight / 2}" stroke="#cbd5e1" stroke-opacity=".34" stroke-width="5" stroke-dasharray="18 28"/>`;
    }
    const areaColor = key === 'shear' ? '#2563eb' : key === 'moment' ? '#0f9388' : '#8b5cf6';
    const peakText = `${fmt(peak[key], 2)} ${unit} @ ${fmt(peak.x, 0)} mm`;
    return `<g class="beam-result-plot"><path d="M${x0} ${baseline - plotHeight / 2}V${baseline + plotHeight / 2}" stroke="#64748b" stroke-width="7"/>${grid}<path d="${area}" fill="${areaColor}" fill-opacity=".15" stroke="none"/><polyline points="${pts.join(' ')}" fill="none" stroke="${areaColor}" stroke-width="17" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(peak.x)}" cy="${y(peak[key])}" r="29" fill="${areaColor}" stroke="#fff" stroke-width="9"/>${svgText(x0, baseline - plotHeight / 2 - 105, `${title} · ${unit}`, 118, '#1e293b', 'start', 800)}${svgText(x1, baseline - plotHeight / 2 - 105, `Max ${fmt(maxVal, 2)} · Min ${fmt(minVal, 2)}`, 88, '#64748b', 'end', 600)}<rect x="${labelX - 800}" y="${labelY - 72}" width="1600" height="105" rx="18" fill="#fff" fill-opacity=".92" stroke="${areaColor}" stroke-opacity=".45" stroke-width="5"/>${svgText(labelX, labelY, peakText, 82, areaColor, 'middle', 800)}${svgText(x0, baseline + plotHeight / 2 + 110, '0', 78, '#64748b')}${svgText(x0 + (x1 - x0) / 2, baseline + plotHeight / 2 + 110, `${fmt(xmax / 2, 0)} mm`, 72, '#64748b', 'middle')}${svgText(x1, baseline + plotHeight / 2 + 110, `${fmt(xmax, 0)} mm`, 78, '#64748b', 'end')}</g>`;
  }

  function buildElevationSvg(beam, analysis) {
    const g = beam.geometry || {}, p = g.sectionParameters || {}, L = Math.max(1, n(g.spanLength, 6000)), D = n(p.depth, 450);
    const loads = beam.loads && beam.loads.cases || [];
    const loadRows = [];
    loads.forEach((c, caseIndex) => {
      if (n(c.udl)) loadRows.push({ caseIndex, label: `${c.label || c.type} · ${n(c.udl)} kN/m`, type: 'udl', start: 0, end: L, q: n(c.udl) });
      (c.partialLoads || []).forEach((part, i) => {
        if (n(part.intensity)) loadRows.push({ caseIndex, label: `${c.label || c.type} P${i + 1} · ${n(part.intensity)} kN/m`, type: 'udl', start: n(part.start), end: n(part.end), q: n(part.intensity) });
      });
      (c.pointLoads || []).forEach((pt, i) => {
        if (n(pt.magnitude)) loadRows.push({ caseIndex, label: `${c.label || c.type} P${i + 1} · ${n(pt.magnitude)} kN`, type: 'point', position: n(pt.position), q: n(pt.magnitude) });
      });
    });
    const x0 = 1200, x1 = x0 + L;
    // Additional load lanes are accommodated by moving the beam down, not by allowing labels to collide.
    const loadLaneGap = 205;
    const baseY = 1900 + Math.max(0, loadRows.length - 1) * loadLaneGap;
    const top = baseY - D / 2, bottom = baseY + D / 2;
    const supportPositions = Array.from(new Set(((beam.analysis && beam.analysis.supportPositions) || [0, L]).map(Number).filter(x => Number.isFinite(x) && x >= 0 && x <= L).concat([0, L]))).sort((a, b) => a - b);
    const condition = beam.analysis && beam.analysis.supportCondition || 'simply-supported';
    const supportType = (x, i) => {
      if ((condition === 'cantilever-left' || condition === 'propped-cantilever') && Math.abs(x) < 1e-6) return 'fixed';
      if (condition === 'fixed-fixed' && (Math.abs(x) < 1e-6 || Math.abs(x - L) < 1e-6)) return 'fixed';
      if (condition === 'propped-cantilever' && Math.abs(x - L) < 1e-6) return 'roller';
      return i === 0 ? 'pin' : 'roller';
    };
    const colors = ['#c46b24', '#2775b8', '#8b5cf6', '#14866d'];
    let loadSvg = '';
    loadRows.forEach((row, lane) => {
      const color = colors[row.caseIndex % colors.length];
      const ay = top - 350 - (loadRows.length - 1 - lane) * loadLaneGap;
      if (row.type === 'udl') {
        const xa = x0 + Math.max(0, Math.min(L, row.start)), xb = x0 + Math.max(0, Math.min(L, row.end));
        if (!(xb > xa)) return;
        const count = Math.max(3, Math.min(24, Math.floor((xb - xa) / 600)));
        const positive = row.q >= 0, lineStart = positive ? ay : top - 25, lineEnd = positive ? top - 25 : ay;
        let arrows = '';
        for (let i = 0; i <= count; i++) {
          const xx = xa + (xb - xa) * i / count;
          const head = positive ? 38 : -38;
          arrows += `<path d="M${xx} ${lineStart}V${lineEnd}m-30 ${-head}l30 ${head} 30 ${-head}" fill="none" stroke="${color}" stroke-width="12" stroke-linejoin="round"/>`;
        }
        loadSvg += `<path d="M${xa} ${ay}H${xb}" stroke="${color}" stroke-width="12"/>${arrows}${svgText((xa + xb) / 2, ay - 48, row.label, 94, color, 'middle', 800)}`;
      } else {
        const xx = x0 + Math.max(0, Math.min(L, row.position)), positive = row.q >= 0;
        const lineStart = positive ? ay : top - 25, lineEnd = positive ? top - 25 : ay, head = positive ? 42 : -42;
        const labelAnchor = xx > x0 + L * .82 ? 'end' : 'start';
        const labelX = labelAnchor === 'end' ? xx - 72 : xx + 72;
        loadSvg += `<path d="M${xx} ${lineStart}V${lineEnd}m-35 ${-head}l35 ${head} 35 ${-head}" fill="none" stroke="${color}" stroke-width="15" stroke-linejoin="round"/>${svgText(labelX, ay - 45, row.label, 92, color, labelAnchor, 800)}`;
      }
    });
    const cover = n(beam.materials && beam.materials.clearCover, 30), reinf = beam.reinforcement || {}, links = reinf.stirrups || {};
    const linkStations = global.App.BeamBBS && global.App.BeamBBS.linkStations ? global.App.BeamBBS.linkStations(beam) : [];
    let ties = '';
    linkStations.forEach(pos => { const xx = x0 + pos; ties += `<path d="M${xx} ${top + 12}V${bottom - 12}" stroke="#167b91" stroke-width="11" opacity=".78"/>`; });
    const bottomBar = reinf.bottom || {}, topBar = reinf.top || {};
    const rebar = `<path d="M${x0 + cover} ${bottom - cover}H${x1 - cover}" stroke="#c65f3d" stroke-width="24" stroke-linecap="round"/><path d="M${x0 + cover} ${top + cover}H${x1 - cover}" stroke="#c65f3d" stroke-width="18" stroke-linecap="round"/>${svgText(x0 + 100, bottom + 165, `Bottom ${n(bottomBar.count, 2)}T${n(bottomBar.diameter, 16)}`, 88, '#a3462c', 'start', 800)}${svgText(x1 - 100, top - 68, `Top ${n(topBar.count, 2)}T${n(topBar.diameter, 12)}`, 88, '#a3462c', 'end', 800)}`;
    const drawnSupportPositions = condition === 'cantilever-left' ? supportPositions.filter(pos => Math.abs(pos) < 1e-6) : supportPositions;
    const supports = drawnSupportPositions.map((pos, i) => {
      const kind = supportType(pos, i), xx = x0 + pos;
      const reaction = analysis && analysis.service && analysis.service.reactions || [];
      const node = analysis && analysis.service && analysis.service.nodes ? analysis.service.nodes.findIndex(v => Math.abs(v - pos) < 1e-4) : -1;
      const vertical = reaction.find(r => r.dof % 2 === 0 && r.dof / 2 === node);
      const rxn = vertical ? vertical.value / 1000 : null;
      const symbol = supportSymbol(xx, bottom + 25, kind, `${kind.toUpperCase()} · ${fmt(pos, 0)} mm`);
      const arrow = rxn == null ? '' : `<path d="M${xx} ${bottom + 850}V${bottom + 470}m-42 55l42 -55 42 55" fill="none" stroke="#0d9488" stroke-width="15"/>${svgText(xx + 72, bottom + 760, `${fmt(rxn, 2)} kN`, 84, '#0d766e', 'start', 800)}`;
      return symbol + arrow;
    }).join('');
    const supportY = bottom + 650, dimY = bottom + 970;
    const supportDims = supportPositions.slice(0, -1).map((pos, i) => dimLine(x0 + pos, x0 + supportPositions[i + 1], dimY, `${fmt(supportPositions[i + 1] - pos, 0)} mm`)).join('');
    const overallDim = dimLine(x0, x1, dimY + 235, `${fmt(L, 0)} mm · overall centre-line span`);
    const supportNote = `${condition.replace(/-/g, ' ')} · ${supportPositions.length} support stations`;
    const samples = analysis && analysis.service && analysis.service.samples;
    const chart1 = baseY + 3300, chart2 = baseY + 4350, chart3 = baseY + 5400, plotH = 590;
    const sfd = samples && samples.length ? plotPanel(samples, 'shear', 'SHEAR FORCE DIAGRAM', 'kN', x0, x1, chart1, plotH, 'sagging-down') : `<rect x="${x0}" y="${chart1 - plotH / 2}" width="${L}" height="${plotH}" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="8"/>${svgText((x0 + x1) / 2, chart1, 'RUN ANALYSIS TO GENERATE SFD', 105, '#64748b', 'middle', 800)}`;
    const bmd = samples && samples.length ? plotPanel(samples, 'moment', 'BENDING MOMENT DIAGRAM', 'kN·m', x0, x1, chart2, plotH, 'sagging-down') : `<rect x="${x0}" y="${chart2 - plotH / 2}" width="${L}" height="${plotH}" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="8"/>${svgText((x0 + x1) / 2, chart2, 'RUN ANALYSIS TO GENERATE BMD', 105, '#64748b', 'middle', 800)}`;
    const def = samples && samples.length ? plotPanel(samples, 'deflection', 'DEFLECTED SHAPE · SERVICE LOAD', 'mm', x0, x1, chart3, 560, 'sagging-down') : `<rect x="${x0}" y="${chart3 - 280}" width="${L}" height="560" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="8"/>${svgText((x0 + x1) / 2, chart3, 'RUN ANALYSIS TO GENERATE SERVICE DEFLECTION', 100, '#64748b', 'middle', 800)}`;
    const maxPlotY = chart3 + 350, h = maxPlotY + 490, w = L + 2 * x0, sw = w * .1, sh = h * .1;
    const supportLine = `<path d="M${x0} ${supportY}H${x1}" stroke="#94a3b8" stroke-dasharray="30 24" stroke-width="7"/>`;
    const title = `${beam.name} · ${beam.profileType || 'rectangular'} beam · ${fmt(L, 0)} mm c/c`;
    const note = analysis ? `Service-load response · ${analysis.combinationSource || 'configured combinations'} · linear-elastic member model` : 'Run analysis to generate calculated response diagrams.';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${sw}" height="${sh}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)} beam elevation, support and calculated response diagrams"><defs><pattern id="beamConcreteHatch" width="110" height="110" patternUnits="userSpaceOnUse"><path d="M0 110L110 0" stroke="#94a3b8" stroke-width="6" stroke-opacity=".22"/></pattern><linearGradient id="beamConcreteFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#cbd5e1" stop-opacity=".42"/><stop offset="1" stop-color="#94a3b8" stop-opacity=".18"/></linearGradient></defs>${svgText(180, 180, title, 135, '#172033', 'start', 800)}${svgText(180, 320, `${beam.physicalName || beam.story || 'Schedule definition'} · ${supportNote}`, 90, '#64748b')}${loadSvg}<rect x="${x0}" y="${top}" width="${L}" height="${D}" rx="12" fill="url(#beamConcreteFill)" stroke="#334155" stroke-width="14"/><rect x="${x0}" y="${top}" width="${L}" height="${D}" fill="url(#beamConcreteHatch)" opacity=".8"/>${ties}${rebar}${supportLine}${supports}${supportDims}${overallDim}${svgText(x0, dimY + 430, `SUPPORT MODEL · ${supportNote}`, 86, '#475569', 'start', 700)}${svgText(x0, dimY + 590, `RESPONSE DIAGRAMS · ${note}`, 76, '#64748b', 'start', 600)}${sfd}${bmd}${def}${svgText(180, h - 140, `SECTION: ${beam.profileType || 'rectangular'} · b/web ${fmt(p.webWidth || p.width || 230, 0)} mm · D ${fmt(D, 0)} mm · cover ${fmt(cover, 0)} mm · links ${fmt(n(links.diameter, 8), 0)} mm @ ${fmt(n(links.supportSpacing, 100), 0)}/${fmt(n(links.midSpacing, 150), 0)} mm`, 82, '#475569')}${svgText(180, h - 45, 'DESIGN STUDY DRAWING · Confirm restraint, anchorage, load path, detailing and code requirements before construction issue.', 68, '#64748b')}</svg>`;
  }

  function render(beam, analysis) {
    const host = document.getElementById('beam-drawing-host');
    if (!host) return;
    if (!beam) {
      if (cad) cad.setContent(document.createElement('div'));
      const empty = document.getElementById('beam-drawing-empty'); if (empty) empty.hidden = false;
      const title = document.getElementById('beam-drawing-title'); if (title) title.textContent = 'Beam elevation & section';
      return;
    }
    const empty = document.getElementById('beam-drawing-empty'); if (empty) empty.hidden = true;
    const svg = buildElevationSvg(beam, analysis);
    const wrap = document.createElement('div'); wrap.innerHTML = svg;
    const node = wrap.firstElementChild;
    const key = `${beam.id || beam.physicalElementId || beam.name}|${beam.geometry && beam.geometry.spanLength}|${analysis ? analysis.service && analysis.service.samples && analysis.service.samples.length : 0}`;
    const vp = ensureCad();
    if (vp && node) {
      vp.setContent(node);
      if (key !== lastContentKey) {
        lastContentKey = key;
        global.requestAnimationFrame(() => { if (document.getElementById('beam-drawing-stage') && !document.getElementById('beam-drawing-stage').hidden) vp.fitToContent(30); });
      }
      const overlay = vp.getOverlayEl(); if (overlay) overlay.style.display = gridVisible ? '' : 'none';
      vp.setToggle('showAxes', axesVisible);
    } else host.innerHTML = svg;
    const section = document.getElementById('beam-section-host'); if (section) section.innerHTML = sectionSvg(beam);
    const meta = document.getElementById('beam-section-meta');
    if (meta) { const sp = global.App.BeamAnalysis.sectionProperties(beam); meta.textContent = `A = ${(sp.area / 100).toFixed(1)} cm² · I = ${(sp.I / 1e6).toFixed(2)} ×10⁶ mm⁴ · Web ${sp.webWidth} mm · Overall depth ${sp.depth} mm`; }
    const title = document.getElementById('beam-drawing-title'); if (title) title.textContent = `${beam.name} · ${beam.physicalName || 'Schedule type'} · CAD elevation & analysis diagrams`;
  }
  function fit() { const vp = ensureCad(); if (vp) vp.fitToContent(30); }
  function zoom(factor) { const vp = ensureCad(); if (vp) vp.zoomBy(factor); }
  function toggleGrid(force) { gridVisible = force == null ? !gridVisible : !!force; if (cad && cad.getOverlayEl()) cad.getOverlayEl().style.display = gridVisible ? '' : 'none'; return gridVisible; }
  function toggleAxes(force) { axesVisible = force == null ? !axesVisible : !!force; if (cad) cad.setToggle('showAxes', axesVisible); return axesVisible; }
  function download(name, text, type) { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }
  function exportSvg() { const svg = document.querySelector('#beam-drawing-host svg'); if (!svg) throw new Error('Render a beam drawing first.'); const clone = svg.cloneNode(true); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); download(`${global.App.BeamProperties.current().name}_elevation-analysis.svg`, new XMLSerializer().serializeToString(clone), 'image/svg+xml'); }
  function exportDxf(beam) {
    if (!beam) throw new Error('Select a beam first.'); const L = n(beam.geometry.spanLength, 6000), D = n(beam.geometry.sectionParameters.depth, 450), rows = [];
    const line = (x1, y1, x2, y2, layer = 'BEAM') => rows.push(`0\nLINE\n8\n${layer}\n10\n${x1}\n20\n${y1}\n30\n0\n11\n${x2}\n21\n${y2}\n31\n0\n`);
    const text = (x, y, h, s, layer = 'ANNOTATION') => rows.push(`0\nTEXT\n8\n${layer}\n10\n${x}\n20\n${y}\n30\n0\n40\n${h}\n1\n${String(s).replace(/[\\\r\n]/g, ' ')}\n`);
    line(0, 0, L, 0); line(0, D, L, D); line(0, 0, 0, D); line(L, 0, L, D);
    (beam.analysis.supportPositions || [0, L]).forEach(x => { line(x, -90, x, -10, 'SUPPORTS'); line(x - 70, -90, x + 70, -90, 'SUPPORTS'); });
    (beam.loads.cases || []).forEach(c => {
      const drawUdl = (start, end, intensity, label) => { const a = Math.max(0, Number(start) || 0), b = Math.min(L, Number(end) || 0), q = Number(intensity) || 0; if (!(q && b > a)) return; const step = Math.max(250, (b - a) / 20); for (let x = a + Math.min(100, step / 2); x < b; x += step) { line(x, 150, x, 25, 'LOADS'); line(x - 22, 43, x, 25, 'LOADS'); line(x + 22, 43, x, 25, 'LOADS'); } line(a, 12, b, 12, 'LOADS'); text((a + b) / 2, 165, 35, `${label} ${q} kN/m`, 'LOADS'); };
      if (c.udl) drawUdl(0, L, c.udl, c.label || c.type);
      (c.partialLoads || []).forEach((part, i) => drawUdl(part.start, part.end, part.intensity, `${c.label || c.type} P${i + 1}`));
      (c.pointLoads || []).forEach(p => { line(p.position, 150, p.position, 15, 'LOADS'); line(p.position - 22, 40, p.position, 15, 'LOADS'); line(p.position + 22, 40, p.position, 15, 'LOADS'); text(p.position + 20, 170, 35, `${p.magnitude} kN`, 'LOADS'); });
    });
    line(0, -180, L, -180, 'DIMENSIONS'); line(0, -205, 0, -155, 'DIMENSIONS'); line(L, -205, L, -155, 'DIMENSIONS'); text(L / 2, -160, 45, `${L} mm`); text(0, D + 100, 45, beam.name);
    const dxf = `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n${rows.join('')}0\nENDSEC\n0\nEOF\n`;
    download(`${beam.name}_elevation.dxf`, dxf, 'application/dxf');
  }
  global.App = global.App || {};
  global.App.BeamDrawing = { render, sectionSvg, buildElevationSvg, exportSvg, exportDxf, fit, zoom, toggleGrid, toggleAxes };
})(window);
