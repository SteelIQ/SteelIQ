/** SlabBbsPanel — detailed reinforcement schedule and full-size CAD BBS drawing. */
(function(global){'use strict';
  const $=id=>document.getElementById(id),esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const f=(v,d=1)=>Number.isFinite(Number(v))?Number(v).toFixed(d):'—';
  function render(slab,bbs){const summary=$('slab-bbs-summary'),table=$('slab-bbs-table');if(!summary||!table)return;if(!slab||!bbs){summary.innerHTML='<div class="slab-empty">Generate BBS to see bar marks and quantities.</div>';table.innerHTML='';global.App.SlabDrawing.renderBbs(null,null);return;}
    summary.innerHTML=`<div class="slab-metric-grid"><article class="slab-metric"><small>Bar marks</small><strong>${bbs.rows.length}</strong></article><article class="slab-metric"><small>Total steel</small><strong>${f(bbs.totalWeight,2)}</strong><span>kg</span></article><article class="slab-metric"><small>Total cut length</small><strong>${f(bbs.totalLength/1000,2)}</strong><span>m</span></article></div>`;
    table.innerHTML=`<div class="slab-table-wrap"><table class="slab-table"><thead><tr><th>Mark</th><th>Description</th><th>Shape</th><th>Dia</th><th>Qty</th><th>Spacing</th><th>Cut length</th><th>Total length</th><th>Weight</th></tr></thead><tbody>${bbs.rows.map(r=>`<tr><td><b>${esc(r.mark)}</b></td><td>${esc(r.label)}</td><td>${esc(r.shapeCode)}</td><td>T${f(r.diameter,0)}</td><td>${r.quantity}</td><td>${f(r.actualSpacing||r.specifiedSpacing,0)} mm</td><td>${f(r.cutLength,0)} mm</td><td>${f(r.totalLength/1000,2)} m</td><td>${f(r.weight,2)} kg</td></tr>`).join('')}</tbody></table></div><div class="slab-warning-list">${(bbs.warnings||[]).map(w=>`<p>⚠ ${esc(w)}</p>`).join('')}</div>`;
    global.App.SlabDrawing.renderBbs(slab,bbs);
  }
  global.App=global.App||{};global.App.SlabBbsPanel={render};
})(window);
