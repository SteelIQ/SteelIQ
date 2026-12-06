# RAVEN Studio — starter prototype

This package contains a browser-based prototype for the proposed RAVEN diagram language.

## Files

- `index.html` — three-panel workspace with source editor, CAD-style pan/zoom canvas, inspector, and SVG export.
- `ravenEngine.js` — starter parser and safe expression evaluator for variables, calculations, shapes, labels, and connections.
- `ravenRenderer.js` — deterministic SVG shape renderer and basic automatic graph layout.
- `cadViewport.js` — retained and minimally extended CAD viewport engine; pan, zoom, grid, fit-to-content and export helpers remain available.
- `cadGrid.js` — retained legacy `App.CadGrid` shim, plus `createRavenViewport()` for the RAVEN canvas.

## Run

1. Extract the ZIP into one folder.
2. Open `index.html` in a modern browser. If your browser restricts local scripts, run a local static server in this folder, e.g. `python -m http.server 8000`, then open `http://localhost:8000`.
3. Edit the sample in the left panel and click **Render**. Ctrl/⌘ + Enter also renders.
4. Use **Export SVG** to save the current diagram.

No build step or external library is required by this prototype.

## Current syntax

```text
##diagram "Simple example"

#width = 12
#height = 8
##calc #area = #width * #height

##rect Room [#width, #height, "Room"]
##diamond Check ["Area = ${#area}"]
Room -> Check [calculated]
```

Shape commands currently supported: `rect`, `square`, `circle`, `oval`, `diamond`, `parallelogram`, `text`, `hexagon`, `triangle`.

Connections: `A -> B [label]` and `A <-> B [label]`.

Expressions support numbers, strings, booleans, variables, arithmetic, comparisons, boolean `&` / `&&`, `|` / `||`, and built-ins `sqrt`, `ceil`, `floor`, `round`, `abs`, `min`, `max`, `pi`.

## Important limitations

This is an early prototype, not a finished language implementation. Error recovery, nested scopes, robust type inference, units, conditional execution semantics, graph-cycle layout, drag-to-edit/source synchronization, and a formal grammar still need development. Current layout is intentionally simple and intended for small diagrams.
