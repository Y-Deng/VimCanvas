'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const layout = require('../src/runtime-platform.cjs').runtimeLayout();
const lock = require('../package-lock.json');
const sections = ['VimCanvas third-party notices\nGenerated from package-lock.json and bundled runtime.\n'
  + 'VimCanvas original code has no public open-source license granted at this time.\n'
  + 'Third-party components keep their own copyrights and license terms.\n'
  + 'Bundled Neovim and Lua plugins are independent components. Complete Lua plugin sources and licenses are in resources/runtime/vendor.\n'];
for (const [relative, meta] of Object.entries(lock.packages)) {
  if (!relative || (meta.dev && relative !== 'node_modules/pdfjs-dist') || !relative.includes('node_modules/')) continue;
  const dir = path.join(root, relative);
  if (!fs.existsSync(dir)) throw new Error('Missing dependency: ' + relative);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  sections.push(`\n${pkg.name} ${pkg.version}\nLicense: ${typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license || 'UNSPECIFIED')}`);
  for (const file of fs.readdirSync(dir).filter(file => /^(LICENSE|LICENCE|COPYING|NOTICE)(\.|$|-)/i.test(file))) {
    if (fs.statSync(path.join(dir, file)).isFile()) sections.push(fs.readFileSync(path.join(dir, file), 'utf8'));
  }
  if (pkg.name === 'pdfjs-dist') {
    for (const directory of ['cmaps', 'standard_fonts']) for (const file of fs.readdirSync(path.join(dir, directory)).filter(name => /^LICENSE/.test(name)))
    sections.push(`\nPDF.js ${directory}/${file}\n` + fs.readFileSync(path.join(dir, directory, file), 'utf8').replace(/\r\n/g,'\n').replace(/[ \t]+$/gm,''));
    sections.push('PDF.js is bundled as browser code, a dedicated worker and passive font/CMap data. Its optional Node Canvas dependency is not shipped.');
  }
}
function includeToolNotices(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) includeToolNotices(file);
    else if (/LICENSE|LICENCE|COPYING|NOTICE|UNLICENSE/i.test(entry.name)) sections.push('\nBundled tool notice: ' + path.relative(root, file) + '\n' + fs.readFileSync(file, 'utf8'));
  }
}
includeToolNotices(path.join(root, 'vendor/tools'));
includeToolNotices(path.join(root, 'config/licenses'));
const pluginRoot = path.join(root, 'work/release-runtime', layout.plugins);
if (fs.existsSync(pluginRoot)) {
  for (const name of fs.readdirSync(pluginRoot)) {
    sections.push('\nNeovim plugin: ' + name);
    for (const file of fs.readdirSync(path.join(pluginRoot, name)).filter(file => /^(LICENSE|LICENCE|COPYING|NOTICE)(\.|$|-)/i.test(file))) {
      const target = path.join(pluginRoot, name, file);
      if (fs.statSync(target).isFile()) sections.push(fs.readFileSync(target, 'utf8'));
    }
  }
}
sections.push(`\nElectron/Chromium: See LICENSE and LICENSES.chromium.html ${layout.platform === 'darwin' ? 'in VimCanvas.app/Contents/Resources' : 'beside VimCanvas.exe'}.\nNeovim: See runtime/${layout.nvimRoot}/share/nvim/runtime/doc/uganda.txt and bundled licenses.\nNerd Font: See renderer/fonts/LICENSE-NerdFonts.txt inside app.asar.\n`
  + 'Build-only electron-builder/esbuild are not the editing backend. The full dependency lock is supplied in the source repository.');
fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), sections.join('\n\n'));
console.log('Generated THIRD_PARTY_NOTICES.txt');
