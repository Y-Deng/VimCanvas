'use strict';
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const results = [];
const scripts = ['platform-smoke', 'brand-migration-smoke', 'runtime-lifecycle-smoke', 'backend-isolation-smoke', 'startup-smoke', 'ui-zoom-smoke', 'display-settings-smoke',
  'protocol-smoke', 'preview-smoke', 'inline-smoke', 'markdown-protocol-smoke', 'render-cache-smoke',
  'renderer-state-smoke', 'navigation-smoke', 'gui-harness-smoke', 'image-smoke', 'image-protocol-smoke', 'latex-preview-smoke', 'latex-protocol-smoke', 'desktop-smoke', 'rpc-lifecycle-smoke'];
let failed = 0;
for (const script of scripts) {
  console.log(`\nRunning ${script}`);
  const start = Date.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, script + '.cjs')], { stdio: 'inherit', timeout: 120000, windowsHide: true });
  if (result.status !== 0) { failed++; console.error(`FAILED ${script}: ${result.error?.message || result.status}`); }
  results.push({ script, passed: result.status === 0, status: result.status, ms: Date.now() - start, error: result.error?.message });
  fs.writeFileSync(path.join(root, 'work/test-report.json'), JSON.stringify({ version: require('../package.json').version,
    platform: process.platform, arch: process.arch,
    timestamp: new Date().toISOString(), results }, null, 2));
}
console.log(`\n${scripts.length - failed}/${scripts.length} suites passed. Desktop pixel/IME checks run separately.`);
process.exitCode = failed ? 1 : 0;
