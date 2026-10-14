'use strict';
// Exercise upgrades/repair only inside a disposable fixture, never AppData.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const { prepareRuntime } = require('../src/packaged-runtime.cjs');
const { SessionStore } = require('../src/session-store.cjs');
const root = path.resolve(__dirname, '..');
fs.mkdirSync(path.join(root, 'work'), { recursive: true });
const dir = fs.mkdtempSync(path.join(root, 'work/runtime-lifecycle-'));
const resources = path.join(dir, 'resources'), user = path.join(dir, 'user');
function seed(id, value) {
  const files = [];
  for (const [name, text] of Object.entries({
    [`${layout.plugins}/example/init.lua`]: value,
    [`${layout.plugins}/lazy.nvim/lua/lazy/init.lua`]: value,
    [layout.nvim]: value,
    ...Object.fromEntries(['fd', 'rg', 'fzf', 'lazygit', 'tree-sitter'].map(name => [layout.tool(name), value])),
    'vendor/lazyvim/config/nvim/init.lua': value,
    'examples/welcome.md': value,
  })) {
    const file = path.join(resources, 'runtime', name);
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text);
    files.push({ path: name, sha256: crypto.createHash('sha256').update(text).digest('hex'), mode: 0o644 });
  }
  fs.writeFileSync(path.join(resources, 'runtime/manifest.json'), JSON.stringify({ schema: 1, id, platform: process.platform, arch: process.arch, files }));
}
seed('a'.repeat(24), 'runtime-one');
const first = prepareRuntime(resources, user);
const config = path.join(first.userConfig, 'init.lua');
fs.writeFileSync(config, 'user keymaps');
fs.writeFileSync(first.welcomeFile, 'user notes');
const store = new SessionStore(user);
store.settings.zoom = 140; store.save();
store.record({ type: 'full', bufferId: 1, lines: ['unsaved 中文'], modified: true }); store.flush();
const data = path.join(first.profileHome, 'lazyvim/data');
const plugin = path.join(data, layout.dataName, 'lazy/example/init.lua');
fs.writeFileSync(plugin, 'damaged plugin');
prepareRuntime(resources, user, { repair: true });
assert.equal(fs.readFileSync(plugin, 'utf8'), 'runtime-one');
const backups = fs.readdirSync(path.dirname(data)).filter(n => n.startsWith('data-before-repair-'));
assert.equal(backups.length, 1);
assert.equal(fs.readFileSync(path.join(path.dirname(data), backups[0], layout.dataName, 'lazy/example/init.lua'), 'utf8'), 'damaged plugin');
seed('b'.repeat(24), 'runtime-two');
const upgraded = prepareRuntime(resources, user);
assert.notEqual(upgraded.profileHome, first.profileHome);
assert(fs.existsSync(plugin), 'old runtime remains available');
assert.equal(fs.readFileSync(path.join(upgraded.profileHome, 'lazyvim/data', layout.dataName, 'lazy/example/init.lua'), 'utf8'), 'runtime-two');
assert.equal(fs.readFileSync(config, 'utf8'), 'user keymaps');
assert.equal(fs.readFileSync(upgraded.welcomeFile, 'utf8'), 'user notes');
const recovered = new SessionStore(user);
assert.equal(recovered.settings.zoom, 140);
assert.deepEqual(recovered.candidates()[0].lines, ['unsaved 中文']);
const manifestFile = path.join(resources, 'runtime/manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, arch: 'wrong-architecture' }));
assert.throws(() => prepareRuntime(resources, user), /平台不匹配/);
fs.writeFileSync(manifestFile, JSON.stringify({ ...manifest, files: [...manifest.files, { path: '../escape', sha256: 'a'.repeat(64) }] }));
assert.throws(() => prepareRuntime(resources, user), /无效运行时/);
fs.writeFileSync(manifestFile, JSON.stringify(manifest));
fs.writeFileSync(path.join(resources, 'runtime', layout.nvim), 'corrupt binary');
assert.throws(() => prepareRuntime(resources, user), /缺失或损坏/);
console.log('PASS runtime upgrade/repair: new runtime installed; old runtime, user config, welcome edits, zoom and unsaved recovery retained');
console.log('NOTE this fixture verifies application data handling, not the Windows installer/uninstaller.');
