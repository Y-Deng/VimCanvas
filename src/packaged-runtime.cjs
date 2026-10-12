'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { atomicJson } = require('./session-store.cjs');

function prepareRuntime(resourceRoot, userRoot, { repair = false } = {}) {
  const root = path.join(resourceRoot, 'runtime');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.schema !== 1 || !/^[a-f0-9]{16,64}$/.test(manifest.id)) throw new Error('运行时清单版本不兼容');
  // Version the runtime data; preserve user config separately across upgrades.
  const profileHome = path.join(userRoot, 'profiles', manifest.id);
  const home = path.join(profileHome, 'lazyvim');
  const seed = path.join(root, 'vendor', 'lazyvim');
  const marker = path.join(home, 'installed.json');
  if (repair || !fs.existsSync(marker)) {
    fs.mkdirSync(home, { recursive: true });
    const incoming = path.join(home, 'data-incoming-' + Date.now());
    fs.cpSync(path.join(seed, 'data'), incoming, { recursive: true });
    const data = path.join(home, 'data');
    const backup = data + '-before-repair-' + Date.now();
    if (fs.existsSync(data)) fs.renameSync(data, backup);
    try { fs.renameSync(incoming, data); }
    catch (error) { if (fs.existsSync(backup)) fs.renameSync(backup, data); throw error; }
    atomicJson(marker, { id: manifest.id });
  }
  const userConfig = path.join(userRoot, 'config', 'nvim');
  // Only add missing files. Upgrades cannot silently replace keymaps/options.
  fs.cpSync(path.join(seed, 'config', 'nvim'), userConfig, { recursive: true, force: false });
  fs.mkdirSync(path.join(home, 'config'), { recursive: true });
  const welcome = path.join(userRoot, 'welcome');
  fs.cpSync(path.join(root, 'examples'), welcome, { recursive: true, force: false });
  // The config is selected explicitly below; XDG config stays in userRoot.
  return { root, profileHome, userConfig, manifest, welcomeFile: path.join(welcome, 'welcome.md') };
}
module.exports = { prepareRuntime };
