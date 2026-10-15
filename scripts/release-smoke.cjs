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
const mac = process.argv.includes('--mac');
if (process.platform !== (mac ? 'darwin' : 'win32')) throw new Error('Run the release test on its target platform (macOS: --mac)');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const report = { version, platform: layout.platform, arch: layout.arch, started: new Date().toISOString(), passed: false,
  scope: 'packaged files and real headless Neovim; not installer/GUI/IME acceptance' };
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
function saveReport() {
  fs.writeFileSync(path.join(root, mac ? 'work/release-report-mac.json' : 'work/release-report.json'), JSON.stringify(report, null, 2) + '\n');
}
saveReport();
(async () => { try {
const appRoot = path.join(root, 'dist', layout.unpacked, ...(mac ? ['VimCanvas.app'] : []));
const resourceRelative = mac ? 'Contents/Resources' : 'resources';
const resources = path.join(appRoot, resourceRelative);
const executableRelative = mac ? 'Contents/MacOS/VimCanvas' : 'VimCanvas.exe';
assert(fs.existsSync(path.join(appRoot, executableRelative)), 'Build the native package first');
const archive = path.join(resources, 'app.asar');
assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version, 'Stale packaged version');
const sources = ['main.cjs', 'preload.cjs', 'renderer/bundle.js', 'renderer/bundle.css', 'renderer/pdf.worker.mjs',
  'renderer/index.html', 'renderer/app.css', 'TESTING_GUIDE.txt', 'DISTRIBUTION_INVENTORY.json'];
if (mac) sources.push('MACOS_GUIDE.txt');
for (const directory of ['src', 'runtime']) {
  for (const file of fs.readdirSync(path.join(root, directory))) {
    if (fs.statSync(path.join(root, directory, file)).isFile()) sources.push(directory + '/' + file);
  }
}
for (const file of sources) {
  assert(asar.extractFile(archive, file).equals(fs.readFileSync(path.join(root, file))), 'Stale packaged source: ' + file);
}
const manifest = JSON.parse(fs.readFileSync(path.join(resources, 'runtime/manifest.json'), 'utf8'));
assert.equal(manifest.platform, process.platform); assert.equal(manifest.arch, process.arch);
for (const file of manifest.files) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(resources, 'runtime', file.path))).digest('hex'), file.sha256, file.path);
  if (mac) assert.equal(fs.statSync(path.join(resources, 'runtime', file.path)).mode & 0o777, file.mode, file.path + ' permissions');
}
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 120000, ...options });
  assert.ifError(result.error); assert.equal(result.status, 0, (result.stdout || '') + (result.stderr || ''));
  return result;
}
if (mac) {
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', appRoot]);
  report.nativeBinaries = require('./native-runtime.cjs').inspectNativeRuntime(path.join(resources, 'runtime'), layout.arch);
  report.signature = 'ad-hoc; not notarized';
  assert.equal(run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(appRoot, 'Contents/Info.plist')]).stdout.trim(), 'io.vimcanvas.editor');
  for (const name of ['THIRD_PARTY_NOTICES.txt', 'DISTRIBUTION_INVENTORY.json', 'MACOS_GUIDE.txt', 'LICENSE', 'LICENSES.chromium.html']) {
    assert(fs.existsSync(path.join(resources, name)), 'Missing readable bundled notice: ' + name);
  }
}
const scratch = fs.mkdtempSync(path.join(root, 'work/release-test-'));
const options = prepareRuntime(resources, scratch);
const minimalEnv = { ...process.env, VIMCANVAS_PROFILE: 'lazyvim', VIMCANVAS_BACKEND: 'native', VIMCANVAS_NVIM: '' };
for (const key of Object.keys(minimalEnv)) if (key.toLowerCase() === 'path') delete minimalEnv[key];
minimalEnv.PATH = mac ? '/usr/bin:/bin:/usr/sbin:/sbin' : path.join(process.env.SystemRoot || 'C:/Windows', 'System32');
const spec = resolveBackend(minimalEnv, options);
// Release flag disables implicit lazy downloads. The suite runs without user config.
const result = spawnSync(mac ? '/usr/bin/sandbox-exec' : spec.command, [...(mac ? ['-p', '(version 1)(allow default)(deny network*)', spec.command] : []), '--headless', ...spec.profile.args, '--cmd', 'let g:vimcanvas_release = 1',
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
const probe = path.join(data, layout.dataName, 'lazy/lazy.nvim/lua/lazy/init.lua');
const before = fs.readFileSync(probe);
fs.writeFileSync(probe, '-- damaged test copy');
prepareRuntime(resources, scratch, { repair: true });
assert(fs.readFileSync(probe).equals(before));
assert(fs.readFileSync(keymap, 'utf8').endsWith('-- user override retained\n'));
assert(fs.readdirSync(path.dirname(data)).some(file => file.startsWith('data-before-repair-')));
const zip = path.join(root, 'dist', `VimCanvas-${version}-${layout.os}-${layout.arch}.zip`);
assert(fs.existsSync(zip), 'Build the portable ZIP before release validation');
const zipContents = await require('unzipper').Open.file(zip);
const zipResources = mac ? 'VimCanvas.app/Contents/Resources' : 'resources';
const appEntry = zipContents.files.find(file => file.path === zipResources + '/app.asar');
assert(appEntry, 'ZIP lacks resources/app.asar');
assert((await appEntry.buffer()).equals(fs.readFileSync(archive)), 'ZIP and verified unpacked application differ');
const zippedManifest = zipContents.files.find(file => file.path === zipResources + '/runtime/manifest.json');
assert(zippedManifest && (await zippedManifest.buffer()).equals(fs.readFileSync(path.join(resources, 'runtime/manifest.json'))));
report.artifacts = [];
const sums = fs.readFileSync(path.join(root, 'dist', mac ? `SHA256SUMS-mac-${layout.arch}.txt` : 'SHA256SUMS.txt'), 'utf8');
for (const ext of mac ? ['zip', 'dmg'] : ['zip', 'exe']) {
  const name = `VimCanvas-${version}-${layout.os}-${layout.arch}.${ext}`, file = path.join(root, 'dist', name);
  if (!fs.existsSync(file)) { if (ext === 'exe') report.installer = 'not-built'; continue; }
  const bytes = fs.readFileSync(file), sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  assert(sums.includes(`${sha256}  ${name}`), 'Checksum missing/mismatch: ' + name);
  if (ext === 'exe') { assert.equal(bytes.subarray(0, 2).toString(), 'MZ'); report.installer = 'built-not-installed-by-this-test'; }
  report.artifacts.push({ name, sha256, bytes: bytes.length });
}
if (mac) {
  const extracted = path.join(scratch, 'zip-extracted');
  run('/usr/bin/ditto', ['-xk', zip, extracted]);
  const zippedApp = path.join(extracted, 'VimCanvas.app');
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', zippedApp]);
  run(path.join(zippedApp, resourceRelative, 'runtime', layout.nvim), ['--version']);
  for (const file of manifest.files) {
    const unpacked = path.join(zippedApp, resourceRelative, 'runtime', file.path);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(unpacked)).digest('hex'), file.sha256);
    assert.equal(fs.statSync(unpacked).mode & 0o777, file.mode);
  }
  const dmg = path.join(root, 'dist', `VimCanvas-${version}-mac-${layout.arch}.dmg`);
  assert(fs.existsSync(dmg), 'Build the DMG before macOS release validation');
  run('/usr/bin/hdiutil', ['verify', dmg]);
  const mount = path.join(scratch, 'mounted');
  fs.mkdirSync(mount);
  run('/usr/bin/hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg]);
  let installed;
  try {
    assert.equal(fs.readlinkSync(path.join(mount, 'Applications')), '/Applications');
    installed = path.join(scratch, 'Applications/VimCanvas.app');
    fs.mkdirSync(path.dirname(installed));
    run('/usr/bin/ditto', [path.join(mount, 'VimCanvas.app'), installed]);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', installed]);
    assert(fs.readFileSync(path.join(installed, resourceRelative, 'app.asar')).equals(fs.readFileSync(archive)));
  } finally { run('/usr/bin/hdiutil', ['detach', mount]); }
  report.zipExtraction = 'all runtime hashes and permissions; deep signature verified';
  report.dmgInstallation = { copiedTo: installed, mountedReadOnly: true, signatureVerified: true,
    guiLaunch: 'separate packaged GUI test' };
  report.networkDeniedStartup = true;
}
report.runtimeId = manifest.id; report.runtimeFiles = manifest.files.length; report.appSources = sources.length;
report.freshProfileMinimalPath = true; report.cleanMachineAcceptance = 'not tested; this is the development machine'; report.repairAndUserConfigPreservation = true;
report.passed = true;
console.log(`PASS packaged Neovim + LazyVim offline startup, ${manifest.files.length} runtime file hashes, ${sources.length} current app sources, isolated paths and user config preservation`);
console.log('PASS real runtime repair, minimal PATH, portable ZIP application/manifest equality and release checksums');
console.log('NOTE GUI/installer/IME and clean-machine acceptance remain separate release gates.');
} catch (error) {
  report.error = error.stack; process.stderr.write(error.stack + '\n'); process.exitCode = 1;
} finally { report.completed = new Date().toISOString(); saveReport(); }
})();
