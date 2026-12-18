/** Consolidated staircase quantity and calculation result facade. */
(function (global) {
  'use strict';

  const Model = global.App.StaircaseModel;
  const Geometry = global.App.StaircaseGeometry;
  const Loads = global.App.StaircaseLoads;
  const Reinforcement = global.App.StaircaseReinforcement;
  const Design = global.App.StaircaseDesign;

  function calculate(stair) {
    const model = Model.normalize(stair);
    const validation = Model.validate(model);
    const geometry = Geometry.derive(model);
    const loads = Loads.calculate(model);
    const design = Design.calculate(model);
    const bbs = Reinforcement.schedule(model);
    const quantity = Math.max(1, Number(model.quantity) || 1);
    const concreteGrade = model.materials.concreteGrade || 'Unspecified';
    const steelGrade = model.materials.steelGrade || 'Unspecified';
    const totalWeightKg = bbs.totalWeightTotalKg;
    const volumeM3 = geometry.concreteVolumeTotalM3;
    const steelConcreteRatioKgM3 = volumeM3 > 0 ? totalWeightKg / volumeM3 : 0;
    return {
      model, validation, geometry, loads, design, bbs,
      quantities: {
        quantity,
        concreteVolumePerStairM3: geometry.concreteVolumeM3,
        concreteVolumeTotalM3: volumeM3,
        waistVolumePerStairM3: geometry.waistVolumeM3,
        stepsVolumePerStairM3: geometry.stepsVolumeM3,
        landingsVolumePerStairM3: geometry.landingVolumeM3,
        reinforcementPerStairKg: bbs.totalWeightKg,
        reinforcementTotalKg: totalWeightKg,
        reinforcementSteelGrade: steelGrade,
        concreteGrade,
        steelConcreteRatioKgM3,
      },
      summaryStatus: validation.valid ? (design.failed ? 'attention' : design.status) : 'invalid',
    };
  }

  global.App = global.App || {};
  global.App.StaircaseQuantity = { calculate };
})(window);
