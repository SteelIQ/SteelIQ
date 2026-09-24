/**
 * ColumnTypes — Phase 1 of the new schema (see phase0-schema.md)
 * -----------------------------------------------------------------------
 * Declarative field schema per SECTION SHAPE. `invertedT`/`invertedL` from
 * the original proposal are deliberately gone — an inverted T is just a
 * T rotated 180°, so it's `orientationDeg` on the same shape, not a
 * second shape whose math has to be kept in sync with the first forever.
 *
 * Each field: { key, label, unit, default, min, step }
 */
(function (global) {
  'use strict';

  const mm = 'mm';

  const SECTION_SHAPES = {
    square: {
      label: 'Square',
      fields: [
        { key: 'width', label: 'Side (D)', unit: mm, default: 450, min: 150, step: 5 },
      ],
    },
    rectangular: {
      label: 'Rectangular',
      fields: [
        { key: 'width', label: 'Width (B)', unit: mm, default: 300, min: 150, step: 5 },
        { key: 'depth', label: 'Depth (D)', unit: mm, default: 600, min: 150, step: 5 },
      ],
    },
    circular: {
      label: 'Circular',
      fields: [
        { key: 'diameter', label: 'Diameter', unit: mm, default: 450, min: 150, step: 5 },
      ],
    },
    polygon: {
      label: 'Polygon',
      fields: [
        { key: 'sides', label: 'No. of Sides', unit: '', default: 6, min: 3, step: 1 },
        { key: 'circumDiameter', label: 'Circumscribed Dia.', unit: mm, default: 500, min: 150, step: 5 },
      ],
    },
    lshape: {
      label: 'L-Shape',
      fields: [
        { key: 'width', label: 'Overall Width (B)', unit: mm, default: 600, min: 150, step: 5 },
        { key: 'depth', label: 'Overall Depth (D)', unit: mm, default: 600, min: 150, step: 5 },
        { key: 'flangeThickness1', label: 'Limb Thickness 1', unit: mm, default: 250, min: 100, step: 5 },
        { key: 'flangeThickness2', label: 'Limb Thickness 2', unit: mm, default: 250, min: 100, step: 5 },
      ],
      // orientationDeg 0/90/180/270 gives the 4 possible "which corner is
      // the notch" readings a real L-column drawing needs — this is what
      // "invertedL" meant in the old enum, now just a rotation.
      supportsOrientation: true,
    },
    tshape: {
      label: 'T-Shape',
      fields: [
        { key: 'width', label: 'Overall Width (B)', unit: mm, default: 600, min: 150, step: 5 },
        { key: 'depth', label: 'Overall Depth (D)', unit: mm, default: 600, min: 150, step: 5 },
        { key: 'flangeThickness', label: 'Flange Thickness', unit: mm, default: 200, min: 100, step: 5 },
        { key: 'webWidth', label: 'Web Width', unit: mm, default: 250, min: 100, step: 5 },
      ],
      // orientationDeg 180 IS "invertedT" — same shape, flipped.
      supportsOrientation: true,
    },
    custom: {
      label: 'Custom Shape',
      fields: [
        { key: 'width', label: 'Bounding Width', unit: mm, default: 600, min: 150, step: 5 },
        { key: 'depth', label: 'Bounding Depth', unit: mm, default: 600, min: 150, step: 5 },
      ],
      note: 'Draw the actual outline point-by-point on the canvas — these bounding dimensions are a placeholder until then.',
    },
  };

  // Fields common to every column, regardless of section shape.
  const COMMON_FIELDS = [
    { key: 'height', label: 'Clear Height', unit: mm, default: 3000, min: 300, step: 10 },
    { key: 'floorHeight', label: 'Floor-to-Floor Height', unit: mm, default: 3200, min: 300, step: 10 },
    { key: 'cover', label: 'Nominal Cover', unit: mm, default: 40, min: 15, step: 1 },
  ];

  const CONCRETE_GRADES = ['M20', 'M25', 'M30', 'M35', 'M40', 'M45', 'M50', 'M55', 'M60'];
  const STEEL_GRADES = ['Fe415', 'Fe500', 'Fe500D', 'Fe550', 'Fe550D'];
  const DESIGN_CODES = ['IS 456 : 2000', 'IS 13920 : 2016', 'ACI 318', 'Eurocode 2', 'BS 8110'];
  const BAR_DIAMETERS = [8, 10, 12, 16, 20, 25, 28, 32, 36, 40];
  const TIE_DIAMETERS = [6, 8, 10, 12, 16];

  global.App = global.App || {};
  global.App.ColumnTypes = SECTION_SHAPES;
  global.App.COMMON_FIELDS = COMMON_FIELDS;
  global.App.CONCRETE_GRADES = CONCRETE_GRADES;
  global.App.STEEL_GRADES = STEEL_GRADES;
  global.App.DESIGN_CODES = DESIGN_CODES;
  global.App.BAR_DIAMETERS = BAR_DIAMETERS;
  global.App.TIE_DIAMETERS = TIE_DIAMETERS;
})(window);