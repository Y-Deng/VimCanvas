'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, 'vendor', 'electron-cache');
const temp = path.join(root, 'vendor', 'electron-tmp');
fs.mkdirSync(cache, { recursive: true });
fs.mkdirSync(temp, { recursive: true });

const cli = path.join(root, 'node_modules', 'electron', 'cli.js');
const args = process.argv.slice(2);
const packagedBinary = process.platform === 'win32'
  ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  : path.join(root, 'node_modules', 'electron', 'dist', 'electron');
const hasPackagedBinary = fs.existsSync(packagedBinary);
const command = hasPackagedBinary ? packagedBinary : process.execPath;
const commandArgs = hasPackagedBinary ? args : [cli, ...args];
const child = spawn(command, commandArgs, {
  cwd: root,
  env: {
    ...process.env,
    electron_config_cache: cache,
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
  },
  stdio: 'inherit',
  windowsHide: false,
});

child.on('error', (error) => {
  console.error(`Failed to start Electron: ${error.message}`);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
