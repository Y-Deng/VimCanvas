'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const { shouldCopyRuntimePath, validateRuntimePaths } = require('../src/runtime-copy-filter.cjs');
const work = path.join(root, 'work');
fs.mkdirSync(work, { recursive: true });
const stage = fs.mkdtempSync(path.join(work, 'runtime-stage-'));
const pluginRoot = path.join(root, layout.plugins);
const locked = require('../config/lazyvim/lazy-lock.json');
const sourceManifest = { schema: 1, platform: process.platform, arch: process.arch, nvim: '0.12.6', plugins: {}, files: [] };
if (layout.platform === 'darwin') {
  for (const [name, asset] of Object.entries(require('../config/runtime-downloads.cjs')[`darwin-${layout.arch}`])) {
    const source = path.join(root, name === 'nvim' ? layout.nvimRoot : `vendor/tools/${name}`);
    const receipt = JSON.parse(fs.readFileSync(path.join(source, 'download.json'), 'utf8'));
    if (receipt.sha256 !== asset.sha256 || receipt.arch !== layout.arch || !receipt.files?.length) throw new Error('Wrong download receipt: ' + name);
    for (const file of receipt.files) {
      const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(source, file.path))).digest('hex');
      if (actual !== file.sha256) throw new Error(`Downloaded runtime modified: ${name}/${file.path}`);
    }
    if (name !== 'nvim' && !fs.readFileSync(path.join(source, name)).equals(fs.readFileSync(path.join(root, layout.tool(name))))) {
      throw new Error('Tool bin copy differs from its verified source: ' + name);
    }
  }
}
const binary = path.join(root, layout.nvim);
const version = spawnSync(binary, ['--version'], { encoding: 'utf8', windowsHide: true });
if (version.status !== 0 || !version.stdout.startsWith('NVIM v0.12.6')) throw new Error('需要锁定的 Neovim 0.12.6');
function copy(source, destination, { plugin = false } = {}) {
  const sourceRoot = fs.realpathSync(path.join(root, source));
  function checkLinks(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (['.git', '.github', 'node_modules'].includes(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        const relative = path.relative(sourceRoot, fs.realpathSync(file));
        if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('External runtime symlink: ' + file);
      } else if (entry.isDirectory()) checkLinks(file);
    }
  }
  checkLinks(sourceRoot);
  fs.cpSync(path.join(root, source), path.join(stage, destination), { recursive: true, dereference: true,
    filter: candidate => shouldCopyRuntimePath(sourceRoot, candidate, { plugin }) });
}
for (const [name, pin] of Object.entries(locked)) {
  const directory = path.join(pluginRoot, name);
  const revision = spawnSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true });
  if (revision.status !== 0 || revision.stdout.trim() !== pin.commit) throw new Error(`插件 ${name} 不符合 lazy-lock.json；请检查并运行 node scripts/bootstrap-pinned-plugins.cjs 恢复锁定源码`);
  const dirty = spawnSync('git', ['-c', 'core.longpaths=true', '-C', directory, 'diff', '--quiet', 'HEAD', '--'], { windowsHide: true });
  if (dirty.status !== 0) throw new Error(`插件 ${name} 有本地修改；发布前需单独审核`);
  const untracked = spawnSync('git', ['-C', directory, 'ls-files', '--others', '--exclude-standard'], { encoding: 'utf8' });
  if (untracked.status !== 0 || untracked.stdout.trim()) throw new Error(`插件 ${name} 有未跟踪文件；发布前需单独审核`);
  sourceManifest.plugins[name] = pin.commit;
  copy(`${layout.plugins}/${name}`, `${layout.plugins}/${name}`, { plugin: true });
}
copy(layout.nvimRoot, layout.nvimRoot);
copy('config/lazyvim', 'vendor/lazyvim/config/nvim');
copy('examples', 'examples');
if (process.platform === 'win32') copy('vendor/tools', 'vendor/tools');
else {
  copy('vendor/tools/bin', 'vendor/tools/bin');
  for (const name of ['fd', 'rg', 'fzf', 'lazygit', 'tree-sitter']) {
    const directory = path.join(root, 'vendor/tools', name);
    for (const file of fs.readdirSync(directory).filter(file => /^(LICENSE|LICENCE|COPYING|NOTICE|download\.json)/i.test(file))) {
      const destination = path.join(stage, 'vendor/tools', name, file);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(path.join(directory, file), destination);
    }
  }
}
copy('config/licenses', 'vendor/tools/licenses');
if (process.platform === 'darwin') {
  // Sign native runtime bytes BEFORE recording hashes. The app signer excludes
  // this directory, so manifests describe the bytes that actually ship.
  sourceManifest.nativeBinaries = require('./native-runtime.cjs').inspectNativeRuntime(stage, layout.arch, { sign: true });
  sourceManifest.signing = 'ad-hoc; not notarized';
  for (const executable of [layout.nvim, ...['fd', 'rg', 'fzf', 'lazygit', 'tree-sitter'].map(layout.tool)]) {
    fs.accessSync(path.join(stage, executable), fs.constants.X_OK);
  }
}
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
    else if (entry.isFile()) sourceManifest.files.push({ path: name, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), bytes: fs.statSync(file).size, mode: fs.statSync(file).mode & 0o777 });
    else throw new Error('运行时包含不支持的链接：' + file);
  }
}
walk(stage);
validateRuntimePaths(sourceManifest.files, process.platform);
sourceManifest.id = crypto.createHash('sha256').update(JSON.stringify(sourceManifest)).digest('hex').slice(0, 24);
fs.writeFileSync(path.join(stage, 'manifest.json'), JSON.stringify(sourceManifest, null, 2));
const destination = path.join(work, 'release-runtime');
if (fs.existsSync(destination)) fs.renameSync(destination, destination + '-previous-' + Date.now());
fs.renameSync(stage, destination);
require('./third-party-notices.cjs');
require('./license-inventory.cjs');
console.log(`Staged offline runtime ${sourceManifest.id}: ${sourceManifest.files.length} files; ${Object.keys(locked).length} pinned plugins`);

