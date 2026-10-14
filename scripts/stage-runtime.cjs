'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const work = path.join(root, 'work');
fs.mkdirSync(work, { recursive: true });
const stage = fs.mkdtempSync(path.join(work, 'runtime-stage-'));
const pluginRoot = path.join(root, 'vendor/lazyvim/data/nvim-data/lazy');
const locked = require('../config/lazyvim/lazy-lock.json');
const sourceManifest = { schema: 1, platform: process.platform, arch: process.arch, nvim: '0.12.6', plugins: {}, files: [] };
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('当前离线发行包仅支持 Windows x64');
const binary = path.join(root, 'vendor/nvim/nvim-win64/bin/nvim.exe');
const version = spawnSync(binary, ['--version'], { encoding: 'utf8', windowsHide: true });
if (version.status !== 0 || !version.stdout.startsWith('NVIM v0.12.6')) throw new Error('需要锁定的 Neovim 0.12.6');
function copy(source, destination) {
  fs.cpSync(path.join(root, source), path.join(stage, destination), { recursive: true, dereference: true,
    filter: p => !p.split(path.sep).some(part => ['.git', '.github', 'node_modules'].includes(part)) && !/\.(?:log|swp|swo|zip|gz)$/i.test(p) });
}
for (const [name, pin] of Object.entries(locked)) {
  const directory = path.join(pluginRoot, name);
  const revision = spawnSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true });
  if (revision.status !== 0 || revision.stdout.trim() !== pin.commit) throw new Error(`插件 ${name} 不符合 lazy-lock.json；请先运行 Lazy restore`);
  const dirty = spawnSync('git', ['-c', 'core.longpaths=true', '-C', directory, 'diff', '--quiet', 'HEAD', '--'], { windowsHide: true });
  if (dirty.status !== 0) throw new Error(`插件 ${name} 有本地修改；发布前需单独审核`);
  sourceManifest.plugins[name] = pin.commit;
  copy(`vendor/lazyvim/data/nvim-data/lazy/${name}`, `vendor/lazyvim/data/nvim-data/lazy/${name}`);
}
copy('vendor/nvim/nvim-win64', 'vendor/nvim/nvim-win64');
copy('config/lazyvim', 'vendor/lazyvim/config/nvim');
copy('examples', 'examples');
copy('vendor/tools', 'vendor/tools');
copy('config/licenses', 'vendor/tools/licenses');
// Do not distribute the developer's optional site cache. Treesitter query
// junctions may point to an old absolute project path, and downloaded parsers
// are not pinned by lazy-lock.json. A clean CI machine has no such cache.
// Neovim's pinned release already provides C/Lua/Markdown/query/Vim parsers;
// the pinned Treesitter plugin provides its query sources. Extra language
// parsers are an explicit user choice, never a hidden first-run download.
sourceManifest.parserPolicy = 'neovim-bundled-only; no developer site cache';
// LSP downloads remain optional. Core editing and preview never require Mason.
function walk(directory, relative = '') {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name), name = path.join(relative, entry.name).replaceAll('\\', '/');
    if (entry.isDirectory()) walk(file, name);
    else if (entry.isFile()) sourceManifest.files.push({ path: name, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), bytes: fs.statSync(file).size });
    else throw new Error('运行时包含不支持的链接：' + file);
  }
}
walk(stage);
sourceManifest.id = crypto.createHash('sha256').update(JSON.stringify(sourceManifest)).digest('hex').slice(0, 24);
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(sourceManifest, null, 2));
const destination = path.join(work, 'release-runtime');
if (fs.existsSync(destination)) fs.renameSync(destination, destination + '-previous-' + Date.now());
fs.renameSync(stage, destination);
require('./third-party-notices.cjs');
require('./license-inventory.cjs');
console.log(`Staged offline runtime ${sourceManifest.id}: ${sourceManifest.files.length} files; ${Object.keys(locked).length} pinned plugins`);
