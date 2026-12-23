/**
 * ProjectTemplates — production-shaped structural starter projects.
 *
 * Templates are persisted SteelIQ project data, not preview scenes. Each
 * generated project contains design schedules for Column, Staircase, Beam,
 * Footing, Slab and RCC Wall, plus linked physical elements in the Building
 * Modeler. Actions are illustrative starter inputs and must be verified by
 * the engineer before design use.
 */
(function (global) {
  'use strict';

  const App = global.App;
  const Model = App.BuildingModel;
  const ColumnModel = App.ColumnModel;
  const StairModel = App.StairModel;
  const StairGeometry = App.StairGeometry;
  const BeamModel = App.BeamModel;
  const FootingModel = App.FootingModel;
  const SlabModel = App.SlabModel;
  const WallModel = App.WallModel;

  const definitions = [
    {
      id: 'rcc-core-tower-g8',
      name: 'RCC Core Tower · G+8',
      category: 'High-rise RCC',
      description: 'A multi-storey reinforced-concrete tower with a central U-shaped lift core, perimeter shear walls, mixed beam sections, drop panels, stepped footings and pile caps. Includes schedules for every SteelIQ structural module.',
      metrics: 'G+8 · 4 × 3 bays · 653 physical members · All 6 design modules',
      config: 'tower',
    },
    {
      id: 'institutional-block-g4',
      name: 'Institutional Block · G+4',
      category: 'Institutional RCC',
      description: 'A mid-rise institutional frame with a reinforced-concrete core, lateral walls, typical floor framing, a flat-slab entrance zone and complete member schedules.',
      metrics: 'G+4 · 4 × 3 bays · 381 physical members · All 6 design modules',
      config: 'institutional',
    },
  ];

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const designCode = 'IS 456 : 2000';
  const seismicWallCode = 'IS 456 : 2000 + IS 13920 : 2016';

  function deriveCounts(config) {
    const nx = config.gridX.length;
    const ny = config.gridY.length;
    const coreNodes = config.coreXIndices.length * config.coreYIndices.length;
    const perimeterNodes = (2 * nx) + (2 * ny) - 4;
    const regularNodes = (nx * ny) - perimeterNodes - coreNodes;
    if (regularNodes < 0 || coreNodes < 1 || perimeterNodes < 1) {
      throw new Error('Template grid and core configuration is inconsistent.');
    }
    const primaryBeamsPerLevel = ((ny - 2) * (nx - 1)) + ((nx - 2) * (ny - 1));
    const edgeBeamsPerLevel = (2 * (nx - 1)) + (2 * (ny - 1));
    const slabPanelsPerLevel = (nx - 1) * (ny - 1);
    // Include the foundation-to-ground-floor column segment so every footing
    // has a physical column base and a continuous gravity load path.
    const columnSpans = config.upperSpans + 1;
    return {
      regularColumns: regularNodes * columnSpans,
      perimeterColumns: perimeterNodes * columnSpans,
      coreColumns: coreNodes * columnSpans,
      coreFootings: coreNodes,
      padFootings: (nx * ny) - coreNodes,
      primaryBeams: primaryBeamsPerLevel * config.upperSpans,
      edgeBeams: edgeBeamsPerLevel * config.upperSpans,
      slabPanels: slabPanelsPerLevel * config.upperSpans,
      primaryBeamsPerLevel, edgeBeamsPerLevel, slabPanelsPerLevel, columnSpans,
      regularNodes, perimeterNodes, coreNodes,
    };
  }

  function makeGrids(xPositions, yPositions) {
    return {
      x: xPositions.map((position, index) => Model.createGrid('x', alphaLabel(index), position)),
      y: yPositions.map((position, index) => Model.createGrid('y', String(index + 1), position)),
    };
  }

  function alphaLabel(index) {
    let number = index + 1, label = '';
    while (number > 0) {
      number -= 1;
      label = String.fromCharCode(65 + (number % 26)) + label;
      number = Math.floor(number / 26);
    }
    return label;
  }

  function makeLevels(elevations) {
    const levels = [Model.createStorey('Foundation Level', elevations[0], 'FL')];
    for (let index = 1; index < elevations.length; index += 1) {
      let name, shortName;
      if (index === 1) { name = 'Ground Floor'; shortName = 'GF'; }
      else if (index === elevations.length - 1) { name = 'Terrace'; shortName = 'RF'; }
      else {
        const ordinal = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth'][index - 2] || `Level ${index - 1}`;
        name = `${ordinal} Floor`;
        shortName = `L${index - 1}`;
      }
      levels.push(Model.createStorey(name, elevations[index], shortName));
    }
    return levels;
  }

  function setColumnActions(column, actions) {
    if (!column.loads || !Array.isArray(column.loads.cases)) column.loads = { cases: [] };
    column.loads.cases = [
      { id: ColumnModel.nextId(), type: 'DL', label: 'Dead Load · illustrative', P: actions.dl, Mx: actions.mdl || 0, My: actions.mdl || 0, Vx: 0, Vy: 0, T: 0 },
      { id: ColumnModel.nextId(), type: 'LL', label: 'Live Load · illustrative', P: actions.ll, Mx: 0, My: 0, Vx: 0, Vy: 0, T: 0 },
      { id: ColumnModel.nextId(), type: 'WL', label: 'Wind Load · illustrative', P: 0, Mx: actions.wind, My: -actions.wind, Vx: actions.shear, Vy: -actions.shear, T: 0 },
      { id: ColumnModel.nextId(), type: 'EL', label: 'Seismic Load · illustrative', P: 0, Mx: actions.seismic, My: actions.seismic * 0.8, Vx: actions.shear * 1.2, Vy: actions.shear, T: 0 },
    ];
  }

  function makeColumnSchedules(config) {
    const counts = deriveCounts(config);
    const columns = [
      ColumnModel.createColumn({
        name: 'C1 · INTERIOR', type: 'rectangle', quantity: counts.regularColumns,
        geometry: { length: 650, width: 550, height: config.typicalHeight, floorHeight: config.typicalHeight, clearCover: 40 },
        concreteGrade: 'M40', steelGrade: 'Fe500D', designCode,
        story: 'Typical interior stack',
        bars: [
          { id: ColumnModel.nextId(), diameter: 25, count: 8, placement: 'corner', manualPositions: null },
          { id: ColumnModel.nextId(), diameter: 20, count: 4, placement: 'middle', manualPositions: null },
        ],
      }),
      ColumnModel.createColumn({
        name: 'C2 · PERIMETER', type: 'rectangle', quantity: counts.perimeterColumns,
        geometry: { length: 550, width: 450, height: config.typicalHeight, floorHeight: config.typicalHeight, clearCover: 40 },
        concreteGrade: 'M35', steelGrade: 'Fe500D', designCode,
        story: 'Typical perimeter stack',
        bars: [
          { id: ColumnModel.nextId(), diameter: 20, count: 8, placement: 'corner', manualPositions: null },
        ],
      }),
      ColumnModel.createColumn({
        name: 'C3 · CORE / TRANSFER', type: 'square', quantity: counts.coreColumns,
        geometry: { side: 750, height: config.typicalHeight + 300, floorHeight: config.typicalHeight + 300, clearCover: 45 },
        concreteGrade: 'M40', steelGrade: 'Fe500D', designCode,
        story: 'Core and transfer zones',
        bars: [
          { id: ColumnModel.nextId(), diameter: 28, count: 8, placement: 'corner', manualPositions: null },
          { id: ColumnModel.nextId(), diameter: 20, count: 4, placement: 'middle', manualPositions: null },
        ],
      }),
    ];
    setColumnActions(columns[0], { dl: 1850, ll: 620, mdl: 95, wind: 180, seismic: 245, shear: 85 });
    setColumnActions(columns[1], { dl: 1250, ll: 430, mdl: 68, wind: 145, seismic: 190, shear: 65 });
    setColumnActions(columns[2], { dl: 2650, ll: 840, mdl: 135, wind: 260, seismic: 330, shear: 115 });
    return columns;
  }

  function makeBeamSchedules(config) {
    const counts = deriveCounts(config);
    const b1 = BeamModel.createBeam({
      name: 'B1 · PRIMARY GIRDER', profileType: 'rectangular', quantity: counts.primaryBeams,
      geometry: { spanLength: config.typicalSpan, supportWidthLeft: 300, supportWidthRight: 300, clearCover: 30, sectionParameters: { width: 300, depth: 650 } },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', unitWeight: 25, clearCover: 30, aggregateSize: 20 },
      story: 'Typical floor framing', designCode,
      loads: { includeSelfWeight: true, cases: [
        { type: 'DL', label: 'Dead load · illustrative', udl: 24, partialLoads: [], pointLoads: [] },
        { type: 'LL', label: 'Live load · illustrative', udl: 12, partialLoads: [], pointLoads: [] },
      ] },
      reinforcement: { bottom: { auto: false, diameter: 25, count: 4 }, top: { auto: false, diameter: 20, count: 4 }, stirrups: { auto: false, diameter: 10, legs: 4, supportSpacing: 100, midSpacing: 150, supportZoneLength: 1500 } },
    });
    const b2 = BeamModel.createBeam({
      name: 'B2 · EDGE T-BEAM', profileType: 't-beam', quantity: counts.edgeBeams,
      geometry: { spanLength: config.typicalSpan, supportWidthLeft: 300, supportWidthRight: 300, clearCover: 30, sectionParameters: { flangeWidth: 1000, width: 1000, webWidth: 300, depth: 650, flangeThickness: 150 } },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', unitWeight: 25, clearCover: 30, aggregateSize: 20 },
      story: 'Perimeter and edge framing', designCode,
      loads: { includeSelfWeight: true, cases: [
        { type: 'DL', label: 'Dead load · illustrative', udl: 20, partialLoads: [], pointLoads: [] },
        { type: 'LL', label: 'Live load · illustrative', udl: 10, partialLoads: [], pointLoads: [] },
      ] },
      reinforcement: { bottom: { auto: false, diameter: 20, count: 4 }, top: { auto: false, diameter: 16, count: 4 }, stirrups: { auto: false, diameter: 10, legs: 4, supportSpacing: 100, midSpacing: 150, supportZoneLength: 1200 } },
    });
    return [b1, b2];
  }

  function makeFootingSchedules(config) {
    const counts = deriveCounts(config);
    const f1 = FootingModel.createFooting({
      name: 'F1 · STEPPED PAD', profileType: 'isolated-stepped', quantity: counts.padFootings,
      geometry: { widthX: 2500, widthY: 2500, thickness: 750, stepWidthX: 1650, stepWidthY: 1650, stepThickness: 300, embedmentDepth: 1800, pedestalX: 650, pedestalY: 550, pedestalHeight: 450 },
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', unitWeight: 25, clearCover: 50, aggregateSize: 20 },
      soil: { allowableBearingPressure: 220, bearingBasis: 'gross', soilUnitWeight: 18, embedmentDepth: 1.8, groundwaterDepth: 12, settlementLimit: 25 },
      story: 'Foundation level', designCode,
      loads: { includeSelfWeight: true, cases: [
        { type: 'DL', label: 'Dead load · illustrative', axial: 1450, mx: 35, my: 25, hx: 18, hy: 14, columns: [] },
        { type: 'LL', label: 'Live load · illustrative', axial: 520, mx: 10, my: 8, hx: 0, hy: 0, columns: [] },
      ] },
    });
    const f2 = FootingModel.createFooting({
      name: 'F2 · CORE PILE CAP', profileType: 'pile-cap', quantity: counts.coreFootings,
      geometry: { widthX: 3200, widthY: 3200, thickness: 1100, pileCount: 4, pileDiameter: 600, supportSpacing: 2100, embedmentDepth: 2000, pedestalX: 900, pedestalY: 900, pedestalHeight: 600 },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', unitWeight: 25, clearCover: 75, aggregateSize: 20 },
      soil: { allowableBearingPressure: 220, bearingBasis: 'gross', allowablePileCompression: 850, allowablePileTension: 150, soilUnitWeight: 18, embedmentDepth: 2.0, settlementLimit: 25 },
      story: 'Lift-core foundation', designCode,
      loads: { includeSelfWeight: true, cases: [
        { type: 'DL', label: 'Core dead load · illustrative', axial: 3600, mx: 90, my: 80, hx: 42, hy: 38, columns: [] },
        { type: 'LL', label: 'Core live load · illustrative', axial: 1100, mx: 25, my: 20, hx: 0, hy: 0, columns: [] },
      ] },
      reinforcement: { bottomX: { diameter: 20, spacing: 125, auto: false }, bottomY: { diameter: 20, spacing: 125, auto: false }, topX: { enabled: true, diameter: 16, spacing: 150 }, topY: { enabled: true, diameter: 16, spacing: 150 }, pileTies: { diameter: 20, countX: 2, countY: 2 } },
    });
    return [f1, f2];
  }

  function makeSlabSchedules(config) {
    const counts = deriveCounts(config);
    const s1 = SlabModel.createSlab({
      name: 'S1 · TYPICAL TWO-WAY', profileType: 'solid-two-way', quantity: Math.max(1, counts.slabPanels - 1),
      geometry: { spanX: config.typicalSpan, spanY: config.typicalBayY, thickness: 170, clearSpanX: config.typicalSpan - 300, clearSpanY: config.typicalBayY - 300 },
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', concreteUnitWeight: 25, aggregateSize: 20, exposure: 'moderate', nominalCover: 20 },
      story: 'Typical upper floors', designCode,
      loads: { includeSelfWeight: true, floorFinish: 1.2, ceilingServices: 0.35, partitionLoad: 1.0, liveLoad: 3.0, loadCases: [
        { type: 'DL', label: 'Finishes and superimposed dead · illustrative', factor: 1, intensity: 2.55 },
        { type: 'LL', label: 'Imposed floor load · illustrative', factor: 1, intensity: 3.0 },
      ] },
    });
    const s2 = SlabModel.createSlab({
      name: 'S2 · PODIUM FLAT SLAB', profileType: 'flat-slab', quantity: 1,
      geometry: { spanX: config.typicalSpan, spanY: config.typicalBayY, thickness: 220, dropPanelThickness: 500, dropPanelRatio: 0.38, clearSpanX: config.typicalSpan - 450, clearSpanY: config.typicalBayY - 450 },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', concreteUnitWeight: 25, aggregateSize: 20, exposure: 'moderate', nominalCover: 25 },
      story: 'Ground / first-floor podium zone', designCode,
      loads: { includeSelfWeight: true, floorFinish: 1.5, ceilingServices: 0.5, partitionLoad: 1.5, liveLoad: 4.0, loadCases: [
        { type: 'DL', label: 'Podium dead load · illustrative', factor: 1, intensity: 3.5 },
        { type: 'LL', label: 'Podium imposed load · illustrative', factor: 1, intensity: 4.0 },
      ] },
      supports: { action: 'auto', interiorColumn: true, dropPanelProvided: true },
    });
    return [s1, s2];
  }

  function makeWallSchedules(config) {
    const core = WallModel.createWall({
      name: 'CW1 · LIFT CORE', profileType: 'core', quantity: config.upperSpans,
      geometry: { length: config.coreLength, height: config.typicalHeight, thickness: 300, clearHeight: config.typicalHeight - 200, returnLength: config.coreReturn, boundaryLength: 750, openings: [] },
      materials: { concreteGrade: 'M40', fck: 40, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'moderate', nominalCover: 35 },
      reinforcement: { curtains: 2, vertical: { diameter: 16, spacing: 150 }, horizontal: { diameter: 12, spacing: 150 }, boundary: { enabled: true, length: 750, barsPerEnd: 8, diameter: 20, tieDiameter: 12, tieSpacing: 100, confiningLength: 1000 }, openingTrim: { enabled: true, diameter: 16, barsEachSide: 4, extension: 450 } },
      detailing: { clearCover: 35, lapLengthFactor: 50, lapLocation: 'staggered-middle-third', verticalStarterEmbedment: 900, topAnchorage: 'hook-12d', horizontalEndAnchorage: '90-degree-return', tieBendFactor: 4, constructionJoint: 'roughened', notes: 'Template core wall: verify coupling, diaphragm and boundary-element design.' },
      story: 'Ground → Terrace', designCode: seismicWallCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative core ULS envelope', combination: 'User-defined ULS', Pu: 4200, Vu: 680, Mu: 3100, Mout: 250, Vout: 90 }] },
    });
    const shear = WallModel.createWall({
      name: 'SW1 · PERIMETER SHEAR', profileType: 'shear', quantity: config.upperSpans * 2,
      geometry: { length: config.wallLength, height: config.typicalHeight, thickness: 250, clearHeight: config.typicalHeight - 200, boundaryLength: 600, openings: [] },
      materials: { concreteGrade: 'M35', fck: 35, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'moderate', nominalCover: 30 },
      reinforcement: { curtains: 2, vertical: { diameter: 14, spacing: 150 }, horizontal: { diameter: 12, spacing: 150 }, boundary: { enabled: true, length: 600, barsPerEnd: 6, diameter: 20, tieDiameter: 10, tieSpacing: 100, confiningLength: 800 }, openingTrim: { enabled: true, diameter: 12, barsEachSide: 2, extension: 350 } },
      story: 'Ground → Terrace', designCode: seismicWallCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative perimeter ULS envelope', combination: 'User-defined ULS', Pu: 1850, Vu: 390, Mu: 1450, Mout: 140, Vout: 55 }] },
    });
    const retaining = WallModel.createWall({
      name: 'RW1 · BASEMENT RETAINING', profileType: 'retaining', quantity: 2,
      geometry: { length: config.retainingLength, height: 1800, thickness: 300, clearHeight: 1600, baseWidth: 2200, baseThickness: 500, boundaryLength: 0, openings: [] },
      materials: { concreteGrade: 'M30', fck: 30, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'severe', nominalCover: 50 },
      story: 'Foundation → Ground', designCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative earth-pressure envelope', combination: 'User-defined ULS', Pu: 240, Vu: 180, Mu: 260, Mout: 0, Vout: 0 }] },
    });
    return [core, shear, retaining];
  }

  function makeStairSchedules(config) {
    const typicalCount = Math.max(1, config.upperSpans - 1);
    const main = StairModel.createStair({
      name: 'ST1 · MAIN DOG-LEG', type: 'dogleg', quantity: typicalCount, usage: 'office',
      geometry: { floorHeight: config.typicalHeight, riserTarget: 160, tread: 280, stairWidth: 1500, waistThickness: 200, landingThickness: 200, midLandingLength: 1800, wellGap: 200, bearing: 300, splitMode: 'auto', turn: 'left' },
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: 4.0, finishLoad: 1.5, extraDead: 0.5 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 150, distDia: 10, distAuto: false, distSpacing: 200, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'First → Terrace · typical upper floors', designCode,
      notes: 'Illustrative repeated dog-legged stair. Confirm each floor-to-floor height and landing support before design.'
    });
    const entrance = StairModel.createStair({
      name: 'ST2 · ENTRANCE QUARTER-TURN', type: 'quarter', quantity: 1, usage: 'assembly',
      geometry: { floorHeight: config.groundHeight, riserTarget: 150, tread: 300, stairWidth: 1800, waistThickness: 220, landingThickness: 220, midLandingLength: 1800, wellGap: 0, bearing: 300, splitMode: 'auto', turn: 'right' },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: 5.0, finishLoad: 1.5, extraDead: 0.5 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 125, distDia: 10, distAuto: false, distSpacing: 175, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'Ground → First Floor', designCode,
      notes: 'Illustrative entrance stair. Verify egress, headroom, support conditions and authority requirements.'
    });
    const fire = StairModel.createStair({
      name: 'ST3 · FIRE ESCAPE', type: 'dogleg', quantity: typicalCount, usage: 'assembly',
      geometry: { floorHeight: config.typicalHeight, riserTarget: 150, tread: 300, stairWidth: 1500, waistThickness: 200, landingThickness: 200, midLandingLength: 1800, wellGap: 250, bearing: 250, splitMode: 'auto', turn: 'right' },
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: 5.0, finishLoad: 1.0, extraDead: 0.25 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 150, distDia: 10, distAuto: false, distSpacing: 200, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'First → Terrace · fire escape stack', designCode,
      notes: 'Conceptual fire stair geometry only. Confirm fire and egress provisions independently.'
    });
    return [main, entrance, fire];
  }

  function addPhysical(model, type, data) {
    const element = Model.createElement(type, data);
    model.physicalElements.push(element);
    return element;
  }

  function createRccBuilding(name, config) {
    const buildingModel = Model.createDefaultModel();
    buildingModel.grids = makeGrids(config.gridX, config.gridY);
    buildingModel.storeys = makeLevels(config.elevations);
    buildingModel.physicalElements = [];
    buildingModel.selectedElementId = null;
    buildingModel.analytical.status = 'not-generated';
    buildingModel.analytical.nodes = [];
    buildingModel.analytical.members = [];
    buildingModel.analytical.shells = [];
    buildingModel.analytical.foundations = [];
    buildingModel.settings.defaultConcrete = 'M35';
    buildingModel.settings.defaultSteel = 'Fe500D';
    buildingModel.materials.concrete = [
      { id: 'mat-m30', name: 'M30', type: 'concrete', grade: 30 },
      { id: 'mat-m35', name: 'M35', type: 'concrete', grade: 35 },
      { id: 'mat-m40', name: 'M40', type: 'concrete', grade: 40 },
    ];
    buildingModel.materials.reinforcement = [
      { id: 'mat-fe500', name: 'Fe500', type: 'reinforcement', grade: 500 },
      { id: 'mat-fe500d', name: 'Fe500D', type: 'reinforcement', grade: 500 },
    ];

    const columns = makeColumnSchedules(config);
    const beams = makeBeamSchedules(config);
    const footings = makeFootingSchedules(config);
    const slabs = makeSlabSchedules(config);
    const walls = makeWallSchedules(config);
    const stairs = makeStairSchedules(config);
    const gx = buildingModel.grids.x, gy = buildingModel.grids.y, levels = buildingModel.storeys;
    const foundation = levels[0], ground = levels[1];
    const upperLevels = levels.slice(2);
    const coreXIndices = new Set(config.coreXIndices);
    const coreYIndices = new Set(config.coreYIndices);

    // Foundations: perimeter/interior stepped pads plus four central core pile caps.
    gx.forEach((xGrid, xi) => gy.forEach((yGrid, yi) => {
      const isCoreSupport = coreXIndices.has(xi) && coreYIndices.has(yi);
      const footing = isCoreSupport ? footings[1] : footings[0];
      const geometry = footing.geometry;
      addPhysical(buildingModel, 'footing', {
        name: `${isCoreSupport ? 'F2' : 'F1'}-${xGrid.label}${yGrid.label}`,
        x: xGrid.position, y: yGrid.position, gridXId: xGrid.id, gridYId: yGrid.id,
        storeyId: foundation.id, widthX: geometry.widthX, widthY: geometry.widthY,
        thickness: geometry.thickness, stepWidthX: geometry.stepWidthX, stepWidthY: geometry.stepWidthY,
        stepThickness: geometry.stepThickness, pileCount: geometry.pileCount, pileDiameter: geometry.pileDiameter,
        profileType: footing.profileType, typeDefinitionId: footing.typeDefinitionId,
        sectionParameters: clone(geometry), materialId: footing.materials.concreteGrade === 'M35' ? 'mat-m35' : 'mat-m30',
        reinforcementMaterialId: 'mat-fe500d', designLinks: { footing: footing.id },
      });
    }));

    // Column stacks: heavier sections around the core; perimeter and typical internal members remain separately scheduled.
    for (let levelIndex = 0; levelIndex < levels.length - 1; levelIndex += 1) {
      const base = levels[levelIndex], top = levels[levelIndex + 1];
      gx.forEach((xGrid, xi) => gy.forEach((yGrid, yi) => {
        const isCore = coreXIndices.has(xi) && coreYIndices.has(yi);
        const isPerimeter = xi === 0 || yi === 0 || xi === gx.length - 1 || yi === gy.length - 1;
        const definition = isCore ? columns[2] : isPerimeter ? columns[1] : columns[0];
        const g = definition.geometry;
        addPhysical(buildingModel, 'column', {
          name: `${definition.name.split(' · ')[0]}-${xGrid.label}${yGrid.label}-${base.shortName}`,
          x: xGrid.position, y: yGrid.position, gridXId: xGrid.id, gridYId: yGrid.id,
          baseStoreyId: base.id, topStoreyId: top.id,
          width: definition.type === 'square' ? g.side : g.length,
          depth: definition.type === 'square' ? g.side : g.width,
          profileType: definition.type, typeDefinitionId: definition.typeDefinitionId,
          sectionParameters: definition.type === 'square' ? { side: g.side } : { length: g.length, width: g.width },
          materialId: definition.concreteGrade === 'M40' ? 'mat-m40' : 'mat-m35',
          reinforcementMaterialId: 'mat-fe500d', designLinks: { column: definition.id },
        });
      }));
    }

    // Floor beams on every grid line. Perimeter lines use a T profile; internal lines use rectangular girders.
    upperLevels.forEach((level, levelOffset) => {
      gy.forEach((yGrid, yi) => {
        for (let xi = 0; xi < gx.length - 1; xi += 1) {
          const a = gx[xi], b = gx[xi + 1];
          const edge = yi === 0 || yi === gy.length - 1;
          const definition = edge ? beams[1] : beams[0];
          addPhysical(buildingModel, 'beam', {
            name: `${edge ? 'B2' : 'B1'}-${a.label}${yGrid.label}-${b.label}${yGrid.label}-${level.shortName}`,
            start: { x: a.position, y: yGrid.position, z: level.elevation }, end: { x: b.position, y: yGrid.position, z: level.elevation },
            startGrid: { xId: a.id, yId: yGrid.id, x: a.label, y: yGrid.label },
            endGrid: { xId: b.id, yId: yGrid.id, x: b.label, y: yGrid.label },
            levelStoreyId: level.id, width: definition.profileType === 't-beam' ? definition.geometry.sectionParameters.flangeWidth : definition.geometry.sectionParameters.width,
            depth: definition.geometry.sectionParameters.depth, profileType: definition.profileType, typeDefinitionId: definition.typeDefinitionId,
            sectionParameters: clone(definition.geometry.sectionParameters), materialId: 'mat-m35', reinforcementMaterialId: 'mat-fe500d',
            designLinks: { beam: definition.id },
          });
        }
      });
      gx.forEach((xGrid, xi) => {
        for (let yi = 0; yi < gy.length - 1; yi += 1) {
          const a = gy[yi], b = gy[yi + 1];
          const edge = xi === 0 || xi === gx.length - 1;
          const definition = edge ? beams[1] : beams[0];
          addPhysical(buildingModel, 'beam', {
            name: `${edge ? 'B2' : 'B1'}-${xGrid.label}${a.label}-${xGrid.label}${b.label}-${level.shortName}`,
            start: { x: xGrid.position, y: a.position, z: level.elevation }, end: { x: xGrid.position, y: b.position, z: level.elevation },
            startGrid: { xId: xGrid.id, yId: a.id, x: xGrid.label, y: a.label },
            endGrid: { xId: xGrid.id, yId: b.id, x: xGrid.label, y: b.label },
            levelStoreyId: level.id, width: definition.profileType === 't-beam' ? definition.geometry.sectionParameters.flangeWidth : definition.geometry.sectionParameters.width,
            depth: definition.geometry.sectionParameters.depth, profileType: definition.profileType, typeDefinitionId: definition.typeDefinitionId,
            sectionParameters: clone(definition.geometry.sectionParameters), materialId: 'mat-m35', reinforcementMaterialId: 'mat-fe500d',
            designLinks: { beam: definition.id },
          });
        }
      });

      // Slab panels; the podium/first elevated floor gets a flat-slab drop zone.
      for (let xi = 0; xi < gx.length - 1; xi += 1) {
        for (let yi = 0; yi < gy.length - 1; yi += 1) {
          const isPodiumZone = levelOffset === 0 && xi === Math.floor((gx.length - 2) / 2) && yi === Math.floor((gy.length - 2) / 2);
          const definition = isPodiumZone ? slabs[1] : slabs[0];
          const x1 = gx[xi], x2 = gx[xi + 1], y1 = gy[yi], y2 = gy[yi + 1];
          addPhysical(buildingModel, 'slab', {
            name: `${isPodiumZone ? 'S2' : 'S1'}-${x1.label}${y1.label}-${level.shortName}`,
            storeyId: level.id, thickness: definition.geometry.thickness,
            corners: [
              { x: x1.position, y: y1.position, z: level.elevation },
              { x: x2.position, y: y1.position, z: level.elevation },
              { x: x2.position, y: y2.position, z: level.elevation },
              { x: x1.position, y: y2.position, z: level.elevation },
            ],
            gridRefs: { xStartId: x1.id, xEndId: x2.id, yStartId: y1.id, yEndId: y2.id },
            profileType: definition.profileType, typeDefinitionId: definition.typeDefinitionId,
            sectionParameters: clone(definition.geometry), materialId: definition.materials.concreteGrade === 'M35' ? 'mat-m35' : 'mat-m30',
            reinforcementMaterialId: 'mat-fe500d', designLinks: { slab: definition.id },
          });
        }
      }

      // U-shaped lift core plus two perimeter shear-wall piers at every occupied storey.
      const coreStart = { x: gx[config.coreXIndices[0]].position, y: gy[config.coreYIndices[0]].position };
      const coreEnd = { x: gx[config.coreXIndices[1]].position, y: gy[config.coreYIndices[0]].position };
      addPhysical(buildingModel, 'wall', {
        name: `CW1-CORE-${level.shortName}`, start: coreStart, end: coreEnd,
        baseStoreyId: levels[levelOffset + 1].id, topStoreyId: level.id,
        thickness: walls[0].geometry.thickness, profileType: 'core', typeDefinitionId: 'wall.core',
        sectionParameters: clone(walls[0].geometry), materialId: 'mat-m40', reinforcementMaterialId: 'mat-fe500d',
        designLinks: { wall: walls[0].id },
      });
      [[gx[0], gy[config.coreYIndices[0]], gy[config.coreYIndices[1]]], [gx[gx.length - 1], gy[config.coreYIndices[0]], gy[config.coreYIndices[1]]]].forEach(([xGrid, yA, yB], wallIndex) => {
        addPhysical(buildingModel, 'wall', {
          name: `SW1-${wallIndex + 1}-${level.shortName}`,
          start: { x: xGrid.position, y: yA.position }, end: { x: xGrid.position, y: yB.position },
          startGrid: { xId: xGrid.id, yId: yA.id, x: xGrid.label, y: yA.label }, endGrid: { xId: xGrid.id, yId: yB.id, x: xGrid.label, y: yB.label },
          baseStoreyId: levels[levelOffset + 1].id, topStoreyId: level.id,
          thickness: walls[1].geometry.thickness, profileType: 'shear', typeDefinitionId: 'wall.shear',
          sectionParameters: clone(walls[1].geometry), materialId: 'mat-m35', reinforcementMaterialId: 'mat-fe500d',
          designLinks: { wall: walls[1].id },
        });
      });
    });

    // Two basement retaining-wall runs between foundation and ground datum.
    const retainingY = [gy[0], gy[gy.length - 1]];
    retainingY.forEach((yGrid, index) => addPhysical(buildingModel, 'wall', {
      name: `RW1-${index + 1}`, start: { x: gx[0].position, y: yGrid.position }, end: { x: gx[gx.length - 1].position, y: yGrid.position },
      baseStoreyId: foundation.id, topStoreyId: ground.id,
      thickness: walls[2].geometry.thickness, profileType: 'retaining', typeDefinitionId: 'wall.retaining',
      sectionParameters: clone(walls[2].geometry), materialId: 'mat-m30', reinforcementMaterialId: 'mat-fe500d',
      designLinks: { wall: walls[2].id },
    }));

    // Physical stair instances are part of the same building model and are
    // linked to reusable Staircase schedule definitions. Repeated floors use
    // stable physical IDs while keeping floor-specific loads/results on each
    // instance rather than duplicating the design schedule.
    const placeStairInstance = (definition, name, x, y, base, top, rotation = 0) => {
      const element = addPhysical(buildingModel, 'stair', {
        name, x, y, rotation, baseStoreyId: base.id, topStoreyId: top.id,
        designLinks: { stair: definition.id },
        stairInstance: {
          geometry: { floorHeight: Number(top.elevation) - Number(base.elevation) },
          loads: clone(definition.loads), materials: clone(definition.materials),
          reinforcement: clone(definition.reinforcement), detailing: clone(definition.detailing),
          results: null, status: 'not-calculated', sourceRevision: 0,
        },
      });
      return element;
    };
    const stairBounds = (definition) => {
      const geometry = clone(definition);
      const baseLevel = levels[0], topLevel = levels[1];
      geometry.geometry.floorHeight = Number(topLevel.elevation) - Number(baseLevel.elevation);
      return StairGeometry.compute(geometry).planBounds;
    };
    const centerPlacement = (definition, minX, minY, width, height) => {
      const bounds = stairBounds(definition);
      return {
        x: minX + (width - (bounds.maxX - bounds.minX)) / 2 - bounds.minX,
        y: minY + (height - (bounds.maxY - bounds.minY)) / 2 - bounds.minY,
      };
    };
    const coreMinX = gx[config.coreXIndices[0]].position;
    const coreMaxX = gx[config.coreXIndices[1]].position;
    const coreMinY = gy[config.coreYIndices[0]].position;
    const coreMaxY = gy[config.coreYIndices[1]].position;
    const mainPlacement = centerPlacement(stairs[0], coreMinX, coreMinY, coreMaxX - coreMinX, coreMaxY - coreMinY);
    upperLevels.slice(0, -1).forEach((base, index) => {
      const top = upperLevels[index + 1];
      placeStairInstance(stairs[0], `ST1-${base.shortName}`, mainPlacement.x, mainPlacement.y, base, top);
    });

    const fireMinX = gx[0].position;
    const fireMinY = gy[0].position;
    const fireMaxX = gx[1].position;
    const fireMaxY = gy[1].position;
    const firePlacement = centerPlacement(stairs[2], fireMinX, fireMinY, fireMaxX - fireMinX, fireMaxY - fireMinY);
    upperLevels.slice(0, -1).forEach((base, index) => {
      const top = upperLevels[index + 1];
      placeStairInstance(stairs[2], `ST3-${base.shortName}`, firePlacement.x, firePlacement.y, base, top);
    });

    const entranceBase = ground;
    const entranceTop = levels[2];
    if (entranceBase && entranceTop) {
      const entrancePlacement = centerPlacement(stairs[1], gx[gx.length - 2].position, gy[0].position, gx[gx.length - 1].position - gx[gx.length - 2].position, gy[1].position - gy[0].position);
      placeStairInstance(stairs[1], 'ST2-ENTRANCE', entrancePlacement.x, entrancePlacement.y, entranceBase, entranceTop, 0);
    }

    buildingModel.revision = 1;
    const physicalElements = buildingModel.physicalElements;
    const counts = physicalElements.reduce((out, element) => { out[element.type] = (out[element.type] || 0) + 1; return out; }, {});
    const data = {
      project: { name, designCode, currency: '₹', steelRatePerKg: 74, concreteRatePerM3: 7200 },
      columns, stairs, beams, footings, slabs, walls, buildingModel,
    };
    data.templateSummary = {
      storeys: config.upperSpans,
      grids: `${gx.length} × ${gy.length}`,
      bays: `${gx.length - 1} × ${gy.length - 1}`,
      schedules: { columns: columns.length, stairs: stairs.length, beams: beams.length, footings: footings.length, slabs: slabs.length, walls: walls.length },
      scheduleQuantities: { columns: columns.reduce((sum, item) => sum + item.quantity, 0), stairs: stairs.reduce((sum, item) => sum + item.quantity, 0), beams: beams.reduce((sum, item) => sum + item.quantity, 0), footings: footings.reduce((sum, item) => sum + item.quantity, 0), slabs: slabs.reduce((sum, item) => sum + item.quantity, 0), walls: walls.reduce((sum, item) => sum + item.quantity, 0) },
      physicalElements: physicalElements.length,
      counts,
      modules: ['Column', 'Staircase', 'Beam', 'Footing', 'Slab', 'RCC Wall'],
    };
    return data;
  }

  const configs = {
    tower: {
      gridX: [0, 6000, 12000, 18000, 24000], gridY: [0, 6000, 12000, 18000],
      elevations: [-1800, 0, 4200, 7400, 10600, 13800, 17000, 20200, 23400, 26600, 29800],
      groundHeight: 4200, typicalHeight: 3200, typicalSpan: 6000, typicalBayY: 6000,
      coreXIndices: [2, 3], coreYIndices: [1, 2], coreLength: 6000, coreReturn: 4500, wallLength: 6000, retainingLength: 24000,
      upperSpans: 9,
    },
    institutional: {
      gridX: [0, 5000, 10000, 15000, 20000], gridY: [0, 5000, 10000, 15000],
      elevations: [-1500, 0, 3900, 7100, 10300, 13500, 16700],
      groundHeight: 3900, typicalHeight: 3200, typicalSpan: 5000, typicalBayY: 5000,
      coreXIndices: [2, 3], coreYIndices: [1, 2], coreLength: 5000, coreReturn: 3800, wallLength: 5000, retainingLength: 20000,
      upperSpans: 5,
    },
  };

  function list() {
    return definitions.map(({ config, ...item }) => Object.assign({}, item));
  }

  function create(id, projectName) {
    const definition = definitions.find((item) => item.id === id);
    if (!definition) throw new Error('Select a valid project template.');
    const name = String(projectName || definition.name).trim() || definition.name;
    const config = configs[definition.config];
    if (!config) throw new Error('The selected project template is not configured.');
    return createRccBuilding(name, config);
  }

  App.ProjectTemplates = { list, create };
})(window);
