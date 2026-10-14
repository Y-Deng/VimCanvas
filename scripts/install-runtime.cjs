'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { execFileSync } = require('node:child_process');
const { runtimeLayout } = require('../src/runtime-platform.cjs');
const root = path.resolve(__dirname, '..');
const layout = runtimeLayout();
const run = (command, args, options = {}) => execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

if (process.platform === 'win32') {
  // Preserve the existing Windows bootstrap and release workflow.
  for (const script of ['install-nvim.ps1', 'install-tools.ps1']) run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, script)]);
} else {
  const assets = require('../config/runtime-downloads.cjs')[`${layout.platform}-${layout.arch}`];
  const cache = path.join(root, 'work/downloads');
  fs.mkdirSync(cache, { recursive: true });
  for (const [name, asset] of Object.entries(assets)) {
    const destination = path.join(root, name === 'nvim' ? 'vendor/nvim' : `vendor/tools/${name}`);
    const receipt = path.join(destination, 'download.json');
    if (fs.existsSync(destination)) {
      if (!fs.existsSync(receipt)) throw new Error(`Existing ${destination} has no download receipt; preserved for inspection`);
      const previous = JSON.parse(fs.readFileSync(receipt, 'utf8'));
      if (previous.sha256 !== asset.sha256) throw new Error(`Existing ${name} differs from target ${layout.arch}; no files overwritten`);
      for (const file of previous.files) {
        if (hash(path.join(destination, file.path)) !== file.sha256) throw new Error(`Modified runtime file: ${name}/${file.path}; preserved`);
      }
      console.log(`Verified existing ${name} ${asset.tag}`);
    } else {
      const archive = path.join(cache, asset.name);
      if (!fs.existsSync(archive)) {
        const incoming = archive + '.partial';
        run('curl', ['-fL', '--retry', '3', '--connect-timeout', '20', '--max-time', '300', asset.url, '-o', incoming]);
        if (hash(incoming) !== asset.sha256) throw new Error(`SHA-256 mismatch for ${asset.name}`);
        fs.renameSync(incoming, archive);
      }
      if (hash(archive) !== asset.sha256) throw new Error(`SHA-256 mismatch for cached ${asset.name}`);
      const extraction = fs.mkdtempSync(path.join(cache, `${name}-extract-`));
      if (asset.name.endsWith('.tar.gz')) {
        const entries = run('/usr/bin/tar', ['-tzf', archive], { encoding: 'utf8', stdio: 'pipe' }).trim().split('\n');
        if (entries.some(file => path.isAbsolute(file) || file.split('/').includes('..'))) throw new Error('Unsafe archive entry');
        run('/usr/bin/tar', ['-xzf', archive, '-C', extraction]);
      } else {
        fs.writeFileSync(path.join(extraction, name), gunzipSync(fs.readFileSync(archive)));
        fs.chmodSync(path.join(extraction, name), 0o755);
      }
      const contents = fs.readdirSync(extraction);
      const source = contents.length === 1 && fs.statSync(path.join(extraction, contents[0])).isDirectory()
        ? path.join(extraction, contents[0]) : extraction;
      const files = [];
      function inspect(directory, relative = '') {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
          const file = path.join(directory, entry.name), rel = path.join(relative, entry.name);
          if (entry.isSymbolicLink()) {
            const resolved = path.relative(source, fs.realpathSync(file));
            if (resolved.startsWith('..') || path.isAbsolute(resolved)) throw new Error('External runtime symlink: ' + file);
          } else if (entry.isDirectory()) inspect(file, rel);
          else files.push({ path: rel, sha256: hash(file) });
        }
      }
      inspect(source);
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.cpSync(source, destination, { recursive: true, dereference: true, errorOnExist: true, force: false });
      fs.writeFileSync(receipt, JSON.stringify({ ...asset, platform: layout.platform, arch: layout.arch, files }, null, 2) + '\n');
    }
    if (name !== 'nvim') {
      const binary = path.join(root, layout.tool(name));
      fs.mkdirSync(path.dirname(binary), { recursive: true });
      const original = path.join(destination, name);
      if (fs.existsSync(binary) && hash(binary) !== hash(original)) throw new Error('Modified tool executable preserved: ' + binary);
      fs.copyFileSync(original, binary);
      fs.chmodSync(binary, 0o755);
    }
    const executable = path.join(root, name === 'nvim' ? layout.nvim : layout.tool(name));
    fs.accessSync(executable, fs.constants.X_OK);
    const description = run('/usr/bin/file', ['-b', executable], { encoding: 'utf8', stdio: 'pipe' });
    if (!description.includes(layout.arch === 'arm64' ? 'arm64' : 'x86_64')) throw new Error(`Wrong architecture: ${description}`);
    const version = run(executable, ['--version'], { encoding: 'utf8', stdio: 'pipe' }).split('\n')[0];
    if (!version.includes(asset.tag.replace(/^v/, ''))) throw new Error(`Wrong version: ${version}`);
    console.log(`${name}: ${version}`);
  }
}
run(process.execPath, [path.join(__dirname, 'restore-lazyvim-config.cjs')]);
run(process.execPath, [path.join(__dirname, 'bootstrap-pinned-plugins.cjs')]);
