/**
 * Interaction Diagram View
 * ---------------------------------------------------------------
 * SVG renderer for:
 *
 *   P – Mx
 *   P – My
 *
 * Uses:
 *   App.InteractionDiagram.generate()
 *
 * No structural calculations are performed here.
 */

(function (global) {
    'use strict';

    global.App = global.App || {};

    const NS = 'http://www.w3.org/2000/svg';

    // ------------------------------------------------------------
    // Helpers
    // ------------------------------------------------------------

    function svgEl(tag, attrs = {}) {
        const el = document.createElementNS(NS, tag);

        Object.keys(attrs).forEach(key => {
            el.setAttribute(key, attrs[key]);
        });

        return el;
    }

    function clear(el) {
        while (el.firstChild) {
            el.removeChild(el.firstChild);
        }
    }

    function finite(value, fallback = 0) {
        const n = Number(value);

        return Number.isFinite(n)
            ? n
            : fallback;
    }

    function fmt(value, decimals = 1) {
        return finite(value).toFixed(decimals);
    }

    // ------------------------------------------------------------
    // STYLES
    // ------------------------------------------------------------

    function ensureStyles() {

        if (
            document.getElementById(
                'interaction-diagram-view-styles'
            )
        ) {
            return;
        }

        const style =
            document.createElement('style');

        style.id =
            'interaction-diagram-view-styles';

        style.textContent = `
            .interaction-diagram-svg {
                display: block;
                width: 100%;
                min-height: 390px;
                overflow: visible;
                font-family: inherit;
            }

            .interaction-grid {
                stroke: var(--border);
                stroke-width: 1;
                opacity: 0.45;
            }

            .interaction-axis {
                stroke: var(--text-muted);
                stroke-width: 1.2;
            }

            .interaction-axis-label {
                fill: var(--text-secondary);
                font-size: 11px;
                font-family: var(
                    --font-mono,
                    monospace
                );
            }

            .interaction-capacity {
                fill: none;
                stroke: var(--accent);
                stroke-width: 2.4;
            }

            .interaction-capacity-negative {
                stroke-dasharray: 5 3;
            }

            .interaction-load {
                fill: var(--text-primary);
                stroke: var(--bg-panel);
                stroke-width: 1.5;
                cursor: pointer;
            }

            .interaction-load.governing {
                fill: var(--danger);
                stroke: var(--bg-panel);
                stroke-width: 2;
            }

            .interaction-governing-label {
                fill: var(--text-primary);
                font-size: 10px;
                font-family: var(
                    --font-mono,
                    monospace
                );
            }

            .interaction-legend-text {
                fill: var(--text-secondary);
                font-size: 10px;
                font-family: var(
                    --font-mono,
                    monospace
                );
            }

            .interaction-zero-label {
                fill: var(--text-muted);
                font-size: 9px;
            }

            .interaction-point-label {
                fill: var(--text-secondary);
                font-size: 9px;
                font-family: var(
                    --font-mono,
                    monospace
                );
            }
        `;

        document.head.appendChild(style);
    }

    // ------------------------------------------------------------
    // RANGE
    // ------------------------------------------------------------

    function rangeForAxis(axisData) {

        const valuesP = [];
        const valuesM = [];

        function collectCurve(curve) {

            (curve || []).forEach(point => {

                valuesP.push(
                    finite(point.P)
                );

                valuesM.push(
                    finite(point.M)
                );
            });
        }

        collectCurve(
            axisData.capacity?.positive
        );

        collectCurve(
            axisData.capacity?.negative
        );

        (axisData.loads || []).forEach(point => {

            valuesP.push(
                finite(point.P)
            );

            valuesM.push(
                finite(point.M)
            );
        });

        if (!valuesP.length) {
            valuesP.push(0, 1000);
        }

        if (!valuesM.length) {
            valuesM.push(-100, 100);
        }

        let minP =
            Math.min(...valuesP);

        let maxP =
            Math.max(...valuesP);

        let minM =
            Math.min(...valuesM);

        let maxM =
            Math.max(...valuesM);

        /*
         * Always include the origin.
         */
        minP =
            Math.min(minP, 0);

        maxP =
            Math.max(maxP, 0);

        minM =
            Math.min(minM, 0);

        maxM =
            Math.max(maxM, 0);

        const pSpan =
            Math.max(
                maxP - minP,
                1
            );

        const mSpan =
            Math.max(
                maxM - minM,
                1
            );

        const pPad =
            pSpan * 0.08;

        const mPad =
            mSpan * 0.10;

        return {
            minP:
                minP - pPad,

            maxP:
                maxP + pPad,

            minM:
                minM - mPad,

            maxM:
                maxM + mPad
        };
    }

    // ------------------------------------------------------------
    // COORDINATE TRANSFORM
    // ------------------------------------------------------------

    function mapper(
        width,
        height,
        margin,
        range
    ) {

        const plotW =
            width -
            margin.left -
            margin.right;

        const plotH =
            height -
            margin.top -
            margin.bottom;

        function x(M) {

            return margin.left +
                (
                    (M - range.minM) /
                    (
                        range.maxM -
                        range.minM
                    )
                ) *
                plotW;
        }

        function y(P) {

            /*
             * Higher axial compression is shown
             * higher on the diagram.
             */
            return margin.top +
                (
                    (range.maxP - P) /
                    (
                        range.maxP -
                        range.minP
                    )
                ) *
                plotH;
        }

        return {
            x,
            y,
            plotW,
            plotH
        };
    }

    // ------------------------------------------------------------
    // CURVE PATH
    // ------------------------------------------------------------

    function curvePath(
        points,
        map
    ) {

        if (
            !points ||
            points.length === 0
        ) {
            return '';
        }

        return points
            .map((point, index) => {

                const x =
                    map.x(point.M);

                const y =
                    map.y(point.P);

                return `${
                    index === 0
                        ? 'M'
                        : 'L'
                } ${x} ${y}`;

            })
            .join(' ');
    }

    // ------------------------------------------------------------
    // AXES
    // ------------------------------------------------------------

    function drawAxes(
        svg,
        map,
        width,
        height,
        margin,
        range,
        axis
    ) {

        const zeroX =
            map.x(0);

        const zeroY =
            map.y(0);

        /*
         * Horizontal zero-P axis.
         */
        const xAxis =
            svgEl('line', {
                x1: margin.left,
                y1: zeroY,
                x2:
                    width -
                    margin.right,
                y2: zeroY,
                class:
                    'interaction-axis'
            });

        /*
         * Vertical zero-M axis.
         */
        const yAxis =
            svgEl('line', {
                x1: zeroX,
                y1: margin.top,
                x2: zeroX,
                y2:
                    height -
                    margin.bottom,
                class:
                    'interaction-axis'
            });

        svg.appendChild(xAxis);
        svg.appendChild(yAxis);

        /*
         * Moment axis label.
         */
        const xLabel =
            svgEl('text', {
                x:
                    width -
                    margin.right,
                y:
                    zeroY - 8,
                class:
                    'interaction-axis-label',
                'text-anchor':
                    'end'
            });

        xLabel.textContent =
            axis === 'x'
                ? 'Mx (kN·m)'
                : 'My (kN·m)';

        svg.appendChild(xLabel);

        /*
         * Axial axis label.
         */
        const yLabel =
            svgEl('text', {
                x:
                    zeroX + 8,
                y:
                    margin.top + 12,
                class:
                    'interaction-axis-label'
            });

        yLabel.textContent =
            'Pu (kN)';

        svg.appendChild(yLabel);

        /*
         * Origin label.
         */
        const originLabel =
            svgEl('text', {
                x:
                    zeroX + 5,
                y:
                    zeroY - 5,
                class:
                    'interaction-zero-label'
            });

        originLabel.textContent =
            '0';

        svg.appendChild(
            originLabel
        );
    }

    // ------------------------------------------------------------
    // GRID
    // ------------------------------------------------------------

    function drawGrid(
        svg,
        map,
        width,
        height,
        margin
    ) {

        const steps = 5;

        for (
            let i = 1;
            i < steps;
            i++
        ) {

            const x =
                margin.left +
                (
                    map.plotW *
                    i /
                    steps
                );

            const line =
                svgEl('line', {
                    x1: x,
                    y1: margin.top,
                    x2: x,
                    y2:
                        height -
                        margin.bottom,
                    class:
                        'interaction-grid'
                });

            svg.appendChild(line);
        }

        for (
            let i = 1;
            i < steps;
            i++
        ) {

            const y =
                margin.top +
                (
                    map.plotH *
                    i /
                    steps
                );

            const line =
                svgEl('line', {
                    x1: margin.left,
                    y1: y,
                    x2:
                        width -
                        margin.right,
                    y2: y,
                    class:
                        'interaction-grid'
                });

            svg.appendChild(line);
        }
    }

    // ------------------------------------------------------------
    // CAPACITY CURVE
    // ------------------------------------------------------------

    function drawCurve(
        svg,
        points,
        map,
        className
    ) {

        if (
            !points ||
            points.length < 2
        ) {
            return;
        }

        const path =
            svgEl('path', {
                d:
                    curvePath(
                        points,
                        map
                    ),
                class:
                    className
            });

        svg.appendChild(path);
    }

    // ------------------------------------------------------------
    // LOAD POINT
    // ------------------------------------------------------------

    function drawLoadPoint(
        svg,
        point,
        map,
        index,
        governing
    ) {

        const x =
            map.x(point.M);

        const y =
            map.y(point.P);

        const isGoverning =
            governing &&
            governing.label ===
                point.label;

        const circle =
            svgEl('circle', {
                cx: x,
                cy: y,

                r:
                    isGoverning
                        ? 5
                        : 3.5,

                class:
                    isGoverning
                        ? 'interaction-load governing'
                        : 'interaction-load'
            });

        circle.dataset.index =
            index;

        circle.dataset.label =
            point.label || '';

        circle.dataset.P =
            point.P;

        circle.dataset.M =
            point.M;

        svg.appendChild(
            circle
        );

        /*
         * Only label the governing point.
         * This keeps the diagram readable when
         * many combinations exist.
         */
        if (isGoverning) {

            const label =
                svgEl('text', {
                    x:
                        x + 8,

                    y:
                        y - 8,

                    class:
                        'interaction-governing-label'
                });

            label.textContent =
                `${point.label} ` +
                `(${fmt(point.P)} kN, ` +
                `${fmt(point.M)} kN·m)`;

            svg.appendChild(
                label
            );
        }
    }

    // ------------------------------------------------------------
    // LEGEND
    // ------------------------------------------------------------

    function drawLegend(
        svg,
        width
    ) {

        const x =
            width - 180;

        const y = 18;

        const group =
            svgEl('g');

        /*
         * Capacity line.
         */
        const capacityLine =
            svgEl('line', {
                x1: x,
                y1: y,
                x2: x + 22,
                y2: y,
                class:
                    'interaction-capacity'
            });

        group.appendChild(
            capacityLine
        );

        const capacityText =
            svgEl('text', {
                x:
                    x + 28,
                y:
                    y + 4,
                class:
                    'interaction-legend-text'
            });

        capacityText.textContent =
            'Capacity';

        group.appendChild(
            capacityText
        );

        /*
         * Load point.
         */
        const loadDot =
            svgEl('circle', {
                cx:
                    x + 10,
                cy:
                    y + 22,
                r: 3.5,
                class:
                    'interaction-load'
            });

        group.appendChild(
            loadDot
        );

        const loadText =
            svgEl('text', {
                x:
                    x + 28,
                y:
                    y + 26,
                class:
                    'interaction-legend-text'
            });

        loadText.textContent =
            'Load combination';

        group.appendChild(
            loadText
        );

        /*
         * Governing point.
         */
        const governingDot =
            svgEl('circle', {
                cx:
                    x + 10,
                cy:
                    y + 43,
                r: 4.5,
                class:
                    'interaction-load governing'
            });

        group.appendChild(
            governingDot
        );

        const governingText =
            svgEl('text', {
                x:
                    x + 28,
                y:
                    y + 47,
                class:
                    'interaction-legend-text'
            });

        governingText.textContent =
            'Governing';

        group.appendChild(
            governingText
        );

        svg.appendChild(
            group
        );
    }

    // ------------------------------------------------------------
    // MAIN RENDER
    // ------------------------------------------------------------

    function render(
        container,
        column,
        axis = 'x'
    ) {

        if (
            !container ||
            !column
        ) {
            return;
        }

        ensureStyles();

        if (
            !global.App.InteractionDiagram
        ) {

            console.warn(
                '[InteractionDiagramView] ' +
                'InteractionDiagram module not loaded.'
            );

            return;
        }

        const all =
            global.App.InteractionDiagram
                .generate(column);

        if (!all) {
            return;
        }

        const axisData =
            axis === 'y'
                ? all.y
                : all.x;

        if (!axisData) {
            return;
        }

        clear(container);

        const width =
            container.clientWidth ||
            620;

        const height =
            390;

        const margin = {
            top: 32,
            right: 24,
            bottom: 48,
            left: 62
        };

        const svg =
            svgEl('svg', {
                width: '100%',
                height,
                viewBox:
                    `0 0 ${width} ${height}`,
                preserveAspectRatio:
                    'none',
                class:
                    'interaction-diagram-svg'
            });

        const range =
            rangeForAxis(
                axisData
            );

        const map =
            mapper(
                width,
                height,
                margin,
                range
            );

        // Grid
        drawGrid(
            svg,
            map,
            width,
            height,
            margin
        );

        // Axes
        drawAxes(
            svg,
            map,
            width,
            height,
            margin,
            range,
            axis
        );

        /*
         * Positive compression-face curve.
         */
        drawCurve(
            svg,
            axisData.capacity?.positive,
            map,
            'interaction-capacity'
        );

        /*
         * Negative compression-face curve.
         */
        drawCurve(
            svg,
            axisData.capacity?.negative,
            map,
            'interaction-capacity interaction-capacity-negative'
        );

        /*
         * Factored load combinations.
         */
        (
            axisData.loads || []
        ).forEach(
            (
                point,
                index
            ) => {

                drawLoadPoint(
                    svg,
                    point,
                    map,
                    index,
                    axisData.governing
                );

            }
        );

        /*
         * Legend.
         */
        drawLegend(
            svg,
            width
        );

        container.appendChild(
            svg
        );

        /*
         * Return useful references for
         * future tooltip / interaction work.
         */
        return {
            svg,

            data:
                all,

            axisData,

            range,

            map
        };
    }

    // ------------------------------------------------------------
    // PUBLIC API
    // ------------------------------------------------------------

    global.App.InteractionDiagramView = {
        render
    };

})(window);