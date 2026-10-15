'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (process.platform !== 'win32') throw new Error('The NSIS installer smoke test must run on Windows');
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const installer = path.join(root, 'dist', `VimCanvas-${version}-win-x64.exe`);
const installRoot = path.join(process.env.LOCALAPPDATA, 'Programs', 'VimCanvas-Installer-Path-Boundary');
const reportFile = path.join(root, 'work', 'installer-report.json');
const report = { version, installer, installRoot, passed: false };
fs.mkdirSync(path.dirname(reportFile), { recursive: true });

function run(file, args, timeout = 300000) {
  const result = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout });
  if (result.error || result.status !== 0) {
    throw new Error(`${path.basename(file)} failed (${result.status}): ${result.error?.message || result.stderr || result.stdout}`);
  }
}
function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function save() {
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n');
}

let uninstall;
try {
  assert(fs.existsSync(installer), 'Build the NSIS installer before installer validation');
  assert(!fs.existsSync(installRoot), `Installer test destination already exists: ${installRoot}`);
  // NSIS requires /D to be the final argument. The deliberately long root
  // catches payload paths that only fail below a realistic user profile.
  run(installer, ['/S', `/D=${installRoot}`]);
  uninstall = path.join(installRoot, 'Uninstall VimCanvas.exe');
  assert(fs.existsSync(path.join(installRoot, 'VimCanvas.exe')), 'Installer did not write VimCanvas.exe');
  assert(fs.existsSync(uninstall), 'Installer did not write its uninstaller');

  const resources = path.join(installRoot, 'resources');
  const manifest = JSON.parse(fs.readFileSync(path.join(resources, 'runtime', 'manifest.json'), 'utf8'));
  let longestInstalledPath = '';
  for (const entry of manifest.files) {
    const file = path.join(resources, 'runtime', ...entry.path.split('/'));
    if (file.length > longestInstalledPath.length) longestInstalledPath = file;
    assert(fs.existsSync(file), `Installed runtime file is missing: ${entry.path}`);
    assert.equal(hash(file), entry.sha256, `Installed runtime hash differs: ${entry.path}`);
  }
  const packagedVersion = JSON.parse(require('@electron/asar').extractFile(path.join(resources, 'app.asar'), 'package.json')).version;
  assert.equal(packagedVersion, version, 'Installed app.asar version differs');
  report.runtimeId = manifest.id;
  report.runtimeFiles = manifest.files.length;
  report.longestInstalledPath = { characters: longestInstalledPath.length, path: longestInstalledPath };
  report.passed = true;
  save();
  console.log(`PASS NSIS silent install: ${manifest.files.length} runtime files and hashes; longest path ${longestInstalledPath.length} characters`);
} catch (error) {
  report.error = error.stack || String(error);
  save();
  throw error;
} finally {
  if (uninstall && fs.existsSync(uninstall)) {
    try { run(uninstall, ['/S'], 180000); }
    catch (error) { process.stderr.write(`Installer smoke cleanup failed: ${error.message}\n`); }
  }
}

