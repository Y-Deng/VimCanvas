'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function inspectNativeRuntime(root, arch, { sign = false } = {}) {
  const binaries = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { walk(file); continue; }
      if (!entry.isFile()) throw new Error('Unsupported runtime link: ' + file);
      const fd = fs.openSync(file, 'r'), header = Buffer.alloc(4);
      try { fs.readSync(fd, header, 0, 4, 0); } finally { fs.closeSync(fd); }
      const magic = header.toString('hex');
      if (magic.startsWith('4d5a') || magic === '7f454c46') throw new Error('Non-macOS executable in runtime: ' + file);
      if (!['cffaedfe', 'cefaedfe', 'cafebabe', 'bebafeca', 'cafebabf'].includes(magic)) continue;
      const architectures = execFileSync('/usr/bin/lipo', ['-archs', file], { encoding: 'utf8' }).trim().split(/\s+/);
      if (!architectures.includes(arch === 'arm64' ? 'arm64' : 'x86_64')) throw new Error('Wrong architecture: ' + file);
      const libraries = execFileSync('/usr/bin/otool', ['-L', file], { encoding: 'utf8' }).split('\n').slice(1)
        .map(line => line.trim().split(' (')[0]).filter(Boolean);
      for (const library of libraries) {
        if (!library.startsWith('/usr/lib/') && !library.startsWith('/System/Library/') && !library.startsWith('@')) {
          throw new Error(`Non-system absolute library dependency: ${file}: ${library}`);
        }
      }
      if (sign) execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--timestamp=none', file], { stdio: 'pipe' });
      execFileSync('/usr/bin/codesign', ['--verify', '--strict', file], { stdio: 'pipe' });
      binaries.push({ path: path.relative(root, file).replaceAll('\\', '/'), architectures, libraries });
    }
  }
  walk(root);
  return binaries;
}
module.exports = { inspectNativeRuntime };
