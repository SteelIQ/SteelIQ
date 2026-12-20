/**
 * ProjectTemplates — deterministic starter projects for the Building Modeler.
 * Templates are real SteelIQ project data (design schedules + physical model),
 * not preview-only examples. Every invocation returns fresh element IDs.
 */
(function (global) {
  'use strict';

  const App = global.App;
  const Model = App.BuildingModel;
  const ColumnModel = App.ColumnModel;
  const StairModel = App.StairModel;

  const definitions = [
    { id: 'empty-building', name: 'Empty Building', category: 'Starter', description: 'A clean 3 × 3 grid with Ground and First Floor levels. No design schedules or placed members.', metrics: '3 × 3 grids · 2 levels · 0 elements' },
    { id: 'residential-g1', name: 'Residential · G+1', category: 'Residential', description: 'A compact reinforced-concrete frame with column schedule, isolated footings, beams and slab panels.', metrics: '3 × 3 grids · 3 levels · G+1 frame' },
    { id: 'residential-g3', name: 'Residential · G+3', category: 'Residential', description: 'A multi-storey frame starter with repeated column stacks, floor beams and two-way slab panels.', metrics: '3 × 3 grids · 5 levels · G+3 frame' },
  ];

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function makeGrids(countX, countY, spacingX, spacingY) {
    return {
      x: Array.from({ length: countX }, (_, index) => Model.createGrid('x', alphaLabel(index), index * spacingX)),
      y: Array.from({ length: countY }, (_, index) => Model.createGrid('y', String(index + 1), index * spacingY)),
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

  function makeLevels(count, floorHeight) {
    return Array.from({ length: count }, (_, index) => Model.createStorey(
      index === 0 ? 'Ground Floor' : index === count - 1 ? 'Terrace' : `Floor ${index}`,
      index * floorHeight,
      index === 0 ? 'GF' : index === count - 1 ? 'RF' : `L${index}`
    ));
  }

  function createEmpty(name) {
    const buildingModel = Model.createDefaultModel();
    buildingModel.physicalElements = [];
    buildingModel.analytical.status = 'not-generated';
    return {
      project: { name, designCode: App.DESIGN_CODES[0], currency: '₹', steelRatePerKg: 68, concreteRatePerM3: 6500 },
      columns: [], stairs: [], buildingModel,
    };
  }

  function createFrame(name, config) {
    const buildingModel = Model.createDefaultModel();
    buildingModel.grids = makeGrids(config.gridCount, config.gridCount, config.spacing, config.spacing);
    buildingModel.storeys = makeLevels(config.levelCount, config.floorHeight);
    buildingModel.physicalElements = [];
    buildingModel.selectedElementId = null;
    buildingModel.analytical.status = 'not-generated';
    buildingModel.analytical.nodes = [];
    buildingModel.analytical.members = [];
    buildingModel.analytical.shells = [];
    buildingModel.analytical.foundations = [];

    const c1 = ColumnModel.createColumn({
      name: 'C1', type: 'rectangle', quantity: config.gridCount * config.gridCount * (config.levelCount - 1),
      geometry: { length: config.columnX, width: config.columnY, height: config.floorHeight, floorHeight: config.floorHeight, clearCover: 40 },
      concreteGrade: 'M30', steelGrade: 'Fe500', story: 'All storeys',
    });
    c1.typeDefinitionId = 'column.rectangle';
    c1.profileType = 'rectangle';
    const stairs = [StairModel.createStair({ name: 'S1', type: 'dogleg', quantity: 1, story: 'GF → L1' })];

    const gridsX = buildingModel.grids.x;
    const gridsY = buildingModel.grids.y;
    const levels = buildingModel.storeys;
    const elements = buildingModel.physicalElements;

    // One isolated square footing at every grid intersection.
    gridsX.forEach((gx, xi) => gridsY.forEach((gy, yi) => {
      elements.push(Model.createElement('footing', {
        name: `F-${gx.label}${gy.label}`, x: gx.position, y: gy.position,
        gridXId: gx.id, gridYId: gy.id, storeyId: levels[0].id,
        widthX: config.footingSize, widthY: config.footingSize, thickness: 550,
        typeDefinitionId: 'footing.isolated-square', profileType: 'isolated-square',
      }));
    }));

    // Columns remain separate physical instances for each storey segment,
    // all linked to the shared C1 design definition.
    for (let levelIndex = 0; levelIndex < levels.length - 1; levelIndex += 1) {
      gridsX.forEach((gx) => gridsY.forEach((gy) => {
        elements.push(Model.createElement('column', {
          name: `C1-${gx.label}${gy.label}-${levels[levelIndex].shortName}`,
          x: gx.position, y: gy.position, gridXId: gx.id, gridYId: gy.id,
          baseStoreyId: levels[levelIndex].id, topStoreyId: levels[levelIndex + 1].id,
          width: config.columnX, depth: config.columnY, rotation: 0,
          typeDefinitionId: 'column.rectangle', profileType: 'rectangle',
          designLinks: { column: c1.id },
        }));
      }));
    }

    // Beam lines around every grid bay at each occupied floor level.
    for (let levelIndex = 1; levelIndex < levels.length; levelIndex += 1) {
      const z = Number(levels[levelIndex].elevation);
      gridsY.forEach((gy) => {
        for (let xi = 0; xi < gridsX.length - 1; xi += 1) {
          const a = gridsX[xi], b = gridsX[xi + 1];
          elements.push(Model.createElement('beam', {
            name: `B-${a.label}${gy.label}-${b.label}${gy.label}-${levels[levelIndex].shortName}`,
            start: { x: a.position, y: gy.position, z }, end: { x: b.position, y: gy.position, z },
            startGrid: { xId: a.id, yId: gy.id, x: a.label, y: gy.label },
            endGrid: { xId: b.id, yId: gy.id, x: b.label, y: gy.label },
            levelStoreyId: levels[levelIndex].id, width: 230, depth: 450,
            typeDefinitionId: 'beam.rectangular', profileType: 'rectangular',
          }));
        }
      });
      gridsX.forEach((gx) => {
        for (let yi = 0; yi < gridsY.length - 1; yi += 1) {
          const a = gridsY[yi], b = gridsY[yi + 1];
          elements.push(Model.createElement('beam', {
            name: `B-${gx.label}${a.label}-${gx.label}${b.label}-${levels[levelIndex].shortName}`,
            start: { x: gx.position, y: a.position, z }, end: { x: gx.position, y: b.position, z },
            startGrid: { xId: gx.id, yId: a.id, x: gx.label, y: a.label },
            endGrid: { xId: gx.id, yId: b.id, x: gx.label, y: b.label },
            levelStoreyId: levels[levelIndex].id, width: 230, depth: 450,
            typeDefinitionId: 'beam.rectangular', profileType: 'rectangular',
          }));
        }
      });
    }

    // Slab panels for each structural bay on all upper floors.
    for (let levelIndex = 1; levelIndex < levels.length; levelIndex += 1) {
      const level = levels[levelIndex];
      for (let xi = 0; xi < gridsX.length - 1; xi += 1) {
        for (let yi = 0; yi < gridsY.length - 1; yi += 1) {
          const x1 = gridsX[xi], x2 = gridsX[xi + 1], y1 = gridsY[yi], y2 = gridsY[yi + 1];
          elements.push(Model.createElement('slab', {
            name: `SL-${x1.label}${y1.label}-${level.shortName}`,
            storeyId: level.id, thickness: 150,
            corners: [
              { x: x1.position, y: y1.position, z: level.elevation },
              { x: x2.position, y: y1.position, z: level.elevation },
              { x: x2.position, y: y2.position, z: level.elevation },
              { x: x1.position, y: y2.position, z: level.elevation },
            ],
            gridRefs: { xStartId: x1.id, xEndId: x2.id, yStartId: y1.id, yEndId: y2.id },
            typeDefinitionId: 'slab.solid-two-way', profileType: 'solid-two-way',
          }));
        }
      }
    }

    buildingModel.revision = 1;
    return {
      project: { name, designCode: App.DESIGN_CODES[0], currency: '₹', steelRatePerKg: 68, concreteRatePerM3: 6500 },
      columns: [c1], stairs, buildingModel,
    };
  }

  function list() { return definitions.map((item) => Object.assign({}, item)); }

  function create(id, projectName) {
    const definition = definitions.find((item) => item.id === id);
    if (!definition) throw new Error('Select a valid project template.');
    const name = String(projectName || definition.name).trim() || definition.name;
    if (id === 'empty-building') return createEmpty(name);
    if (id === 'residential-g1') return createFrame(name, { gridCount: 3, spacing: 4000, levelCount: 3, floorHeight: 3000, columnX: 450, columnY: 300, footingSize: 1800 });
    if (id === 'residential-g3') return createFrame(name, { gridCount: 3, spacing: 5000, levelCount: 5, floorHeight: 3200, columnX: 600, columnY: 400, footingSize: 2200 });
    throw new Error('The selected template is not available.');
  }

  global.App = global.App || {};
  global.App.ProjectTemplates = { list, create };
})(window);
