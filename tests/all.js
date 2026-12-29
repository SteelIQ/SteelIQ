/** Runs every suite in its own process: `node tests/all.js`. Exit code 1 if any fail. */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');
const files = fs.readdirSync(__dirname).filter((f) => /-tests\.js$/.test(f) || f === 'run-all.js').sort();
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: 'utf8', timeout: 120000 });
  const ok = r.status === 0;
  if (!ok) bad++;
  const last = (r.stdout || '').trim().split('\n').filter((l) => /passed/.test(l)).pop() || (r.stderr || '').trim().split('\n')[0];
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${f.padEnd(34)} ${last}`);
}
console.log(`\n${files.length - bad}/${files.length} suites passed.`);
process.exitCode = bad ? 1 : 0;
