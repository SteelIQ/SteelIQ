/**
 * LoadAnalysisPanel — workspaces/load-analysis/loadAnalysisPanel.js
 * -----------------------------------------------------------------------
 * Renders the "Load Analysis" workspace tab: member-condition and load-
 * case data entry (same field-binding pattern as panel/propertiesPanel.js
 * — data-bind attributes read by a generic change handler, dotted paths
 * for nested column fields), the full factored-combination table, the
 * governing-combination stat cards and checks (from modules/loadAnalysis.js),
 * the LoadAnalysisView diagram for whichever combination is selected, and
 * a self-contained single-column PDF export.
 *
 * Forces/moments are entered in kN / kN·m in this UI (the units an
 * engineer actually has from their analysis output) and converted to the
 * app's internal N / N·mm convention (same convention Loads/ColumnDesign/
 * Interaction already use) right at the input boundary — nowhere else in
 * the engine deals in kN.
 */
(function (global) {
  'use strict';

  const state = global.App.state;
  const bus = global.App.bus;

  const root = () => document.getElementById('load-analysis-body');

  let selectedCombo = {};
  let selectedInteractionAxis = {};

  function fmt(n, decimals = 2) {
    return Number(n).toLocaleString(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function escapeHtml(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c])
    );
  }

  function badgeForLevel(level) {
    return level === 'danger'
      ? 'badge-danger'
      : level === 'warning'
        ? 'badge-warn'
        : 'badge-ok';
  }

  function statCard(label, value, sub) {
    return `
      <div class="stat-card">
        <div class="stat-label">${label}</div>
        <div class="stat-value">${value}</div>
        <div class="stat-sub">${sub || ''}</div>
      </div>
    `;
  }

  // ---------------------------------------------------------- migration

  function ensureLoadAnalysisFields(col) {
    const patch = {};

    if (!col.member) {
      patch.member =
        global.App.MemberConditions
          .defaultMemberConditions(
            col.geometry.height || 3000
          );
    }

    if (!col.loads) {
      patch.loads =
        global.App.Loads.defaultLoads();
    }

    if (Object.keys(patch).length) {
      state.updateColumn(
        col.id,
        patch,
        { skipHistory: true }
      );
    }
  }

  // -------------------------------------------------------------- fields

function fieldNumber(
  label,
  value,
  unit,
  bindKey,
  extra = {}
) {

  const id =
    'la_' +
    Math.random()
      .toString(36)
      .slice(2, 8);

  return `
    <div class="field">

      <label for="${id}">
        ${label}
      </label>

      <div class="field-suffix-wrap">

        <input
          id="${id}"
          type="number"
          value="${value ?? ''}"
          step="${extra.step || 1}"
          data-bind="${bindKey}"
          data-numeric-scale="${extra.scale || 1}"
        />

        ${
          unit
            ? `<span class="field-suffix">${unit}</span>`
            : ''
        }

      </div>

      ${
        extra.suggestion
          ? suggestionHtml(
              extra.suggestion,
              bindKey
            )
          : ''
      }

    </div>
  `;
}

  function fieldSelect(
    label,
    value,
    options,
    bindKey
  ) {

    const id =
      'la_' +
      Math.random()
        .toString(36)
        .slice(2, 8);

    const opts =
      options
        .map((o) => {

          const val =
            typeof o === 'object'
              ? o.value
              : o;

          const txt =
            typeof o === 'object'
              ? o.text
              : o;

          return `
            <option
              value="${val}"
              ${
                String(val) ===
                String(value)
                  ? 'selected'
                  : ''
              }
            >
              ${txt}
            </option>
          `;
        })
        .join('');

    return `
      <div class="field">

        <label for="${id}">
          ${label}
        </label>

        <select
          id="${id}"
          data-bind="${bindKey}"
        >
          ${opts}
        </select>

      </div>
    `;
  }

  function fieldCheckbox(
    label,
    checked,
    bindKey
  ) {

    const id =
      'la_' +
      Math.random()
        .toString(36)
        .slice(2, 8);

    return `
      <label
        class="pt-check"
        style="margin-bottom:8px;"
      >

        <input
          type="checkbox"
          id="${id}"
          ${checked ? 'checked' : ''}
          data-bind-check="${bindKey}"
        />

        ${label}

      </label>
    `;
  }

  const RESTRAINT_OPTIONS = [
    {
      value: 'fixed',
      text: 'Fixed (held + rotation restrained)'
    },
    {
      value: 'pinned',
      text: 'Pinned (held, rotation free)'
    },
    {
      value: 'sway-fixed',
      text: 'Sway-guided (not held, rotation restrained)'
    },
    {
      value: 'free',
      text: 'Free (cantilever tip)'
    }
  ];

  // ---------------------------------------------------- member conditions

  function memberConditionsSection(col) {

    const suggestions =
      global.App.Suggestions
        .getSuggestions(col)
        .memberConditions;

const axisBlock = (
  axis,
  label
) => {

  const s =
    suggestions[axis];

  return `
    <div
      style="
        flex:1;
        min-width:220px;
      "
    >

      <div
        class="field-hint"
        style="
          margin-bottom:6px;
          font-weight:600;
          color:var(--text-secondary);
        "
      >
        ${label}
      </div>

      ${fieldNumber(
        'Unsupported Length',
        col.member[
          `unsupportedLength${axis}`
        ],
        'mm',
        `member.unsupportedLength${axis}`,
        {
          step:10,
          suggestion:
            s.unsupportedLength
        }
      )}

      ${fieldSelectWithSuggestion(
        'Top Restraint',
        col.member[
          `topRestraint${axis}`
        ],
        RESTRAINT_OPTIONS,
        `member.topRestraint${axis}`,
        s.topRestraint
      )}

      ${fieldSelectWithSuggestion(
        'Bottom Restraint',
        col.member[
          `bottomRestraint${axis}`
        ],
        RESTRAINT_OPTIONS,
        `member.bottomRestraint${axis}`,
        s.bottomRestraint
      )}

      ${fieldCheckboxWithSuggestion(
        'Sway (unbraced) frame',
        col.member[
          `sway${axis}`
        ],
        `member.sway${axis}`,
        s.sway
      )}

      ${fieldNumber(
        'End Moment Ratio M1/M2',
        col.member[
          `endMomentRatio${axis}`
        ],
        '',
        `member.endMomentRatio${axis}`,
        {
          step:0.1,
          suggestion:
            s.endMomentRatio
        }
      )}

      ${fieldNumber(
        'K Override (optional)',
        col.member[
          `kOverride${axis}`
        ] ?? '',
        '',
        `member.kOverride${axis}`,
        {
          step:0.05,
          suggestion:
            s.kOverride
        }
      )}

    </div>
  `;
};

    return `
      <div class="calc-section">

        <h4>
          Member Conditions
        </h4>

        <div
          class="field-hint"
          style="margin-bottom:10px;"
        >
          "X"/"Y" mean bending ABOUT that local axis —
          not deflection direction.
        </div>

        <div
          style="
            display:flex;
            gap:20px;
            flex-wrap:wrap;
          "
        >

          ${axisBlock(
            'X',
            'X-axis (bending about local X)'
          )}

          ${axisBlock(
            'Y',
            'Y-axis (bending about local Y)'
          )}

        </div>

      </div>
    `;
  }

  // ----------------------------------------------------------- load cases

  function loadCaseRow(c) {

    const typeOptions =
      global.App.Loads
        .LOAD_CASE_TYPES
        .map(
          (t) => `
            <option
              value="${t.key}"
              ${
                t.key === c.type
                  ? 'selected'
                  : ''
              }
            >
              ${t.label}
            </option>
          `
        )
        .join('');

    const num =
      (v, scale) =>
        (v / scale).toFixed(2);

    return `
      <div
        data-case-id="${c.id}"
        class="field-row"
        style="
          align-items:flex-end;
          flex-wrap:wrap;
          margin-bottom:4px;
        "
      >

        <div
          class="field"
          style="flex:0 0 130px;"
        >
          <label>Case</label>

          <select
            data-case-field="type"
          >
            ${typeOptions}
          </select>
        </div>

        <div
          class="field"
          style="flex:0 0 76px;"
        >
          <label>P (kN)</label>

          <input
            type="number"
            step="1"
            value="${num(c.P, 1000)}"
            data-case-field="P"
            data-scale="1000"
          />
        </div>

        <div
          class="field"
          style="flex:0 0 80px;"
        >
          <label>Mx (kNm)</label>

          <input
            type="number"
            step="0.5"
            value="${num(c.Mx, 1e6)}"
            data-case-field="Mx"
            data-scale="1000000"
          />
        </div>

        <div
          class="field"
          style="flex:0 0 80px;"
        >
          <label>My (kNm)</label>

          <input
            type="number"
            step="0.5"
            value="${num(c.My, 1e6)}"
            data-case-field="My"
            data-scale="1000000"
          />
        </div>

        <div
          class="field"
          style="flex:0 0 70px;"
        >
          <label>Vx (kN)</label>

          <input
            type="number"
            step="0.5"
            value="${num(c.Vx, 1000)}"
            data-case-field="Vx"
            data-scale="1000"
          />
        </div>

        <div
          class="field"
          style="flex:0 0 70px;"
        >
          <label>Vy (kN)</label>

          <input
            type="number"
            step="0.5"
            value="${num(c.Vy, 1000)}"
            data-case-field="Vy"
            data-scale="1000"
          />
        </div>

        <div
          class="field"
          style="flex:0 0 76px;"
        >
          <label>T (kNm)</label>

          <input
            type="number"
            step="0.5"
            value="${num(c.T, 1e6)}"
            data-case-field="T"
            data-scale="1000000"
          />
        </div>

        <button
          class="ci-action-btn danger"
          data-remove-case="${c.id}"
          style="margin-bottom:10px;"
          title="Remove case"
        >
          ✕
        </button>

      </div>
    `;
  }

  function loadCasesSection(col) {

    return `
      <div class="calc-section">

        <h4>
          Load Cases

          <span
            class="text-muted"
            style="
              font-weight:400;
              text-transform:none;
              letter-spacing:0;
            "
          >
            — service-level actions per case
          </span>
        </h4>

        <div id="load-case-rows">
          ${col.loads.cases
            .map(loadCaseRow)
            .join('')}
        </div>

        <button
          class="btn btn-block"
          id="btn-add-case"
          style="margin-top:6px;"
        >
          + Add Load Case
        </button>

      </div>
    `;
  }

  // ------------------------------------------------------- combination table

  function combinationsSection(
    col,
    allCombos,
    activeLabel
  ) {

    return `
      <div class="calc-section">

        <h4>
          Factored Combinations

          <span
            class="text-muted"
            style="
              font-weight:400;
              text-transform:none;
              letter-spacing:0;
            "
          >
            — ${allCombos.source}
          </span>
        </h4>

        ${allCombos.warning ? `<div class="module-warning"><strong>Unsupported design profile:</strong> ${escapeHtml(allCombos.warning)}</div>` : ''}

        <table class="calc-table">

          <thead>

            <tr>
              <th></th>
              <th>Combination</th>
              <th>Pu</th>
              <th>Mux</th>
              <th>Muy</th>
              <th>Vux</th>
              <th>Vuy</th>
              <th>Tu</th>
            </tr>

          </thead>

          <tbody>

            ${allCombos.results
              .map(
                (r) => `
                  <tr
                    data-combo-row="${escapeHtml(r.label)}"
                    style="
                      cursor:pointer;
                      ${
                        r.label === activeLabel
                          ? 'background:var(--accent-dim);'
                          : ''
                      }
                    "
                  >

                    <td>

                      <input
                        type="radio"
                        name="combo-select"
                        ${
                          r.label === activeLabel
                            ? 'checked'
                            : ''
                        }
                        data-combo-radio="${escapeHtml(
                          r.label
                        )}"
                      />

                    </td>

                    <td>
                      ${escapeHtml(r.label)}
                    </td>

                    <td>
                      ${fmt(
                        r.Pu / 1000,
                        0
                      )} kN
                    </td>

                    <td>
                      ${fmt(
                        r.Mux / 1e6,
                        1
                      )} kNm
                    </td>

                    <td>
                      ${fmt(
                        r.Muy / 1e6,
                        1
                      )} kNm
                    </td>

                    <td>
                      ${fmt(
                        r.Vux / 1000,
                        1
                      )} kN
                    </td>

                    <td>
                      ${fmt(
                        r.Vuy / 1000,
                        1
                      )} kN
                    </td>

                    <td>
                      ${fmt(
                        r.Tu / 1e6,
                        2
                      )} kNm
                    </td>

                  </tr>
                `
              )
              .join('')}

          </tbody>

        </table>

      </div>
    `;
  }

  // ------------------------------------------------------ interaction diagram

  function interactionDiagramSection(
    col,
    axis
  ) {

    const data =
      global.App.InteractionDiagram
        ? global.App.InteractionDiagram.generate(col)
        : null;

    const axisData =
      axis === 'y'
        ? data?.y
        : data?.x;

    const governing =
      data?.governing || {};

    const moment =
      axis === 'y'
        ? governing.My
        : governing.Mx;

    return `
      <div class="calc-section">

        <div
          style="
            display:flex;
            justify-content:space-between;
            align-items:center;
            gap:12px;
            flex-wrap:wrap;
          "
        >

          <div>

            <h4
              style="margin-bottom:4px;"
            >
              Column Strength Interaction Diagram
            </h4>

            <div class="field-hint">
              P–M capacity generated from the actual
              column geometry, concrete grade, steel grade
              and reinforcement.
            </div>

          </div>

          <div
            style="
              display:flex;
              gap:5px;
            "
          >

            <button
              type="button"
              class="btn ${
                axis === 'x'
                  ? 'btn-primary'
                  : ''
              }"
              data-interaction-axis="x"
            >
              P–Mx
            </button>

            <button
              type="button"
              class="btn ${
                axis === 'y'
                  ? 'btn-primary'
                  : ''
              }"
              data-interaction-axis="y"
            >
              P–My
            </button>

          </div>

        </div>

        <div
          id="interaction-diagram"
          style="
            width:100%;
            min-height:400px;
            margin-top:12px;
            overflow:hidden;
          "
        ></div>

        <div
          style="
            display:grid;
            grid-template-columns:
              repeat(auto-fit,minmax(145px,1fr));
            gap:8px;
            margin-top:10px;
          "
        >

          <div class="stat-card">

            <div class="stat-label">
              Pure Axial Capacity
            </div>

            <div class="stat-value">
              ${
                axisData?.pureAxialCapacity != null
                  ? fmt(
                      axisData.pureAxialCapacity,
                      0
                    ) + ' kN'
                  : '—'
              }
            </div>

            <div class="stat-sub">
              Compression capacity
            </div>

          </div>

          <div class="stat-card">

            <div class="stat-label">
              Governing Combination
            </div>

            <div class="stat-value">
              ${escapeHtml(
                governing.label || '—'
              )}
            </div>

            <div class="stat-sub">
              Current governing load
            </div>

          </div>

          <div class="stat-card">

            <div class="stat-label">
              Pu
            </div>

            <div class="stat-value">
              ${
                governing.P != null
                  ? fmt(
                      governing.P,
                      1
                    ) + ' kN'
                  : '—'
              }
            </div>

            <div class="stat-sub">
              Factored axial load
            </div>

          </div>

          <div class="stat-card">

            <div class="stat-label">
              ${
                axis === 'x'
                  ? 'Mx'
                  : 'My'
              }
            </div>

            <div class="stat-value">
              ${
                moment != null
                  ? fmt(
                      moment,
                      1
                    ) + ' kNm'
                  : '—'
              }
            </div>

            <div class="stat-sub">
              Governing moment
            </div>

          </div>

          <div class="stat-card">

            <div class="stat-label">
              Utilization
            </div>

            <div class="stat-value">
              ${
                governing.utilization != null
                  ? fmt(
                      governing.utilization * 100,
                      1
                    ) + '%'
                  : '—'
              }
            </div>

            <div class="stat-sub">
              Interaction utilization
            </div>

          </div>

        </div>

      </div>
    `;
  }

  function renderInteractionDiagram(
    col,
    axis
  ) {

    const host =
      document.getElementById(
        'interaction-diagram'
      );

    if (!host) {
      return;
    }

    if (
      !global.App.InteractionDiagramView ||
      typeof
        global.App.InteractionDiagramView.render !==
          'function'
    ) {

      host.innerHTML = `
        <div
          class="field-hint"
          style="padding:30px;"
        >
          Interaction diagram renderer
          is not available.
        </div>
      `;

      return;
    }

    global.App.InteractionDiagramView.render(
      host,
      col,
      axis
    );
  }

  // ------------------------------------------------------------------ render

  function render() {

    const col =
      state.getSelected();

    const el =
      root();

    if (!col) {

      el.innerHTML = `
        <div
          class="panel-empty"
          style="padding:40px;"
        >
          Select a column to run its
          Load Analysis.
        </div>
      `;

      return;
    }

    ensureLoadAnalysisFields(col);

    const Loads =
      global.App.Loads;

    const LoadAnalysis =
      global.App.LoadAnalysis;

    const MemberConditions =
      global.App.MemberConditions;

    const Interaction =
      global.App.Interaction;

    const allCombos =
      Loads.allCombinations(col);

    const adequacy =
      Interaction.reinforcementAdequacy(
        col
      );

    const combined =
      LoadAnalysis.combinedChecks(
        col
      );

    const memberSummary =
      MemberConditions.memberSummary(
        col
      );

    const Puz =
      Interaction.pureAxialCapacity(
        col
      );

    if (
      !selectedCombo[col.id] ||
      !allCombos.results.some(
        (r) =>
          r.label ===
          selectedCombo[col.id]
      )
    ) {

      selectedCombo[col.id] =
        adequacy.governing
          ? adequacy.governing.label
          : allCombos.results[0].label;
    }

    const activeLabel =
      selectedCombo[col.id];

    const activeCombo =
      allCombos.results.find(
        (r) =>
          r.label ===
          activeLabel
      ) ||
      allCombos.results[0];

    if (
      selectedInteractionAxis[col.id] !== 'x' &&
      selectedInteractionAxis[col.id] !== 'y'
    ) {

      selectedInteractionAxis[col.id] =
        'x';
    }

    el.innerHTML = `
      <div class="calc-header">

        <div>

          <h3>
            ${escapeHtml(col.name)}

            <span
              class="text-muted"
              style="font-weight:400;"
            >
              — Load Analysis,
              ${escapeHtml(
                col.designCode
              )}
            </span>

          </h3>

        </div>

        <span
          class="badge ${badgeForLevel(
            combined.status
          )}"
        >
          ${
            combined.status === 'danger'
              ? 'Needs attention'
              : combined.status === 'warning'
                ? 'Review'
                : 'OK'
          }
        </span>

      </div>

      <div class="calc-grid">

        ${statCard(
          'Puz (pure axial)',
          `${fmt(
            Puz / 1000,
            0
          )} kN`,
          'IS 456 Cl. 39.6'
        )}

        ${statCard(
          'Slenderness X',
          memberSummary.x.slenderness.toFixed(1),
          memberSummary.x.slenderness > 12
            ? 'slender'
            : 'short'
        )}

        ${statCard(
          'Slenderness Y',
          memberSummary.y.slenderness.toFixed(1),
          memberSummary.y.slenderness > 12
            ? 'slender'
            : 'short'
        )}

        ${statCard(
          'Governing Utilization',
          `${
            (
              adequacy.governing
                ? adequacy.governing
                    .utilizationRatio *
                  100
                : 0
            ).toFixed(0)
          }%`,
          adequacy.governing
            ? adequacy.governing.label
            : ''
        )}

      </div>

      <div class="calc-section">

        <h4>

          Diagram

          <span
            class="text-muted"
            style="
              font-weight:400;
              text-transform:none;
              letter-spacing:0;
            "
          >
            — showing:
            ${escapeHtml(
              activeLabel
            )}
          </span>

        </h4>

        <div
          id="load-analysis-diagram"
          style="
            display:flex;
            justify-content:center;
            overflow-x:auto;
          "
        ></div>

        <div class="field-hint">
          Cross-section stress values are an
          indicative elastic estimate for visual
          intuition, not the code capacity check —
          see Checks below for the actual pass/fail.
        </div>

      </div>

      ${combinationsSection(
        col,
        allCombos,
        activeLabel
      )}

      ${interactionDiagramSection(
        col,
        selectedInteractionAxis[
          col.id
        ] || 'x'
      )}

      <div class="calc-section">

        <h4>
          Checks
        </h4>

        <ul class="check-list">

          ${combined.checks
            .map(
              (c) => `
                <li class="check-item">

                  <span
                    class="badge ${badgeForLevel(
                      c.level
                    )}"
                  >
                    ${c.level}
                  </span>

                  <span>
                    ${escapeHtml(
                      c.message
                    )}
                  </span>

                </li>
              `
            )
            .join('')}

        </ul>

        ${
          combined.checks.length === 0
            ? `
              <div class="field-hint">
                No checks yet.
              </div>
            `
            : ''
        }

      </div>

      ${memberConditionsSection(col)}

      ${loadCasesSection(col)}

      ${loadCaseSuggestionsSection(col)}

      <div class="calc-section">

        <h4>
          Export
        </h4>

        <div
          class="pt-row"
          style="margin-bottom:8px;"
        >

          <button
            class="btn btn-primary"
            id="btn-export-load-pdf"
          >
            Export Load Analysis PDF
          </button>

        </div>

        <div
          class="field-hint"
          id="load-pdf-status"
        ></div>

      </div>
    `;

    renderDiagram(
      col,
      activeCombo,
      memberSummary
    );

    renderInteractionDiagram(
      col,
      selectedInteractionAxis[
        col.id
      ] || 'x'
    );

    bindInputs(col);
  }

  function renderDiagram(
    col,
    combo,
    memberSummary
  ) {

    const host =
      document.getElementById(
        'load-analysis-diagram'
      );

    if (!host) {
      return;
    }

    const {
      svgRoot
    } =
      global.App.Views.LoadAnalysis.build(
        col,
        {
          combo,
          memberSummary
        }
      );

    host.innerHTML = '';

    host.appendChild(
      svgRoot
    );
  }

  // -------------------------------------------------------------- bindings

  function buildPatch(
    path,
    value
  ) {

    const keys =
      path.split('.');

    const patchRoot = {};

    let cur =
      patchRoot;

    keys.forEach(
      (
        key,
        i
      ) => {

        if (
          i ===
          keys.length - 1
        ) {

          cur[key] =
            value;

        } else {

          cur[key] = {};

          cur =
            cur[key];
        }
      }
    );

    return patchRoot;
  }

  function bindInputs(col) {

    root()
      .querySelectorAll(
        '[data-interaction-axis]'
      )
      .forEach(
        (btn) => {

          btn.addEventListener(
            'click',
            () => {

              const axis =
                btn.dataset
                  .interactionAxis === 'y'
                  ? 'y'
                  : 'x';

              selectedInteractionAxis[
                col.id
              ] =
                axis;

              render();
            }
          );

        }
      );

    root()
      .querySelectorAll(
        '[data-add-load-suggestion]'
      )
      .forEach(
        (btn) => {

          btn.addEventListener(
            'click',
            () => {

              const type =
                btn.dataset
                  .addLoadSuggestion;

              const exists =
                col.loads.cases.some(
                  c =>
                    c.type ===
                    type
                );

              if (exists) {

                global.App.Toast.show(
                  `${type} load case already exists`
                );

                return;
              }

              col.loads.cases.push(
                global.App.Loads.newLoadCase(
                  type
                )
              );

              state.updateColumn(
                col.id,
                {
                  loads:
                    col.loads
                }
              );

              render();

              global.App.Toast.show(
                `${type} load case added`
              );
            }
          );

        }
      );

root()
  .querySelectorAll(
    '[data-apply-suggestion]'
  )
  .forEach(
    (btn) => {

      btn.addEventListener(
        'click',
        () => {

          const path =
            btn.dataset.applyBind;

          const raw =
            btn.dataset.applyValue;

          let value;

          try {

            value =
              JSON.parse(raw);

          } catch (err) {

            value =
              raw;
          }

          /*
           * null means clear the optional override.
           */
          state.updateColumn(
            col.id,
            buildPatch(
              path,
              value
            )
          );

          /*
           * Full render:
           *
           * input updates
           * ↓
           * suggestions recalculate
           * ↓
           * load analysis recalculates
           * ↓
           * interaction diagram recalculates
           */
          render();

          global.App.Toast.show(
            'Suggested value applied'
          );
        }
      );

    }
  );

    root()
      .querySelectorAll(
        '[data-bind]'
      )
      .forEach(
        (input) => {

          input.addEventListener(
            'change',
            () => {

              const path =
                input.dataset
                  .bind;

              let value;

              if (
                input.tagName ===
                'SELECT'
              ) {

                value =
                  input.value;

              } else {

                value =
                  input.value === ''
                    ? null
                    : Number(
                        input.value
                      );
              }

              state.updateColumn(
                col.id,
                buildPatch(
                  path,
                  value
                )
              );

              renderResultsOnly(
                col.id
              );
            }
          );

        }
      );

    root()
      .querySelectorAll(
        '[data-bind-check]'
      )
      .forEach(
        (input) => {

          input.addEventListener(
            'change',
            () => {

              state.updateColumn(
                col.id,
                buildPatch(
                  input.dataset
                    .bindCheck,
                  input.checked
                )
              );

              renderResultsOnly(
                col.id
              );
            }
          );

        }
      );

    root()
      .querySelectorAll(
        '[data-case-field]'
      )
      .forEach(
        (input) => {

          input.addEventListener(
            'change',
            () => {

              const row =
                input.closest(
                  '[data-case-id]'
                );

              const c =
                col.loads.cases.find(
                  (x) =>
                    x.id ===
                    row.dataset.caseId
                );

              if (!c) {
                return;
              }

              const field =
                input.dataset
                  .caseField;

              if (
                field === 'type'
              ) {

                c.type =
                  input.value;

                c.label =
                  (
                    global.App.Loads
                      .LOAD_CASE_TYPES
                      .find(
                        (t) =>
                          t.key ===
                          input.value
                      ) ||
                    {}
                  ).label ||
                  input.value;

              } else {

                const scale =
                  Number(
                    input.dataset
                      .scale
                  ) || 1;

                c[field] =
                  Number(
                    input.value
                  ) * scale;
              }

              state.updateColumn(
                col.id,
                {
                  loads:
                    col.loads
                }
              );

              render();
            }
          );

        }
      );

    root()
      .querySelectorAll(
        '[data-remove-case]'
      )
      .forEach(
        (btn) => {

          btn.addEventListener(
            'click',
            () => {

              if (
                col.loads.cases
                  .length <= 1
              ) {

                global.App.Toast.show(
                  'Keep at least one load case.',
                  {
                    danger: true
                  }
                );

                return;
              }

              col.loads.cases =
                col.loads.cases.filter(
                  (c) =>
                    c.id !==
                    btn.dataset
                      .removeCase
                );

              state.updateColumn(
                col.id,
                {
                  loads:
                    col.loads
                }
              );

              render();
            }
          );

        }
      );

    const addCaseBtn =
      document.getElementById(
        'btn-add-case'
      );

    if (addCaseBtn) {

      addCaseBtn.addEventListener(
        'click',
        () => {

          col.loads.cases.push(
            global.App.Loads.newLoadCase(
              'LL'
            )
          );

          state.updateColumn(
            col.id,
            {
              loads:
                col.loads
            }
          );

          render();
        }
      );
    }

    root()
      .querySelectorAll(
        '[data-combo-radio]'
      )
      .forEach(
        (radio) => {

          radio.addEventListener(
            'change',
            () => {

              selectedCombo[
                col.id
              ] =
                radio.dataset
                  .comboRadio;

              render();
            }
          );

        }
      );

    root()
      .querySelectorAll(
        '[data-combo-row]'
      )
      .forEach(
        (row) => {

          row.addEventListener(
            'click',
            (e) => {

              if (
                e.target.tagName ===
                'INPUT'
              ) {

                return;
              }

              selectedCombo[
                col.id
              ] =
                row.dataset
                  .comboRow;

              render();
            }
          );

        }
      );

    const pdfBtn =
      document.getElementById(
        'btn-export-load-pdf'
      );

    if (pdfBtn) {

      pdfBtn.addEventListener(
        'click',
        () =>
          exportLoadAnalysisPdf(
            col
          )
      );
    }
  }

  function renderResultsOnly(
    colId
  ) {

    render();
  }

  // -------------------------------------------------------------- PDF export

  function resolvedCssVars() {

    const cs =
      getComputedStyle(
        document.documentElement
      );

    const names = [
      '--bg-panel-alt',
      '--bg-panel',
      '--bg-canvas',
      '--text-primary',
      '--text-secondary',
      '--text-muted',
      '--annotate',
      '--danger',
      '--accent',
      '--border'
    ];

    const map = {};

    names.forEach(
      (n) => {
        map[n] =
          cs.getPropertyValue(n)
            .trim();
      }
    );

    return map;
  }

  function serializeSvgWithResolvedVars(
    svgEl,
    bgColor
  ) {

    const clone =
      svgEl.cloneNode(true);

    const varMap =
      resolvedCssVars();

    clone
      .querySelectorAll('*')
      .forEach(
        (node) => {

          [
            'fill',
            'stroke'
          ].forEach(
            (attr) => {

              const val =
                node.getAttribute(
                  attr
                );

              if (
                val &&
                val.startsWith(
                  'var('
                )
              ) {

                node.setAttribute(
                  attr,
                  varMap[
                    val
                      .slice(
                        4,
                        -1
                      )
                      .trim()
                  ] ||
                    '#888'
                );
              }

            }
          );

        }
      );

    clone.setAttribute(
      'xmlns',
      'http://www.w3.org/2000/svg'
    );

    const bgRect =
      document.createElementNS(
        'http://www.w3.org/2000/svg',
        'rect'
      );

    bgRect.setAttribute(
      'x',
      0
    );

    bgRect.setAttribute(
      'y',
      0
    );

    bgRect.setAttribute(
      'width',
      clone.getAttribute(
        'width'
      )
    );

    bgRect.setAttribute(
      'height',
      clone.getAttribute(
        'height'
      )
    );

    bgRect.setAttribute(
      'fill',
      bgColor ||
        '#ffffff'
    );

    clone.insertBefore(
      bgRect,
      clone.firstChild
    );

    return new XMLSerializer()
      .serializeToString(
        clone
      );
  }

  function svgToPngDataUrl(
    svgEl
  ) {

    return new Promise(
      (
        resolve,
        reject
      ) => {

        const svgString =
          serializeSvgWithResolvedVars(
            svgEl,
            '#ffffff'
          );

        const w =
          parseFloat(
            svgEl.getAttribute(
              'width'
            )
          );

        const h =
          parseFloat(
            svgEl.getAttribute(
              'height'
            )
          );

        const img =
          new Image();

        const url =
          URL.createObjectURL(
            new Blob(
              [svgString],
              {
                type:
                  'image/svg+xml'
              }
            )
          );

        img.onload =
          () => {

            const c =
              document.createElement(
                'canvas'
              );

            c.width =
              w * 2;

            c.height =
              h * 2;

            const ctx =
              c.getContext(
                '2d'
              );

            ctx.scale(
              2,
              2
            );

            ctx.drawImage(
              img,
              0,
              0,
              w,
              h
            );

            URL.revokeObjectURL(
              url
            );

            resolve({
              dataUrl:
                c.toDataURL(
                  'image/png'
                ),
              widthPx:
                w,
              heightPx:
                h
            });
          };

        img.onerror =
          () => {

            URL.revokeObjectURL(
              url
            );

            reject(
              new Error(
                'rasterization failed'
              )
            );
          };

        img.src =
          url;
      }
    );
  }

  function librariesReady() {

    return !!(
      global.jspdf &&
      global.jspdf.jsPDF
    );
  }

  async function exportLoadAnalysisPdf(
    col
  ) {

    const statusEl =
      document.getElementById(
        'load-pdf-status'
      );

    if (!librariesReady()) {

      global.App.Toast.show(
        'Export library did not load — check your internet connection.',
        {
          danger: true
        }
      );

      return;
    }

    try {

      if (statusEl) {
        statusEl.textContent =
          'Rendering diagram…';
      }

      const svgEl =
        document.querySelector(
          '#load-analysis-diagram svg'
        );

      const image =
        svgEl
          ? await svgToPngDataUrl(
              svgEl
            ).catch(
              () => null
            )
          : null;

      const Loads =
        global.App.Loads;

      const Interaction =
        global.App.Interaction;

      const LoadAnalysis =
        global.App.LoadAnalysis;

      const allCombos =
        Loads.allCombinations(
          col
        );

      const adequacy =
        Interaction
          .reinforcementAdequacy(
            col
          );

      const combined =
        LoadAnalysis.combinedChecks(
          col
        );

      const {
        jsPDF
      } =
        global.jspdf;

      const doc =
        new jsPDF({
          unit: 'mm',
          format: 'a4'
        });

      const pageW =
        doc.internal.pageSize
          .getWidth();

      const margin =
        12;

      doc.setFillColor(
        232,
        90,
        42
      );

      doc.rect(
        0,
        0,
        pageW,
        22,
        'F'
      );

      doc.setTextColor(
        255,
        255,
        255
      );

      doc.setFontSize(
        15
      );

      doc.text(
        `${col.name} — Load Analysis`,
        margin,
        11
      );

      doc.setFontSize(
        9
      );

      doc.text(
        `${col.designCode}  ·  ${col.concreteGrade} / ${col.steelGrade}`,
        margin,
        18
      );

      doc.setTextColor(
        20,
        20,
        20
      );

      let y =
        30;

      if (image) {

        const maxW =
          pageW -
          margin * 2;

        const ratio =
          Math.min(
            maxW /
              image.widthPx,
            100 /
              image.heightPx
          );

        doc.addImage(
          image.dataUrl,
          'PNG',
          margin,
          y,
          image.widthPx *
            ratio,
          image.heightPx *
            ratio
        );

        y +=
          image.heightPx *
            ratio +
          8;
      }

      doc.setFontSize(
        11
      );

      doc.text(
        'Factored Combinations',
        margin,
        y
      );

      y += 2;

      doc.autoTable({
        startY: y,

        head: [
          [
            'Combination',
            'Pu (kN)',
            'Mux (kNm)',
            'Muy (kNm)',
            'Vux (kN)',
            'Vuy (kN)',
            'Tu (kNm)'
          ]
        ],

        body:
          allCombos.results.map(
            (r) => [
              r.label,
              (
                r.Pu /
                1000
              ).toFixed(0),
              (
                r.Mux /
                1e6
              ).toFixed(1),
              (
                r.Muy /
                1e6
              ).toFixed(1),
              (
                r.Vux /
                1000
              ).toFixed(1),
              (
                r.Vuy /
                1000
              ).toFixed(1),
              (
                r.Tu /
                1e6
              ).toFixed(2)
            ]
          ),

        theme:
          'grid',

        styles: {
          fontSize:
            7.5,
          cellPadding:
            1.4
        },

        headStyles: {
          fillColor: [
            232,
            90,
            42
          ],
          textColor:
            255
        }
      });

      y =
        doc.lastAutoTable
          .finalY +
        6;

      if (y > 240) {

        doc.addPage();

        y =
          20;
      }

      doc.setFontSize(
        11
      );

      doc.text(
        `Governing: ${
          adequacy.governing
            ? adequacy.governing.label
            : 'n/a'
        }`,
        margin,
        y
      );

      y += 6;

      doc.setFontSize(
        8
      );

      combined.checks.forEach(
        (c) => {

          const color =
            c.level === 'danger'
              ? [
                  200,
                  40,
                  60
                ]
              : c.level === 'warning'
                ? [
                    190,
                    120,
                    20
                  ]
                : [
                    30,
                    140,
                    90
                  ];

          doc.setTextColor(
            ...color
          );

          const lines =
            doc.splitTextToSize(
              `[${c.level.toUpperCase()}] ${c.message}`,
              pageW -
                margin * 2
            );

          doc.text(
            lines,
            margin,
            y
          );

          y +=
            lines.length *
              4 +
            1;
        }
      );

      doc.setTextColor(
        20,
        20,
        20
      );

      doc.setFontSize(
        7.5
      );

      doc.setTextColor(
        140,
        140,
        140
      );

      doc.text(
        `generated ${new Date().toLocaleDateString()}`,
        margin,
        doc.internal.pageSize
          .getHeight() -
          6
      );

      const safeName =
        `${col.name}_load_analysis`
          .replace(
            /[^a-z0-9\-_]+/gi,
            '_'
          );

      doc.save(
        `${safeName}.pdf`
      );

      if (statusEl) {
        statusEl.textContent =
          'Generated.';
      }

      global.App.Toast.show(
        'Load Analysis PDF generated'
      );

    } catch (err) {

      console.error(
        err
      );

      if (statusEl) {
        statusEl.textContent =
          '';
      }

      global.App.Toast.show(
        'PDF generation failed — see console for details.',
        {
          danger: true
        }
      );
    }
  }

function suggestionHtml(suggestion, bindKey, currentValue) {
  if (!suggestion) return '';

  const value = suggestion.value;
  if (value === undefined) return '';

  const encoded = JSON.stringify(value);

  const sourceLabel =
    suggestion.source === 'calculated'
      ? 'Calculated'
      : suggestion.source === 'preliminary'
        ? 'Preliminary'
        : 'Recommended';

  // Normalize helper to strip out extra UI parenthetical text like "(held + rotation restrained)"
  const clean = (val) =>
    String(val ?? '')
      .split('(')[0] // match 'Fixed' from 'Fixed (held + rotation restrained)'
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, ''); // strip spaces, dashes, special chars

  // Handle booleans, null/undefined, and normalized strings
  const normSuggestion = clean(value);
  const normCurrent = clean(currentValue);

  const isValueMatching =
    normSuggestion === normCurrent ||
    (normCurrent === '' && (value === null || value === ''));

  const colorClass = isValueMatching ? 'text-success' : 'text-warning';
  const bgToken = isValueMatching ? 'var(--success-dim)' : 'var(--warning-dim)';
  const colorToken = isValueMatching ? 'var(--success)' : 'var(--warning)';

  return `
    <div
      class="field-suggestion"
      style="
        margin-top: 6px;
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--bg-panel-alt);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      "
    >
      <div style="min-width: 0;">
        <div style="display: flex; align-items: baseline; gap: 6px;">
          <span 
            class="text-secondary"
            style="
              font-size: 10px; 
              text-transform: uppercase; 
              letter-spacing: 0.05em;
            "
          >
            ${sourceLabel}:
          </span>
          <strong 
            class="mono ${colorClass}" 
            style="
              font-size: 11.5px;
              font-weight: 600;
            "
          >
            ${escapeHtml(String(suggestion.label ?? value))}
          </strong>
        </div>
        
        ${
          suggestion.reason
            ? `
              <div 
                class="text-muted"
                style="
                  margin-top: 2px;
                  font-size: 10px;
                  line-height: 1.35;
                "
              >
                ${escapeHtml(suggestion.reason)}
              </div>
            `
            : ''
        }
      </div>

      <button
        type="button"
        class="btn suggestion-apply"
        data-apply-suggestion
        data-apply-bind="${escapeHtml(bindKey)}"
        data-apply-value="${escapeHtml(encoded)}"
        style="
          flex: 0 0 auto;
          padding: 4px 8px;
          font-size: 10.5px;
          height: auto;
          background: ${bgToken};
          color: ${colorToken};
          border-color: transparent;
        "
      >
        Apply
      </button>
    </div>
  `;
}

  function loadCaseSuggestionsSection(
    col
  ) {

    const suggestions =
      global.App.Suggestions
        .getSuggestions(col)
        .loadCases;

    const existingTypes =
      new Set(
        (
          col.loads?.cases ||
          []
        ).map(
          c =>
            c.type
        )
      );

    const rows =
      suggestions
        .map(
          (s) => {

            const alreadyExists =
              existingTypes.has(
                s.type
              );

            const button =
              alreadyExists
                ? ''
                : `
                  <button
                    type="button"
                    class="suggestion-apply"
                    data-add-load-suggestion="${s.type}"
                  >
                    Add
                  </button>
                `;

            return `
              <div
                class="load-suggestion-row"
              >

                <div>

                  <strong>
                    ${escapeHtml(
                      s.label
                    )}
                  </strong>

                  <div
                    class="load-suggestion-reason"
                  >
                    ${escapeHtml(
                      s.reason
                    )}
                  </div>

                </div>

                <div
                  class="load-suggestion-action"
                >

                  <span
                    class="load-suggestion-status"
                  >
                    ${
                      alreadyExists
                        ? '✓ Already added'
                        : 'Suggested'
                    }
                  </span>

                  ${button}

                </div>

              </div>
            `;
          }
        )
        .join('');

    return `
      <div
        class="calc-section load-suggestions"
      >

        <h4>

          Suggested Load Cases

          <span
            class="text-muted"
            style="
              font-weight:400;
              text-transform:none;
              letter-spacing:0;
            "
          >
            — review before adding
          </span>

        </h4>

        <div
          class="field-hint"
          style="margin-bottom:10px;"
        >
          Suggestions identify load types that may apply.
          Actual P, Mx, My, Vx, Vy and T must be entered from
          structural analysis or engineering calculations.
        </div>

        ${rows}

      </div>
    `;
  }









function fieldSelectWithSuggestion(
  label,
  value,
  options,
  bindKey,
  suggestion
) {

  const id =
    'la_' +
    Math.random()
      .toString(36)
      .slice(2, 8);

  const opts =
    options
      .map(
        (o) => {

          const val =
            typeof o === 'object'
              ? o.value
              : o;

          const txt =
            typeof o === 'object'
              ? o.text
              : o;

          return `
            <option
              value="${val}"
              ${
                String(val) ===
                String(value)
                  ? 'selected'
                  : ''
              }
            >
              ${txt}
            </option>
          `;
        }
      )
      .join('');

  return `
    <div class="field">

      <label for="${id}">
        ${label}
      </label>

      <select
        id="${id}"
        data-bind="${bindKey}"
      >
        ${opts}
      </select>

      ${
        suggestion
          ? suggestionHtml(
              suggestion,
              bindKey
            )
          : ''
      }

    </div>
  `;
}


function fieldCheckboxWithSuggestion(
  label,
  checked,
  bindKey,
  suggestion
) {

  const id =
    'la_' +
    Math.random()
      .toString(36)
      .slice(2, 8);

  return `
    <div>

      <label
        class="pt-check"
        style="margin-bottom:4px;"
      >

        <input
          type="checkbox"
          id="${id}"
          ${checked ? 'checked' : ''}
          data-bind-check="${bindKey}"
        />

        ${label}

      </label>

      ${
        suggestion
          ? suggestionHtml(
              suggestion,
              bindKey
            )
          : ''
      }

    </div>
  `;
}









  // -------------------------------------------------------------------- init

  function init() {

    bus.on(
      'state:selected',
      render
    );

    bus.on(
      'state:loaded',
      render
    );

    render();
  }

  global.App =
    global.App || {};

  global.App.LoadAnalysisPanel = {
    init,
    render
  };

})(window);