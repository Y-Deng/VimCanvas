'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const plugins = path.join(root, require('../src/runtime-platform.cjs').runtimeLayout().plugins);
const pins = require('../config/lazyvim/lazy-lock.json');
const sources = require('../config/plugin-sources.json');
function git(args, cwd) {
  const result = spawnSync('git', ['-c', 'core.longpaths=true', ...args], { cwd, stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw new Error('Git failed: ' + args.join(' '));
}
fs.mkdirSync(plugins, { recursive: true });
for (const [name, pin] of Object.entries(pins)) {
  const directory = path.join(plugins, name);
  if (fs.existsSync(directory)) {
    const revision = spawnSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true });
    if (revision.stdout.trim() !== pin.commit) throw new Error(name + ': existing checkout differs; no files overwritten');
    const dirty = spawnSync('git', ['-C', directory, 'status', '--porcelain', '--untracked-files=all'], { encoding: 'utf8' });
    if (dirty.status !== 0 || dirty.stdout.trim()) throw new Error(name + ': existing checkout has local changes; no files overwritten');
    continue;
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(sources[name])) throw new Error('Unknown plugin source: ' + name);
  fs.mkdirSync(directory);
  git(['init'], directory);
  git(['remote', 'add', 'origin', `https://github.com/${sources[name]}.git`], directory);
  git(['fetch', '--depth', '1', 'origin', pin.commit], directory);
  git(['checkout', '--detach', pin.commit], directory);
}
console.log('Pinned plugin source checkouts ready; existing user configuration unchanged.');
