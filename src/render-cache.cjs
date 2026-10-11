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
