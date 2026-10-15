'use strict';
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { runtimeLayout, electronExecutable } = require('../src/runtime-platform.cjs');
const { macShortcut, installMacShortcuts } = require('../src/mac-shortcuts.cjs');
const { MAX_WINDOWS_RUNTIME_RELATIVE_PATH, shouldCopyRuntimePath, validateRuntimePaths } = require('../src/runtime-copy-filter.cjs');
assert.equal(runtimeLayout('win32', 'x64').nvim, 'vendor/nvim/nvim-win64/bin/nvim.exe');
assert.equal(runtimeLayout('win32', 'x64').plugins, 'vendor/lazyvim/data/nvim-data/lazy');
for (const arch of ['arm64', 'x64']) {
  assert.equal(runtimeLayout('darwin', arch).nvim, 'vendor/nvim/bin/nvim');
  assert.equal(runtimeLayout('darwin', arch).plugins, 'vendor/lazyvim/data/nvim/lazy');
}
assert.throws(() => runtimeLayout('darwin', 'universal'), /Unsupported/);
assert.throws(() => runtimeLayout('win32', 'arm64'), /Unsupported/);
assert(electronExecutable('/project', 'darwin').endsWith('Electron.app/Contents/MacOS/Electron'));
assert(electronExecutable('/project', 'win32').endsWith('electron.exe'));
const pluginRoot = path.join('project', 'plugin');
assert.equal(shouldCopyRuntimePath(pluginRoot, path.join(pluginRoot, 'tests', 'screenshots', 'very-long-name'), { plugin: true }), false);
assert.equal(shouldCopyRuntimePath(pluginRoot, path.join(pluginRoot, 'lua', 'plugin', 'tests.lua'), { plugin: true }), true);
assert.equal(shouldCopyRuntimePath(pluginRoot, path.join(pluginRoot, '.git', 'objects', 'pack')), false);
validateRuntimePaths([{ path: 'x'.repeat(MAX_WINDOWS_RUNTIME_RELATIVE_PATH) }], 'win32');
assert.throws(() => validateRuntimePaths([{ path: 'x'.repeat(MAX_WINDOWS_RUNTIME_RELATIVE_PATH + 1) }], 'win32'), /too long/);
for (const [key, action] of [['s', 'save'], ['v', 'paste'], ['q', 'quit'], ['w', 'close']]) {
  assert.equal(macShortcut({ key, meta: true }), action);
  assert.equal(macShortcut({ key, control: true }), null);
  assert.equal(macShortcut({ key, meta: true, isComposing: true }), null);
  assert.equal(macShortcut({ key, meta: true, alt: true }), null);
}
assert.equal(macShortcut({ key: 'S', meta: true, shift: true }), 'save-as');
assert.equal(macShortcut({ key: 'o', meta: true, shift: true }), 'open-folder');
const contents = new EventEmitter(), actions = [];
installMacShortcuts(contents, action => actions.push(action));
let prevented = 0;
contents.emit('before-input-event', { preventDefault() { prevented++; } }, { type: 'keyDown', key: 'v', code: 'KeyV', meta: true });
contents.emit('before-input-event', { preventDefault() { prevented++; } }, { type: 'keyUp', key: 'v', code: 'KeyV' });
assert.deepEqual(actions, ['paste']); assert.equal(prevented, 2);
console.log('PASS platform paths, runtime packaging limits, native-architecture policy and single Command action without consuming Neovim Ctrl/IME');

