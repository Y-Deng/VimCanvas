'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { resolveBackend } = require('../src/backend-launch.cjs');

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

try {
  const spec = resolveBackend();
  const { profile } = spec;
  check('Backend profile', true, `${profile.name}${profile.name === 'user' ? ' (explicit host configuration)' : ' (isolated)'}`);
  const result = spawnSync(spec.command, [...spec.prefixArgs, '--version'], {
    encoding: 'utf8', windowsHide: true, env: profile.env, timeout: 10000,
  });
  check('Neovim executable', !result.error && result.status === 0,
    `${spec.command}: ${result.error?.message || (result.stdout || result.stderr || '').split(/\r?\n/)[0]}`);
  if (profile.name === 'lazyvim') {
    const pluginRoot = path.join(profile.home, 'data', process.platform === 'win32' ? 'nvim-data' : 'nvim', 'lazy');
    const versionFile = path.join(pluginRoot, 'LazyVim/lua/lazyvim/config/init.lua');
    const lazyVersion = fs.existsSync(versionFile) && fs.readFileSync(versionFile, 'utf8').match(/M.version = "([^"]+)"/)?.[1];
    check('LazyVim profile', Boolean(lazyVersion), `${lazyVersion || 'missing'}; isolated config: ${path.join(profile.home, 'config/nvim')}`);
    const lock = JSON.parse(fs.readFileSync(path.join(profile.home, 'config/nvim/lazy-lock.json'), 'utf8'));
    const missingPlugins = Object.keys(lock).filter(name => !fs.existsSync(path.join(pluginRoot, name, '.git')));
    check('LazyVim plugins', missingPlugins.length === 0, `${Object.keys(lock).length - missingPlugins.length}/${Object.keys(lock).length} locked plugins present${missingPlugins.length ? '; missing: ' + missingPlugins.join(', ') : ''}`);
  } else if (profile.name === 'user') {
    console.log('[INFO] Host configuration is explicitly selected; LazyVim compatibility is not verified here.');
  }
} catch (error) {
  check('Backend environment', false, error.message);
}

const failed = checks.filter((item) => !item.passed);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
process.exitCode = failed.length === 0 ? 0 : 1;
