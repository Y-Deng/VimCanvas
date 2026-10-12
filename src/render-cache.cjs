'use strict';

const { collectInlineBlocks } = require('./inline-blocks.cjs');
const blockKey = block => [block.providerId || '', block.kind, block.source, block.renderKey || block.html || '',
  block.kind === 'image' ? JSON.stringify(block.images) : ''].join('\0');

class InlineDocumentCache {
  constructor(lexer) {
    this.registry = typeof lexer === 'function' ? null : lexer;
    this.lexer = typeof lexer === 'function' ? lexer : null;
    this.contextKey = null;
    this.diagnostics = [];
    this.bufferId = null;
    this.changedtick = null;
    this.text = null;
    this.blocks = [];
    this.nextId = 0;
    this.parseCount = 0;
    this.incrementalParseCount = 0;
  }

  get(buffer) {
    const contextKey = JSON.stringify([buffer.filePath, buffer.filetype, this.registry?.revision]);
    if (contextKey === this.contextKey && buffer.bufferId === this.bufferId && buffer.changedtick === this.changedtick
        && buffer.text === this.text) return this.blocks;
    const sameDocument = buffer.bufferId === this.bufferId && contextKey === this.contextKey;
    if (sameDocument && buffer.text === this.text) {
      this.changedtick = buffer.changedtick;
      return this.blocks;
    }
    // Safe local fast path: a single standalone ordinary Markdown paragraph.
    // Structural edits, links, formulas, multiline blocks and global references
    // always use the full parser, whose context-sensitive semantics are retained.
    const edit = buffer.edits?.length === 1 && buffer.baseTick === this.changedtick ? buffer.edits[0] : null;
    if (sameDocument && this.registry?.resolve(buffer)?.id === 'markdown' && edit
      && edit.last === edit.first + 1 && edit.lines.length === 1) {
      const index = this.blocks.findIndex(block => block.kind === 'paragraph' && block.start === edit.first && block.end === edit.first);
      const block = this.blocks[index];
      const next = edit.lines[0];
      const plain = value => typeof value === 'string' && value.trim() !== ''
        && !/[\[\]`$<>\\]/.test(value) && !/^(?:\s|[-+*#>|]|\d+[.)])/.test(value);
      if (block && plain(block.source) && plain(next)) {
        const parsed = this.registry.parse({ ...buffer, text: next });
        if (parsed.blocks.length === 1 && parsed.blocks[0].kind === 'paragraph') {
          const blocks = this.blocks.slice();
          blocks[index] = { ...parsed.blocks[0], start: edit.first, end: edit.first, id: ++this.nextId };
          this.blocks = blocks; this.text = buffer.text; this.changedtick = buffer.changedtick;
          this.incrementalParseCount++; return blocks;
        }
      }
    }
    // Match unchanged blocks in order, including repeated identical paragraphs.
    // IDs survive line insertions; duplicates still get distinct DOM nodes.
    const previous = new Map();
    if (sameDocument) for (const block of this.blocks) {
      const key = blockKey(block);
      if (!previous.has(key)) previous.set(key, { ids: [], index: 0 });
      previous.get(key).ids.push(block.id);
    }
    const text = buffer.text || '';
    const parsed = this.registry ? this.registry.parse(buffer)
      : { blocks: collectInlineBlocks(text, this.lexer(text)), diagnostics: [] };
    const blocks = parsed.blocks.map(block => {
      const matches = previous.get(blockKey(block));
      const id = matches && matches.index < matches.ids.length
        ? matches.ids[matches.index++] : ++this.nextId;
      return { ...block, id };
    });
    // Publish the new cache key only after a successful parse.
    this.bufferId = buffer.bufferId;
    this.contextKey = contextKey;
    this.diagnostics = parsed.diagnostics;
    this.changedtick = buffer.changedtick;
    this.text = text;
    this.blocks = blocks;
    this.parseCount++;
    return this.blocks;
  }

  visible(top, bottom) {
    // Block ranges are sorted and disjoint. Avoid scanning a large document on navigation.
    let low = 0;
    let high = this.blocks.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (this.blocks[mid].end < top) low = mid + 1;
      else high = mid;
    }
    const result = [];
    for (let i = low; i < this.blocks.length && this.blocks[i].start < bottom; i++) result.push(this.blocks[i]);
    return result;
  }
}

class BufferSnapshotStore {
  constructor() { this.current = null; }

  receive(snapshot) {
    if (snapshot.protocol != null && snapshot.protocol !== 1) return null;
    if (Array.isArray(snapshot.edits)) {
      if (!this.current || snapshot.bufferId !== this.current.bufferId || snapshot.baseTick !== this.current.changedtick) return null;
      const lines = this.current.text.split('\n');
      for (const edit of snapshot.edits) {
        if (!Number.isInteger(edit.first) || !Number.isInteger(edit.last) || edit.first < 0
          || edit.last < edit.first || edit.last > lines.length || !Array.isArray(edit.lines)) return null;
        lines.splice(edit.first, edit.last - edit.first);
        // Avoid exceeding the JS argument limit on a large paste.
        for (let offset = 0; offset < edit.lines.length; offset += 8192) {
          lines.splice(edit.first + offset, 0, ...edit.lines.slice(offset, offset + 8192));
        }
      }
      snapshot = { ...snapshot, text: lines.join('\n') };
    }
    if (typeof snapshot.text !== 'string') {
      if (!this.current || snapshot.bufferId !== this.current.bufferId
          || snapshot.changedtick !== this.current.changedtick) return null;
      snapshot = { ...snapshot, text: this.current.text };
    }
    this.current = snapshot;
    return snapshot;
  }
}

module.exports = { InlineDocumentCache, BufferSnapshotStore };
