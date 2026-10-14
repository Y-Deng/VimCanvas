'use strict';
const path = require('node:path');
const { spawn } = require('node:child_process');
const { resolveBackend } = require('../src/backend-launch.cjs');
const root = path.resolve(__dirname, '..');
try {
  const { profile, command } = resolveBackend({ ...process.env, VIMCANVAS_BACKEND: 'native', VIMCANVAS_PROFILE: 'lazyvim' });
  const child = spawn(command, [...profile.args, '--cmd', 'let g:vimcanvas_release = 1', ...process.argv.slice(2)], { env: profile.env, cwd: root, stdio: 'inherit', windowsHide: true });
  child.on('error', error => { console.error(error.message); process.exitCode = 1; });
  child.on('exit', code => { process.exitCode = code ?? 1; });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
