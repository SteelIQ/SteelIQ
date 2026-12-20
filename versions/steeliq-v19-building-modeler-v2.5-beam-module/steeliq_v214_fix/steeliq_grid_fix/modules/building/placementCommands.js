/**
 * Building placement command definitions and point-to-geometry helpers.
 * Kept DOM/Three.js independent so command sequences can be regression-tested.
 */
(function (global) {
  'use strict';

  const COMMANDS = {
    column: { label: 'Column', requiredPoints: 1, prompts: ['Specify column insertion point'] },
    beam: { label: 'Beam', requiredPoints: 2, prompts: ['Specify beam start point', 'Specify beam end point'] },
    slab: { label: 'Slab', requiredPoints: 3, prompts: ['Specify first slab corner', 'Specify adjacent slab corner', 'Specify opposite (diagonal) slab corner'] },
    wall: { label: 'Shear wall', requiredPoints: 2, prompts: ['Specify wall start point', 'Specify wall end point'] },
    footing: { label: 'Footing', requiredPoints: 2, prompts: ['Specify first footing corner', 'Specify opposite footing corner'] },
  };

  function getCommand(tool) { return COMMANDS[tool] || null; }

  function getPrompt(tool, pointsPlaced) {
    const command = getCommand(tool);
    if (!command) return '';
    const index = Math.min(Math.max(0, Number(pointsPlaced) || 0), command.requiredPoints - 1);
    return command.prompts[index];
  }

  function isComplete(tool, points) {
    const command = getCommand(tool);
    return !!command && Array.isArray(points) && points.length >= command.requiredPoints;
  }

  function createSlabCorners(points, elevation) {
    if (!Array.isArray(points) || points.length !== 3) throw new Error('A slab requires three points.');
    const [a, b, c] = points;
    const abx = Number(b.x) - Number(a.x), aby = Number(b.y) - Number(a.y);
    const acx = Number(c.x) - Number(a.x), acy = Number(c.y) - Number(a.y);
    const cross = abx * acy - aby * acx;
    if (![a.x, a.y, b.x, b.y, c.x, c.y].every(Number.isFinite) || Math.abs(cross) < 1) {
      throw new Error('The third slab point must not lie on the first edge.');
    }
    const z = Number(elevation) || 0;
    const d = { x: Number(a.x) + Number(c.x) - Number(b.x), y: Number(a.y) + Number(c.y) - Number(b.y), z };
    return [a, b, c, d].map((p) => ({ x: Number(p.x), y: Number(p.y), z }));
  }

  function createFootingFromCorners(first, opposite) {
    if (!first || !opposite || ![first.x, first.y, opposite.x, opposite.y].every(Number.isFinite)) {
      throw new Error('Specify two valid footing corners.');
    }
    const widthX = Math.abs(Number(opposite.x) - Number(first.x));
    const widthY = Math.abs(Number(opposite.y) - Number(first.y));
    if (widthX < 100 || widthY < 100) throw new Error('Footing width and length must each be at least 100 mm.');
    return {
      x: (Number(first.x) + Number(opposite.x)) / 2,
      y: (Number(first.y) + Number(opposite.y)) / 2,
      widthX,
      widthY,
    };
  }

  global.App = global.App || {};
  global.App.BuildingPlacement = { COMMANDS, getCommand, getPrompt, isComplete, createSlabCorners, createFootingFromCorners };
})(window);
