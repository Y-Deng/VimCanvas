'use strict';
// Optional local acceptance guard: hashes and timestamps only, never contents.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const reportFile = path.resolve(__dirname, '../work/host-nvim-config.json');
const config = path.join(os.homedir(), '.config/nvim');
const snapshot = {};
function walk(directory, relative = '') {
  if (!fs.existsSync(directory)) return;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const name = path.join(relative, entry.name), file = path.join(directory, entry.name), stat = fs.lstatSync(file);
    if (entry.isDirectory()) walk(file, name);
    else snapshot[name] = { mtimeMs: stat.mtimeMs, bytes: stat.size,
      ...(entry.isSymbolicLink() ? { link: fs.readlinkSync(file) } : { sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }) };
  }
}
walk(config);
if (process.argv.includes('--before')) {
  if (fs.existsSync(reportFile)) throw new Error('Baseline already exists; preserve it instead of overwriting');
  fs.writeFileSync(reportFile, JSON.stringify({ recorded: new Date().toISOString(), files: snapshot }, null, 2));
  console.log(`Recorded ${Object.keys(snapshot).length} host configuration hashes/timestamps; contents not printed`);
} else {
  const previous = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  assert.deepEqual(snapshot, previous.files, 'Host Neovim configuration changed during verification');
  fs.writeFileSync(reportFile, JSON.stringify({ ...previous, verified: new Date().toISOString(), unchanged: true }, null, 2));
  console.log(`PASS ${Object.keys(snapshot).length} host configuration files: content and timestamps unchanged`);
}
