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
      id: 'residential-apartment-g5',
      name: 'Residential Apartment · G+5',
      category: 'Residential RCC',
      description: 'A connected mid-rise apartment model with a compact lift core, two internal shear-wall piers, basement retaining segments, residential dog-leg stairs, an entrance quarter-turn stair and complete schedules for all six structural modules.',
      metrics: 'G+5 · 4 × 3 bays · 449 physical elements · All 6 design modules',
      config: 'residential',
    },
    {
      id: 'commercial-office-g10',
      name: 'Commercial Office · G+10',
      category: 'Commercial RCC',
      description: 'A taller office frame with a larger central core, distributed shear-wall piers, deeper transfer framing, basement retaining segments, office/fire stairs and complete linked structural schedules.',
      metrics: 'G+10 · 4 × 3 bays · 721 physical elements · All 6 design modules',
      config: 'commercial',
    },
    {
      id: 'institutional-campus-g4',
      name: 'Institutional Campus · G+4',
      category: 'Institutional RCC',
      description: 'An institutional building with wider educational stairs, a central core, balanced shear-wall placement, basement retaining segments and linked member schedules across every structural family.',
      metrics: 'G+4 · 4 × 3 bays · 381 physical elements · All 6 design modules',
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
      name: 'S2 · PODIUM SLAB', profileType: 'solid-two-way', quantity: 1,
      geometry: { spanX: config.typicalSpan, spanY: config.typicalBayY, thickness: 170, clearSpanX: config.typicalSpan - 300, clearSpanY: config.typicalBayY - 300 },
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', concreteUnitWeight: 25, aggregateSize: 20, exposure: 'moderate', nominalCover: 25 },
      story: 'Podium reference panel · same flush slab datum as typical floors', designCode,
      loads: { includeSelfWeight: true, floorFinish: 1.5, ceilingServices: 0.5, partitionLoad: 1.5, liveLoad: 4.0, loadCases: [
        { type: 'DL', label: 'Podium dead load · illustrative', factor: 1, intensity: 3.5 },
        { type: 'LL', label: 'Podium imposed load · illustrative', factor: 1, intensity: 4.0 },
      ] },
      supports: { action: 'auto', interiorColumn: true, dropPanelProvided: false },
    });
    // Both schedules use a flush solid slab of the same thickness. Remove any
    // inherited flat-slab defaults so the physical model cannot create an
    // artificial recess or a stepped soffit in the sample building.
    delete s2.geometry.dropPanelThickness;
    delete s2.geometry.dropPanelRatio;
    if (s2.supports) s2.supports.dropPanelProvided = false;
    return [s1, s2];
  }

  function makeWallSchedules(config) {
    const core = WallModel.createWall({
      name: 'CW1 · LIFT CORE', profileType: 'core', quantity: config.upperSpans,
      geometry: { length: config.coreLength, height: config.typicalHeight, thickness: config.coreThickness, clearHeight: config.typicalHeight - 200, returnLength: config.coreReturn, boundaryLength: 750, openings: [] },
      materials: { concreteGrade: 'M40', fck: 40, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'moderate', nominalCover: 35 },
      reinforcement: { curtains: 2, vertical: { diameter: 16, spacing: 150 }, horizontal: { diameter: 12, spacing: 150 }, boundary: { enabled: true, length: 750, barsPerEnd: 8, diameter: 20, tieDiameter: 12, tieSpacing: 100, confiningLength: 1000 }, openingTrim: { enabled: true, diameter: 16, barsEachSide: 4, extension: 450 } },
      detailing: { clearCover: 35, lapLengthFactor: 50, lapLocation: 'staggered-middle-third', verticalStarterEmbedment: 900, topAnchorage: 'hook-12d', horizontalEndAnchorage: '90-degree-return', tieBendFactor: 4, constructionJoint: 'roughened', notes: 'Template core wall: verify coupling, diaphragm and boundary-element design.' },
      story: 'Ground → Terrace', designCode: seismicWallCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative core ULS envelope', combination: 'User-defined ULS', Pu: 4200, Vu: 680, Mu: 3100, Mout: 250, Vout: 90 }] },
    });
    const shear = WallModel.createWall({
      name: 'SW1 · INTERNAL SHEAR PIER', profileType: 'shear', quantity: config.shearRuns.length * config.upperSpans,
      geometry: { length: config.wallLength, height: config.typicalHeight, thickness: config.shearThickness, clearHeight: config.typicalHeight - 200, boundaryLength: 600, openings: [] },
      materials: { concreteGrade: 'M35', fck: 35, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'moderate', nominalCover: 30 },
      reinforcement: { curtains: 2, vertical: { diameter: 14, spacing: 150 }, horizontal: { diameter: 12, spacing: 150 }, boundary: { enabled: true, length: 600, barsPerEnd: 6, diameter: 20, tieDiameter: 10, tieSpacing: 100, confiningLength: 800 }, openingTrim: { enabled: true, diameter: 12, barsEachSide: 2, extension: 350 } },
      story: 'Ground → Terrace', designCode: seismicWallCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative shear-wall ULS envelope', combination: 'User-defined ULS', Pu: 1850, Vu: 390, Mu: 1450, Mout: 140, Vout: 55 }] },
    });
    const retaining = WallModel.createWall({
      name: 'RW1 · BASEMENT RETAINING', profileType: 'retaining', quantity: config.retainingRuns.length,
      geometry: { length: config.retainingLength, height: config.groundHeight, thickness: config.retainingThickness, clearHeight: config.groundHeight - 200, baseWidth: config.retainingBaseWidth, baseThickness: 500, boundaryLength: 0, openings: [] },
      materials: { concreteGrade: 'M30', fck: 30, steelGrade: 'Fe500D', fy: 500, Es: 200000, unitWeight: 25, exposure: 'severe', nominalCover: 50 },
      story: 'Foundation → Ground', designCode,
      loads: { positivePu: 'compression', cases: [{ label: 'Illustrative earth-pressure envelope', combination: 'User-defined ULS', Pu: 240, Vu: 180, Mu: 260, Mout: 0, Vout: 0 }] },
    });
    return [core, shear, retaining];
  }

  function makeStairSchedules(config) {
    const typicalCount = Math.max(1, config.upperSpans - 1);
    const mainGeometry = Object.assign({ floorHeight: config.typicalHeight, waistThickness: 180, landingThickness: 180, wellGap: 100, bearing: 250, splitMode: 'auto', turn: 'left', topLandingLength: 0 }, config.mainStair);
    const entranceGeometry = Object.assign({ floorHeight: config.groundHeight, waistThickness: 200, landingThickness: 200, wellGap: 0, bearing: 250, splitMode: 'auto', turn: 'right', topLandingLength: 0 }, config.entranceStair);
    const fireGeometry = Object.assign({ floorHeight: config.typicalHeight, waistThickness: 180, landingThickness: 180, wellGap: 150, bearing: 250, splitMode: 'auto', turn: 'right', topLandingLength: 0 }, config.fireStair);
    const main = StairModel.createStair({
      name: 'ST1 · MAIN DOG-LEG', type: 'dogleg', quantity: typicalCount, usage: config.mainUsage || 'residential',
      geometry: mainGeometry,
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: config.mainLiveLoad || 3.0, finishLoad: 1.5, extraDead: 0.5 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 150, distDia: 10, distAuto: false, distSpacing: 200, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'First → Terrace · typical upper floors', designCode,
      notes: 'Repeated dog-leg stair. Confirm each floor-to-floor height, landing supports, headroom and egress before design use.'
    });
    const entrance = StairModel.createStair({
      name: 'ST2 · ENTRANCE QUARTER-TURN', type: 'quarter', quantity: 1, usage: config.entranceUsage || 'residential',
      geometry: entranceGeometry,
      materials: { concreteGrade: 'M35', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: config.entranceLiveLoad || 4.0, finishLoad: 1.5, extraDead: 0.5 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 125, distDia: 10, distAuto: false, distSpacing: 175, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'Ground → First Floor', designCode,
      notes: 'Entrance stair geometry. Verify clear width, headroom, landing support and authority egress requirements.'
    });
    const fire = StairModel.createStair({
      name: 'ST3 · FIRE / SECONDARY EGRESS', type: 'dogleg', quantity: typicalCount, usage: config.fireUsage || 'assembly',
      geometry: fireGeometry,
      materials: { concreteGrade: 'M30', steelGrade: 'Fe500D', clearCover: 25, sideCover: 30, unitWeight: 25, spanCondition: 'continuous' },
      loads: { liveLoad: 5.0, finishLoad: 1.0, extraDead: 0.25 },
      reinforcement: { mainDia: 16, mainAuto: false, mainSpacing: 150, distDia: 10, distAuto: false, distSpacing: 200, topDia: 12, topAuto: false, topSpacing: 150, topExtentAuto: false, topExtentFactor: 0.3 },
      story: 'First → Terrace · secondary egress stack', designCode,
      notes: 'Conceptual secondary-egress stair. Confirm fire strategy, egress widths and local authority provisions independently.'
    });
    return [main, entrance, fire];
  }

  function addPhysical(model, type, data) {
    const element = Model.createElement(type, data);
    if (type === 'slab' && element.profileType !== 'flat-slab' && element.sectionParameters) {
      delete element.sectionParameters.dropPanelThickness;
      delete element.sectionParameters.dropPanelRatio;
    }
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

      // Slab panels; the designated podium panel uses the same thickness and floor datum as every typical panel.
      for (let xi = 0; xi < gx.length - 1; xi += 1) {
        for (let yi = 0; yi < gy.length - 1; yi += 1) {
          const isPodiumZone = levelOffset === 0 && xi === 1 && yi === 1;
          const definition = isPodiumZone ? slabs[1] : slabs[0];
          const x1 = gx[xi], x2 = gx[xi + 1], y1 = gy[yi], y2 = gy[yi + 1];
          // Reserve a real core/stairwell void in the slab panel that contains
          // the U-shaped core. The hole follows the inside faces of the core
          // walls so the stair flights are not drawn through a solid floor.
                    const coreBay = xi === config.coreXIndices[0] && yi === config.coreYIndices[0];
          const openings = coreBay ? [{
            id: `opening-core-${level.id}`,
            name: 'LIFT / STAIR CORE OPENING',
            type: 'stairwell',
            corners: [
              { x: x1.position + config.coreInset + config.coreThickness, y: y1.position + config.coreInset + config.coreThickness, z: level.elevation },
              { x: x2.position - config.coreInset - config.coreThickness, y: y1.position + config.coreInset + config.coreThickness, z: level.elevation },
              { x: x2.position - config.coreInset - config.coreThickness, y: y2.position - config.coreInset - config.coreThickness, z: level.elevation },
              { x: x1.position + config.coreInset + config.coreThickness, y: y2.position - config.coreInset - config.coreThickness, z: level.elevation },
            ],
          }] : [];
          addPhysical(buildingModel, 'slab', {
            name: `${isPodiumZone ? 'S2' : 'S1'}-${x1.label}${y1.label}-${level.shortName}`,
            storeyId: level.id, thickness: definition.geometry.thickness, openings,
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

      // A compact U-shaped core sits inside its designated bay. Its ends are
      // inset from grid columns and beam lines, so it stays within the building.
      const coreX0 = gx[config.coreXIndices[0]].position + config.coreInset;
      const coreX1 = gx[config.coreXIndices[1]].position - config.coreInset;
      const coreY0 = gy[config.coreYIndices[0]].position + config.coreInset;
      const coreNormal = { x: 0, y: 1 };
      const coreThickness = Number(walls[0].geometry.thickness) || config.coreThickness;
      const coreReferenceStart = { x: coreX0, y: coreY0 };
      const coreReferenceEnd = { x: coreX1, y: coreY0 };
      const coreSidePoint = { x: (coreX0 + coreX1) / 2, y: coreY0 + coreThickness * 2 };
      addPhysical(buildingModel, 'wall', {
        name: `CW1-CORE-${level.shortName}`,
        start: { x: coreX0, y: coreY0 + coreThickness / 2 },
        end: { x: coreX1, y: coreY0 + coreThickness / 2 },
        wallPlacement: { method: 'three-point-reference-face', referenceStart: coreReferenceStart, referenceEnd: coreReferenceEnd, normal: coreNormal, sidePoint: coreSidePoint },
        baseStoreyId: levels[levelOffset + 1].id, topStoreyId: level.id,
        thickness: coreThickness, profileType: 'core', typeDefinitionId: 'wall.core',
        sectionParameters: clone(walls[0].geometry), materialId: 'mat-m40', reinforcementMaterialId: 'mat-fe500d',
        designLinks: { wall: walls[0].id },
      });
      const wallBaseStorey = levels[levelOffset + 1];
      const wallTopStorey = level;
      const columnAtGrid = (xGrid, yGrid) => buildingModel.physicalElements.find((element) =>
        element.type === 'column' && element.baseStoreyId === wallBaseStorey.id && element.topStoreyId === wallTopStorey.id
        && element.gridXId === xGrid.id && element.gridYId === yGrid.id
      );
      const wallPlacementOnFace = (referenceStart, referenceEnd, normal, thickness) => {
        const length = Math.hypot(referenceEnd.x - referenceStart.x, referenceEnd.y - referenceStart.y);
        if (!(length > 100)) throw new Error('Shear-wall reference face is too short.');
        const nx = Number(normal.x), ny = Number(normal.y), normalLength = Math.hypot(nx, ny);
        if (!(normalLength > 0)) throw new Error('Shear-wall thickness direction is invalid.');
        const ux = nx / normalLength, uy = ny / normalLength, offset = Number(thickness) / 2;
        const sidePoint = { x: (referenceStart.x + referenceEnd.x) / 2 + ux * Number(thickness) * 2, y: (referenceStart.y + referenceEnd.y) / 2 + uy * Number(thickness) * 2 };
        return {
          start: { x: referenceStart.x + ux * offset, y: referenceStart.y + uy * offset },
          end: { x: referenceEnd.x + ux * offset, y: referenceEnd.y + uy * offset },
          wallPlacement: { method: 'three-point-reference-face', referenceStart: clone(referenceStart), referenceEnd: clone(referenceEnd), normal: { x: ux, y: uy }, sidePoint },
        };
      };
      const shearRun = (run) => {
        // Place the picked wall face exactly on the outside face of the beam
        // running on the grid axis. The wall thickness then extends into the
        // clear bay, so the concrete volumes meet face-to-face instead of
        // occupying the same plan strip. Both ends stop at column faces.
        const beamWidth = Number(beams[0].geometry.sectionParameters.width) || 300;
        if (run.axis === 'y') {
          const xGrid = gx[run.xGridIndex];
          const y0 = gy[run.yBayIndex], y1 = gy[run.yBayIndex + 1];
          if (!xGrid || !y0 || !y1) throw new Error('Shear-wall grid reference is outside the template grid.');
          const c0 = columnAtGrid(xGrid, y0), c1 = columnAtGrid(xGrid, y1);
          if (!c0 || !c1) throw new Error('Shear-wall end columns could not be resolved.');
          const inset0 = Number(c0.depth) / 2 + Number(run.clearance || 0);
          const inset1 = Number(c1.depth) / 2 + Number(run.clearance || 0);
          const normal = { x: -1, y: 0 };
          const referenceStart = { x: xGrid.position - beamWidth / 2, y: y0.position + inset0 };
          const referenceEnd = { x: xGrid.position - beamWidth / 2, y: y1.position - inset1 };
          return Object.assign(wallPlacementOnFace(referenceStart, referenceEnd, normal, walls[1].geometry.thickness), {
            boundaryColumnIds: [c0.id, c1.id], gridLine: { axis: 'x', gridId: xGrid.id, label: xGrid.label, offsetMm: -beamWidth / 2, offsetReference: 'beam-face' },
          });
        }
        const x0 = gx[run.xBayIndex], x1 = gx[run.xBayIndex + 1], yGrid = gy[run.yGridIndex];
        if (!x0 || !x1 || !yGrid) throw new Error('Shear-wall grid reference is outside the template grid.');
        const c0 = columnAtGrid(x0, yGrid), c1 = columnAtGrid(x1, yGrid);
        if (!c0 || !c1) throw new Error('Shear-wall end columns could not be resolved.');
        const inset0 = Number(c0.width) / 2 + Number(run.clearance || 0);
        const inset1 = Number(c1.width) / 2 + Number(run.clearance || 0);
        const normal = { x: 0, y: 1 };
        const referenceStart = { x: x0.position + inset0, y: yGrid.position + beamWidth / 2 };
        const referenceEnd = { x: x1.position - inset1, y: yGrid.position + beamWidth / 2 };
        return Object.assign(wallPlacementOnFace(referenceStart, referenceEnd, normal, walls[1].geometry.thickness), {
          boundaryColumnIds: [c0.id, c1.id], gridLine: { axis: 'y', gridId: yGrid.id, label: yGrid.label, offsetMm: beamWidth / 2, offsetReference: 'beam-face' },
        });
      };
      config.shearRuns.forEach((run, wallIndex) => {
        const line = shearRun(run);
        addPhysical(buildingModel, 'wall', {
          name: `SW1-${wallIndex + 1}-${level.shortName}`, ...line,
          baseStoreyId: wallBaseStorey.id, topStoreyId: wallTopStorey.id,
          thickness: walls[1].geometry.thickness, profileType: 'shear', typeDefinitionId: 'wall.shear',
          sectionParameters: clone(walls[1].geometry), materialId: 'mat-m35', reinforcementMaterialId: 'mat-fe500d',
          designLinks: { wall: walls[1].id },
        });
      });
    });

    // Retaining-wall runs occupy internal basement bays; they are inset from
    // grid columns instead of sitting on the exterior column/beam axes.
    config.retainingRuns.forEach((run, index) => {
      const inset = Number(run.inset || 0);
      const ratio = Number.isFinite(Number(run.offsetRatio)) ? Number(run.offsetRatio) : 0.5;
      const y = gy[run.yBayIndex].position + (gy[run.yBayIndex + 1].position - gy[run.yBayIndex].position) * ratio;
      addPhysical(buildingModel, 'wall', {
        name: `RW1-${index + 1}`, start: { x: gx[run.xBayIndex].position + inset, y }, end: { x: gx[run.xBayIndex + 1].position - inset, y },
        baseStoreyId: foundation.id, topStoreyId: ground.id,
        thickness: walls[2].geometry.thickness, profileType: 'retaining', typeDefinitionId: 'wall.retaining',
        sectionParameters: clone(walls[2].geometry), materialId: 'mat-m30', reinforcementMaterialId: 'mat-fe500d',
        designLinks: { wall: walls[2].id },
      });
    });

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
    const transformedStairBounds = (definition, floorHeight, rotation) => {
      const resolved = clone(definition);
      resolved.geometry.floorHeight = Number(floorHeight);
      const bounds = StairGeometry.compute(resolved).planBounds;
      const angle = Number(rotation || 0) * Math.PI / 180, c = Math.cos(angle), sn = Math.sin(angle);
      const points = [
        { x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.minY },
        { x: bounds.maxX, y: bounds.maxY }, { x: bounds.minX, y: bounds.maxY },
      ].map((p) => ({ x: p.x * c - p.y * sn, y: p.x * sn + p.y * c }));
      return {
        minX: Math.min(...points.map((p) => p.x)), maxX: Math.max(...points.map((p) => p.x)),
        minY: Math.min(...points.map((p) => p.y)), maxY: Math.max(...points.map((p) => p.y)),
      };
    };
    const placementInRect = (definition, floorHeight, rect, rotation) => {
      const bounds = transformedStairBounds(definition, floorHeight, rotation);
      const width = rect.maxX - rect.minX, depth = rect.maxY - rect.minY;
      const stairWidth = bounds.maxX - bounds.minX, stairDepth = bounds.maxY - bounds.minY;
      if (stairWidth > width + 0.001 || stairDepth > depth + 0.001) {
        throw new Error(`${definition.name} footprint (${Math.round(stairWidth)} × ${Math.round(stairDepth)} mm) does not fit its reserved bay (${Math.round(width)} × ${Math.round(depth)} mm).`);
      }
      return {
        x: rect.minX + (width - stairWidth) / 2 - bounds.minX,
        y: rect.minY + (depth - stairDepth) / 2 - bounds.minY,
        rotation: Number(rotation || 0),
      };
    };

    const coreT = Number(walls[0].geometry.thickness) || config.coreThickness;
    const coreBayX0 = gx[config.coreXIndices[0]].position, coreBayX1 = gx[config.coreXIndices[1]].position;
    const coreBayY0 = gy[config.coreYIndices[0]].position, coreBayY1 = gy[config.coreYIndices[1]].position;
    const coreRect = {
      minX: coreBayX0 + config.coreInset + coreT,
      maxX: coreBayX1 - config.coreInset - coreT,
      minY: coreBayY0 + config.coreInset + coreT,
      maxY: coreBayY1 - config.coreInset - coreT,
    };
    const mainPlacement = placementInRect(stairs[0], config.typicalHeight, coreRect, config.mainStairRotation || 0);
    upperLevels.slice(0, -1).forEach((base, index) => {
      const top = upperLevels[index + 1];
      placeStairInstance(stairs[0], `ST1-${base.shortName}`, mainPlacement.x, mainPlacement.y, base, top, mainPlacement.rotation);
    });

    const fireBay = config.fireBay;
    const fireRect = {
      minX: gx[fireBay[0]].position + config.fireBayInset,
      maxX: gx[fireBay[0] + 1].position - config.fireBayInset,
      minY: gy[fireBay[1]].position + config.fireBayInset,
      maxY: gy[fireBay[1] + 1].position - config.fireBayInset,
    };
    const firePlacement = placementInRect(stairs[2], config.typicalHeight, fireRect, config.fireStairRotation || 0);
    upperLevels.slice(0, -1).forEach((base, index) => {
      const top = upperLevels[index + 1];
      placeStairInstance(stairs[2], `ST3-${base.shortName}`, firePlacement.x, firePlacement.y, base, top, firePlacement.rotation);
    });

    const entranceBase = ground, entranceTop = levels[2];
    if (entranceBase && entranceTop) {
      const bay = config.entranceBay;
      const entranceRect = {
        minX: gx[bay[0]].position + config.entranceBayInset,
        maxX: gx[bay[0] + 1].position - config.entranceBayInset,
        minY: gy[bay[1]].position + config.entranceBayInset,
        maxY: gy[bay[1] + 1].position - config.entranceBayInset,
      };
      const entrancePlacement = placementInRect(stairs[1], config.groundHeight, entranceRect, config.entranceStairRotation || 0);
      placeStairInstance(stairs[1], 'ST2-ENTRANCE', entrancePlacement.x, entrancePlacement.y, entranceBase, entranceTop, entrancePlacement.rotation);
    }

    // Cut a real floor opening for each physical stairwell at the storeys it
    // passes through. The core shaft is already a full-height opening; other
    // stairs receive an instance-specific opening in the slab panel that
    // contains their footprint. Landings remain separate stair solids.
    const polygonContainsPoint = (point, ring) => {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (((a.y > point.y) !== (b.y > point.y)) && point.x < (b.x - a.x) * (point.y - a.y) / ((b.y - a.y) || 1e-12) + a.x) inside = !inside;
      }
      return inside;
    };
    const containsRing = (outer, inner) => Array.isArray(outer) && outer.length >= 3 && inner.every((point) => polygonContainsPoint(point, outer));
    buildingModel.physicalElements.filter((element) => element.type === 'stair').forEach((stairElement) => {
      const definition = stairs.find((item) => item.id === (stairElement.designLinks || {}).stair);
      const base = levels.find((level) => level.id === stairElement.baseStoreyId);
      const top = levels.find((level) => level.id === stairElement.topStoreyId);
      if (!definition || !base || !top) throw new Error(`${stairElement.name}: staircase definition or storey reference is missing.`);
      const resolved = clone(definition);
      resolved.geometry.floorHeight = Number(top.elevation) - Number(base.elevation);
      const bounds = StairGeometry.compute(resolved).planBounds;
      const angle = Number(stairElement.rotation || 0) * Math.PI / 180, c = Math.cos(angle), sn = Math.sin(angle);
      const clearance = Number(config.stairOpeningClearance) || 100;
      const ring = [
        { x: bounds.minX, y: bounds.minY }, { x: bounds.maxX, y: bounds.minY },
        { x: bounds.maxX, y: bounds.maxY }, { x: bounds.minX, y: bounds.maxY },
      ].map((point) => ({
        x: Number(stairElement.x) + point.x * c - point.y * sn,
        y: Number(stairElement.y) + point.x * sn + point.y * c,
      }));
      const minX = Math.min(...ring.map((point) => point.x)) - clearance;
      const maxX = Math.max(...ring.map((point) => point.x)) + clearance;
      const minY = Math.min(...ring.map((point) => point.y)) - clearance;
      const maxY = Math.max(...ring.map((point) => point.y)) + clearance;
      const shaft = [
        { x: minX, y: minY }, { x: maxX, y: minY },
        { x: maxX, y: maxY }, { x: minX, y: maxY },
      ];
      [base, top].forEach((storey) => {
        const slab = buildingModel.physicalElements.find((element) => element.type === 'slab' && element.storeyId === storey.id && containsRing(element.corners || [], shaft));
        if (!slab) {
          // The ground/reference floor may have no floor slab in the template.
          if (storey.id === base.id && !buildingModel.physicalElements.some((element) => element.type === 'slab' && element.storeyId === storey.id)) return;
          throw new Error(`${stairElement.name}: no slab panel contains its required stair opening at ${storey.shortName}.`);
        }
        const existing = (slab.openings || []).find((opening) => containsRing(opening.corners || opening.points || [], shaft));
        if (existing) {
          existing.stairIds = Array.from(new Set([...(existing.stairIds || []), stairElement.id]));
        } else {
          slab.openings = slab.openings || [];
          slab.openings.push({
            id: `opening-${stairElement.id}-${storey.id}`, name: `${stairElement.name} · STAIR SHAFT`,
            type: 'stairwell', stairIds: [stairElement.id],
            corners: shaft.map((point) => ({ x: point.x, y: point.y, z: Number(storey.elevation) })),
          });
        }
      });
    });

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
      stairwellOpenings: physicalElements.filter((element) => element.type === 'slab').reduce((sum, element) => sum + (element.openings || []).length, 0),
      counts,
      modules: ['Column', 'Staircase', 'Beam', 'Footing', 'Slab', 'RCC Wall'],
    };
    return data;
  }

  const configs = {
    residential: {
      gridX: [0, 5000, 10000, 15000, 20000],
      gridY: [0, 5000, 10000, 15000],
      elevations: [-1500, 0, 3600, 6600, 9600, 12600, 15600, 18600],
      groundHeight: 3600, typicalHeight: 3000, typicalSpan: 5000, typicalBayY: 5000,
      coreXIndices: [2, 3], coreYIndices: [1, 2], coreInset: 500, coreThickness: 250,
      coreLength: 4000, coreReturn: 3750, shearThickness: 250, wallLength: 4000,
      retainingThickness: 300, retainingBaseWidth: 1800, retainingLength: 4000,
      shearRuns: [
        { axis: 'x', xBayIndex: 1, yGridIndex: 1 },
        { axis: 'x', xBayIndex: 3, yGridIndex: 2 },
      ],
      retainingRuns: [
        { xBayIndex: 0, yBayIndex: 0, inset: 500 },
        { xBayIndex: 0, yBayIndex: 2, inset: 500 },
      ],
      mainStair: { stairWidth: 1100, riserTarget: 167, tread: 250, bottomLandingLength: 500, midLandingLength: 700, wellGap: 100 },
      fireStair: { stairWidth: 1500, riserTarget: 150, tread: 300, bottomLandingLength: 500, midLandingLength: 750, wellGap: 150 },
      entranceStair: { stairWidth: 1000, riserTarget: 170, tread: 260, bottomLandingLength: 500 },
      mainUsage: 'residential', fireUsage: 'assembly', entranceUsage: 'residential',
      mainStairRotation: 90, fireStairRotation: 0, entranceStairRotation: 0,
      fireBay: [0, 2], fireBayInset: 250, entranceBay: [3, 0], entranceBayInset: 250,
      upperSpans: 6,
    },
    commercial: {
      gridX: [0, 7500, 15000, 22500, 30000],
      gridY: [0, 7000, 14000, 21000],
      elevations: [-2200, 0, 4200, 7600, 11000, 14400, 17800, 21200, 24600, 28000, 31400, 34800],
      groundHeight: 4200, typicalHeight: 3400, typicalSpan: 7500, typicalBayY: 7000,
      coreXIndices: [2, 3], coreYIndices: [1, 2], coreInset: 700, coreThickness: 300,
      coreLength: 6100, coreReturn: 5300, shearThickness: 300, wallLength: 6100,
      retainingThickness: 300, retainingBaseWidth: 2000, retainingLength: 6100,
      shearRuns: [
        { axis: 'x', xBayIndex: 1, yGridIndex: 1 },
        { axis: 'x', xBayIndex: 3, yGridIndex: 2 },
      ],
      retainingRuns: [
        { xBayIndex: 0, yBayIndex: 0, inset: 700 },
        { xBayIndex: 0, yBayIndex: 2, inset: 700 },
      ],
      mainStair: { stairWidth: 1250, riserTarget: 170, tread: 270, bottomLandingLength: 600, midLandingLength: 800, wellGap: 150 },
      fireStair: { stairWidth: 1500, riserTarget: 145, tread: 300, bottomLandingLength: 600, midLandingLength: 850, wellGap: 150 },
      entranceStair: { stairWidth: 1250, riserTarget: 175, tread: 270, bottomLandingLength: 600 },
      mainUsage: 'office', fireUsage: 'assembly', entranceUsage: 'office',
      mainStairRotation: 0, fireStairRotation: 0, entranceStairRotation: 0,
      fireBay: [0, 2], fireBayInset: 500, entranceBay: [3, 0], entranceBayInset: 300,
      upperSpans: 10,
    },
    institutional: {
      gridX: [0, 5500, 11000, 16500, 22000],
      gridY: [0, 6000, 12000, 18000],
      elevations: [-1500, 0, 3600, 6800, 10000, 13200, 16400],
      groundHeight: 3600, typicalHeight: 3200, typicalSpan: 5500, typicalBayY: 6000,
      coreXIndices: [2, 3], coreYIndices: [1, 2], coreInset: 500, coreThickness: 250,
      coreLength: 4500, coreReturn: 4750, shearThickness: 250, wallLength: 4500,
      retainingThickness: 300, retainingBaseWidth: 1800, retainingLength: 4500,
      shearRuns: [
        { axis: 'x', xBayIndex: 1, yGridIndex: 1 },
        { axis: 'x', xBayIndex: 3, yGridIndex: 2 },
      ],
      retainingRuns: [
        { xBayIndex: 0, yBayIndex: 0, inset: 550 },
        { xBayIndex: 0, yBayIndex: 2, inset: 550 },
      ],
      mainStair: { stairWidth: 1500, riserTarget: 160, tread: 270, bottomLandingLength: 500, midLandingLength: 800, wellGap: 100 },
      fireStair: { stairWidth: 1500, riserTarget: 150, tread: 270, bottomLandingLength: 450, midLandingLength: 750, wellGap: 150 },
      entranceStair: { stairWidth: 1500, riserTarget: 150, tread: 270, bottomLandingLength: 0 },
      mainUsage: 'educational', fireUsage: 'assembly', entranceUsage: 'educational',
      mainStairRotation: 90, fireStairRotation: 0, entranceStairRotation: 0,
      fireBay: [0, 2], fireBayInset: 300, entranceBay: [3, 0], entranceBayInset: 300,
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
