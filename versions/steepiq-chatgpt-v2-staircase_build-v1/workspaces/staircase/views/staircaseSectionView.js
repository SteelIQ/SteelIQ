/** Responsive SVG developed longitudinal side-section renderer. */
(function (global) {
  'use strict';

  const Geometry = global.App.StaircaseGeometry;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function render(stair, derived = null) {
    const s = global.App.StaircaseModel.normalize(stair);
    const g = derived || Geometry.derive(s);
    const geo = s.geometry, r = s.reinforcement;
    const curved = g.family === 'curved';
    const flights = g.drawingFlights || g.flights;
    const returning = ['dog-legged', 'open-well', 'three-flight'].includes(s.type);
    const directionFor = (index) => returning && index % 2 === 1 ? -1 : 1;
    const totalWidthMm = flights.reduce((sum, f) => sum + f.runMm, 0) + g.intermediateLandingCount * Number(geo.landingLengthMm) + 1500;
    const totalHeightMm = Number(geo.floorToFloorHeightMm) + Number(geo.waistThicknessMm) + 600;
    const scale = Math.max(0.055, Math.min(0.17, 1040 / Math.max(1, totalWidthMm), 365 / Math.max(1, totalHeightMm)));
    const px = (mm) => Number(mm) * scale;
    const marginLeft = 102;
    const baseY = 480;
    const thickness = px(geo.waistThicknessMm);
    const rise = g.riserHeightMm;
    const cover = Number(r.coverMm) || 0;
    const mainDia = Number(r.mainDiameterMm) || 12;
    let cursorX = marginLeft + px(500);
    let cursorY = baseY - px(250);
    const startX = cursorX;
    const lowerFloorY = cursorY;
    let minX = cursorX - px(500), maxX = cursorX + px(500);
    const flightShapes = [];
    const mainLines = [];
    const distributionMarks = [];
    const stepLines = [];
    const landingShapes = [];
    const supportShapes = [];
    const annotations = [];

    // Lower floor / start support.
    supportShapes.push(`<rect x="${(cursorX - px(500)).toFixed(1)}" y="${cursorY.toFixed(1)}" width="${px(500).toFixed(1)}" height="${px(220).toFixed(1)}" class="stair-support"/>`);

    flights.forEach((flight, idx) => {
      const direction = directionFor(idx);
      const startFlightX = cursorX, startFlightY = cursorY;
      const runPerTread = flight.treadCount > 0 ? flight.runMm / flight.treadCount : flight.runMm;
      const runPx = px(runPerTread);
      const risePx = px(rise);
      const pts = [[startFlightX, startFlightY]];
      let x = startFlightX, y = startFlightY;
      for (let i = 0; i < flight.riserCount; i += 1) {
        y -= risePx;
        pts.push([x, y]);
        if (i < flight.treadCount) {
          x += direction * runPx;
          pts.push([x, y]);
        }
      }
      const dx = x - startFlightX, dy = startFlightY - y;
      const length = Math.hypot(dx, dy) || 1;
      const nx = dy / length, ny = dx / length;
      const bottomStart = [startFlightX + nx * thickness, startFlightY + ny * thickness];
      const bottomEnd = [x + nx * thickness, y + ny * thickness];

      if (s.type === 'cantilever') {
        // Individual tread blocks are shown without a connecting waist slab.
        const blockDepth = px(geo.waistThicknessMm);
        const blockRun = px(geo.treadGoingMm);
        for (let step = 0; step < flight.riserCount - 1; step += 1) {
          const bx = startFlightX + step * blockRun;
          const by = startFlightY - (step + 1) * risePx;
          flightShapes.push(`<rect x="${(bx - px(120)).toFixed(1)}" y="${by.toFixed(1)}" width="${(blockRun + px(120)).toFixed(1)}" height="${blockDepth.toFixed(1)}" class="stair-concrete"/>`);
          mainLines.push(`<line x1="${(bx - px(Number(s.supports.anchorageStartMm || 0)).toFixed(1))}" y1="${(by + blockDepth - px(cover + mainDia / 2)).toFixed(1)}" x2="${(bx + blockRun - px(8)).toFixed(1)}" y2="${(by + blockDepth - px(cover + mainDia / 2)).toFixed(1)}" class="stair-main-bar"/>`);
          minX = Math.min(minX, bx - px(120));
          maxX = Math.max(maxX, bx + blockRun);
        }
      } else {
        const polygon = pts.concat([bottomEnd, bottomStart]);
        const d = polygon.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + ' Z';
        flightShapes.push(`<path d="${d}" class="stair-concrete"/>`);
      }

      const topPath = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      stepLines.push(`<path d="${topPath}" class="stair-step-edge"/>`);
      const barOffset = Math.min(thickness - px(4), px(cover + mainDia / 2));
      const barA = [startFlightX + nx * barOffset, startFlightY + ny * barOffset];
      const barB = [x + nx * barOffset, y + ny * barOffset];
      if (s.type !== 'cantilever') mainLines.push(`<line x1="${barA[0].toFixed(1)}" y1="${barA[1].toFixed(1)}" x2="${barB[0].toFixed(1)}" y2="${barB[1].toFixed(1)}" class="stair-main-bar"/>`);
      const markCount = Math.max(2, Math.floor(flight.slopeLengthMm / Math.max(1, Number(r.distributionSpacingMm) || 200)));
      for (let j = 1; s.type !== 'cantilever' && j < markCount; j += 1) {
        const t = j / markCount;
        const cx = barA[0] + (barB[0] - barA[0]) * t;
        const cy = barA[1] + (barB[1] - barA[1]) * t;
        distributionMarks.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.1" class="stair-dist-bar"/>`);
      }
      minX = Math.min(minX, startFlightX, x, bottomStart[0], bottomEnd[0]);
      maxX = Math.max(maxX, startFlightX, x, bottomStart[0], bottomEnd[0]);
      cursorX = x;
      cursorY = y;

      if (idx < flights.length - 1) {
        if (s.type === 'winder') {
          // The turn replaces a landing; its tapered sectors are described in
          // the flight schedule rather than laid over the developed profile.
        } else {
          const landingW = px(geo.landingLengthMm);
          const landingT = px(geo.landingThicknessMm);
          const nextDirection = directionFor(idx + 1);
          const landingX = nextDirection < 0 ? cursorX : cursorX - landingW;
          const nextX = nextDirection < 0 ? cursorX + landingW : cursorX - landingW;
          landingShapes.push(`<rect x="${landingX.toFixed(1)}" y="${cursorY.toFixed(1)}" width="${landingW.toFixed(1)}" height="${landingT.toFixed(1)}" class="stair-landing"/>`);
          landingShapes.push(`<line x1="${landingX.toFixed(1)}" y1="${(cursorY + landingT).toFixed(1)}" x2="${(landingX + landingW).toFixed(1)}" y2="${(cursorY + landingT).toFixed(1)}" class="stair-outline"/>`);
          const pierW = px(120);
          const pierX = landingX + landingW / 2 - pierW / 2;
          supportShapes.push(`<rect x="${pierX.toFixed(1)}" y="${(cursorY - px(160)).toFixed(1)}" width="${pierW.toFixed(1)}" height="${(landingT + px(160)).toFixed(1)}" class="stair-support"/>`);
          minX = Math.min(minX, landingX, nextX);
          maxX = Math.max(maxX, landingX + landingW, nextX);
          cursorX = nextX;
        }
      }
    });

    // Upper landing / floor slab. Return flights terminate on the opposite end.
    const upperLandingW = px(650), upperLandingT = px(geo.landingThicknessMm);
    const finalDirection = directionFor(flights.length - 1);
    const upperLandingX = finalDirection < 0 ? cursorX - upperLandingW : cursorX;
    landingShapes.push(`<rect x="${upperLandingX.toFixed(1)}" y="${cursorY.toFixed(1)}" width="${upperLandingW.toFixed(1)}" height="${upperLandingT.toFixed(1)}" class="stair-landing"/>`);
    const upperSupportX = finalDirection < 0 ? upperLandingX : upperLandingX + upperLandingW - px(170);
    supportShapes.push(`<rect x="${upperSupportX.toFixed(1)}" y="${(cursorY - px(250)).toFixed(1)}" width="${px(170).toFixed(1)}" height="${(upperLandingT + px(250)).toFixed(1)}" class="stair-support"/>`);
    minX = Math.min(minX, upperLandingX);
    maxX = Math.max(maxX, upperLandingX + upperLandingW);

    // Elevation and first-going dimensions.
    const riseX = 74;
    const topY = lowerFloorY - px(geo.floorToFloorHeightMm);
    annotations.push(`<line x1="${riseX}" y1="${lowerFloorY}" x2="${riseX}" y2="${topY}" class="stair-dimension" marker-start="url(#stairArrow)" marker-end="url(#stairArrow)"/>`);
    const riseLabelY = (lowerFloorY + topY) / 2;
    annotations.push(`<text x="${riseX - 9}" y="${riseLabelY.toFixed(1)}" transform="rotate(-90 ${riseX - 9} ${riseLabelY.toFixed(1)})" text-anchor="middle" class="stair-dim-label">FLOOR HEIGHT ${Math.round(g.riserHeightMm * g.totalRisers).toLocaleString('en-IN')} mm</text>`);
    if (!curved && flights[0] && flights[0].treadCount > 0) {
      const firstRun = px(Number(geo.treadGoingMm));
      const firstY = baseY - px(250) - px(g.riserHeightMm);
      const firstX = startX;
      annotations.push(`<line x1="${firstX.toFixed(1)}" y1="${(firstY - 20).toFixed(1)}" x2="${(firstX + firstRun).toFixed(1)}" y2="${(firstY - 20).toFixed(1)}" class="stair-dimension" marker-start="url(#stairArrow)" marker-end="url(#stairArrow)"/>`);
      annotations.push(`<text x="${(firstX + firstRun / 2).toFixed(1)}" y="${(firstY - 26).toFixed(1)}" text-anchor="middle" class="stair-dim-label">GOING ${Math.round(geo.treadGoingMm)} mm</text>`);
    }
    annotations.push(`<text x="${marginLeft + 8}" y="${lowerFloorY + 34}" class="stair-dim-label">LOWER FLOOR</text>`);
    const upperLabelX = finalDirection < 0 ? upperLandingX + 8 : upperLandingX + upperLandingW - 8;
    const upperAnchor = finalDirection < 0 ? 'start' : 'end';
    annotations.push(`<text x="${upperLabelX.toFixed(1)}" y="${(cursorY - 14).toFixed(1)}" text-anchor="${upperAnchor}" class="stair-dim-label">UPPER FLOOR</text>`);
    const projectionMm = Math.max(0, (maxX - startX) / scale);
    const dimY = 548;
    annotations.push(`<line x1="${startX.toFixed(1)}" y1="${dimY}" x2="${maxX.toFixed(1)}" y2="${dimY}" class="stair-dimension" marker-start="url(#stairArrow)" marker-end="url(#stairArrow)"/>`);
    annotations.push(`<text x="${((startX + maxX) / 2).toFixed(1)}" y="${dimY - 7}" text-anchor="middle" class="stair-dim-label">SECTION HORIZONTAL PROJECTION ${Math.round(projectionMm).toLocaleString('en-IN')} mm</text>`);

    const scheduleFlights = g.flights || flights;
    const scheduleX = maxX + 26;
    const scheduleWidth = 208;
    const scheduleY = 92;
    const scheduleRows = scheduleFlights.map((flight, index) => {
      const y = scheduleY + 26 + index * 58;
      const title = flight.label || `Flight ${flight.index || index + 1}`;
      const run = Math.round(flight.runMm || 0).toLocaleString('en-IN');
      const length = Math.round(flight.slopeLengthMm || 0).toLocaleString('en-IN');
      return `<g><rect x="${scheduleX}" y="${y}" width="${scheduleWidth}" height="50" rx="4" class="stair-schedule-row"/><text x="${scheduleX + 10}" y="${y + 15}" class="stair-schedule-title">${esc(title.toUpperCase())}</text><text x="${scheduleX + 10}" y="${y + 29}" class="stair-schedule-detail">${flight.riserCount} RISERS · RUN ${run} mm</text><text x="${scheduleX + 10}" y="${y + 42}" class="stair-schedule-detail">DEVELOPED LENGTH ${length} mm</text></g>`;
    }).join('');
    const viewW = Math.max(1000, scheduleX + scheduleWidth + 24);
    const scheduleNote = s.type === 'winder'
      ? `${g.winderStepCount} WINDER STEPS · TAPERED SECTORS REQUIRE PLAN DETAIL`
      : s.type === 'open-well'
        ? `OPEN WELL ${Math.round(geo.wellWidthMm).toLocaleString('en-IN')} mm · PLAN VOID NOT SHOWN IN ELEVATION`
        : s.type === 'bifurcated'
          ? 'UPPER BRANCH B INCLUDED IN QUANTITIES / BBS; NOT SHOWN IN THIS PROJECTION'
          : '';
    const viewH = 620;
    let typeNote;
    if (curved) typeNote = `Developed walkline elevation · ${Math.round(g.sweepAngleDeg)}° sweep · R${Math.round(g.walklineRadiusMm)} mm mean walkline radius`;
    else if (s.type === 'winder') typeNote = `Developed elevation · ${g.winderStepCount} winder steps replace the intermediate landing; tapered plan geometry is not drawn`;
    else if (s.type === 'open-well') typeNote = `Open-well return arrangement · nominal well width ${Math.round(geo.wellWidthMm).toLocaleString('en-IN')} mm is a plan dimension`;
    else if (s.type === 'cantilever') typeNote = 'Individual cantilever tread blocks · root bars are shown schematically; wall connection requires separate detailing';
    else if (s.type === 'bifurcated') typeNote = 'One lower common flight and two upper branches · one upper branch shown in this side projection';
    else if (returning) typeNote = `${g.flightCount}-flight return arrangement · alternating flight direction shown in side elevation`;
    else typeNote = `${g.flightCount}-flight arrangement · developed longitudinal side section (turns occur in plan)`;

    return `
      <svg class="stair-section-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW.toFixed(0)} ${viewH}" role="img" aria-label="${esc(TypesLabel(s.type))} staircase longitudinal side section">
        <defs>
          <pattern id="stairConcreteHatch" width="10" height="10" patternUnits="userSpaceOnUse"><rect width="10" height="10" fill="var(--stair-concrete,#d9d2c6)"/><path d="M0 10L10 0" stroke="currentColor" stroke-opacity=".11" stroke-width=".7"/></pattern>
          <marker id="stairArrow" markerWidth="7" markerHeight="7" refX="3.5" refY="3.5" orient="auto-start-reverse"><path d="M0 0L7 3.5L0 7Z" fill="currentColor"/></marker>
        </defs>
        <style>
          .stair-concrete{fill:url(#stairConcreteHatch);stroke:var(--stair-line,#81796e);stroke-width:1.5}
          .stair-landing{fill:url(#stairConcreteHatch);stroke:var(--stair-line,#81796e);stroke-width:1.5}
          .stair-support{fill:var(--stair-support,#a8a29e);stroke:var(--stair-line,#81796e);stroke-width:1.1}
          .stair-outline{stroke:var(--stair-line,#81796e);stroke-width:1.2;fill:none}
          .stair-step-edge{stroke:var(--stair-line,#655f57);stroke-width:1.35;fill:none;stroke-linejoin:round}
          .stair-main-bar{stroke:#b94b35;stroke-width:3;fill:none;stroke-linecap:round}
          .stair-dist-bar{fill:#246e9a;stroke:#fff;stroke-width:.7}
          .stair-dimension{stroke:currentColor;stroke-width:.8;fill:none;opacity:.65}
          .stair-label{font:700 10px system-ui,sans-serif;fill:var(--text-secondary,#555)}
          .stair-small-label{font:9px ui-monospace,monospace;fill:var(--text-muted,#777)}
          .stair-schedule-row{fill:var(--bg-card,#fff);stroke:var(--border,#d8d3ca);stroke-width:1}
          .stair-schedule-title{font:700 9px system-ui,sans-serif;fill:var(--text-primary,#333)}
          .stair-schedule-detail{font:8px ui-monospace,monospace;fill:var(--text-secondary,#666)}
          .stair-dim-label{font:700 9px ui-monospace,monospace;fill:var(--text-secondary,#555);letter-spacing:.03em}
        </style>
        <rect x="0" y="0" width="${viewW}" height="${viewH}" fill="var(--bg-panel,#fff)"/>
        <text x="24" y="27" font-size="11" font-weight="700" letter-spacing="1.5" fill="var(--text-primary,#222)">LONGITUDINAL SIDE SECTION</text>
        <text x="24" y="45" font-size="9.5" fill="var(--text-muted,#777)">${esc(typeNote)}</text>
        <line x1="24" y1="${lowerFloorY.toFixed(1)}" x2="${viewW - 28}" y2="${lowerFloorY.toFixed(1)}" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="4 4"/>
        ${supportShapes.join('')}
        ${flightShapes.join('')}
        ${landingShapes.join('')}
        <path d="M${(startX - px(500)).toFixed(1)},${lowerFloorY.toFixed(1)} L${startX.toFixed(1)},${lowerFloorY.toFixed(1)}" class="stair-outline"/>
        ${stepLines.join('')}
        ${mainLines.join('')}
        ${distributionMarks.join('')}
        ${annotations.join('')}
        <g><text x="${scheduleX}" y="${scheduleY}" class="stair-schedule-title" letter-spacing="1">FLIGHT SCHEDULE</text>${scheduleRows}${scheduleNote ? `<text x="${scheduleX}" y="${scheduleY + 31 + scheduleFlights.length * 58}" class="stair-schedule-detail">${esc(scheduleNote)}</text>` : ''}</g>
        <g transform="translate(24 ${viewH - 24})">
          <line x1="0" y1="0" x2="24" y2="0" class="stair-main-bar"/><text x="31" y="3" font-size="9" fill="var(--text-secondary,#555)">Main bars</text>
          <circle cx="130" cy="0" r="3" class="stair-dist-bar"/><text x="140" y="3" font-size="9" fill="var(--text-secondary,#555)">Distribution bar section</text>
          <rect x="300" y="-6" width="16" height="12" class="stair-concrete"/><text x="323" y="3" font-size="9" fill="var(--text-secondary,#555)">RCC concrete</text>
        </g>
      </svg>`;
  }

  function TypesLabel(value) { return global.App.StaircaseTypes.label(value); }

  global.App = global.App || {};
  global.App.StaircaseSectionView = { render };
})(window);
