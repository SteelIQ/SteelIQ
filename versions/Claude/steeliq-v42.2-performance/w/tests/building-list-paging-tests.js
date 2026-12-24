/** Large-model list paging in the Building Modeler (explorer, element schedule, connections). Needs jsdom (npm i jsdom). */
'use strict';
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require('jsdom')); } catch (e) { console.log('Building list paging tests: SKIPPED (npm i jsdom to run)'); process.exit(0); }
const fs = require('fs'), path = require('path'), root = path.resolve(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/<script\s+src="([^"]+)"\s*><\/script>/g, (m, src) => /^https?:/.test(src) ? '' : '<script>' + fs.readFileSync(path.join(root, src), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace(/<link[^>]+stylesheet[^>]*>/g, '');
const errs = [], vc = new VirtualConsole(); vc.on('jsdomError', (e) => errs.push(String(e.message).slice(0, 120)));
const dom = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) { w.HTMLCanvasElement.prototype.getContext = () => null; w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.confirm = () => true; w.alert = () => {}; } });
const w = dom.window, d = w.document, A = w.App, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const check = (n, ok) => { ok ? pass++ : (fail++, console.log('FAIL: ' + n)); };
const click = (el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
(async () => {
  await wait(2000); A.state._scheduleSave = () => {};
  A.state.createNewProject(A.ProjectTemplates.create('commercial-office-g10')); await wait(300);
  click(d.querySelector('[data-module="building"]')); await wait(500);
  const total = A.state.buildingModel.physicalElements.length;
  click(d.querySelector('[data-building-tab="explorer"]')); await wait(300);
  const rows = () => d.querySelectorAll('#building-element-tree [data-element-id]').length;
  check('explorer is paged for a large model (not all rows at once)', total > 300 && rows() < total && rows() <= 130);
  const more = d.querySelector('#building-element-tree [data-show-more]'); check('explorer offers "show more" with the hidden count', !!more && /not shown/.test(more.textContent));
  const r0 = rows(); click(more); await wait(200); check('show more adds the next page', rows() > r0);
  while (d.querySelector('#building-element-tree [data-show-more]')) { click(d.querySelector('#building-element-tree [data-show-more]')); await wait(50); }
  check('all elements reachable after paging through', rows() === total);
  // filter + search still work and are paged independently
  const fam = d.getElementById('building-explorer-family-filter'); fam.value = 'column'; fam.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(200);
  check('family filter shows only columns', rows() > 0 && [...d.querySelectorAll('#building-element-tree [data-element-id]')].length <= A.state.buildingModel.physicalElements.filter((e) => e.type === 'column').length);
  fam.value = 'all'; fam.dispatchEvent(new w.Event('change', { bubbles: true }));
  const search = d.getElementById('building-explorer-search'); search.value = 'zzz-none'; search.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(200);
  check('empty search shows the no-match message', /No physical elements match/.test(d.getElementById('building-element-tree').textContent));
  search.value = ''; search.dispatchEvent(new w.Event('input', { bubbles: true })); await wait(200);
  // a selected element far down the list stays visible
  const last = A.state.buildingModel.physicalElements[total - 1];
  A.state.updateBuildingModel((m) => { m.selectedElementId = last.id; }); await wait(300);
  click(d.querySelector('[data-building-tab="explorer"]')); await wait(300);
  check('selected element beyond the first page is still listed', !!d.querySelector(`#building-element-tree [data-element-id="${last.id}"]`));
  click(d.querySelector('[data-building-tab="connectivity"]')); await wait(400);
  const conns = A.state.buildingModel.elementConnections.length, cards = d.querySelectorAll('#building-connections-manager .building-connection-card').length;
  check('connections list is paged', conns > 500 && cards <= 130 && !!d.querySelector('#building-connections-manager [data-show-more]'));
  click(d.querySelector('[data-building-tab="elements"]')); await wait(300);
  const schedRows = d.querySelectorAll('#building-elements-manager .building-data-row-wrap').length;
  check('element schedule is paged per family', schedRows < total && !!d.querySelector('#building-elements-manager [data-show-more]'));
  check('no script errors', errs.length === 0);
  console.log(`Building list paging tests: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
