'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { launchOptions } = require('./run-electron.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'work');
fs.mkdirSync(output, { recursive: true });
// Run the remaining navigation gate first, so a failure does not require
// repeating the longer LazyVim suite before diagnostics are available.
const all = ['performance-gui', 'gui-smoke', 'image-gui-smoke', 'latex-gui-smoke', 'latex-paper-gui-smoke', 'ui-zoom-gui-smoke', 'settings-gui-smoke', 'desktop-gui-smoke', 'lazyvim-gui-smoke'];
const scripts = process.argv.length > 2 ? process.argv.slice(2) : all;
if (scripts.some(name => ![...all, 'macos-gui-smoke'].includes(name))) throw new Error('Unknown GUI suite');
const runId = randomUUID();
const started = new Date().toISOString();
const receipts = path.join(output, 'gui-suite-runs', runId);
const results = [];
const save = () => {
  const report = JSON.stringify({
  version: require('../package.json').version, platform: process.platform, arch: process.arch, runId, started, timestamp: new Date().toISOString(),
  expected: scripts.length, passed: results.length === scripts.length && results.every(r => r.passed), results }, null, 2);
  fs.mkdirSync(receipts, { recursive: true });
  fs.writeFileSync(path.join(output, 'gui-suite-report.json'), report);
  fs.writeFileSync(path.join(receipts, 'suite-report.json'), report);
};
save();
for (const script of scripts) {
  console.log('Running ' + script);
  const receiptPath = path.join(receipts, script + '.json');
  const launch = launchOptions([path.join(root, 'scripts', script + '.cjs')], {
    VIMCANVAS_TEST_MODE: '1', VIMCANVAS_GUI_RESULT: receiptPath, VIMCANVAS_GUI_RUN_ID: runId, VIMCANVAS_GUI_SCRIPT: script,
    VIMCANVAS_QA_OUTPUT: path.join(receipts, script + '-output'),
  });
  const run = spawnSync(launch.command, launch.args,
    { ...launch.options, stdio: 'pipe', encoding: 'utf8', timeout: 180000, windowsHide: true });
  let receipt;
  try { receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8')); } catch {}
  const entered = receipt?.runId === runId && receipt?.script === script;
  const passed = run.status === 0 && entered && receipt.passed === true;
  results.push({ script, passed, entered, status: run.status, error: receipt?.error || run.error?.message,
    reason: passed ? 'completed' : !entered ? 'test-entrypoint-not-started' : !receipt.passed ? 'incomplete-or-failed' : 'nonzero-exit',
    receiptPath, stdout: run.stdout, stderr: run.stderr });
  save();
  console.log(`${passed ? 'PASS' : 'FAIL'} ${script}`);
  if (!passed) {
    console.error(JSON.stringify(results.at(-1), null, 2));
    const report = path.join(receipts, script + '-output', 'report.txt');
    if (fs.existsSync(report)) console.error(fs.readFileSync(report, 'utf8'));
    const diagnostic = path.join(receipts, script + '-output', 'failure-state.json');
    if (fs.existsSync(diagnostic)) console.error(fs.readFileSync(diagnostic, 'utf8'));
    process.exitCode = 1; break;
  }
}
console.log('Report: ' + path.join(output, 'gui-suite-report.json'));
