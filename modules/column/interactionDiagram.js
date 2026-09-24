/**
 * InteractionDiagram
 * ---------------------------------------------------------------
 * Interaction Diagram UI/data adapter.
 *
 * Uses the EXISTING Interaction engine:
 *   - Interaction.buildCurve()
 *   - Interaction.uniaxialCapacity()
 *   - Interaction.biaxialCheck()
 *   - Interaction.reinforcementAdequacy()
 *
 * No structural calculations are duplicated here.
 * This module prepares clean data for the diagram renderer.
 */

(function (global) {
    'use strict';

    global.App = global.App || {};

    const Interaction = global.App.Interaction;
    const Loads = global.App.Loads;

    // ------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------

    function num(value, fallback = 0) {
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function getAxisMoment(result, axis) {
        return axis === 'x'
            ? num(result.Mux)
            : num(result.Muy);
    }

    // ------------------------------------------------------------
    // CAPACITY CURVE
    // ------------------------------------------------------------

    /**
     * Build both compression-face curves.
     *
     * For symmetric sections they will normally be identical.
     * For L/T/custom asymmetric sections they can differ.
     *
     * Interaction engine returns:
     *   Pu -> N
     *   Mu -> N·mm
     *
     * Diagram uses:
     *   P -> kN
     *   M -> kN·m
     */
    function getCapacityCurve(column, axis) {

        if (!Interaction || !Interaction.buildCurve) {
            return {
                positive: [],
                negative: []
            };
        }

        const positive = Interaction.buildCurve(
            column,
            axis,
            false
        );

        const negative = Interaction.buildCurve(
            column,
            axis,
            true
        );

        return {
            positive: normalizeCurve(positive),
            negative: normalizeCurve(negative)
        };
    }

    function normalizeCurve(curve) {

        return (curve || [])
            .filter(point =>
                Number.isFinite(Number(point.Pu)) &&
                Number.isFinite(Number(point.Mu))
            )
            .map(point => ({
                // Internal interaction units:
                // Pu = N
                // Mu = N·mm
                //
                // Diagram units:
                // P = kN
                // M = kN·m

                P: num(point.Pu) / 1000,

                M: num(point.Mu) / 1e6,

                xu: num(point.xu)
            }));
    }

    // ------------------------------------------------------------
    // PURE AXIAL CAPACITY
    // ------------------------------------------------------------

    function getPureAxialCapacity(column) {

        if (
            !Interaction ||
            typeof Interaction.pureAxialCapacity !== 'function'
        ) {
            return null;
        }

        const value =
            Interaction.pureAxialCapacity(column);

        return Number.isFinite(Number(value))
            ? Number(value) / 1000
            : null;
    }

    // ------------------------------------------------------------
    // LOAD COMBINATIONS
    // ------------------------------------------------------------

    /**
     * Convert the application's factored load combinations into
     * diagram points.
     *
     * Internal load units:
     *   Pu  = N
     *   Mx  = N·mm
     *   My  = N·mm
     *
     * Diagram units:
     *   P   = kN
     *   Mx  = kN·m
     *   My  = kN·m
     */
    function getLoadPoints(column, axis) {

        if (
            !Loads ||
            typeof Loads.allCombinations !== 'function'
        ) {
            return [];
        }

        const result =
            Loads.allCombinations(column);

        const combinations = Array.isArray(result)
            ? result
            : (
                result &&
                Array.isArray(result.results)
                    ? result.results
                    : []
            );

        return combinations.map(combo => {

            const P =
                num(combo.Pu) / 1000;

            const M =
                getAxisMoment(combo, axis) / 1e6;

            return {
                label:
                    combo.label ||
                    'Combination',

                P,

                M,

                Pu: P,

                Mux:
                    num(combo.Mux) / 1e6,

                Muy:
                    num(combo.Muy) / 1e6,

                Vux:
                    num(combo.Vux) / 1000,

                Vuy:
                    num(combo.Vuy) / 1000,

                Tu:
                    num(combo.Tu) / 1e6,

                axis
            };
        });
    }

    // ------------------------------------------------------------
    // GOVERNING RESULT
    // ------------------------------------------------------------

    function getGoverning(column) {

        if (
            !Interaction ||
            typeof Interaction.reinforcementAdequacy !== 'function'
        ) {
            return null;
        }

        const result =
            Interaction.reinforcementAdequacy(column);

        if (
            !result ||
            !result.governing
        ) {
            return null;
        }

        const g =
            result.governing;

        return {
            label:
                g.label,

            P:
                num(g.Pu) / 1000,

            Mx:
                num(g.Mux) / 1e6,

            My:
                num(g.Muy) / 1e6,

            utilization:
                num(g.utilizationRatio),

            adequate:
                !!g.adequate
        };
    }

    // ------------------------------------------------------------
    // DESIGN RESULT FOR EACH LOAD COMBINATION
    // ------------------------------------------------------------

    function evaluateLoads(column) {

        if (
            !Interaction ||
            typeof Interaction.reinforcementAdequacy !== 'function'
        ) {
            return [];
        }

        const result =
            Interaction.reinforcementAdequacy(column);

        if (
            !result ||
            !Array.isArray(result.all)
        ) {
            return [];
        }

        return result.all.map(item => ({
            label:
                item.label,

            P:
                num(item.Pu) / 1000,

            Mx:
                num(item.Mux) / 1e6,

            My:
                num(item.Muy) / 1e6,

            utilization:
                num(item.utilizationRatio),

            adequate:
                !!item.adequate,

            alphaN:
                num(item.alphaN),

            Mux1:
                num(item.Mux1) / 1e6,

            Muy1:
                num(item.Muy1) / 1e6,

            clampedX:
                !!item.clampedX,

            clampedY:
                !!item.clampedY
        }));
    }

    // ------------------------------------------------------------
    // AXIS DATA
    // ------------------------------------------------------------

    function generateAxis(column, axis) {

        if (
            axis !== 'x' &&
            axis !== 'y'
        ) {
            throw new Error(
                'InteractionDiagram: axis must be "x" or "y".'
            );
        }

        const capacity =
            getCapacityCurve(
                column,
                axis
            );

        const loads =
            getLoadPoints(
                column,
                axis
            );

        const governing =
            getGoverning(column);

        const Puz =
            getPureAxialCapacity(column);

        return {

            axis,

            capacity,

            loads,

            governing,

            pureAxialCapacity:
                Puz,

            title:
                axis === 'x'
                    ? 'P–Mx Interaction'
                    : 'P–My Interaction',

            momentLabel:
                axis === 'x'
                    ? 'Mx'
                    : 'My',

            axialLabel:
                'Pu',

            unitMoment:
                'kN·m',

            unitAxial:
                'kN'
        };
    }

    // ------------------------------------------------------------
    // COMPLETE DIAGRAM DATA
    // ------------------------------------------------------------

    function generate(column) {

        if (!column) {
            return null;
        }

        const checks =
            evaluateLoads(column);

        const governing =
            getGoverning(column);

        return {

            columnId:
                column.id,

            columnName:
                column.name,

            designCode:
                column.designCode,

            concreteGrade:
                column.concreteGrade,

            steelGrade:
                column.steelGrade,

            geometry:
                column.geometry,

            x:
                generateAxis(
                    column,
                    'x'
                ),

            y:
                generateAxis(
                    column,
                    'y'
                ),

            checks,

            governing,

            pureAxialCapacity:
                getPureAxialCapacity(column)
        };
    }

    // ------------------------------------------------------------
    // MOMENT CAPACITY AT SPECIFIED AXIAL LOAD
    // ------------------------------------------------------------

    /**
     * Calculate uniaxial moment capacity at a specified Pu.
     *
     * Input:
     *   Pu in kN
     *
     * Interaction engine expects:
     *   Pu in N
     *
     * Output:
     *   M in kN·m
     */
    function momentCapacity(
        column,
        axis,
        Pu,
        momentSign = 1
    ) {

        if (
            !Interaction ||
            typeof Interaction.uniaxialCapacity !== 'function'
        ) {
            return null;
        }

        const result =
            Interaction.uniaxialCapacity(
                column,
                axis,
                num(Pu) * 1000,
                momentSign
            );

        if (!result) {
            return null;
        }

        return {
            P:
                num(Pu),

            M:
                num(result.Mu1) / 1e6,

            clamped:
                !!result.clamped,

            curveRange:
                result.curveRange || null
        };
    }

    // ------------------------------------------------------------
    // PUBLIC API
    // ------------------------------------------------------------

    global.App.InteractionDiagram = {

        generate,

        generateAxis,

        getCapacityCurve,

        getLoadPoints,

        getGoverning,

        evaluateLoads,

        getPureAxialCapacity,

        momentCapacity
    };

})(window);