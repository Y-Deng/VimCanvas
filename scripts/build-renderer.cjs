'use strict';
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const pdf = path.dirname(require.resolve('pdfjs-dist/package.json'));
// Embed only passive font/CMap data. No file/network fetch is needed in the
// renderer, so its connect-src 'none' policy remains unchanged.
const assets = {};
for (const [kind, directory, extension] of [
  ['standardFontDataUrl', 'standard_fonts', /\.(pfb|ttf)$/],
  ['cMapUrl', 'cmaps', /\.bcmap$/],
]) {
  assets[kind] = Object.fromEntries(fs.readdirSync(path.join(pdf, directory))
    .filter(name => extension.test(name))
    .map(name => [name, fs.readFileSync(path.join(pdf, directory, name)).toString('base64')]));
}
esbuild.build({
  absWorkingDir: root, entryPoints: ['src/renderer.js'], bundle: true,
  outfile: 'renderer/bundle.js', format: 'iife', platform: 'browser', target: 'chrome130',
  loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl', '.svg': 'dataurl' },
  plugins: [{ name: 'bundled-pdf-data', setup(build) {
    build.onResolve({ filter: /^vimcanvas:pdf-assets$/ }, () => ({ path: 'pdf-assets', namespace: 'pdf-assets' }));
    build.onLoad({ filter: /.*/, namespace: 'pdf-assets' }, () => ({ contents: `export default ${JSON.stringify(assets)};`, loader: 'js' }));
  } }],
}).then(() => {
  fs.copyFileSync(path.join(pdf, 'build/pdf.worker.min.mjs'), path.join(root, 'renderer/pdf.worker.mjs'));
}).catch(error => { console.error(error); process.exitCode = 1; });
