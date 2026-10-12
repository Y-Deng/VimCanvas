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
const packagedBinary = process.platform === 'win32'
  ? path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
  : path.join(root, 'node_modules', 'electron', 'dist', 'electron');
const hasPackagedBinary = fs.existsSync(packagedBinary);
function launchOptions(args, overrides = {}) {
const command = process.env.LAZYWEB_ELECTRON_EXECUTABLE || (hasPackagedBinary ? packagedBinary : process.execPath);
// Old 0.2.x development builds installed an app shim that overrides Electron's
// command-line entrypoint, silently launching the editor instead of test scripts.
// Move only that exact known shim, preserving it for rollback outside resources.
const legacy = path.join(path.dirname(command), 'resources', 'app');
if (fs.existsSync(path.join(legacy, 'package.json'))) {
  const spec = JSON.parse(fs.readFileSync(path.join(legacy, 'package.json'), 'utf8'));
  if (spec.name === 'lazyweb-local-launcher' && spec.main === '../../../../../main.cjs'
      && fs.readdirSync(legacy).length === 1) {
    const backup = path.join(root, 'work', 'legacy-electron-launcher-' + Date.now());
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.renameSync(legacy, backup);
    console.log('Preserved obsolete Electron launcher at ' + backup);
  }
}
const commandArgs = process.env.LAZYWEB_ELECTRON_EXECUTABLE || hasPackagedBinary ? args : [cli, ...args];
return { command, args: commandArgs, options: {
  cwd: root,
  env: {
    ...process.env,
    electron_config_cache: cache,
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    ...overrides,
  },
  stdio: 'inherit',
  windowsHide: false,
} };
}

module.exports = { launchOptions };
if (require.main === module) {
const launch = launchOptions(process.argv.slice(2));
const child = spawn(launch.command, launch.args, launch.options);

child.on('error', (error) => {
  console.error(`Failed to start Electron: ${error.message}`);
  process.exitCode = 1;
});
child.on('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
}
