'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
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
builder.build({ projectDir: root, targets: builder.Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? ['dir'] : process.argv.includes('--zip') ? ['zip'] : ['nsis', 'zip'], builder.Arch.x64),
  publish: 'never', config: path.join(root, 'electron-builder.yml') })
  .then(files => console.log(files.join('\n'))).catch(error => {
    fs.writeFileSync(path.join(root, 'work/build-error.txt'), error.stack || String(error));
    console.error(error.stack); process.exit(1);
  });
