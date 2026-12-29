/** Beam BBS and shape-detail data. Dimensions are millimetres; weights are kg. */
(function (global) {
  'use strict';
  const unitWeight = (d) => d * d / 162;
  const n = (v, f = 0) => Number.isFinite(Number(v)) ? Number(v) : f;
  const round = (v) => Math.round(n(v) * 1000) / 1000;
  const xml = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

  function linkStations(beam) {
    const g = beam.geometry || {}, r = beam.reinforcement || {}, m = beam.materials || {}, st = r.stirrups || {};
    const L = Math.max(0, n(g.spanLength, 6000)), dia = Math.max(1, n(st.diameter, 8));
    if (!(L > 0)) return [];
    const cover = Math.max(0, n(m.clearCover, 30)), start = Math.min(L / 2, cover + dia / 2);
    const supportSpacing = Math.max(50, n(st.supportSpacing, 100));
    const midSpacing = Math.max(50, n(st.midSpacing, 150));
    const zone = Math.max(0, Math.min(L / 2, n(st.supportZoneLength, 1000)));
    const supportPositions = Array.from(new Set((beam.analysis && beam.analysis.supportPositions || [0, L]).map(Number).filter(x => Number.isFinite(x) && x >= 0 && x <= L).concat([0, L]))).sort((a, b) => a - b);
    const zones = supportPositions.map((x, i) => {
      if (i === 0) return { a: start, b: Math.min(L - start, x + zone), endAnchored: false };
      if (i === supportPositions.length - 1) return { a: Math.max(start, x - zone), b: L - start, endAnchored: true };
      return { a: Math.max(start, x - zone / 2), b: Math.min(L - start, x + zone / 2), endAnchored: false };
    }).filter(z => z.b >= z.a).sort((a, b) => a.a - b.a);
    const merged = [];
    zones.forEach(z => {
      const last = merged[merged.length - 1];
      if (last && z.a <= last.b + 1e-6) { last.b = Math.max(last.b, z.b); last.endAnchored = last.endAnchored || z.endAnchored; }
      else merged.push({ a: z.a, b: z.b, endAnchored: z.endAnchored });
    });
    const positions = [];
    const fill = (a, b, spacing, fromEnd = false) => {
      if (b < a) return;
      if (!fromEnd) {
        positions.push(a);
        for (let x = a + spacing; x < b - 1e-6; x += spacing) positions.push(x);
        if (b - a > 1e-6) positions.push(b);
      } else {
        positions.push(b);
        for (let x = b - spacing; x > a + 1e-6; x -= spacing) positions.push(x);
        if (b - a > 1e-6) positions.push(a);
      }
    };
    let cursor = start;
    merged.forEach(z => {
      if (z.a > cursor + 1e-6) fill(cursor, z.a, midSpacing, false);
      fill(Math.max(cursor, z.a), z.b, supportSpacing, z.endAnchored);
      cursor = Math.max(cursor, z.b);
    });
    if (cursor < L - start - 1e-6) fill(cursor, L - start, midSpacing, false);
    return Array.from(new Set(positions.map(x => round(x)).filter(x => x >= start - 1e-6 && x <= L - start + 1e-6))).sort((a, b) => a - b);
  }

  function build(beam, design) {
    if (!beam) throw new Error('Select a beam before generating its BBS.');
    const g = beam.geometry || {}, p = g.sectionParameters || {}, r = beam.reinforcement || {}, m = beam.materials || {}, links = r.stirrups || {};
    const D = n(p.depth || g.depth, 450), bw = n(p.webWidth || p.width || g.width, 230), L = n(g.spanLength, 6000);
    const cover = n(m.clearCover, 30), rows = [];
    const supportWidthLeft = Math.max(0, n(g.supportWidthLeft, 230)), supportWidthRight = Math.max(0, n(g.supportWidthRight, 230));
    const clearSpan = Math.max(0, L - supportWidthLeft / 2 - supportWidthRight / 2);
    const ld = (dia) => global.App.DevLap ? global.App.DevLap.developmentLength(dia, m.steelGrade || 'Fe500', m.concreteGrade || 'M25', 'tension') : 40 * dia;
    const add = (row) => {
      const dia = n(row.diameter), quantity = Math.max(0, Math.round(n(row.quantity))), cutLength = Math.max(0, n(row.cutLength));
      if (!(dia > 0 && quantity > 0 && cutLength > 0)) return;
      const totalLengthM = cutLength * quantity / 1000;
      rows.push(Object.assign({}, row, {
        mark: `B${String(rows.length + 1).padStart(2, '0')}`,
        quantity, diameter: dia, cutLength: round(cutLength), totalLengthM: round(totalLengthM),
        unitWeight: round(unitWeight(dia)), totalWeight: round(totalLengthM * unitWeight(dia)),
      }));
    };
    ['bottom', 'top'].forEach(face => {
      const spec = r[face] || {}, dia = n(spec.diameter, face === 'bottom' ? 16 : 12), qty = n(spec.count, 2), development = ld(dia);
      add({ item: `${face === 'bottom' ? 'Bottom' : 'Top'} longitudinal reinforcement`, shapeCode: '00', diameter: dia, quantity: qty,
        cutLength: clearSpan + 2 * development, shape: { type: 'straight-anchored', clearLength: clearSpan, startDevelopment: development, endDevelopment: development, startHook: 'Development length into support', endHook: 'Development length into support' },
        dimensions: { clearSpan, startDevelopment: development, endDevelopment: development },
        bendSchedule: [{ angle: '0°', count: 1, description: 'Straight longitudinal bar' }],
        remarks: `Straight bar with ${fmt0(development)} mm assumed development allowance at each end. Verify actual support width, anchorage, curtailment, lap and joint detailing.` });
    });
    const stDia = Math.max(1, n(links.diameter, 8)), hook = global.App.DevLap ? global.App.DevLap.hookExtension(stDia, 135, beam.designCode) : Math.max(10 * stDia, 75);
    const innerWidth = Math.max(0, bw - 2 * cover - stDia), innerDepth = Math.max(0, D - 2 * cover - stDia);
    const stations = linkStations(beam);
    const supportPositions = Array.from(new Set(((beam.analysis && beam.analysis.supportPositions) || [0, L]).map(Number).filter(x => Number.isFinite(x) && x >= 0 && x <= L).concat([0, L]))).sort((a, b) => a - b);
    const supportZoneLength = Math.max(0, Math.min(L / 2, n(links.supportZoneLength, 1000)));
    const isSupportStation = pos => supportPositions.some((sp, i) => {
      const zoneHalf = (i === 0 || i === supportPositions.length - 1) ? supportZoneLength : supportZoneLength / 2;
      return Math.abs(pos - sp) <= zoneHalf + 1e-6;
    });
    const supportStations = stations.filter(isSupportStation), midStations = stations.filter(pos => !isSupportStation(pos));
    const linkCutLength = 2 * (innerWidth + innerDepth) + 2 * hook;
    const bendSchedule = [{ angle: '90°', count: 4, description: 'Rectangular link corners' }, { angle: '135°', count: 2, description: 'Seismic-style hook geometry shown; confirm required hook and extension for governing detailing code' }];
    const addLinkGroup = (zoneType, zoneStations, spacing, code) => {
      if (!zoneStations.length) return;
      add({ item: `Closed links · ${Math.max(2, n(links.legs, 2))}-leg · ${zoneType === 'support' ? 'Support' : 'Midspan'} @ ${spacing} mm c/c`, shapeCode: code, diameter: stDia,
        quantity: zoneStations.length, cutLength: linkCutLength,
        shape: { type: 'closed-link-135', zoneType, centrelineWidth: innerWidth, centrelineDepth: innerDepth, hookExtension: hook, stations: zoneStations.slice() },
        dimensions: { A: innerWidth, B: innerDepth, hook, firstStation: zoneStations[0], lastStation: zoneStations[zoneStations.length - 1], stationCount: zoneStations.length, spacing, supportZoneLength, supportSpacing: n(links.supportSpacing, 100), midSpacing: n(links.midSpacing, 150) },
        bendSchedule: bendSchedule.slice(),
        remarks: `Centreline perimeter 2(A+B) plus two ${round(hook)} mm hook extensions. ${zoneStations.length} links at ${spacing} mm c/c in the ${zoneType} zone. Confirm actual end offsets, hook orientation, bend radius and code requirements.` });
    };
    addLinkGroup('support', supportStations, n(links.supportSpacing, 100), '51S');
    addLinkGroup('midspan', midStations, n(links.midSpacing, 150), '51M');
    if (r.sideFace && r.sideFace.enabled) {
      const dia = n(r.sideFace.diameter, 10), spacing = Math.max(50, n(r.sideFace.spacing, 200));
      const layers = Math.max(2, Math.ceil(Math.max(0, D - 2 * cover) / spacing) + 1);
      const development = ld(dia);
      add({ item: 'Side-face longitudinal bars · both web faces', shapeCode: '00-SF', diameter: dia, quantity: layers * 2,
        cutLength: clearSpan + 2 * development,
        shape: { type: 'straight-anchored', clearLength: clearSpan, startDevelopment: development, endDevelopment: development, faceLayers: layers },
        dimensions: { clearSpan, startDevelopment: development, endDevelopment: development, layersPerFace: layers, verticalSpacing: spacing },
        bendSchedule: [{ angle: '0°', count: 1, description: 'Straight side-face bar' }],
        remarks: `${layers} bars on each web face at approximately ${spacing} mm vertical spacing; verify exact distribution and anchorage.` });
    }
    const totals = rows.reduce((o, x) => ({ bars: o.bars + x.quantity, weight: o.weight + x.totalWeight, length: o.length + x.totalLengthM }), { bars: 0, weight: 0, length: 0 });
    return { beam: { id: beam.id, name: beam.name, profileType: beam.profileType, geometry: { spanLength: L, sectionParameters: JSON.parse(JSON.stringify(p)), supportWidthLeft, supportWidthRight }, materials: JSON.parse(JSON.stringify(m)), reinforcement: JSON.parse(JSON.stringify(r)), analysis: JSON.parse(JSON.stringify(beam.analysis || {})) }, rows, totals: { bars: totals.bars, weight: round(totals.weight), length: round(totals.length) },
      linkStations: stations, linkGroups: { support: supportStations, midspan: midStations },
      assumptions: [
        'Longitudinal bars use clear-span length plus the stated development-length allowance at both ends; this is a preliminary schedule, not a support/joint anchorage verification.',
        'Closed-link cut length uses the rectangular link centreline perimeter plus two stated hook extensions. Bend deductions, mandrel diameter, bend radius and bar-bending tolerances are not deducted.',
        'Link station generation uses the configured support-zone and middle-zone spacings with symmetric end distribution; verify exact support-face offsets and every link position before issue.',
        'Lap splice positions/lengths, curtailment, bar-layer optimisation, congestion, coupler locations and seismic confinement-zone detailing are not automatically designed.',
      ] };
  }
  function fmt0(v) { return Math.round(n(v)).toLocaleString('en-IN'); }

  function rowShapeSvg(row, width = 300, height = 150) {
    const color = row.shape && row.shape.type === 'closed-link-135' ? '#0f7891' : '#c45e3b';
    const base = `<rect x="1" y="1" width="358" height="178" rx="10" fill="#f8fafc" stroke="#dbe3ec"/><text x="18" y="24" fill="#172033" font-size="13" font-weight="700">${row.mark} · SHAPE ${row.shapeCode}</text>`;
    let geom = '', dims = '';
    if (row.shape && row.shape.type === 'closed-link-135') {
      const A = n(row.shape.centrelineWidth), B = n(row.shape.centrelineDepth), hook = n(row.shape.hookExtension);
      const sx = 200 / Math.max(1, A), sy = 78 / Math.max(1, B), k = Math.min(sx, sy, 1.2), w = A * k, h = B * k, x = 180 - w / 2, y = 104 - h / 2;
      geom = `<path d="M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z M${x + w} ${y}l${hook * k * .65} ${-hook * k * .76} M${x + w - hook * k * .65} ${y + 10}l${hook * k * .65} ${-hook * k * .76}" fill="none" stroke="${color}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
      dims = `<path d="M${x} ${y + h + 15}H${x + w} M${x - 13} ${y}V${y + h}" stroke="#0f766e" stroke-width="1.5"/><text x="180" y="${Math.min(170, y + h + 31)}" fill="#0f766e" font-size="11" text-anchor="middle">A = ${fmt0(A)} mm</text><text x="${x - 18}" y="${y + h / 2}" fill="#0f766e" font-size="11" text-anchor="end">B = ${fmt0(B)} mm</text><text x="305" y="80" fill="#475569" font-size="10">2 × ${fmt0(hook)} mm</text><text x="305" y="94" fill="#475569" font-size="10">135° tails</text><text x="180" y="170" text-anchor="middle" fill="#334155" font-size="10">${row.shape.zoneType === 'support' ? 'SUPPORT ZONE' : 'MIDSPAN ZONE'} · ${fmt0(row.dimensions.spacing)} mm c/c · ${row.quantity} nos</text>`;
    } else {
      const d = row.dimensions || {}, a = n(d.startDevelopment), b = n(d.clearSpan), c = n(d.endDevelopment), total = Math.max(1, a + b + c), k = 270 / total;
      const x = 38, y = 88, x1 = x + a * k, x2 = x1 + b * k, x3 = x2 + c * k;
      geom = `<path d="M${x} ${y}H${x3}" stroke="${color}" stroke-width="6" stroke-linecap="round"/><path d="M${x1} ${y - 13}V${y + 13}M${x2} ${y - 13}V${y + 13}" stroke="#334155" stroke-width="2"/>`;
      dims = `<path d="M${x} 116H${x1}M${x1} 116H${x2}M${x2} 116H${x3} M${x} 105V126M${x1} 105V126M${x2} 105V126M${x3} 105V126" stroke="#0f766e" stroke-width="1.4"/><text x="${(x + x1) / 2}" y="136" text-anchor="middle" fill="#0f766e" font-size="10">Ld ${fmt0(a)}</text><text x="${(x1 + x2) / 2}" y="136" text-anchor="middle" fill="#0f766e" font-size="10">Clear ${fmt0(b)}</text><text x="${(x2 + x3) / 2}" y="136" text-anchor="middle" fill="#0f766e" font-size="10">Ld ${fmt0(c)}</text><text x="180" y="162" text-anchor="middle" fill="#334155" font-size="11" font-weight="700">Cut length ${fmt0(row.cutLength)} mm</text>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 360 180" role="img" aria-label="${row.mark} reinforcement bar shape">${base}${geom}${dims}</svg>`;
  }

  function detailSheetSvg(beam, data) {
    if (!beam || !data) throw new Error('Generate the BBS before creating the SVG detailing sheet.');
    const W = 2400, cardW = 730, cardH = 278, gap = 28, cols = 3, cardRows = Math.ceil(data.rows.length / cols);
    const cardsTop = 760, tableTop = cardsTop + cardRows * (cardH + gap) + 70;
    const L = n(beam.geometry && beam.geometry.spanLength, 6000), p = beam.geometry && beam.geometry.sectionParameters || {};
    const D = n(p.depth, 450), cover = n(beam.materials && beam.materials.clearCover, 30);
    const x0 = 160, x1 = 2240, y = 365, k = (x1 - x0) / Math.max(1, L), beamH = 48;
    const st = beam.reinforcement && beam.reinforcement.stirrups || {}, bars = beam.reinforcement || {};
    const supportPositions = Array.from(new Set(((beam.analysis && beam.analysis.supportPositions) || [0, L]).map(Number).concat([0, L]))).filter(v => v >= 0 && v <= L).sort((a,b)=>a-b);
    const supportZone = Math.max(0, Math.min(L/2, n(st.supportZoneLength, 1000)));
    const linkStationsData = data.linkStations || [];
    const isSupportZone = pos => supportPositions.some((sp, idx) => idx === 0 || idx === supportPositions.length - 1 ? Math.abs(pos - sp) <= supportZone + 1e-6 : Math.abs(pos - sp) <= supportZone/2 + 1e-6);
    const zoneRects = supportZone > 0 ? `<rect x="${x0}" y="${y - 65}" width="${supportZone*k}" height="130" fill="#f59e0b" fill-opacity=".10"/><rect x="${x1-supportZone*k}" y="${y-65}" width="${supportZone*k}" height="130" fill="#f59e0b" fill-opacity=".10"/>${supportPositions.slice(1,-1).map(sp=>`<rect x="${x0+(sp-supportZone/2)*k}" y="${y-65}" width="${supportZone*k}" height="130" fill="#f59e0b" fill-opacity=".10"/>`).join('')}` : '';
    const links = linkStationsData.map(pos => `<path d="M${x0 + pos * k} ${y - beamH/2 + 3}V${y + beamH/2 - 3}" stroke="${isSupportZone(pos) ? '#d97706' : '#16859a'}" stroke-width="4"/>`).join('');
    const longitudinal = `<path d="M${x0 + cover*k} ${y-beamH/2+9}H${x1-cover*k} M${x0+cover*k} ${y+beamH/2-9}H${x1-cover*k}" stroke="#c45e3b" stroke-width="8" stroke-linecap="round"/>`;
    const support = `<path d="M${x0} ${y+beamH/2+15}l-42 52h84z M${x1} ${y+beamH/2+15}l-42 52h84z" fill="#dbeafe" stroke="#334155" stroke-width="4"/><path d="M${x0-55} ${y+beamH/2+68}H${x0+55} M${x1-55} ${y+beamH/2+68}H${x1+55}" stroke="#334155" stroke-width="4"/>`;
    const zoneDim = (a,b,label,yy) => `<path d="M${x0+a*k} ${yy-10}V${yy+12}M${x0+b*k} ${yy-10}V${yy+12}M${x0+a*k} ${yy}H${x0+b*k}" stroke="#0f766e" stroke-width="2"/><text x="${x0+(a+b)*.5*k}" y="${yy-8}" text-anchor="middle" fill="#0f766e" font-size="16" font-weight="700">${label}</text>`;
    const zoneCallouts = [zoneDim(0,L,`OVERALL CENTRE-LINE SPAN · ${fmt0(L)} mm`,520),zoneDim(0,supportZone,`SUPPORT ZONE · ${fmt0(n(st.supportSpacing,100))} mm c/c`,570),zoneDim(supportZone,Math.max(supportZone,L-supportZone),`MID ZONE · ${fmt0(n(st.midSpacing,150))} mm c/c`,615),zoneDim(Math.max(supportZone,L-supportZone),L,`SUPPORT ZONE · ${fmt0(n(st.supportSpacing,100))} mm c/c`,660)].join('');
    const title = `${beam.name || data.beam.name} · REINFORCEMENT BBS & BAR SHAPE DETAILS`;
    const rowsSvg = data.rows.map((r, i) => {
      const xx = 55 + (i % cols) * (cardW + gap), yy = cardsTop + Math.floor(i / cols) * (cardH + gap);
      const shape = rowShapeSvg(r, cardW - 30, 170).replace('<svg xmlns="http://www.w3.org/2000/svg" width="' + (cardW - 30) + '" height="170"', '<svg x="15" y="82" width="700" height="170"');
      const dim = r.shape && r.shape.type === 'closed-link-135'
        ? `A ${fmt0(r.dimensions.A)} × 2 · B ${fmt0(r.dimensions.B)} × 2 · hooks ${fmt0(r.dimensions.hook)} × 2 · ${fmt0(r.dimensions.spacing)} c/c · ${r.quantity} nos`
        : `Ld ${fmt0(r.dimensions.startDevelopment)} + clear ${fmt0(r.dimensions.clearSpan)} + Ld ${fmt0(r.dimensions.endDevelopment)} mm`;
      const bend = (r.bendSchedule || []).map(b=>`${b.count}×${b.angle}`).join(' · ');
      return `<g transform="translate(${xx} ${yy})"><rect width="${cardW}" height="${cardH}" rx="14" fill="#fff" stroke="#cbd5e1" stroke-width="2"/><text x="22" y="32" fill="#172033" font-size="21" font-weight="800">${xml(r.mark)} · ${xml(r.item)}</text><text x="22" y="60" fill="#475569" font-size="16">T${r.diameter} · Quantity ${r.quantity} · Cut ${fmt0(r.cutLength)} mm · ${r.totalWeight.toFixed(2)} kg</text>${shape}<text x="22" y="266" fill="#0f766e" font-size="14">${xml(dim)} · Bend: ${xml(bend)}</text></g>`;
    }).join('');
    const tableHead = ['MARK','BAR DESCRIPTION','DIA mm','QTY','CUT LENGTH mm','TOTAL LENGTH m','TOTAL WT kg','DIMENSION BREAKDOWN','BEND SCHEDULE'];
    const tableX = [85,205,880,1000,1115,1290,1460,1600,2040];
    const tableRows = data.rows.map((r, i) => {
      const yy = tableTop + 112 + i * 56, d = r.dimensions || {};
      const dims = r.shape && r.shape.type === 'closed-link-135'
        ? `A ${fmt0(d.A)} × 2 + B ${fmt0(d.B)} × 2 + hooks ${fmt0(d.hook)} × 2 @ ${fmt0(d.spacing)} mm` 
        : `Ld ${fmt0(d.startDevelopment)} + ${fmt0(d.clearSpan)} + Ld ${fmt0(d.endDevelopment)}`;
      const bend = (r.bendSchedule || []).map(b=>`${b.count} × ${b.angle}`).join(', ');
      const vals = [r.mark,r.item,String(r.diameter),String(r.quantity),fmt0(r.cutLength),r.totalLengthM.toFixed(2),r.totalWeight.toFixed(2),dims,bend];
      return `<rect x="65" y="${yy-31}" width="2270" height="51" fill="${i%2?'#f1f5f9':'#fff'}"/>${vals.map((v,j)=>`<text x="${tableX[j]}" y="${yy}" fill="#172033" font-size="${j===1||j>=7?14:16}" ${j>=2&&j<=6?'text-anchor="middle"':''}>${xml(v)}</text>`).join('')}`;
    }).join('');
    const tableEnd = tableTop + 125 + data.rows.length * 56;
    const assumptionsTop = tableEnd + 112;
    const assumptions = (data.assumptions || []).map((a,i)=>`<text x="90" y="${assumptionsTop+i*28}" fill="#64748b" font-size="14">${i+1}. ${xml(a)}</text>`).join('');
    const H = assumptionsTop + (data.assumptions || []).length * 28 + 105;
    const totalWeight = data.totals.weight.toFixed(2), totalLength = data.totals.length.toFixed(2);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="${H}" viewBox="0 0 2400 ${H}" role="img" aria-label="${xml(title)}"><rect width="2400" height="${H}" fill="#f8fafc"/><text x="70" y="76" fill="#172033" font-size="38" font-weight="800">STEELIQ · ${xml(title)}</text><text x="70" y="120" fill="#64748b" font-size="19">Span ${fmt0(L)} mm · Section ${xml(beam.profileType || 'rectangular')} · ${fmt0(D)} mm overall depth · ${fmt0(n(p.webWidth || p.width || 230))} mm web · cover ${fmt0(cover)} mm · ${xml(beam.materials.concreteGrade || 'M25')} / ${xml(beam.materials.steelGrade || 'Fe500')}</text><rect x="65" y="155" width="2270" height="555" rx="16" fill="#fff" stroke="#cbd5e1" stroke-width="2"/><text x="95" y="195" fill="#172033" font-size="22" font-weight="800">GENERAL REINFORCEMENT ELEVATION &amp; LINK DISTRIBUTION</text>${zoneRects}<rect x="${x0}" y="${y-beamH/2}" width="${x1-x0}" height="${beamH}" fill="#cbd5e1" fill-opacity=".48" stroke="#475569" stroke-width="4"/>${links}${longitudinal}${support}<text x="${x0+125}" y="${y+108}" fill="#334155" font-size="17">BOTTOM ${n(bars.bottom&&bars.bottom.count,2)}T${n(bars.bottom&&bars.bottom.diameter,16)}</text><text x="${(x0+x1)/2}" y="${y+108}" text-anchor="middle" fill="#a3462c" font-size="17">TOP ${n(bars.top&&bars.top.count,2)}T${n(bars.top&&bars.top.diameter,12)}</text><text x="${x1-125}" y="${y+108}" text-anchor="end" fill="#0f766e" font-size="17">${linkStationsData.length} LINKS · T${n(st.diameter,8)} · ${fmt0(n(st.supportZoneLength,1000))} mm support zones</text>${zoneCallouts}<text x="95" y="705" fill="#64748b" font-size="13">Amber = support/confinement zones · Teal = midspan links · Symbols show the schematic support arrangement only.</text><text x="55" y="${cardsTop-32}" fill="#172033" font-size="26" font-weight="800">BAR SHAPE DIAGRAMS · DIMENSIONS IN mm · CUTTING / BENDING DATA</text>${rowsSvg}<text x="65" y="${tableTop+32}" fill="#172033" font-size="26" font-weight="800">DETAILED BAR BENDING SCHEDULE</text><path d="M65 ${tableTop+50}H2335" stroke="#64748b" stroke-width="2"/>${tableHead.map((v,i)=>`<text x="${tableX[i]}" y="${tableTop+82}" fill="#64748b" font-size="13" font-weight="800" ${i>=2&&i<=6?'text-anchor="middle"':''}>${v}</text>`).join('')}<path d="M65 ${tableTop+93}H2335" stroke="#64748b" stroke-width="2"/>${tableRows}<path d="M65 ${tableEnd+24}H2335" stroke="#64748b" stroke-width="2"/><text x="85" y="${tableEnd+55}" fill="#172033" font-size="21" font-weight="800">TOTAL · ${data.totals.bars} BARS / LINKS · ${totalLength} m · ${totalWeight} kg</text>${assumptions}<text x="90" y="${H-22}" fill="#475569" font-size="13">PRELIMINARY DETAILING STUDY · Verify anchorage, bend radii, support offsets, laps, curtailment, congestion and governing code detailing before construction issue.</text></svg>`;
  }


  global.App = global.App || {};
  global.App.BeamBBS = { build, unitWeight, linkStations, rowShapeSvg, detailSheetSvg };
})(window);
