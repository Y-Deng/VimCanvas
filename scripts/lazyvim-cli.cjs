'use strict';
const path = require('node:path');
const { spawn } = require('node:child_process');
const { backendProfile } = require('../src/backend-profile.cjs');
const root = path.resolve(__dirname, '..');
const profile = backendProfile({ ...process.env, LAZYWEB_PROFILE: 'lazyvim' });
const command = process.env.LAZYWEB_NVIM || (process.platform === 'win32'
  ? path.join(root, 'vendor/nvim/nvim-win64/bin/nvim.exe') : 'nvim');
const child = spawn(command, process.argv.slice(2), { env: profile.env, cwd: root, stdio: 'inherit', windowsHide: true });
child.on('error', error => { console.error(error); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
