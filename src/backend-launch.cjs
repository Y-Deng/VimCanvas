'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { backendProfile } = require('./backend-profile.cjs');
const { clearLaunchEnvironment, compatibleEnvironment } = require('./brand-compat.cjs');
const root = path.resolve(__dirname, '..');

// Shared by the GUI, CLI and diagnostics: a failed selection never falls back
// to a different executable or profile behind the user's back.
function resolveBackend(base = process.env, options = {}) {
  base = compatibleEnvironment(base);
  const projectRoot = options.root || root;
  const platform = options.platform || process.platform;
  const backend = (base.VIMCANVAS_BACKEND || 'native').toLowerCase();
  if (!['native', 'wsl'].includes(backend)) throw new Error('Unknown VIMCANVAS_BACKEND: ' + backend);
  const profile = backendProfile(base, backend, options);
  if (backend === 'wsl') {
    const prefixArgs = base.VIMCANVAS_WSL_DISTRO ? ['-d', base.VIMCANVAS_WSL_DISTRO] : [];
    return { backend, profile, command: 'wsl.exe', prefixArgs: [...prefixArgs, '--exec', base.VIMCANVAS_NVIM || 'nvim'] };
  }
  let command = base.VIMCANVAS_NVIM;
  if (!command && profile.name === 'user') command = platform === 'win32' ? 'nvim.exe' : 'nvim';
  if (!command) {
    const candidates = platform === 'win32'
      ? ['vendor/nvim/nvim-win64/bin/nvim.exe', 'vendor/nvim/bin/nvim.exe']
      : ['vendor/nvim/bin/nvim'];
    command = candidates.map(file => path.join(projectRoot, file)).find(file => {
      try { return fs.statSync(file).isFile(); } catch { return false; }
    });
    if (!command) {
      throw new Error('项目内 Neovim 缺失。Windows 请运行 powershell -ExecutionPolicy Bypass -File scripts/install-nvim.ps1。'
        + '\n其他平台请将运行时放入 vendor/nvim，或通过 VIMCANVAS_NVIM 显式指定可执行文件。'
        + '\n不会自动使用 PATH 中的 Neovim；使用系统程序和用户配置须显式设置 VIMCANVAS_PROFILE=user。');
    }
  }
  return { backend, profile, command, prefixArgs: [] };
}

function isolatedLaunchEnv(base = process.env) {
  const env = clearLaunchEnvironment(base);
  return { ...env, VIMCANVAS_PROFILE: 'lazyvim', VIMCANVAS_BACKEND: 'native' };
}

function backendStartError(error, spec) {
  if (error.code !== 'ENOENT') return error;
  const systemMode = spec.backend === 'native' && spec.profile.name === 'user';
  const advice = systemMode
    ? '当前选择了系统 Neovim 模式，但未能找到或启动所选程序。\n日常使用请改用 START_DEMO.cmd（项目内置隔离环境）。\n若要使用系统配置，请先将 Neovim 加入 PATH，或用 VIMCANVAS_NVIM 指定完整路径。'
    : '未能找到或启动所选 Neovim。请检查 VIMCANVAS_NVIM 或项目运行时；默认入口为 START_DEMO.cmd。';
  const result = new Error(`${advice}\n\n启动程序：${spec.command}\n原始错误：${error.message}`, { cause: error });
  result.code = error.code;
  result.canUseIsolated = systemMode;
  return result;
}

module.exports = { resolveBackend, isolatedLaunchEnv, backendStartError };
