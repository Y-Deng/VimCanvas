'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { backendProfile } = require('../src/backend-profile.cjs');

const root = path.resolve(__dirname, '..');
const checks = [];

function check(name, passed, detail) {
  checks.push({ name, passed, detail });
  console.log(`${passed ? '[OK]' : '[FAIL]'} ${name}: ${detail}`);
}

const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
check('Node.js', nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 12), `${process.version} (requires >=22.12)`);
const electronPackage = fs.existsSync(path.join(root, 'node_modules', 'electron'));
const electronBinary = process.platform !== 'win32'
  || fs.existsSync(path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe'));
check('Electron dependency', electronPackage && electronBinary,
  electronPackage && electronBinary ? 'package and runtime are installed' : 'runtime missing; npm start will install it into the project-local cache');
check('Renderer bundle', fs.existsSync(path.join(root, 'renderer', 'bundle.js')), 'renderer/bundle.js');
check('Example buffer', fs.existsSync(path.join(root, 'examples', 'welcome.md')), 'examples/welcome.md');

const candidates = [
  process.env.LAZYWEB_NVIM,
  path.join(root, 'vendor', 'nvim', 'nvim-win64', 'bin', 'nvim.exe'),
  path.join(root, 'vendor', 'nvim', 'bin', 'nvim.exe'),
  process.platform === 'win32' ? 'nvim.exe' : 'nvim',
].filter(Boolean);

let nvimResult = null;
let nvimCommand = null;
for (const candidate of candidates) {
  const result = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true });
  if (!result.error && result.status === 0) {
    nvimResult = result;
    nvimCommand = candidate;
    break;
  }
}
check('Neovim executable', Boolean(nvimResult), nvimResult
  ? `${nvimCommand} — ${nvimResult.stdout.split(/\r?\n/)[0]}`
  : 'not found; on Windows run scripts/install-nvim.ps1');

const profile = backendProfile();
if (profile.name === 'lazyvim') {
  const pluginRoot = path.join(profile.home, 'data', process.platform === 'win32' ? 'nvim-data' : 'nvim', 'lazy');
  const versionFile = path.join(pluginRoot, 'LazyVim/lua/lazyvim/config/init.lua');
  const lazyVersion = fs.existsSync(versionFile) && fs.readFileSync(versionFile, 'utf8').match(/M.version = "([^"]+)"/)?.[1];
  check('LazyVim profile', Boolean(lazyVersion), `${lazyVersion || 'missing'}; isolated config: ${path.join(profile.home, 'config/nvim')}`);
  const lock = JSON.parse(fs.readFileSync(path.join(profile.home, 'config/nvim/lazy-lock.json'), 'utf8'));
  const missingPlugins = Object.keys(lock).filter(name => !fs.existsSync(path.join(pluginRoot, name, '.git')));
  check('LazyVim plugins', missingPlugins.length === 0, `${Object.keys(lock).length - missingPlugins.length}/${Object.keys(lock).length} locked plugins present${missingPlugins.length ? '; missing: ' + missingPlugins.join(', ') : ''}`);
}
console.log(`[INFO] Selected backend profile: ${profile.name}`);

const failed = checks.filter((item) => !item.passed);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
process.exitCode = failed.length === 0 ? 0 : 1;
