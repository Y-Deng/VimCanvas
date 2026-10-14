'use strict';
// Inventory actual shipped dependency metadata and retained notices. This is
// evidence for distribution review, not a claim that every license is permissive.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const staged = path.join(root, 'work/release-runtime');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
function notices(directory) {
  return fs.readdirSync(directory).filter(name => /^(LICENSE|LICENCE|COPYING|NOTICE|UNLICENSE)(\.|$|-|_)/i.test(name))
    .map(name => path.join(directory, name)).filter(file => fs.statSync(file).isFile())
    .map(file => ({ path: relative(file), sha256: hash(file) }));
}
const inventory = { schema: 1, platform: layout.platform, arch: layout.arch, version: require('../package.json').version, npm: [], plugins: [], tools: [],
  notes: [
    `GPL Lua plugins are included with source and licenses under runtime/${layout.plugins}.`,
    'elkjs is EPL-2.0; exact upstream source locator is https://github.com/kieler/elkjs/tree/0.9.3.',
    layout.platform === 'darwin' ? 'Electron/Chromium notices are in VimCanvas.app/Contents/Resources.' : 'Electron/Chromium notices are LICENSE and LICENSES.chromium.html beside VimCanvas.exe.',
    `Neovim notices are in runtime/${layout.nvimRoot}/share/nvim/runtime/doc/uganda.txt.`,
    'This inventory checks evidence presence. It does not relicense third-party components.',
  ] };
const missing = [];
for (const [dir, meta] of Object.entries(require('../package-lock.json').packages)) {
  if (!dir || (meta.dev && dir !== 'node_modules/pdfjs-dist') || !dir.includes('node_modules/')) continue;
  const directory = path.join(root, dir), pkg = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  const files = notices(directory);
  if (pkg.name === 'pdfjs-dist') files.push(...notices(path.join(directory,'cmaps')), ...notices(path.join(directory,'standard_fonts')));
  // neovim 5.5.0's npm tarball omits its upstream LICENSE-MIT. Retain the
  // exact npm gitHead license separately, rather than assuming MIT text.
  if (pkg.name === 'neovim' && pkg.version === '5.5.0' && !files.length) {
    const file = path.join(root, 'config/licenses/neovim-node-client-LICENSE-MIT.txt');
    files.push({ path: relative(file), sha256: hash(file),
      source: 'https://github.com/neovim/node-client/blob/43fb7aff04a7f441209aa0ae3966f2e5ba04cf3a/LICENSE-MIT' });
  }
  if (!files.length) missing.push(dir);
  inventory.npm.push({ name: pkg.name, version: pkg.version, license: pkg.license || null,
    source: pkg.repository?.url || pkg.repository || pkg.homepage || null, notices: files });
}
const sources = require('../config/plugin-sources.json');
for (const [name, pin] of Object.entries(require('../config/lazyvim/lazy-lock.json'))) {
  const directory = path.join(root, layout.plugins, name);
  const files = notices(directory);
  if (!files.length) missing.push(name);
  inventory.plugins.push({ name, commit: pin.commit, source: `https://github.com/${sources[name]}/tree/${pin.commit}`, notices: files });
}
for (const [name, source, notice] of [
  ['fd', 'https://github.com/sharkdp/fd/tree/v10.5.0', 'vendor/tools/fd/fd-v10.5.0-x86_64-pc-windows-msvc/LICENSE-MIT'],
  ['rg', 'https://github.com/BurntSushi/ripgrep/tree/15.2.0', 'vendor/tools/rg/ripgrep-15.2.0-x86_64-pc-windows-msvc/LICENSE-MIT'],
  ['fzf', 'https://github.com/junegunn/fzf/tree/v0.74.5', 'config/licenses/fzf-LICENSE.txt'],
  ['lazygit', 'https://github.com/jesseduffield/lazygit/tree/v0.66.0', 'vendor/tools/lazygit/LICENSE'],
  ['tree-sitter', 'https://github.com/tree-sitter/tree-sitter/tree/v0.27.1', 'config/licenses/tree-sitter-LICENSE.txt'],
]) {
  const actualNotice = layout.platform === 'darwin' && ['fd', 'rg'].includes(name)
    ? `vendor/tools/${name}/LICENSE-MIT` : notice;
  const binary = path.join(fs.existsSync(path.join(staged, layout.tool(name))) ? staged : root, layout.tool(name));
  inventory.tools.push({ name, source, binarySha256: hash(binary), notice: actualNotice, noticeSha256: hash(path.join(root, actualNotice)) });
}
inventory.font = { notice: 'renderer/fonts/LICENSE-NerdFonts.txt', sha256: hash(path.join(root, 'renderer/fonts/LICENSE-NerdFonts.txt')) };
inventory.missingNoticeFiles = missing;
fs.writeFileSync(path.join(root, 'DISTRIBUTION_INVENTORY.json'), JSON.stringify(inventory, null, 2) + '\n');
console.log(`Inventory: ${inventory.npm.length} npm packages, ${inventory.plugins.length} plugins, ${inventory.tools.length} tools, bundled font. Missing notice files: ${missing.length}`);
if (missing.length) { console.error(missing.join('\n')); process.exitCode = 1; }
