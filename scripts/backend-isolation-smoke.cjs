'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { backendProfile } = require('../src/backend-profile.cjs');
const { resolveBackend } = require('../src/backend-launch.cjs');
const root = path.resolve(__dirname, '..');
const scratch = path.join(root, 'work');
fs.mkdirSync(scratch, { recursive: true });
const fixture = fs.mkdtempSync(path.join(scratch, 'isolation-'));
const project = path.join(fixture, 'project');
const host = path.join(fixture, 'fake-host');
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function tree(directory) {
  if (!fs.existsSync(directory)) return {};
  return Object.fromEntries(fs.readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile()).map(entry => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(directory, file), fs.readFileSync(file).toString('base64')];
    }));
}

// All stand-in host files live under work/. Never inspect or edit the real
// user's Neovim configuration in this regression test.
write(path.join(host, 'config/nvim/init.lua'), 'vim.g.host_init = true\n');
write(path.join(host, 'config-dirs/nvim/sysinit.vim'), 'let g:host_sysinit = 1\n');
write(path.join(host, 'config-dirs/nvim/plugin/host.vim'), 'let g:host_plugin = 1\n');
write(path.join(host, 'data-dirs/nvim/site/plugin/host.vim'), 'let g:host_plugin = 1\n');
write(path.join(host, 'state/do-not-change.txt'), 'host state must stay untouched');
write(path.join(host, 'rplugin.vim'), 'let g:host_plugin = 1\n');
const initFile = path.join(project, 'vendor/lazyvim/config/nvim/init.lua');
const inherited = {
  ...process.env, VIMCANVAS_BACKEND: 'native', VIMCANVAS_PROFILE: '', VIMCANVAS_NVIM: '',
  NVIM_APPNAME: 'host-app', NVIM: 'parent-rpc', NVIM_LISTEN_ADDRESS: 'parent-listener',
  NVIM_LOG_FILE: path.join(host, 'host.log'), NVIM_RPLUGIN_MANIFEST: path.join(host, 'rplugin.vim'),
  XDG_CONFIG_HOME: path.join(host, 'config'), XDG_DATA_HOME: path.join(host, 'data'),
  XDG_CACHE_HOME: path.join(host, 'cache'), XDG_STATE_HOME: path.join(host, 'state'),
  XDG_CONFIG_DIRS: path.join(host, 'config-dirs'), XDG_DATA_DIRS: path.join(host, 'data-dirs'),
  VIM: host, VIMRUNTIME: path.join(host, 'runtime'), VIMINIT: 'let g:host_env = 1',
  EXINIT: 'let g:host_env = 1', MYVIMRC: path.join(host, 'config/nvim/init.lua'),
  LUA_PATH: path.join(host, '?.lua'), LUA_CPATH: path.join(host, '?.dll'),
  LUA_INIT: 'error("host Lua initialization ran")', LUA_PATH_5_1: 'host-path',
};
const parentBefore = { ...inherited };
const options = { root: project };

assert.throws(() => resolveBackend(inherited, options), /restore-lazyvim-config/);
write(initFile, 'vim.g.isolated_init = true\n');
assert.throws(() => resolveBackend(inherited, options), /项目内 Neovim 缺失/);
const bundled = path.join(project, process.platform === 'win32'
  ? 'vendor/nvim/nvim-win64/bin/nvim.exe' : 'vendor/nvim/bin/nvim');
write(bundled, 'placeholder; selection test only');
const selected = resolveBackend(inherited, options);
assert.equal(selected.command, bundled);
assert.equal(selected.profile.name, 'lazyvim');
assert.deepEqual(selected.profile.args, ['-u', initFile]);
assert.deepEqual(inherited, parentBefore, 'parent environment was mutated');
const legacyAlias = resolveBackend({ ...process.env, LAZYWEB_PROFILE: 'clean', LAZYWEB_BACKEND: 'native',
  LAZYWEB_NVIM: 'legacy-explicit-nvim' }, { root: fixture });
assert.equal(legacyAlias.profile.name, 'clean');
assert.equal(legacyAlias.command, 'legacy-explicit-nvim');
const mixed = backendProfile({ ...inherited, VimRuntime: 'host', xdg_CONFIG_dirs: 'host' }, 'native', options);
assert.equal(mixed.env.VimRuntime, undefined);
assert.equal(mixed.env.xdg_CONFIG_dirs, undefined);
assert.equal(selected.profile.env.NVIM, undefined);
assert.equal(selected.profile.env.NVIM_LISTEN_ADDRESS, undefined);
assert.equal(selected.profile.env.LUA_PATH_5_1, undefined);
assert.equal(selected.profile.env.NVIM_LOG_FILE, undefined);
assert.equal(selected.profile.env.NVIM_RPLUGIN_MANIFEST, undefined);
const custom = resolveBackend({ ...inherited, VIMCANVAS_NVIM: 'explicit-custom-nvim' }, options);
assert.equal(custom.command, 'explicit-custom-nvim');
assert.equal(custom.profile.name, 'lazyvim');
const user = resolveBackend({ ...inherited, VIMCANVAS_PROFILE: 'user' }, options);
assert.equal(user.command, process.platform === 'win32' ? 'nvim.exe' : 'nvim');
assert.equal(user.profile.env.VIMINIT, inherited.VIMINIT);
assert.equal(user.profile.env.XDG_CONFIG_HOME, inherited.XDG_CONFIG_HOME);
assert.deepEqual(user.profile.args, []);
assert.equal(backendProfile({ ...inherited, VIMCANVAS_PROFILE: 'clean' }, 'native', { root: fixture }).name, 'clean');
assert.throws(() => resolveBackend({ ...inherited, VIMCANVAS_BACKEND: 'wsl' }, options), /VIMCANVAS_PROFILE=user/);
const wsl = resolveBackend({ ...inherited, VIMCANVAS_BACKEND: 'wsl', VIMCANVAS_PROFILE: 'user', VIMCANVAS_WSL_DISTRO: 'Ubuntu' }, options);
assert.deepEqual(wsl.prefixArgs, ['-d', 'Ubuntu', '--exec', 'nvim']);
assert.throws(() => resolveBackend({ ...inherited, VIMCANVAS_PROFILE: 'typo' }, options), /Unknown VIMCANVAS_PROFILE/);
assert.throws(() => resolveBackend({ ...inherited, VIMCANVAS_BACKEND: 'typo' }, options), /Unknown VIMCANVAS_BACKEND/);
console.log('PASS selection: fail closed, explicit user/WSL/custom modes, parent env unchanged');

const brokenCheck = spawnSync(process.execPath, [path.join(root, 'scripts/check-demo.cjs')], {
  env: { ...process.env, VIMCANVAS_BACKEND: 'native', VIMCANVAS_PROFILE: 'clean',
    VIMCANVAS_NVIM: path.join(fixture, 'missing-nvim') },
  cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000,
});
assert.ifError(brokenCheck.error);
assert.equal(brokenCheck.status, 1, brokenCheck.stdout);
assert(brokenCheck.stdout.includes('[FAIL] Neovim executable'), brokenCheck.stdout);
assert(!brokenCheck.stdout.includes('[OK] Neovim executable'));
console.log('PASS diagnostics: a broken explicit executable fails without fallback');

// The real executable is used only with our synthetic config, then later with
// the production LazyVim profile by the existing protocol tests.
const executable = resolveBackend({ ...process.env, VIMCANVAS_BACKEND: 'native', VIMCANVAS_PROFILE: 'clean' }).command;
const before = tree(host);
function probe(name, base) {
  const spec = resolveBackend({ ...base, VIMCANVAS_NVIM: executable }, options);
  const report = path.join(fixture, `${name}.json`);
  const lua = `local result = { config = vim.fn.stdpath('config'), data = vim.fn.stdpath('data'),
    cache = vim.fn.stdpath('cache'), state = vim.fn.stdpath('state'), log = vim.fn.stdpath('log'),
    config_dirs = vim.fn.stdpath('config_dirs'), data_dirs = vim.fn.stdpath('data_dirs'),
    rtp = vim.opt.runtimepath:get(), packpath = vim.opt.packpath:get(),
    isolated = vim.g.isolated_init == true, host = vim.g.host_init == true,
    injected = vim.g.host_env == 1 or vim.g.host_sysinit == 1 or vim.g.host_plugin == 1 }
    vim.fn.writefile({vim.json.encode(result)}, vim.env.VIMCANVAS_ISOLATION_REPORT)`;
  const result = spawnSync(spec.command, [...spec.profile.args, '--headless', '-n', '+lua ' + lua, '+qa!'], {
    env: { ...spec.profile.env, VIMCANVAS_ISOLATION_REPORT: report }, cwd: fixture,
    windowsHide: true, encoding: 'utf8', timeout: 15000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert(!/Error detected|E\d+:/.test(result.stderr), result.stderr);
  return JSON.parse(fs.readFileSync(report, 'utf8'));
}
for (const name of ['lazyvim', 'clean']) {
  const result = probe(name, { ...inherited, VIMCANVAS_PROFILE: name });
  assert.equal(result.isolated, name === 'lazyvim');
  assert.equal(result.host, false);
  assert.equal(result.injected, false);
  const profileHome = path.join(project, 'vendor', name).replaceAll('\\', '/').toLowerCase() + '/';
  for (const kind of ['config', 'data', 'cache', 'state', 'log']) {
    assert(result[kind].replaceAll('\\', '/').toLowerCase().startsWith(profileHome), `${kind}: ${result[kind]}`);
  }
  assert(!JSON.stringify(result).replaceAll('\\\\', '/').toLowerCase().includes('fake-host'), JSON.stringify(result));
  assert.deepEqual(tree(host), before, 'host configuration/state changed during isolated startup');
  console.log(`PASS real Neovim: ${name} config/data/cache/state and runtime/plugin paths are isolated`);
}
const userBase = { ...inherited, VIMCANVAS_PROFILE: 'user', NVIM_APPNAME: 'nvim' };
for (const key of ['VIM', 'VIMRUNTIME', 'VIMINIT', 'EXINIT', 'MYVIMRC', 'LUA_PATH', 'LUA_CPATH', 'LUA_INIT', 'LUA_PATH_5_1']) delete userBase[key];
const result = probe('user', userBase);
assert.equal(result.host, true, 'explicit user mode did not load the stand-in host init');
assert.equal(result.isolated, false);
assert(result.config.includes('fake-host'));
console.log('PASS real Neovim: explicit user mode loads the chosen host configuration');
console.log(`Reports and synthetic fixtures: ${fixture}`);
