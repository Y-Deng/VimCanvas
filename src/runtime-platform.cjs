'use strict';
const path = require('node:path');

function runtimeLayout(platform = process.platform, arch = process.arch) {
  if (!((platform === 'win32' && arch === 'x64') || (platform === 'darwin' && ['arm64', 'x64'].includes(arch)))) {
    throw new Error(`Unsupported runtime target: ${platform}/${arch}; use a native Windows x64 or macOS arm64/x64 host`);
  }
  const windows = platform === 'win32';
  const dataName = windows ? 'nvim-data' : 'nvim';
  const nvimRoot = windows ? 'vendor/nvim/nvim-win64' : 'vendor/nvim';
  return {
    platform, arch, dataName, nvimRoot,
    plugins: `vendor/lazyvim/data/${dataName}/lazy`,
    nvim: `${nvimRoot}/bin/nvim${windows ? '.exe' : ''}`,
    tool: name => `vendor/tools/bin/${name}${windows ? '.exe' : ''}`,
    electron: windows ? 'electron.exe' : 'Electron.app/Contents/MacOS/Electron',
    os: windows ? 'win' : 'mac',
    unpacked: windows ? 'win-unpacked' : (arch === 'arm64' ? 'mac-arm64' : 'mac'),
  };
}

function electronExecutable(root, platform = process.platform) {
  const entry = platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron'
    : platform === 'win32' ? 'electron.exe' : 'electron';
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  return pathApi.join(root, 'node_modules/electron/dist', entry);
}

module.exports = { runtimeLayout, electronExecutable };

