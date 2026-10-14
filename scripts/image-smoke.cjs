'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { LocalImageLoader, imagePath, detectMime, MAX_BYTES } = require('../src/image-loader.cjs');
const { collectInlineBlocks } = require('../src/inline-blocks.cjs');
const { InlineDocumentCache } = require('../src/render-cache.cjs');

async function run() {
  const { marked } = await import('marked');
  const blocks = text => collectInlineBlocks(text, marked.lexer(text));
  assert.equal(blocks('![说明](./图.png)')[0].kind, 'image');
  assert.equal(blocks('before ![图](./a.png) after')[0].images.length, 1);
  assert.equal(blocks('[![图](./a.png)](https://example.org)')[0].images[0].href, './a.png');
  assert.equal(blocks('```md\n![a](b.png)\n```')[0].kind, 'code');
  const cache = new InlineDocumentCache(t => marked.lexer(t));
  const first = cache.get({ bufferId: 1, changedtick: 1, text: '![x][ref]\n\n[ref]: a.png' })[0];
  const same = cache.get({ bufferId: 1, changedtick: 2, text: '![x][ref]\n\n[ref]: a.png\n\ntext' })[0];
  assert.equal(first.id, same.id);
  const changed = cache.get({ bufferId: 1, changedtick: 3, text: '![x][ref]\n\n[ref]: b.png' })[0];
  assert.notEqual(first.id, changed.id);
  assert.equal(changed.images[0].href, 'b.png');
  console.log('PASS inline/reference/linked image parsing and resolved-reference cache invalidation');

  const work = path.resolve(__dirname, '../work');
  await fs.mkdir(work, { recursive: true });
  const dir = await fs.mkdtemp(path.join(work, 'image-smoke-'));
  const document = path.join(dir, 'note.md');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="red"/></svg>';
  const file = path.join(dir, '图 #1.svg');
  await fs.writeFile(file, svg);
  await fs.writeFile(path.join(dir, 'bad.png'), '<html>not a picture</html>');
  const huge = await fs.open(path.join(dir, 'large.png'), 'w');
  await huge.truncate(MAX_BYTES + 1); await huge.close();
  const loader = new LocalImageLoader();
  const result = await loader.load(document, './%E5%9B%BE%20%231.svg');
  assert.equal(result.mime, 'image/svg+xml');
  assert.equal(Buffer.from(result.dataUrl.split(',')[1], 'base64').toString(), svg);
  assert.strictEqual(await loader.load(document, pathToFileURL(file).href), result);
  await assert.rejects(loader.load(document, './bad.png'), /不支持/);
  await assert.rejects(loader.load(document, './missing.png'), { code: 'ENOENT' });
  await assert.rejects(loader.load(document, './large.png'), /8 MiB/);
  for (const href of ['../secret.png', '%2e%2e/secret.png', 'https://example.org/a.png', '//server/a.png', '\\\\server\\a.png', 'file://server/a.png', 'data:image/png;base64,AAA', 'javascript:alert(1)']) {
    assert.throws(() => imagePath(document, href), undefined, href);
  }
  assert.throws(() => imagePath('', './a.png'), /先保存/);
  assert.throws(() => imagePath(document, '%XX.png'), /编码/);
  assert.throws(() => imagePath(document, '%00.png'), /无效/);
  assert.throws(() => detectMime(Buffer.from('<svg><!ENTITY foo "x"></svg>')), /文档声明/);
  const png = Buffer.alloc(24); Buffer.from([137,80,78,71,13,10,26,10]).copy(png);
  png.writeUInt32BE(800,16); png.writeUInt32BE(600,20);
  assert.equal(detectMime(png), 'image/png');
  png.writeUInt32BE(999999,16); assert.throws(() => detectMime(png), /尺寸/);
  assert.equal(detectMime(Buffer.from([255,216,255,224])), 'image/jpeg');
  assert.equal(detectMime(Buffer.from('GIF89a')), 'image/gif');
  assert.equal(detectMime(Buffer.from('RIFFxxxxWEBP')), 'image/webp');
  assert.equal(detectMime(Buffer.from('%PDF-1.7\n')), 'application/pdf');
  assert.throws(() => detectMime(Buffer.from('%PDF-not-a-version')), /不支持/);
  await fs.writeFile(path.join(dir,'local.pdf'),'%PDF-1.7\nnot decoded in main');
  const pdf=await loader.load(document,'local.pdf');
  assert.equal(pdf.mime,'application/pdf'); assert.match(pdf.dataUrl,/^data:application\/pdf;base64,/);
  // Junctions do not require Windows Developer Mode/admin privileges.
  const link = path.join(dir, 'link');
  try {
    await fs.symlink(path.resolve(dir, '..'), link, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(loader.load(document, './link/any.svg'), /链接|联接/);
    console.log('PASS live junction/symlink rejection');
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
    console.log('SKIP live junction test: environment denies creating links');
  }
  console.log('PASS Unicode/space paths, data URL bytes, cache, format detection, bounded file reads');
  console.log('PASS traversal/network/UNC/unsaved/invalid/oversize image rejection');
  console.log(`Fixtures: ${dir}`);
}
run().catch(error => { console.error(error); process.exitCode = 1; });
