'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { prepareRuntime } = require('../src/packaged-runtime.cjs');
const { resolveBackend } = require('../src/backend-launch.cjs');
const asar = require('@electron/asar');
const root = path.resolve(__dirname, '..');
const version = require('../package.json').version;
const report = { version, started: new Date().toISOString(), passed: false,
  scope: 'packaged files and real headless Neovim; not installer/GUI/IME acceptance' };
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
function saveReport() {
  fs.writeFileSync(path.join(root, 'work/release-report.json'), JSON.stringify(report, null, 2) + '\n');
}
saveReport();
(async () => { try {
const resources = path.join(root, 'dist/win-unpacked/resources');
assert(fs.existsSync(path.join(root, 'dist/win-unpacked/VimCanvas.exe')), 'Build Windows package first');
const archive = path.join(resources, 'app.asar');
assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version, 'Stale packaged version');
const sources = ['main.cjs', 'preload.cjs', 'renderer/bundle.js', 'renderer/bundle.css',
  'renderer/index.html', 'renderer/app.css', 'TESTING_GUIDE.txt', 'DISTRIBUTION_INVENTORY.json'];
for (const directory of ['src', 'runtime']) {
  for (const file of fs.readdirSync(path.join(root, directory))) {
    if (fs.statSync(path.join(root, directory, file)).isFile()) sources.push(directory + '/' + file);
  }
}
for (const file of sources) {
  assert(asar.extractFile(archive, file).equals(fs.readFileSync(path.join(root, file))), 'Stale packaged source: ' + file);
}
const manifest = JSON.parse(fs.readFileSync(path.join(resources, 'runtime/manifest.json'), 'utf8'));
for (const file of manifest.files) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(resources, 'runtime', file.path))).digest('hex'), file.sha256, file.path);
}
const scratch = fs.mkdtempSync(path.join(root, 'work/release-test-'));
const options = prepareRuntime(resources, scratch);
const minimalEnv = { ...process.env, VIMCANVAS_PROFILE: 'lazyvim', VIMCANVAS_BACKEND: 'native', VIMCANVAS_NVIM: '' };
for (const key of Object.keys(minimalEnv)) if (key.toLowerCase() === 'path') delete minimalEnv[key];
minimalEnv.PATH = path.join(process.env.SystemRoot || 'C:/Windows', 'System32');
const spec = resolveBackend(minimalEnv, options);
// Release flag disables implicit lazy downloads. The suite runs without user config.
const result = spawnSync(spec.command, ['--headless', ...spec.profile.args, '--cmd', 'let g:vimcanvas_release = 1',
  '-n', '+lua assert(LazyVim); assert(vim.fn.stdpath("config"):find("release%-test%-")); assert(require("lazy.core.config").options.install.missing == false); print("PACKAGED_RUNTIME_OK")', '+qa!'],
  { env: { ...spec.profile.env, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.allow', GIT_CONFIG_VALUE_0: 'never' },
    cwd: scratch, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(result.status, 0, result.stdout + result.stderr);
assert((result.stdout + result.stderr).includes('PACKAGED_RUNTIME_OK'), result.stdout + result.stderr);
const keymap = path.join(options.userConfig, 'lua/config/keymaps.lua');
fs.appendFileSync(keymap, '\n-- user override retained\n');
prepareRuntime(resources, scratch);
assert(fs.readFileSync(keymap, 'utf8').endsWith('-- user override retained\n'));
// Run repair against actual bundled data, preserving customized configuration
// and the old corrupted runtime as a recoverable backup.
const data = path.join(options.profileHome, 'lazyvim/data');
const probe = path.join(data, 'nvim-data/lazy/lazy.nvim/lua/lazy/init.lua');
const before = fs.readFileSync(probe);
fs.writeFileSync(probe, '-- damaged test copy');
prepareRuntime(resources, scratch, { repair: true });
assert(fs.readFileSync(probe).equals(before));
assert(fs.readFileSync(keymap, 'utf8').endsWith('-- user override retained\n'));
assert(fs.readdirSync(path.dirname(data)).some(file => file.startsWith('data-before-repair-')));
const zip = path.join(root, 'dist', `VimCanvas-${version}-win-x64.zip`);
assert(fs.existsSync(zip), 'Build the portable ZIP before release validation');
const zipContents = await require('unzipper').Open.file(zip);
const appEntry = zipContents.files.find(file => file.path === 'resources/app.asar');
assert(appEntry, 'ZIP lacks resources/app.asar');
assert((await appEntry.buffer()).equals(fs.readFileSync(archive)), 'ZIP and verified unpacked application differ');
const zippedManifest = zipContents.files.find(file => file.path === 'resources/runtime/manifest.json');
assert(zippedManifest && (await zippedManifest.buffer()).equals(fs.readFileSync(path.join(resources, 'runtime/manifest.json'))));
report.artifacts = [];
const sums = fs.readFileSync(path.join(root, 'dist/SHA256SUMS.txt'), 'utf8');
for (const ext of ['zip', 'exe']) {
  const name = `VimCanvas-${version}-win-x64.${ext}`, file = path.join(root, 'dist', name);
  if (!fs.existsSync(file)) { if (ext === 'exe') report.installer = 'not-built'; continue; }
  const bytes = fs.readFileSync(file), sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  assert(sums.includes(`${sha256}  ${name}`), 'Checksum missing/mismatch: ' + name);
  if (ext === 'exe') { assert.equal(bytes.subarray(0, 2).toString(), 'MZ'); report.installer = 'built-not-installed-by-this-test'; }
  report.artifacts.push({ name, sha256, bytes: bytes.length });
}
report.runtimeId = manifest.id; report.runtimeFiles = manifest.files.length; report.appSources = sources.length;
report.freshRuntimeWithoutHostTools = true; report.repairAndUserConfigPreservation = true;
report.passed = true;
console.log(`PASS packaged Neovim + LazyVim offline startup, ${manifest.files.length} runtime file hashes, ${sources.length} current app sources, isolated paths and user config preservation`);
console.log('PASS real runtime repair, minimal PATH, portable ZIP application/manifest equality and release checksums');
console.log('NOTE GUI/installer/IME and clean-machine acceptance remain separate release gates.');
} catch (error) {
  report.error = error.stack; process.stderr.write(error.stack + '\n'); process.exitCode = 1;
} finally { report.completed = new Date().toISOString(); saveReport(); }
})();
