'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { InlineDocumentCache, BufferSnapshotStore } = require('../src/render-cache.cjs');
const { collectInlineBlocks } = require('../src/inline-blocks.cjs');

async function run() {
  const { marked } = await import('marked');
  const { default: markedKatex } = await import('marked-katex-extension');
  marked.use({ gfm: true, breaks: false });
  marked.use(require('../src/markdown-math.cjs').withBlockMathStart(markedKatex({ throwOnError: false, nonStandard: true })));
  const cache = new InlineDocumentCache(text => marked.lexer(text));
  const first = cache.get({ bufferId: 1, changedtick: 1, text: '# Title\n\nSame\n\nSame\n' });
  assert.equal(new Set(first.map(b => b.id)).size, first.length);
  const moved = cache.get({ bufferId: 1, changedtick: 1, text: '# Title\n\nSame\n\nSame\n', cursorLine: 3 });
  assert.equal(moved, first);
  assert.equal(cache.parseCount, 1);
  const edited = cache.get({ bufferId: 1, changedtick: 2, text: 'New\n\n# Title\n\nSame\n\nSame\n' });
  assert.deepEqual(edited.slice(1).map(b => b.id), first.map(b => b.id));
  for (let top = 0; top < 10; top++) {
    assert.deepEqual(cache.visible(top, top + 2), edited.filter(b => b.end >= top && b.start < top + 2));
  }
  const switched = cache.get({ bufferId: 2, changedtick: 2, text: 'New\n\n# Title\n\nSame\n\nSame\n' });
  assert(switched.every(b => !edited.some(old => old.id === b.id)));
  let failNext = true;
  const retryCache = new InlineDocumentCache(text => {
    if (failNext) { failNext = false; throw new Error('test parse failure'); }
    return marked.lexer(text);
  });
  const retryBuffer = { bufferId: 3, changedtick: 1, text: '# Retry' };
  assert.throws(() => retryCache.get(retryBuffer), /test parse failure/);
  assert.equal(retryCache.get(retryBuffer).length, 1);
  assert.equal(retryCache.parseCount, 1);
  console.log('PASS cursor cache, duplicate blocks, edits, line shifts, viewport ranges and buffer switching');

  const store = new BufferSnapshotStore();
  assert.equal(store.receive({ bufferId: 1, changedtick: 1 }), null);
  const full = { bufferId: 1, changedtick: 1, text: 'Chinese 中文', uiRevision: 3 };
  assert.equal(store.receive(full), full);
  assert.equal(store.receive({ bufferId: 1, changedtick: 1, cursorLine: 2 }).text, full.text);
  assert.equal(store.receive({ bufferId: 2, changedtick: 1 }), null);
  assert.equal(store.receive({ bufferId: 1, changedtick: 2 }), null);
  assert.equal(store.receive({ bufferId: 1, changedtick: 2, text: '' }).text, '');
  console.log('PASS metadata snapshots retain only matching buffer/version content; empty buffers work');
  const { createPreviewRegistry } = require('../src/preview-providers.cjs');
  const registry = createPreviewRegistry({ marked, katex: require('katex') });
  const incremental = new InlineDocumentCache(registry);
  const doc = { bufferId: 20, changedtick: 4, filetype: 'markdown', text: '# Title\n\nPlain 中文 text\n\nUnchanged' };
  const before = incremental.get(doc);
  const changed = { ...doc, changedtick: 5, baseTick: 4, text: '# Title\n\nEdited 中文 text\n\nUnchanged',
    edits: [{ first: 2, last: 3, lines: ['Edited 中文 text'] }] };
  const after = incremental.get(changed);
  assert.equal(incremental.incrementalParseCount, 1);
  assert.equal(after[0], before[0]); assert.equal(after[2], before[2]);
  assert.deepEqual(after.map(({ id, ...block }) => block), registry.parse(changed).blocks);
  const structural = { ...changed, changedtick: 6, baseTick: 5, text: '# Title\n\n$$x$$\n\nUnchanged',
    edits: [{ first: 2, last: 3, lines: ['$$x$$'] }] };
  assert.deepEqual(incremental.get(structural).map(({ id, ...block }) => block), registry.parse(structural).blocks);
  assert.equal(incremental.incrementalParseCount, 1, 'structural edits use the full parser');
  console.log('PASS incremental plain paragraph parse equals full AST; unchanged nodes retained; formulas fall back to full parser');

  const text = (fs.readFileSync(path.join(__dirname, '../examples/welcome.md'), 'utf8').trimEnd() + '\n\n').repeat(200);
  const longCache = new InlineDocumentCache(text => marked.lexer(text));
  const buffer = { bufferId: 8, changedtick: 10, text };
  longCache.get(buffer);
  const measure = fn => {
    for (let i = 0; i < 6; i++) fn();
    const samples = [];
    for (let i = 0; i < 40; i++) { const begin = performance.now(); fn(); samples.push(performance.now() - begin); }
    samples.sort((a,b) => a-b);
    return { medianMs: samples[20], p95Ms: samples[37] };
  };
  const oldPath = measure(() => collectInlineBlocks(text, marked.lexer(text)).filter(b => b.end >= 3000 && b.start < 3041));
  const cachedPath = measure(() => { longCache.get(buffer); return longCache.visible(3000, 3041); });
  assert.equal(longCache.parseCount, 1);
  console.log(JSON.stringify({ lines: text.split('\n').length, baselineParseAndVisible: oldPath, cachedNavigation: cachedPath,
    note: 'Warm Node microbenchmark, unchanged document; not end-to-end GUI latency or edit performance.' }));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
