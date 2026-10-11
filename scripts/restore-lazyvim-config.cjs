'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'config/lazyvim');
const target = path.join(root, 'vendor/lazyvim/config/nvim');

function files(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (entry.name === '.git') return [];
    if (entry.isSymbolicLink()) throw new Error('Refusing symlink: ' + entry.name);
    const relative = path.join(prefix, entry.name);
    return entry.isDirectory() ? files(path.join(dir, entry.name), relative) : [relative];
  });
}
const names = files(source);
if (!names.includes('init.lua') || !names.includes('lazy-lock.json')) throw new Error('Incomplete configuration snapshot');
if (process.argv.includes('--check') || fs.existsSync(target)) {
  const differences = names.filter(name => !fs.existsSync(path.join(target, name))
    || !fs.readFileSync(path.join(source, name)).equals(fs.readFileSync(path.join(target, name))));
  const extra = fs.existsSync(target) ? files(target).filter(name => !names.includes(name)) : [];
  if (differences.length || extra.length) {
    console.error('Configuration differs; no existing files were overwritten.');
    console.error('Missing/different:', differences.join(', '));
    console.error('Extra:', extra.join(', '));
    process.exitCode = 1;
  } else {
    console.log(`Verified ${names.length} LazyVim configuration files match the backup.`);
  }
} else {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, force: false, errorOnExist: true });
  console.log(`Restored ${names.length} files to ${target}`);
}
