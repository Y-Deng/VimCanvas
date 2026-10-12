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
const resources = path.join(root, 'dist/win-unpacked/resources');
assert(fs.existsSync(path.join(root, 'dist/win-unpacked/VimCanvas.exe')), 'Build Windows package first');
const archive = path.join(resources, 'app.asar');
const sources = ['main.cjs', 'preload.cjs', 'renderer/bundle.js', 'renderer/bundle.css'];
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
const spec = resolveBackend({ ...process.env, VIMCANVAS_PROFILE: 'lazyvim', VIMCANVAS_BACKEND: 'native', VIMCANVAS_NVIM: '' }, options);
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
console.log(`PASS packaged Neovim + LazyVim offline startup, ${manifest.files.length} runtime file hashes, ${sources.length} current app sources, isolated paths and user config preservation`);
console.log('NOTE GUI/installer/IME and clean-machine acceptance remain separate release gates.');
