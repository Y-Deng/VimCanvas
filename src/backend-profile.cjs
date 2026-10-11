'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');

function backendProfile(base = process.env, backend = 'native') {
  const home = path.join(root, 'vendor', 'lazyvim');
  const installed = fs.existsSync(path.join(home, 'config', 'nvim', 'init.lua'));
  const name = backend === 'wsl' ? 'user' : (base.LAZYWEB_PROFILE || (installed ? 'lazyvim' : 'user'));
  if (!['lazyvim', 'user', 'clean'].includes(name)) throw new Error('Unknown LAZYWEB_PROFILE: ' + name);
  if (name === 'lazyvim' && !installed) throw new Error('Isolated LazyVim profile is missing: vendor/lazyvim/config/nvim/init.lua');
  const env = { ...base, NVIM_LISTEN_ADDRESS: '' };
  if (name === 'lazyvim') {
    Object.assign(env, {
      XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data'),
      XDG_STATE_HOME: path.join(home, 'state'), XDG_CACHE_HOME: path.join(home, 'cache'),
      NVIM_APPNAME: 'nvim',
    });
    const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
    const dirs = [path.join(root, 'vendor', 'tools', 'bin')];
    if (process.platform === 'win32') {
      // Per-process setting only; never change the user's global Git config.
      const count = Number(env.GIT_CONFIG_COUNT || 0);
      env.GIT_CONFIG_COUNT = String(count + 1);
      env[`GIT_CONFIG_KEY_${count}`] = 'core.longpaths';
      env[`GIT_CONFIG_VALUE_${count}`] = 'true';
      if (fs.existsSync('C:/Program Files/LLVM/bin/clang.exe')) {
        dirs.push('C:/Program Files/LLVM/bin');
        env.CC ||= 'clang';
      }
    }
    env[pathKey] = [...dirs, env[pathKey] || ''].join(path.delimiter);
  }
  return { name, env, args: name === 'clean' ? ['--clean'] : [], home };
}
module.exports = { backendProfile };
