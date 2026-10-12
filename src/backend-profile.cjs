'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { compatibleEnvironment } = require('./brand-compat.cjs');
const root = path.resolve(__dirname, '..');

function backendProfile(base = process.env, backend = 'native', options = {}) {
  base = compatibleEnvironment(base);
  const projectRoot = options.root || root;
  const platform = options.platform || process.platform;
  const name = base.VIMCANVAS_PROFILE || 'lazyvim';
  if (!['lazyvim', 'user', 'clean'].includes(name)) throw new Error('Unknown VIMCANVAS_PROFILE: ' + name);
  if (backend === 'wsl' && name !== 'user') {
    throw new Error('WSL 后端尚不提供项目隔离环境。若要使用 WSL 中的用户配置，请显式设置 VIMCANVAS_PROFILE=user。');
  }
  // Keep the existing LazyVim directory so installed plugins need no migration.
  // The clean troubleshooting profile gets its own state and cache as well.
  const home = options.profileHome
    ? path.join(options.profileHome, name === 'clean' ? 'clean' : 'lazyvim')
    : path.join(projectRoot, 'vendor', name === 'clean' ? 'clean' : 'lazyvim');
  const configRoot = options.userConfig ? path.dirname(options.userConfig) : path.join(home, 'config');
  const initFile = path.join(configRoot, 'nvim', 'init.lua');
  if (name === 'lazyvim' && !fs.existsSync(initFile)) {
    throw new Error('项目隔离的 LazyVim 配置缺失：' + initFile
      + '\n请运行 node scripts/restore-lazyvim-config.cjs 恢复配置，再运行 npm run lazyvim -- --headless "+Lazy! restore" +qa 安装插件。'
      + '\n不会自动加载宿主机配置；已有配置目录不完整时，恢复脚本会保留它并报告差异。');
  }
  const env = { ...base };
  // Do not inherit a parent Neovim's RPC endpoint, even in explicit user mode.
  const injected = /^(?:VIM|VIMRUNTIME|VIMINIT|EXINIT|GVIMINIT|MYVIMRC|NVIM_(?:APPNAME|LOG_FILE|RPLUGIN_MANIFEST)|XDG_(?:CONFIG|DATA|CACHE|STATE)_HOME|XDG_(?:CONFIG|DATA)_DIRS|LUA_(?:PATH|CPATH|INIT)(?:_\d+_\d+)?)$/i;
  for (const key of Object.keys(env)) {
    if (/^(NVIM|NVIM_LISTEN_ADDRESS)$/i.test(key) || (name !== 'user' && injected.test(key))) delete env[key];
  }
  if (name !== 'user') {
    Object.assign(env, {
      XDG_CONFIG_HOME: configRoot, XDG_DATA_HOME: path.join(home, 'data'),
      XDG_STATE_HOME: path.join(home, 'state'), XDG_CACHE_HOME: path.join(home, 'cache'),
      XDG_CONFIG_DIRS: path.join(home, 'config-dirs'), XDG_DATA_DIRS: path.join(home, 'data-dirs'),
      NVIM_APPNAME: 'nvim',
    });
  }
  if (name === 'lazyvim') {
    const pathKey = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'PATH';
    const dirs = [path.join(projectRoot, 'vendor', 'tools', 'bin')];
    if (platform === 'win32') {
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
  const args = name === 'clean' ? ['--clean'] : name === 'lazyvim' ? ['-u', initFile] : [];
  return { name, env, args, home };
}
module.exports = { backendProfile };
