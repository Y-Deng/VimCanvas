'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { runtimeLayout } = require('./runtime-platform.cjs');
const { atomicJson } = require('./session-store.cjs');

function prepareRuntime(resourceRoot, userRoot, { repair = false } = {}) {
  const root = path.join(resourceRoot, 'runtime');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (manifest.schema !== 1 || !/^[a-f0-9]{16,64}$/.test(manifest.id)) throw new Error('运行时清单版本不兼容');
  if (manifest.platform !== process.platform || manifest.arch !== process.arch) {
    throw new Error(`运行时平台不匹配：${manifest.platform}/${manifest.arch}；当前 ${process.platform}/${process.arch}`);
  }
  const layout = runtimeLayout();
  if (!Array.isArray(manifest.files)) throw new Error('运行时清单缺少文件记录');
  const files = new Map();
  for (const entry of manifest.files) {
    if (typeof entry.path !== 'string' || !entry.path || entry.path.includes('\\') || entry.path.startsWith('/')
        || entry.path.split('/').some(part => !part || part === '.' || part === '..') || !/^[a-f0-9]{64}$/.test(entry.sha256)
        || files.has(entry.path)) throw new Error('无效运行时文件记录');
    files.set(entry.path, entry);
  }
  const critical = [layout.nvim, ...['fd', 'rg', 'fzf', 'lazygit', 'tree-sitter'].map(layout.tool),
    `${layout.plugins}/lazy.nvim/lua/lazy/init.lua`, 'vendor/lazyvim/config/nvim/init.lua'];
  function verify(name) {
    const entry = files.get(name), file = path.join(root, name);
    if (!entry || !fs.existsSync(file) || fs.lstatSync(file).isSymbolicLink()
        || crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== entry.sha256) {
      throw new Error('内置运行时缺失或损坏，请重新安装：' + name);
    }
    if (process.platform !== 'win32' && (entry.mode & 0o111)) fs.accessSync(file, fs.constants.X_OK);
  }
  critical.forEach(verify);
  // Version the runtime data; preserve user config separately across upgrades.
  const profileHome = path.join(userRoot, 'profiles', manifest.id);
  const home = path.join(profileHome, 'lazyvim');
  const seed = path.join(root, 'vendor', 'lazyvim');
  const marker = path.join(home, 'installed.json');
  if (repair || !fs.existsSync(marker)) {
    // Full content verification happens on first seed and explicit repair.
    // Normal launches check critical files, not every plugin on every frame.
    for (const name of files.keys()) verify(name);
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
  if (!fs.existsSync(path.join(home, 'data', layout.dataName, 'lazy/lazy.nvim/lua/lazy/init.lua'))) {
    throw new Error('可写运行时缺少 lazy.nvim，请使用“修复内置运行时”；不会自动联网下载');
  }
  fs.mkdirSync(path.join(home, 'config'), { recursive: true });
  const welcome = path.join(userRoot, 'welcome');
  fs.cpSync(path.join(root, 'examples'), welcome, { recursive: true, force: false });
  // The config is selected explicitly below; XDG config stays in userRoot.
  return { root, profileHome, userConfig, manifest, welcomeFile: path.join(welcome, 'welcome.md') };
}
module.exports = { prepareRuntime };
