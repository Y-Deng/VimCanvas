'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
// The Windows restricted runner rejects GetFinalPathNameByHandle used by the
// promise realpath implementation; the callback API resolves the same path.
if (process.platform === 'win32') {
  const original = fs.promises.realpath.bind(fs.promises);
  fs.promises.realpath = async (...args) => {
    try { return await original(...args); }
    catch (error) { if (error.code !== 'EPERM') throw error; return promisify(fs.realpath)(...args); }
  };
}
process.env.ELECTRON_BUILDER_CACHE ||= path.join(root, 'work/builder-cache');
process.env.ELECTRON_CACHE ||= path.join(root, 'work/electron-cache');
const temporary = path.join(root, 'work/build-tmp');
fs.mkdirSync(temporary, { recursive: true });
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temporary;
const builder = require('electron-builder');
const mac = process.argv.includes('--mac');
const platform = mac ? 'darwin' : 'win32';
if (process.platform !== platform) throw new Error(`Build ${platform} on its native host; this host is ${process.platform}`);
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const manifest = require('../work/release-runtime/manifest.json');
if (manifest.platform !== platform || manifest.arch !== layout.arch) throw new Error('Staged runtime does not match the build target');
const started = new Date().toISOString();
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const workingTreeDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim());
const target = mac ? builder.Platform.MAC : builder.Platform.WINDOWS;
builder.build({ projectDir: root, targets: target.createTarget(process.argv.includes('--dir') ? ['dir'] : process.argv.includes('--zip') ? ['zip'] : mac ? ['dmg', 'zip'] : ['nsis', 'zip'], builder.Arch[layout.arch]),
  publish: 'never', config: path.join(root, 'electron-builder.yml') })
  .then(files => {
    const artifacts = files.filter(file => /\.(dmg|zip|exe)$/.test(file));
    fs.writeFileSync(path.join(root, `work/release-build-${platform}-${layout.arch}.json`), JSON.stringify({
      platform, arch: layout.arch, version: require('../package.json').version, started, completed: new Date().toISOString(),
      sourceCommit, workingTreeDirty, runtimeId: manifest.id, artifacts: artifacts.map(file => path.relative(root, file)),
    }, null, 2) + '\n');
    console.log(files.join('\n'));
  }).catch(error => {
    fs.writeFileSync(path.join(root, 'work/build-error.txt'), error.stack || String(error));
    console.error(error.stack); process.exit(1);
  });
