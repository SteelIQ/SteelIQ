/**
 * Opens EVERY property page of EVERY module in a simulated browser and fails on script errors or
 * empty / placeholder pages. Needs jsdom (dev-only):  npm i jsdom   — skipped with a notice if absent.
 */
'use strict';
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require('jsdom')); } catch (e) { console.log('Property page tests: SKIPPED (install jsdom to run: npm i jsdom)'); process.exit(0); }
const fs = require('fs'), path = require('path'), root = path.resolve(__dirname, '..');
const MAP = { column: ['column-property-group', 'properties-body'], stair: ['stair-panel-title', 'stair-properties-body'], beam: ['beam-panel-title', 'beam-properties-body'], footing: ['footing-panel-title', 'footing-properties-body'], slab: ['slab-panel-title', 'slab-properties-body'], wall: ['wall-panel-title', 'wall-properties-body'] };
const problems = []; let pages = 0;
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/<script\s+src="([^"]+)"\s*><\/script>/g, (m, src) => /^https?:/.test(src) ? '' : '<script>' + fs.readFileSync(path.join(root, src), 'utf8').replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace(/<link[^>]+stylesheet[^>]*>/g, '');
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => problems.push('script error: ' + String(e.message).slice(0, 120)));
const dom = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
  beforeParse(w) { w.HTMLCanvasElement.prototype.getContext = () => null; w.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.confirm = () => true; w.alert = () => {}; } });
const w = dom.window, d = w.document, A = w.App, wait = (ms) => new Promise((r) => setTimeout(r, ms));
w.addEventListener('error', (e) => problems.push('uncaught: ' + String(e.message).slice(0, 120)));
(async () => {
  await wait(2000); A.state._scheduleSave = () => {};
  A.state.createNewProject(A.ProjectTemplates.create('residential-apartment-g5')); await wait(300);
  for (const [mod, [sid, bid]] of Object.entries(MAP)) {
    d.querySelector(`[data-module="${mod}"]`).dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await wait(400);
    const sel = d.getElementById(sid), body = d.getElementById(bid);
    for (const o of [...sel.options]) {
      if (o.disabled) continue;
      sel.value = o.value; sel.dispatchEvent(new w.Event('change', { bubbles: true })); await wait(80); pages++;
      const txt = body.textContent.replace(/\s+/g, ' ').trim();
      if (txt.length < 60) problems.push(`${mod}/${o.text}: page is empty`);
      if (/not wired yet|placeholder/i.test(txt) && !/planned/i.test(o.text)) problems.push(`${mod}/${o.text}: shows placeholder text`);
      if (sel.value !== o.value) problems.push(`${mod}/${o.text}: dropdown did not stay on the chosen page`);
    }
  }
  const failed = problems.length;
  problems.forEach((p) => console.log('FAIL: ' + p));
  console.log(`Property page tests: ${pages - Math.min(pages, failed)} passed, ${failed} failed (${pages} pages opened)`);
  process.exit(failed ? 1 : 0);
})();
